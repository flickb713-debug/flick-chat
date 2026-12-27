import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Loader2,
  Pipette,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '../Avatar';
import { CompactHexColorPicker } from '../CompactHexColorPicker';
import { PermissionsEditor } from '../PermissionsEditor';
import { RoleBadge } from '../RoleBadge';
import {
  PERMISSION_CATALOG,
  formatRoleDisplayName,
  isEveryoneRole,
  isValidHexColor,
  normalizeHexColor,
  type CanonicalPermissionKey,
} from '../../lib/rolePermissions';
import { isSafeMediaUrl } from '../../lib/validation';
import * as api from '../../services/flickApi';
import type {
  ConversationMember,
  GroupPermissions,
  GroupRoleDef,
} from '../../types/flick';

const ROLE_COLOR_PRESETS = [
  '#FFFFFF',
  '#E5E5E5',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#A855F7',
  '#EC4899',
];

const ROLE_ICON_EMOJIS = ['👑', '🛡️', '⚔️', '⚡', '🎯', '🔥', '💎', '🎮', '⭐', '🚀'];

export interface EditRolePanelProps {
  groupId: string;
  currentUserId: string;
  role: GroupRoleDef;
  everyoneRole?: GroupRoleDef | null;
  members: ConversationMember[];
  callerPermissions: GroupPermissions;
  isOwner: boolean;
  onOpenAssignMembers: (role: GroupRoleDef) => void;
  onSaved: (message: string) => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
  onError: (message: string) => void;
}

export const EditRolePanel: React.FC<EditRolePanelProps> = ({
  groupId,
  currentUserId,
  role,
  everyoneRole,
  members,
  callerPermissions,
  isOwner,
  onOpenAssignMembers,
  onSaved,
  onDeleted,
  onError,
}) => {
  const [name, setName] = useState(formatRoleDisplayName(role));
  const [editingName, setEditingName] = useState(false);
  const [description, setDescription] = useState(role.description ?? '');
  const [color, setColor] = useState(normalizeHexColor(role.color || '#FFFFFF', '#FFFFFF'));
  const [iconEmoji, setIconEmoji] = useState<string>(role.icon_emoji ?? '');
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [displaySeparately, setDisplaySeparately] = useState(Boolean(role.display_separately));
  const [allowMention, setAllowMention] = useState(role.allow_mention !== false);
  const [perms, setPerms] = useState<Partial<GroupPermissions>>({ ...(role.permissions ?? {}) });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);

  useEffect(() => {
    setName(formatRoleDisplayName(role));
    setEditingName(false);
    setDescription(role.description ?? '');
    setColor(normalizeHexColor(role.color || '#FFFFFF', '#FFFFFF'));
    setIconEmoji(role.icon_emoji ?? '');
    setDisplaySeparately(Boolean(role.display_separately));
    setAllowMention(role.allow_mention !== false);
    setPerms({ ...(role.permissions ?? {}) });
    setDirty(false);
  }, [
    role.id,
    role.name,
    role.description,
    role.color,
    role.icon_emoji,
    role.display_separately,
    role.allow_mention,
    role.updated_at,
  ]);

  const isRoleOwner = role.slug === 'owner';
  const isBaseEveryone = isEveryoneRole(role);
  const locked =
    isRoleOwner ||
    (role.slug === 'admin' && !isOwner) ||
    !callerPermissions.manage_roles;

  // Anti-escalation locks: non-owners cannot grant Administrator or permissions they lack unless admin
  const lockedPermissionKeys = useMemo(() => {
    const map: Partial<Record<CanonicalPermissionKey, string>> = {};
    if (isOwner) return map;
    for (const def of PERMISSION_CATALOG) {
      if (def.key === 'administrator') {
        map[def.key] = 'Owner only';
      } else if (!callerPermissions.administrator && !callerPermissions[def.key]) {
        map[def.key] = 'Above your rank';
      }
    }
    return map;
  }, [isOwner, callerPermissions]);

  // Members holding this role (base role slug or custom role primary/additional array)
  const roleMembers = useMemo(() => {
    const slug = String(role.slug || '').toLowerCase();
    return members.filter((m) => {
      if (role.is_system) {
        if (isBaseEveryone) return true;
        return String(m.role).toLowerCase() === slug;
      }
      return (
        m.custom_role_id === role.id ||
        (Array.isArray(m.additional_role_ids) && m.additional_role_ids.includes(role.id))
      );
    });
  }, [members, role.id, role.is_system, role.slug, isBaseEveryone]);

  const handleUploadRoleIcon = async (file: File) => {
    setUploadingIcon(true);
    try {
      const url = await api.uploadPublicAsset('group-assets', currentUserId, file);
      setIconEmoji(url);
      setIconPickerOpen(false);
      setDirty(true);
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to upload role icon.'));
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleSave = async () => {
    if (locked || saving) return;
    if (!role.is_system && name.trim().length < 2) {
      onError('Role name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      await api.updateGroupRoleDef(groupId, role.id, {
        ...(!role.is_system ? { name: name.trim() } : {}),
        description: description.trim().slice(0, 300),
        color: normalizeHexColor(color, '#FFFFFF'),
        icon_emoji: iconEmoji.trim() || null,
        display_separately: displaySeparately,
        allow_mention: allowMention,
        permissions: perms,
      });
      setDirty(false);
      setEditingName(false);
      await onSaved(`Saved role "${name.trim() || formatRoleDisplayName(role)}".`);
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to save role changes.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (role.is_system || !callerPermissions.manage_roles || saving) return;
    setSaving(true);
    try {
      await api.deleteGroupRoleDef(groupId, role.id);
      await onDeleted();
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to delete role.'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (removingMemberId || locked || role.is_system) return;
    setRemovingMemberId(userId);
    try {
      await api.removeRoleMember(groupId, role.id, userId);
      await onSaved('Member removed from role.');
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to remove member from role.'));
    } finally {
      setRemovingMemberId(null);
    }
  };

  const renderIconPreview = () => {
    if (isSafeMediaUrl(iconEmoji)) {
      return (
        <img
          src={iconEmoji}
          alt={name}
          referrerPolicy="no-referrer"
          className="w-7 h-7 rounded-lg object-cover"
        />
      );
    }
    if (iconEmoji) {
      return <span className="text-xl leading-none">{iconEmoji}</span>;
    }
    return <Shield className="w-5 h-5" style={{ color }} />;
  };

  return (
    <div className="space-y-4">
      {/* Header Bar: Role Icon | Role Name | Edit Icon */}
      <div className="rounded-[22px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              disabled={locked}
              onClick={() => setIconPickerOpen((v) => !v)}
              title="Change Role Icon"
              aria-label="Change Role Icon"
              className="w-12 h-12 rounded-[16px] bg-black light:bg-white border border-[#303030] light:border-black/15 flex items-center justify-center shrink-0 hover:border-white/50 light:hover:border-black/40 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {renderIconPreview()}
            </button>

            <div className="min-w-0 flex-1">
              {editingName && !role.is_system && !locked ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setDirty(true);
                    }}
                    maxLength={32}
                    autoFocus
                    aria-label="Edit Role Name"
                    className="flex-1 min-w-0 h-9 px-3 rounded-[12px] bg-black light:bg-white border border-white/40 light:border-black/30 text-sm font-bold text-white light:text-black focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    aria-label="Done editing role name"
                    className="h-9 w-9 rounded-[12px] bg-white light:bg-black text-black light:text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="font-display text-base font-bold truncate"
                    style={{ color }}
                  >
                    {name.trim() || formatRoleDisplayName(role)}
                  </span>
                  {!role.is_system && !locked && (
                    <button
                      type="button"
                      onClick={() => setEditingName(true)}
                      aria-label="Edit role name"
                      className="w-7 h-7 rounded-full bg-white/10 light:bg-black/5 hover:bg-white/20 light:hover:bg-black/10 text-neutral-300 light:text-neutral-700 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
              <div className="text-[11px] text-[#A0A0A0] light:text-neutral-600 tabular-nums mt-0.5 flex flex-wrap items-center gap-1.5">
                <span>
                  {roleMembers.length} {roleMembers.length === 1 ? 'member' : 'members'}
                </span>
                {isRoleOwner && <span>· Full immutable control</span>}
                {isBaseEveryone && <span>· Base server permissions</span>}
              </div>
            </div>
          </div>

          {!role.is_system && callerPermissions.manage_roles && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDelete()}
              className="h-9 px-3 rounded-[12px] bg-red-600/15 hover:bg-red-600 border border-red-500/40 text-red-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>

        {/* Live Role Preview Pill */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[14px] bg-black/60 light:bg-white border border-[#303030] light:border-black/10">
          <span className="text-[11px] text-[#A0A0A0] light:text-neutral-600">Preview</span>
          <RoleBadge
            role={{
              ...role,
              name: name.trim() || formatRoleDisplayName(role),
              color: isValidHexColor(color) ? color : '#FFFFFF',
              icon_emoji: iconEmoji || null,
            }}
          />
        </div>

        {/* Role Icon Picker Drawer */}
        {iconPickerOpen && !locked && (
          <div className="p-3 rounded-[16px] bg-black light:bg-white border border-[#303030] light:border-black/15 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] light:text-neutral-600">
                Choose Role Icon
              </span>
              {iconEmoji && (
                <button
                  type="button"
                  onClick={() => {
                    setIconEmoji('');
                    setDirty(true);
                  }}
                  className="text-[11px] text-neutral-400 hover:text-white light:hover:text-black cursor-pointer"
                >
                  Reset icon
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ROLE_ICON_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setIconEmoji(em);
                    setIconPickerOpen(false);
                    setDirty(true);
                  }}
                  className={`w-9 h-9 rounded-[10px] border text-base flex items-center justify-center cursor-pointer ${
                    iconEmoji === em
                      ? 'bg-white text-black border-white'
                      : 'bg-[#151515] light:bg-neutral-100 border-[#303030] light:border-black/15'
                  }`}
                >
                  {em}
                </button>
              ))}
              <label className="h-9 px-3 rounded-[10px] bg-[#151515] light:bg-neutral-100 border border-[#303030] light:border-black/15 hover:border-white/40 text-xs font-medium text-white light:text-black flex items-center gap-1.5 cursor-pointer">
                {uploadingIcon ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                Upload Image
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingIcon}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadRoleIcon(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {/* Role Description (300 chars) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-0.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] light:text-neutral-600">
              Role Description
            </label>
            <span className="text-[11px] font-mono-tabular text-[#A0A0A0] light:text-neutral-500">
              {description.length}/300
            </span>
          </div>
          <textarea
            rows={2}
            maxLength={300}
            disabled={locked}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value.slice(0, 300));
              setDirty(true);
            }}
            placeholder="Describe what members with this role do..."
            className="w-full p-3 rounded-[14px] bg-black light:bg-white border border-[#303030] light:border-black/15 text-xs text-white light:text-black placeholder:text-neutral-500 resize-none focus:outline-none focus:border-white/50 light:focus:border-black disabled:opacity-60"
          />
        </div>

        {/* Role Color Swatches + HEX + Picker */}
        {!locked && (
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] light:text-neutral-600">
                Role Color
              </span>
              <button
                type="button"
                onClick={() => setColorPickerOpen(true)}
                className="h-8 px-2.5 rounded-[10px] bg-black light:bg-white border border-[#303030] light:border-black/15 hover:border-white/50 text-xs font-medium text-white light:text-black flex items-center gap-1.5 cursor-pointer"
              >
                <Pipette className="w-3.5 h-3.5" />
                Color Picker
              </button>
            </div>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {ROLE_COLOR_PRESETS.map((swatch) => {
                  const active = color.toUpperCase() === swatch.toUpperCase();
                  return (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => {
                        setColor(swatch);
                        setDirty(true);
                      }}
                      aria-label={`Role color ${swatch}`}
                      style={{ backgroundColor: swatch }}
                      className={`w-7 h-7 rounded-full border-2 flex items-center justify-center cursor-pointer transition-transform ${
                        active ? 'border-white scale-110' : 'border-white/20'
                      }`}
                    >
                      {active && (
                        <Check
                          className={`w-3 h-3 ${
                            swatch === '#FFFFFF' || swatch === '#E5E5E5' ? 'text-black' : 'text-white'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={color}
                maxLength={7}
                aria-label="Role HEX Color"
                onChange={(e) => {
                  const raw = e.target.value.startsWith('#')
                    ? e.target.value
                    : `#${e.target.value}`;
                  setColor(raw.slice(0, 7).toUpperCase());
                  setDirty(true);
                }}
                className="w-24 h-8 rounded-[10px] bg-black light:bg-white border border-[#303030] light:border-black/15 px-2.5 font-mono text-xs text-white light:text-black text-end focus:outline-none focus:border-white"
              />
            </div>
          </div>
        )}

        {/* Display Separately & Allow Mention toggles */}
        {!locked && !isBaseEveryone && (
          <div className="rounded-[16px] bg-black/50 light:bg-white border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
            <button
              type="button"
              role="switch"
              aria-checked={displaySeparately}
              onClick={() => {
                setDisplaySeparately((v) => !v);
                setDirty(true);
              }}
              className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-start cursor-pointer hover:bg-[#1E1E1E]/60 light:hover:bg-neutral-100"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white light:text-black">
                  Display Separately
                </div>
                <div className="text-[11px] text-[#A0A0A0] light:text-neutral-600 mt-0.5">
                  Show members with this role grouped above online members
                </div>
              </div>
              <span
                className={`w-10 h-5 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                  displaySeparately
                    ? 'bg-white light:bg-black justify-end'
                    : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 justify-start'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full ${
                    displaySeparately ? 'bg-black light:bg-white' : 'bg-neutral-400'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={allowMention}
              onClick={() => {
                setAllowMention((v) => !v);
                setDirty(true);
              }}
              className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-start cursor-pointer hover:bg-[#1E1E1E]/60 light:hover:bg-neutral-100"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white light:text-black">
                  Allow Mention
                </div>
                <div className="text-[11px] text-[#A0A0A0] light:text-neutral-600 mt-0.5">
                  Allow members to @mention this role in group channels
                </div>
              </div>
              <span
                className={`w-10 h-5 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                  allowMention
                    ? 'bg-white light:bg-black justify-end'
                    : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 justify-start'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full ${
                    allowMention ? 'bg-black light:bg-white' : 'bg-neutral-400'
                  }`}
                />
              </span>
            </button>
          </div>
        )}

        {/* Save / Cancel Action Bar */}
        {!locked && dirty && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setName(formatRoleDisplayName(role));
                setEditingName(false);
                setDescription(role.description ?? '');
                setColor(normalizeHexColor(role.color || '#FFFFFF', '#FFFFFF'));
                setIconEmoji(role.icon_emoji ?? '');
                setDisplaySeparately(Boolean(role.display_separately));
                setAllowMention(role.allow_mention !== false);
                setPerms({ ...(role.permissions ?? {}) });
                setDirty(false);
              }}
              className="h-9 px-4 rounded-[12px] bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 text-xs font-semibold text-white light:text-black cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="h-9 px-5 rounded-[12px] bg-white light:bg-black text-black light:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        )}
      </div>

      {/* Role Members Card */}
      {!isBaseEveryone && (
        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 overflow-hidden">
          <div className="px-4 py-3 border-b border-[#303030] light:border-black/10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#A0A0A0] light:text-neutral-600" />
              <span className="text-xs font-semibold text-white light:text-black">
                Role Members ({roleMembers.length})
              </span>
            </div>
            {!locked && callerPermissions.manage_roles && (
              <button
                type="button"
                onClick={() => onOpenAssignMembers(role)}
                className="h-8 px-3 rounded-[10px] bg-white light:bg-black text-black light:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:opacity-90"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Member
              </button>
            )}
          </div>

          {roleMembers.length === 0 ? (
            <p className="px-4 py-5 text-xs text-[#A0A0A0] light:text-neutral-600 text-center">
              No members assigned to this role yet.
            </p>
          ) : (
            <div className="divide-y divide-[#303030] light:divide-black/10 max-h-56 overflow-y-auto">
              {roleMembers.map((m) => (
                <div
                  key={m.user_id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      src={m.profile?.avatar_url}
                      name={m.nickname || m.profile?.display_name || 'Member'}
                      size="sm"
                      status={m.profile?.status}
                      showStatus
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white light:text-black truncate">
                        {m.nickname || m.profile?.display_name || 'Member'}
                      </p>
                      {m.profile?.username && (
                        <p className="text-[10px] text-[#A0A0A0] light:text-neutral-600 truncate">
                          @{m.profile.username}
                        </p>
                      )}
                    </div>
                  </div>

                  {!locked && !role.is_system && callerPermissions.manage_roles && (
                    <button
                      type="button"
                      disabled={removingMemberId === m.user_id}
                      onClick={() => void handleRemoveMember(m.user_id)}
                      aria-label={`Remove ${m.profile?.display_name || 'member'} from role`}
                      className="w-8 h-8 rounded-full bg-black/50 light:bg-white border border-[#303030] light:border-black/15 text-[#A0A0A0] hover:text-red-400 hover:border-red-500/40 flex items-center justify-center cursor-pointer disabled:opacity-45 transition-colors shrink-0"
                    >
                      {removingMemberId === m.user_id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Permissions Matrix */}
      <PermissionsEditor
        permissions={perms}
        disabled={locked}
        compact
        everyonePermissions={!isBaseEveryone ? everyoneRole?.permissions : undefined}
        lockedKeys={lockedPermissionKeys}
        onChange={(next) => {
          setPerms(next);
          setDirty(true);
        }}
      />

      <CompactHexColorPicker
        open={colorPickerOpen}
        value={isValidHexColor(color) ? color : '#FFFFFF'}
        previewName={name.trim() || formatRoleDisplayName(role)}
        onClose={() => setColorPickerOpen(false)}
        onSave={(hex) => {
          setColor(hex);
          setDirty(true);
        }}
      />
    </div>
  );
};
