import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Pipette,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { CompactHexColorPicker } from '../CompactHexColorPicker';
import { PermissionsEditor } from '../PermissionsEditor';
import { RoleBadge } from '../RoleBadge';
import { processImageAsset, validateImageFileForProcessing } from '../../lib/imageProcessing';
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

const ROLE_COLOR_OPTIONS = [
  '#FFFFFF',
  '#E5E5E5',
  '#A1A1AA',
  '#3B82F6',
  '#10B981',
  '#D97706',
  '#A855F7',
  '#EC4899',
];

const BOOSTER_SAFE_KEYS = new Set<string>([
  'view_channels',
  'send_messages',
  'read_messages',
  'edit_messages',
  'attach_files',
  'embed_links',
  'add_reactions',
  'use_emojis',
  'connect_voice',
  'speak_voice',
  'change_nicknames',
  'invite_members',
]);

const ROLE_EMOJI_OPTIONS = ['⚡', '👑', '💎', '🔥', '🛡️', '🎯', '🌟', '🎮', '🦋', '🍀'];

export interface EditRoleFullScreenPageProps {
  open: boolean;
  groupId: string;
  currentUserId: string;
  role: GroupRoleDef;
  everyoneRole?: GroupRoleDef | null;
  members: ConversationMember[];
  callerPermissions: GroupPermissions;
  isOwner: boolean;
  customRoleIconsUnlocked?: boolean;
  onBack: () => void;
  onOpenAssignMembers?: (role: GroupRoleDef) => void;
  onSaved: (message: string) => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
}

export const EditRoleFullScreenPage: React.FC<EditRoleFullScreenPageProps> = ({
  open,
  groupId,
  currentUserId,
  role,
  everyoneRole,
  members,
  callerPermissions,
  isOwner,
  customRoleIconsUnlocked = false,
  onBack,
  onOpenAssignMembers,
  onSaved,
  onDeleted,
}) => {
  const [subPage, setSubPage] = useState<'main' | 'permissions'>('main');
  const [name, setName] = useState(formatRoleDisplayName(role));
  const [color, setColor] = useState(normalizeHexColor(role.color || '#FFFFFF', '#FFFFFF'));
  const [colorDropdownOpen, setColorDropdownOpen] = useState(false);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [iconEmoji, setIconEmoji] = useState(role.icon_emoji || '');
  const [iconUrl, setIconUrl] = useState<string | null>(role.icon_url ?? null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [displaySeparately, setDisplaySeparately] = useState(Boolean(role.display_separately));
  const [allowMention, setAllowMention] = useState(role.allow_mention !== false);
  const [perms, setPerms] = useState<Partial<GroupPermissions>>({ ...(role.permissions ?? {}) });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSubPage('main');
    setName(formatRoleDisplayName(role));
    setColor(normalizeHexColor(role.color || '#FFFFFF', '#FFFFFF'));
    setColorDropdownOpen(false);
    setIconEmoji(role.icon_emoji || '');
    setIconUrl(role.icon_url ?? null);
    setDisplaySeparately(Boolean(role.display_separately));
    setAllowMention(role.allow_mention !== false);
    setPerms({ ...(role.permissions ?? {}) });
    setError(null);
  }, [role.id, open]);

  const isBoosterRole = Boolean(role.is_booster_role);
  const isRoleOwner = role.slug === 'owner';
  const isBaseEveryone = isEveryoneRole(role);
  const canEditIconImage = isBoosterRole
    ? role.booster_owner_id === currentUserId
    : customRoleIconsUnlocked;

  const locked = isBoosterRole
    ? role.booster_owner_id !== currentUserId
    : isRoleOwner ||
      (role.slug === 'admin' && !isOwner) ||
      !callerPermissions.manage_roles;

  const lockedPermissionKeys = useMemo(() => {
    const map: Partial<Record<CanonicalPermissionKey, string>> = {};
    if (isBoosterRole) {
      for (const def of PERMISSION_CATALOG) {
        if (!BOOSTER_SAFE_KEYS.has(def.key)) {
          map[def.key] = 'Privileged';
        }
      }
      return map;
    }
    if (isOwner) return map;
    for (const def of PERMISSION_CATALOG) {
      if (def.key === 'administrator') {
        map[def.key] = 'Owner only';
      } else if (!callerPermissions.administrator && !callerPermissions[def.key]) {
        map[def.key] = 'Above your rank';
      }
    }
    return map;
  }, [isBoosterRole, isOwner, callerPermissions]);

  const roleMembersCount = useMemo(() => {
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
    }).length;
  }, [members, role.id, role.is_system, role.slug, isBaseEveryone]);

  const enabledPermsCount = PERMISSION_CATALOG.filter((p) => Boolean(perms[p.key])).length;

  if (!open) return null;

  const handleUploadCustomIcon = async (file: File) => {
    setError(null);
    const valid = validateImageFileForProcessing(file, 2 * 1024 * 1024);
    if (!valid.ok) {
      setError(valid.error);
      return;
    }
    setUploadingIcon(true);
    try {
      const processed = await processImageAsset(file, 'server_icon');
      if (isBoosterRole) {
        const up = await api.uploadBoosterRoleIcon(groupId, {
          dataUrl: processed.processedDataUrl,
        });
        setIconUrl(up.iconUrl);
        setIconEmoji('');
      } else {
        const url = await api.uploadPublicAsset('group-assets', currentUserId, file);
        setIconUrl(url);
        setIconEmoji('');
      }
    } catch (err) {
      setError(api.extractApiErrorMessage(err, 'Unable to upload role icon.'));
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleSaveOk = async () => {
    if (locked || saving) return;
    if (!role.is_system && name.trim().length < 2) {
      setError('Role name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const cleanColor = normalizeHexColor(color, '#FFFFFF');
      if (isBoosterRole) {
        await api.updateCustomBoosterRole(groupId, role.id, {
          name: name.trim(),
          color: cleanColor,
          icon_emoji: iconEmoji.trim() || null,
          icon_url: iconUrl || null,
          display_separately: displaySeparately,
          allow_mention: allowMention,
          permissions: perms,
        });
      } else {
        await api.updateGroupRoleDef(groupId, role.id, {
          ...(!role.is_system ? { name: name.trim() } : {}),
          color: cleanColor,
          icon_emoji: iconEmoji.trim() || null,
          ...(iconUrl !== undefined ? { icon_url: iconUrl || null } : {}),
          display_separately: displaySeparately,
          allow_mention: allowMention,
          permissions: perms,
        });
      }
      await onSaved(`Updated role "${name.trim() || formatRoleDisplayName(role)}".`);
      onBack();
    } catch (err) {
      setError(api.extractApiErrorMessage(err, 'Unable to save role changes.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (role.is_system || locked || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.deleteGroupRoleDef(groupId, role.id);
      await onDeleted();
      onBack();
    } catch (err) {
      setError(api.extractApiErrorMessage(err, 'Unable to delete role.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={subPage === 'permissions' ? 'Custom Permissions' : 'Edit Role'}
      className="fixed inset-0 z-[125] bg-[#000000] text-white flex flex-col overflow-hidden"
    >
      {/* Header */}
      <header className="px-4 py-3 border-b border-[#303030] bg-[#000000] flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            if (subPage === 'permissions') setSubPage('main');
            else onBack();
          }}
          aria-label={subPage === 'permissions' ? 'Back to Edit Role' : 'Back to Roles'}
          className="h-10 px-3 rounded-[14px] bg-[#151515] border border-[#303030] text-xs font-semibold text-white hover:border-white/40 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{subPage === 'permissions' ? 'Back' : 'Roles'}</span>
        </button>

        <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
          {subPage === 'permissions'
            ? 'Custom Permissions'
            : isBoosterRole
            ? 'Edit Booster Role'
            : 'Edit Role'}
        </h2>

        {subPage === 'permissions' ? (
          <button
            type="button"
            onClick={() => setSubPage('main')}
            className="h-10 px-4 rounded-[14px] bg-white text-black text-xs font-bold cursor-pointer"
          >
            Done
          </button>
        ) : (
          <button
            type="button"
            disabled={locked || saving}
            onClick={() => void handleSaveOk()}
            className="h-10 px-5 rounded-[14px] bg-white hover:bg-neutral-200 text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>OK</span>
          </button>
        )}
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-xl mx-auto space-y-4">
          {subPage === 'permissions' ? (
            <div className="space-y-4">
              <div className="rounded-[18px] bg-[#151515] border border-[#303030] p-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="text-sm font-bold truncate" style={{ color }}>
                    {name.trim() || formatRoleDisplayName(role)}
                  </span>
                  {isBoosterRole && (
                    <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-mono text-white">
                      3x Booster
                    </span>
                  )}
                </div>
                <span className="text-xs font-mono text-[#A0A0A0] tabular-nums">
                  {enabledPermsCount} enabled
                </span>
              </div>

              {isBoosterRole && (
                <p className="text-xs text-[#A0A0A0] bg-[#151515] border border-[#303030] rounded-[16px] px-3.5 py-2.5">
                  3× Server Booster roles support custom cosmetic and chat/voice identity settings. Privileged admin and moderation permissions remain locked for server security.
                </p>
              )}

              <PermissionsEditor
                permissions={perms}
                disabled={locked}
                compact
                everyonePermissions={!isBaseEveryone ? everyoneRole?.permissions : undefined}
                lockedKeys={lockedPermissionKeys}
                onChange={(next) => setPerms(next)}
              />
            </div>
          ) : (
            <>
              {/* Live Role Preview */}
              <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-[14px] bg-black border border-[#303030] flex items-center justify-center overflow-hidden shrink-0">
                    {isSafeMediaUrl(iconUrl) ? (
                      <img
                        src={iconUrl!}
                        alt={name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : iconEmoji ? (
                      <span className="text-xl leading-none">{iconEmoji}</span>
                    ) : (
                      <Shield className="w-5 h-5" style={{ color }} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <RoleBadge
                        role={{
                          ...role,
                          name: name.trim() || formatRoleDisplayName(role),
                          color: isValidHexColor(color) ? color : '#FFFFFF',
                          icon_emoji: iconEmoji || null,
                          icon_url: iconUrl || null,
                        }}
                      />
                      {isBoosterRole && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white text-black text-[10px] font-bold">
                          <Sparkles className="w-3 h-3" />
                          3x Booster
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#A0A0A0] mt-1">
                      {roleMembersCount} {roleMembersCount === 1 ? 'member' : 'members'} · Color {color}
                    </p>
                  </div>
                </div>
              </div>

              {/* ROLE NAME */}
              <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 space-y-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0]">
                  ROLE NAME
                </label>
                <input
                  type="text"
                  maxLength={32}
                  disabled={locked || role.is_system}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter role name"
                  className="w-full h-11 px-3.5 rounded-[14px] bg-black border border-[#303030] text-sm font-medium text-white placeholder:text-neutral-500 focus:outline-none focus:border-white disabled:opacity-55"
                />
              </div>

              {/* EMOJI ICON & CUSTOM ICON */}
              {!isBaseEveryone && !isRoleOwner && (
                <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0]">
                      ROLE ICON &amp; CUSTOM ICON
                    </span>
                    {(iconEmoji || iconUrl) && !locked && (
                      <button
                        type="button"
                        onClick={() => {
                          setIconEmoji('');
                          setIconUrl(null);
                        }}
                        className="text-[11px] text-[#A0A0A0] hover:text-white cursor-pointer"
                      >
                        Clear Icon
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {ROLE_EMOJI_OPTIONS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          setIconEmoji(em);
                          setIconUrl(null);
                        }}
                        className={`w-9 h-9 rounded-[10px] border text-base flex items-center justify-center cursor-pointer disabled:opacity-45 ${
                          iconEmoji === em && !iconUrl
                            ? 'bg-white text-black border-white'
                            : 'bg-black border-[#303030] hover:border-white/40'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#262626]">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">CUSTOM ICON</p>
                      <p className="text-[11px] text-[#A0A0A0]">
                        {canEditIconImage
                          ? 'Auto-cropped square image shown beside the role name.'
                          : 'Unlocked with 3× Server Booster Role or Boost Level 2.'}
                      </p>
                    </div>
                    <label
                      className={`h-9 px-3.5 rounded-[12px] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 ${
                        canEditIconImage && !locked
                          ? 'bg-white text-black hover:bg-neutral-200 cursor-pointer'
                          : 'bg-black border border-[#303030] text-[#777777] opacity-60 cursor-not-allowed pointer-events-none'
                      }`}
                    >
                      {uploadingIcon ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>Upload Image</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={!canEditIconImage || locked || uploadingIcon}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadCustomIcon(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* COLOUR */}
              <div className="rounded-[20px] bg-[#151515] border border-[#303030] overflow-hidden">
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => setColorDropdownOpen((v) => !v)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E1E1E]/60 cursor-pointer disabled:opacity-55"
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0]">
                    COLOUR
                  </span>
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-7 h-7 rounded-[10px] border border-white/25 shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="font-mono text-xs text-white">{color}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#A0A0A0] transition-transform ${
                        colorDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </button>

                {colorDropdownOpen && !locked && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#303030] space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {ROLE_COLOR_OPTIONS.map((swatch) => {
                        const active = color.toUpperCase() === swatch.toUpperCase();
                        return (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => setColor(swatch)}
                            style={{ backgroundColor: swatch }}
                            aria-label={`Select colour ${swatch}`}
                            className={`w-8 h-8 rounded-full border-2 flex items-center justify-center cursor-pointer ${
                              active ? 'border-white scale-110' : 'border-white/20'
                            }`}
                          >
                            {active && (
                              <Check
                                className={`w-3.5 h-3.5 ${
                                  swatch === '#FFFFFF' || swatch === '#E5E5E5' ? 'text-black' : 'text-white'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={7}
                        value={color}
                        onChange={(e) => {
                          const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
                          setColor(v.slice(0, 7).toUpperCase());
                        }}
                        className="flex-1 h-9 px-3 rounded-[10px] bg-black border border-[#303030] font-mono text-xs text-white focus:outline-none focus:border-white"
                      />
                      <button
                        type="button"
                        onClick={() => setColorPickerOpen(true)}
                        className="h-9 px-3 rounded-[10px] bg-black border border-[#303030] hover:border-white/40 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pipette className="w-3.5 h-3.5" />
                        <span>Picker</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* CUSTOM PERMISSIONS -> Separate Page */}
              <button
                type="button"
                onClick={() => setSubPage('permissions')}
                className="w-full rounded-[20px] bg-[#151515] border border-[#303030] hover:border-white/40 px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-white">
                    CUSTOM PERMISSIONS
                  </div>
                  <div className="text-[11px] text-[#A0A0A0] mt-0.5">
                    {enabledPermsCount} active · Tap to open individual permission toggles
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0" />
              </button>

              {/* DISPLAY SEPARATELY & ALLOW ANYONE TO MENTION THIS ROLE */}
              {!isBaseEveryone && (
                <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={displaySeparately}
                    disabled={locked}
                    onClick={() => setDisplaySeparately((v) => !v)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-55"
                  >
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-white">
                        DISPLAY SEPARATELY
                      </div>
                      <div className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Group members with this role together in the member list.
                      </div>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                        displaySeparately
                          ? 'bg-white justify-end'
                          : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full ${
                          displaySeparately ? 'bg-black' : 'bg-neutral-400'
                        }`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={allowMention}
                    disabled={locked}
                    onClick={() => setAllowMention((v) => !v)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-55"
                  >
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-white">
                        ALLOW ANYONE TO MENTION THIS ROLE
                      </div>
                      <div className="text-[11px] text-[#A0A0A0] mt-0.5">
                        Members can notify everyone with this role.
                      </div>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                        allowMention
                          ? 'bg-white justify-end'
                          : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full ${
                          allowMention ? 'bg-black' : 'bg-neutral-400'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              )}

              {/* Actions: Assign Members + Delete + Primary OK */}
              {!isBaseEveryone && !isBoosterRole && onOpenAssignMembers && !locked && (
                <button
                  type="button"
                  onClick={() => onOpenAssignMembers(role)}
                  className="w-full h-11 rounded-[16px] bg-[#151515] border border-[#303030] hover:border-white/40 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Assign Members ({roleMembersCount})</span>
                </button>
              )}

              {error && (
                <p className="rounded-[14px] bg-[#151515] border border-white/25 px-3.5 py-2.5 text-xs text-white">
                  {error}
                </p>
              )}

              <div className="flex items-center gap-2.5 pt-2">
                {!role.is_system && !locked && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete()}
                    className="h-12 px-4 rounded-[16px] bg-[#151515] border border-[#303030] hover:border-white/50 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={locked || saving}
                  onClick={() => void handleSaveOk()}
                  className="flex-1 h-12 rounded-[16px] bg-white hover:bg-neutral-200 text-black text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{saving ? 'Saving...' : 'OK'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <CompactHexColorPicker
        open={colorPickerOpen}
        value={isValidHexColor(color) ? color : '#FFFFFF'}
        previewName={name.trim() || formatRoleDisplayName(role)}
        onClose={() => setColorPickerOpen(false)}
        onSave={(hex) => setColor(hex)}
      />
    </div>
  );
};
