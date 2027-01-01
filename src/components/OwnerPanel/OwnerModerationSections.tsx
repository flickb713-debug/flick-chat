import React, { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  BarChart3,
  Cpu,
  ExternalLink,
  Image as ImageIcon,
  MessageSquare,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  VolumeX,
} from 'lucide-react';
import { dedupeById } from '../../lib/dedupe';
import { BUILT_IN_TAG_OPTIONS, DEFAULT_CUSTOM_TAG_BG } from '../../lib/displayTags';
import * as ownerApi from '../../services/ownerApi';
import type { BuiltInTagSlug, CustomTagPreset } from '../../types/flick';
import { ProfileTagBadge } from '../ProfileTagBadge';
import { StaffTeamBadge } from '../RoleBadge';
import { OwnerCustomTagEditor } from './OwnerCustomTagBuilder';
import type { ConfirmDialogRequest } from './OwnerRolesPermissionsSection';

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/35 p-3.5';
const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[18px] bg-[#000000] border-[1.5px] border-white/55 focus:border-white text-xs text-white placeholder:text-[#BDBDBD] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[40px] px-4 rounded-[18px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale';
const BTN_OUTLINE =
  'min-h-[40px] px-4 rounded-[18px] bg-[#0B0B0B] border-[1.5px] border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale';

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function fmtBytes(n?: number | null): string {
  if (!n || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// ── USER DETAIL MODERATION, ROLES, STAFF BADGE, BAN & MUTE DRAWER CONTROLS ──────

export const OwnerUserModerationControls: React.FC<{
  user: any;
  availableRoles: any[];
  customTags?: CustomTagPreset[];
  isOwner: boolean;
  canBan: boolean;
  canMute: boolean;
  canManageStaff: boolean;
  canManageTags?: boolean;
  modReason: string;
  onRefreshUser: () => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
  onConfirmDialog: (d: ConfirmDialogRequest) => void;
}> = ({
  user,
  availableRoles,
  customTags = [],
  isOwner,
  canBan,
  canMute,
  canManageStaff,
  canManageTags = false,
  modReason,
  onRefreshUser,
  onToast,
  onError,
  onConfirmDialog,
}) => {
  const initialRoleIds = Array.isArray(user?.assigned_roles)
    ? user.assigned_roles.map((r: any) => String(r.id)).filter(Boolean)
    : [];

  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>(initialRoleIds);
  const [staffLabel, setStaffLabel] = useState<string>(user?.staff_badge_label || 'STAFF TEAM');
  const [selectedTagType, setSelectedTagType] = useState<BuiltInTagSlug>(
    (user?.display_tag_type as BuiltInTagSlug) || 'none'
  );
  const [customTagOpen, setCustomTagOpen] = useState(false);
  const [effectivePermsOpen, setEffectivePermsOpen] = useState(false);
  const [effectivePerms, setEffectivePerms] = useState<string[] | null>(null);
  const [effectivePermsLoading, setEffectivePermsLoading] = useState(false);
  const [banType, setBanType] = useState<'permanent' | 'temporary'>('temporary');
  const [banMinutes, setBanMinutes] = useState<number>(60);
  const [muteType, setMuteType] = useState<'permanent' | 'temporary'>('temporary');
  const [muteMinutes, setMuteMinutes] = useState<number>(60);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ids = Array.isArray(user?.assigned_roles)
      ? user.assigned_roles.map((r: any) => String(r.id)).filter(Boolean)
      : [];
    setSelectedRoleIds(ids);
    setStaffLabel(user?.staff_badge_label || 'STAFF TEAM');
    setSelectedTagType((user?.display_tag_type as BuiltInTagSlug) || 'none');
    setCustomTagOpen(false);
    setEffectivePermsOpen(false);
    setEffectivePerms(null);
  }, [user?.id, user?.staff_badge_label, user?.assigned_roles, user?.display_tag_type]);

  const nonProtectedRoles = availableRoles.filter((r) => r.slug !== 'owner');
  const isBanned = user?.account_status === 'banned' || user?.account_status === 'suspended';
  const isMuted = Boolean(user?.muted_until && new Date(user.muted_until).getTime() > Date.now());

  return (
    <div className="space-y-3 pt-2 border-t border-white/15">
      {/* Staff Team Badge Control */}
      {(isOwner || canManageStaff) && (
        <div className={`${INNER_CARD} space-y-2.5`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
              <span className="text-xs font-bold uppercase text-white">Verified Staff Team Badge</span>
              <StaffTeamBadge isStaff={Boolean(user?.is_staff)} label={user?.staff_badge_label} compact />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const next = !user?.is_staff;
                  await ownerApi.toggleUserStaffBadge(user.id, {
                    isStaff: next,
                    badgeLabel: next ? staffLabel.trim() || 'STAFF TEAM' : undefined,
                  });
                  onToast(next ? 'Verified Staff Team badge granted.' : 'Staff Team badge revoked.');
                  await onRefreshUser();
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Unable to update staff badge.');
                } finally {
                  setBusy(false);
                }
              }}
              className={user?.is_staff ? BTN_OUTLINE : BTN_PRIMARY}
            >
              {user?.is_staff ? 'Revoke Staff Badge' : 'Grant Staff Badge'}
            </button>
          </div>
          <input
            value={staffLabel}
            onChange={(e) => setStaffLabel(e.target.value)}
            placeholder="Verified badge label (default: STAFF TEAM)"
            className={INPUT_CLS}
          />
        </div>
      )}

      {/* Multi-Role Assignment */}
      {isOwner && nonProtectedRoles.length > 0 && (
        <div className={`${INNER_CARD} space-y-2.5`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase text-white">Assigned Admin / Staff Roles</span>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await ownerApi.updateUserRoles(user.id, {
                    roleIds: selectedRoleIds,
                    preserveExplicitStaff: true,
                  });
                  onToast('User roles saved.');
                  await onRefreshUser();
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Unable to update roles.');
                } finally {
                  setBusy(false);
                }
              }}
              className={BTN_PRIMARY}
            >
              Save Roles
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {nonProtectedRoles.map((role) => {
              const checked = selectedRoleIds.includes(role.id);
              return (
                <label
                  key={role.id}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] border text-xs cursor-pointer ${
                    checked
                      ? 'bg-white text-black border-white font-bold'
                      : 'bg-[#000000] text-white border-white/30'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedRoleIds((prev) =>
                        e.target.checked
                          ? Array.from(new Set([...prev, role.id]))
                          : prev.filter((id) => id !== role.id)
                      )
                    }
                    className="sr-only"
                  />
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: role.color || '#22C55E' }}
                  />
                  <span>{role.name}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Primary Decorative Display Tag Assignment (Separate from RBAC Permissions) */}
      {(isOwner || canManageTags) && (
        <div className={`${INNER_CARD} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase text-white">Display Tag (Decorative)</span>
              <ProfileTagBadge profile={user} skipIfStaffShown={false} compact />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {user?.display_tag_type && user.display_tag_type !== 'none' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await ownerApi.assignUserDisplayTag(user.id, { type: 'none' });
                      setSelectedTagType('none');
                      setCustomTagOpen(false);
                      onToast('Display tag removed.');
                      await onRefreshUser();
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Unable to remove tag.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={BTN_OUTLINE}
                >
                  Remove Tag
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelectedTagType('custom');
                  setCustomTagOpen((v) => !v);
                }}
                className={BTN_OUTLINE}
              >
                {user?.display_tag_type === 'custom' ? 'Edit Custom Tag' : 'Custom Tag Builder'}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-[#BDBDBD]">
            Choose one built-in display tag, None, or Custom. Display tags never grant admin or owner permissions.
          </p>

          <div className="flex flex-wrap gap-1.5">
            {BUILT_IN_TAG_OPTIONS.map((opt) => {
              const active = selectedTagType === opt.slug;
              return (
                <button
                  key={opt.slug}
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (opt.slug === 'custom') {
                      setSelectedTagType('custom');
                      setCustomTagOpen(true);
                      return;
                    }
                    setBusy(true);
                    try {
                      await ownerApi.assignUserDisplayTag(user.id, { type: opt.slug });
                      setSelectedTagType(opt.slug);
                      setCustomTagOpen(false);
                      onToast(`Assigned "${opt.label}" display tag.`);
                      await onRefreshUser();
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Unable to assign display tag.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-[8px] border text-[11px] font-semibold cursor-pointer transition ${
                    active
                      ? 'bg-white text-black border-white'
                      : 'bg-[#000000] text-white border-white/25 hover:border-white/60'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {customTags.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <p className="text-[10px] font-bold uppercase text-[#BDBDBD]">Saved Custom Tag Presets</p>
              <div className="flex flex-wrap gap-1.5">
                {customTags.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await ownerApi.assignUserDisplayTag(user.id, {
                          type: 'custom',
                          label: preset.name,
                          bgColor: preset.bg_color,
                          iconKey: preset.icon_key,
                          showIcon: preset.show_icon,
                        });
                        setSelectedTagType('custom');
                        setCustomTagOpen(false);
                        onToast(`Applied "${preset.name}" tag.`);
                        await onRefreshUser();
                      } catch (err) {
                        onError(err instanceof Error ? err.message : 'Unable to apply custom tag.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="p-1 rounded-[8px] border border-white/25 hover:border-white bg-[#000000] cursor-pointer"
                  >
                    <ProfileTagBadge
                      compact
                      skipIfStaffShown={false}
                      tag={{
                        type: 'custom',
                        label: preset.name,
                        bgColor: preset.bg_color,
                        textColor: preset.text_color,
                        iconKey: preset.icon_key,
                        showIcon: preset.show_icon,
                      }}
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {customTagOpen && (
            <div className="pt-3 border-t border-white/15">
              <OwnerCustomTagEditor
                previewUsername={user?.display_name || user?.username || 'Player'}
                submitLabel="Apply Custom Tag"
                busy={busy}
                initialValue={{
                  name: user?.display_tag_type === 'custom' ? user?.display_tag_label || '' : '',
                  bgColor:
                    user?.display_tag_type === 'custom'
                      ? user?.display_tag_bg || DEFAULT_CUSTOM_TAG_BG
                      : DEFAULT_CUSTOM_TAG_BG,
                  iconKey: user?.display_tag_icon || 'star',
                  showIcon: user?.display_tag_show_icon !== false,
                }}
                onCancel={() => setCustomTagOpen(false)}
                onSave={async (draft) => {
                  setBusy(true);
                  try {
                    await ownerApi.assignUserDisplayTag(user.id, {
                      type: 'custom',
                      label: draft.name,
                      bgColor: draft.bgColor,
                      iconKey: draft.iconKey,
                      showIcon: draft.showIcon,
                    });
                    setSelectedTagType('custom');
                    setCustomTagOpen(false);
                    onToast(`Custom tag "${draft.name}" applied.`);
                    await onRefreshUser();
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Unable to apply custom tag.');
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* View Effective Permissions Breakdown */}
      {isOwner && (
        <div className={`${INNER_CARD} space-y-2`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase text-white">Effective RBAC Permissions</span>
            <button
              type="button"
              onClick={async () => {
                const next = !effectivePermsOpen;
                setEffectivePermsOpen(next);
                if (next && effectivePerms === null) {
                  setEffectivePermsLoading(true);
                  try {
                    const res = await ownerApi.fetchUserEffectivePermissions(user.id);
                    setEffectivePerms(res.effectivePermissions ?? []);
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Unable to load effective permissions.');
                    setEffectivePerms([]);
                  } finally {
                    setEffectivePermsLoading(false);
                  }
                }
              }}
              className={BTN_OUTLINE}
            >
              {effectivePermsOpen ? 'Hide Permissions' : 'View Effective Permissions'}
            </button>
          </div>
          {effectivePermsOpen && (
            <div className="pt-2 border-t border-white/10">
              {effectivePermsLoading ? (
                <p className="text-xs text-[#BDBDBD]">Loading effective permissions...</p>
              ) : !effectivePerms || effectivePerms.length === 0 ? (
                <p className="text-xs text-[#BDBDBD]">
                  No elevated RBAC permissions assigned (decorative display tags grant zero permissions).
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {effectivePerms.map((key) => (
                    <span
                      key={key}
                      className="px-2 py-0.5 rounded-[6px] bg-[#000000] border border-white/25 font-mono text-[10px] text-white"
                    >
                      {key}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Global Ban & Mute Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {canBan && (
          <div className={`${INNER_CARD} space-y-2.5`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-white flex items-center gap-1.5">
                <Ban className="w-3.5 h-3.5 text-red-400" /> Platform Ban
              </span>
              {isBanned && (
                <span className="px-2 py-0.5 rounded-[8px] bg-red-600 text-white text-[10px] font-bold uppercase">
                  {user?.ban_type || user?.account_status}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <select
                value={banType}
                onChange={(e) => setBanType(e.target.value as 'permanent' | 'temporary')}
                className={INPUT_CLS}
                aria-label="Ban duration type"
              >
                <option value="temporary">Temporary Ban</option>
                <option value="permanent">Permanent Ban</option>
              </select>
              {banType === 'temporary' && (
                <select
                  value={banMinutes}
                  onChange={(e) => setBanMinutes(Number(e.target.value))}
                  className={INPUT_CLS}
                  aria-label="Temporary ban duration"
                >
                  <option value={15}>15 Minutes</option>
                  <option value={60}>1 Hour</option>
                  <option value={1440}>24 Hours</option>
                  <option value={10080}>7 Days</option>
                  <option value={43200}>30 Days</option>
                </select>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onConfirmDialog({
                    title: 'Confirm Platform Ban',
                    message: `Issue a ${banType} ban on @${user.username || user.display_name}? They will be locked out immediately.`,
                    confirmLabel: 'Issue Ban',
                    onConfirm: async () => {
                      await ownerApi.banUser(user.id, {
                        banType,
                        durationMinutes: banType === 'temporary' ? banMinutes : undefined,
                        reason: modReason || `Platform ${banType} ban`,
                      });
                      onToast('Platform ban enforced.');
                      await onRefreshUser();
                    },
                  })
                }
                className={BTN_PRIMARY}
              >
                Ban User
              </button>
              {isBanned && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await ownerApi.unbanUser(user.id, { reason: modReason || 'Ban lifted' });
                      onToast('User unbanned.');
                      await onRefreshUser();
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Unable to unban.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={BTN_OUTLINE}
                >
                  Unban
                </button>
              )}
            </div>
          </div>
        )}

        {canMute && (
          <div className={`${INNER_CARD} space-y-2.5`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-white flex items-center gap-1.5">
                <VolumeX className="w-3.5 h-3.5" /> Messaging Mute
              </span>
              {isMuted && (
                <span className="px-2 py-0.5 rounded-[8px] bg-white text-black text-[10px] font-bold uppercase">
                  Muted
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <select
                value={muteType}
                onChange={(e) => setMuteType(e.target.value as 'permanent' | 'temporary')}
                className={INPUT_CLS}
                aria-label="Mute duration type"
              >
                <option value="temporary">Temporary Mute</option>
                <option value="permanent">Permanent Mute</option>
              </select>
              {muteType === 'temporary' && (
                <select
                  value={muteMinutes}
                  onChange={(e) => setMuteMinutes(Number(e.target.value))}
                  className={INPUT_CLS}
                  aria-label="Temporary mute duration"
                >
                  <option value={15}>15 Minutes</option>
                  <option value={60}>1 Hour</option>
                  <option value={1440}>24 Hours</option>
                  <option value={10080}>7 Days</option>
                </select>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await ownerApi.muteUser(user.id, {
                      muteType,
                      durationMinutes: muteType === 'temporary' ? muteMinutes : undefined,
                      reason: modReason || `Platform ${muteType} mute`,
                    });
                    onToast('User muted.');
                    await onRefreshUser();
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Unable to mute.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className={BTN_PRIMARY}
              >
                Mute User
              </button>
              {isMuted && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await ownerApi.unmuteUser(user.id, { reason: modReason || 'Mute lifted' });
                      onToast('User unmuted.');
                      await onRefreshUser();
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Unable to unmute.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={BTN_OUTLINE}
                >
                  Unmute
                </button>
              )}
            </div>
          </div>
        )}

        {isOwner && canBan && (
          <div className={`${INNER_CARD} space-y-2.5 border-amber-400/40 bg-amber-950/10`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase text-amber-200 flex items-center gap-1.5">
                <Ban className="w-3.5 h-3.5" /> Account-Only Shard Ban
              </span>
              <span className="px-2 py-0.5 rounded-[8px] bg-amber-400 text-black text-[9px] font-black uppercase">
                Single Account Scope
              </span>
            </div>
            <p className="text-[11px] text-amber-100/80">
              Restricts Shards checkout ONLY for <strong>{user?.display_name || user?.username || 'this account'}</strong>{' '}
              (<code className="font-mono">{String(user?.id || '').slice(0, 12)}...</code>). Never affects other accounts.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onConfirmDialog({
                    title: 'Apply Account-Only Shard Ban',
                    message: `Restrict Shards access ONLY for ${user?.display_name || user?.username || 'User'} (@${user?.username || 'user'}, ID: ${user?.id})? Other accounts will NOT be affected.`,
                    confirmLabel: 'Shard Ban This Account',
                    onConfirm: async () => {
                      setBusy(true);
                      try {
                        await ownerApi.shardBanUser(user.id, {
                          reason: modReason || 'Account-level Shard restriction',
                        });
                        onToast(`Shard ban applied only to @${user?.username || user?.id.slice(0, 8)}.`);
                        await onRefreshUser();
                      } catch (err) {
                        onError(err instanceof Error ? err.message : 'Unable to apply shard ban.');
                      } finally {
                        setBusy(false);
                      }
                    },
                  })
                }
                className={BTN_PRIMARY}
              >
                Shard Ban Account
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await ownerApi.shardUnbanUser(user.id, {
                      reason: modReason || 'Shard ban revoked by owner',
                    });
                    onToast(`Shard ban lifted for @${user?.username || user?.id.slice(0, 8)}.`);
                    await onRefreshUser();
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Unable to revoke shard ban.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className={BTN_OUTLINE}
              >
                Lift Shard Ban
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ── STAFF MANAGEMENT SECTION ──────────────────────────────────────────────────

export const OwnerStaffSection: React.FC<{
  staff: any[];
  canManageStaff: boolean;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}> = ({ staff, canManageStaff, onReload, onToast, onError }) => (
  <div className={`${CARD} space-y-4`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="font-display text-lg font-bold uppercase">
          Staff Team Management ({staff.length})
        </h2>
        <p className="text-xs text-[#DADADA]">
          Verified FLICK CHAT staff &amp; administrators displaying the green Staff Team badge.
        </p>
      </div>
    </div>
    {staff.length === 0 ? (
      <p className="text-xs text-[#DADADA]">No verified staff accounts assigned yet. Assign Staff Team from Users or Roles.</p>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {dedupeById(staff).map((member) => (
          <div key={member.id} className={`${INNER_CARD} space-y-2.5`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display text-sm font-bold text-white truncate">
                    {member.display_name || member.username}
                  </span>
                  <StaffTeamBadge
                    isStaff={Boolean(member.is_staff)}
                    label={member.staff_badge_label}
                    compact
                  />
                </div>
                <p className="text-xs text-[#DADADA]">@{member.username || 'unknown'} · Status: {member.status || 'offline'}</p>
                <p className="text-[10px] text-[#BDBDBD] font-mono">Last seen: {fmtDate(member.last_seen_at)}</p>
              </div>
              {canManageStaff && member.is_staff && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await ownerApi.toggleUserStaffBadge(member.id, { isStaff: false });
                      onToast('Revoked Staff Team badge.');
                      await onReload();
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Unable to revoke badge.');
                    }
                  }}
                  className={BTN_OUTLINE}
                >
                  Revoke Badge
                </button>
              )}
            </div>
            {Array.isArray(member.roles) && member.roles.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {member.roles.map((r: any) => (
                  <span
                    key={r.id}
                    className="px-2 py-0.5 rounded-[8px] bg-[#000000] border border-white/25 text-[10px] text-white"
                  >
                    {r.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
);

// ── CHAT MANAGEMENT SECTION ───────────────────────────────────────────────────

export const OwnerChatsSection: React.FC<{
  chats: any[];
  onFilter: (q: string, type: 'all' | 'dm' | 'group') => Promise<void>;
  onInspectMessages: (conversationId: string) => void;
}> = ({ chats, onFilter, onInspectMessages }) => {
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'dm' | 'group'>('all');

  return (
    <div className={`${CARD} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold uppercase">
          Chat Management ({chats.length})
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onFilter(q, typeFilter);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search chat name..."
            className={`${INPUT_CLS} w-48`}
          />
          <select
            value={typeFilter}
            onChange={(e) => {
              const next = e.target.value as 'all' | 'dm' | 'group';
              setTypeFilter(next);
              void onFilter(q, next);
            }}
            className={`${INPUT_CLS} w-32`}
            aria-label="Filter chat type"
          >
            <option value="all">All Types</option>
            <option value="dm">Direct (DM)</option>
            <option value="group">Groups</option>
          </select>
          <button type="submit" className={BTN_PRIMARY}>Filter</button>
        </form>
      </div>

      {chats.length === 0 ? (
        <p className="text-xs text-[#DADADA]">No conversations match your filter.</p>
      ) : (
        <div className="space-y-2">
          {dedupeById(chats).map((c) => (
            <div key={c.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3`}>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">
                  {c.name || (c.type === 'dm' ? 'Direct Conversation' : 'Group Chat')}
                </p>
                <p className="text-xs text-[#DADADA]">
                  {String(c.type || 'dm').toUpperCase()} · {c.is_public ? 'Public' : 'Private'} · Updated {fmtDate(c.updated_at)}
                </p>
                <p className="font-mono text-[10px] text-[#BDBDBD] truncate">ID: {c.id}</p>
              </div>
              <button
                type="button"
                onClick={() => onInspectMessages(c.id)}
                className={`${BTN_OUTLINE} flex items-center gap-1.5`}
              >
                <MessageSquare className="w-3.5 h-3.5" /> Inspect Messages
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ── MESSAGE MODERATION SECTION ────────────────────────────────────────────────

export const OwnerMessagesSection: React.FC<{
  messages: any[];
  initialConversationId?: string;
  onSearch: (q: string, conversationId: string) => Promise<void>;
  onDeleteMessage: (messageId: string, reason: string) => Promise<void>;
  onConfirmDialog: (d: ConfirmDialogRequest) => void;
}> = ({ messages, initialConversationId = '', onSearch, onDeleteMessage, onConfirmDialog }) => {
  const [q, setQ] = useState('');
  const [convId, setConvId] = useState(initialConversationId);
  const [reason, setReason] = useState('Violates community safety guidelines');

  useEffect(() => {
    setConvId(initialConversationId);
  }, [initialConversationId]);

  return (
    <div className={`${CARD} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold uppercase">
            Message Moderation ({messages.length})
          </h2>
          <p className="text-xs text-[#DADADA]">
            Review reported or recent messages and tombstone violations cleanly.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSearch(q, convId);
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search content..."
            className={`${INPUT_CLS} w-44`}
          />
          <input
            value={convId}
            onChange={(e) => setConvId(e.target.value)}
            placeholder="Conversation UUID..."
            className={`${INPUT_CLS} w-52`}
          />
          <button type="submit" className={BTN_PRIMARY}>Search</button>
        </form>
      </div>

      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Default moderation deletion reason..."
        className={INPUT_CLS}
      />

      {messages.length === 0 ? (
        <p className="text-xs text-[#DADADA]">No messages found matching filters.</p>
      ) : (
        <div className="space-y-2.5">
          {dedupeById(messages).map((m) => (
            <div key={m.id} className={`${INNER_CARD} flex flex-wrap items-start justify-between gap-3`}>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-white">
                    {m.sender?.display_name || m.sender?.username || String(m.sender_id || '').slice(0, 8)}
                  </span>
                  <StaffTeamBadge isStaff={Boolean(m.sender?.is_staff)} compact />
                  <span className="text-[10px] text-[#BDBDBD] font-mono">{fmtDate(m.created_at)}</span>
                  {m.is_deleted && (
                    <span className="px-2 py-0.5 rounded-[8px] bg-white text-black text-[10px] font-bold uppercase">
                      Deleted
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#E5E5E5] break-words">
                  {m.content || `[${m.message_type || 'attachment'}]`}
                </p>
                {m.attachment_name && (
                  <p className="text-[11px] text-[#BDBDBD] font-mono">Attachment: {m.attachment_name}</p>
                )}
              </div>
              {!m.is_deleted && (
                <button
                  type="button"
                  onClick={() =>
                    onConfirmDialog({
                      title: 'Delete Message',
                      message: 'Remove this message across all connected devices and record in audit log?',
                      confirmLabel: 'Remove',
                      onConfirm: () => onDeleteMessage(m.id, reason),
                    })
                  }
                  className={BTN_OUTLINE}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ── BAN & MUTE MANAGEMENT SECTIONS ────────────────────────────────────────────

export const OwnerBansSection: React.FC<{
  bans: any[];
  shardRestrictions?: any[];
  activeOnly: boolean;
  onToggleActiveOnly: (val: boolean) => void;
  onUnban: (userId: string) => Promise<void>;
  onShardUnban?: (userId: string) => Promise<void>;
}> = ({ bans, shardRestrictions = [], activeOnly, onToggleActiveOnly, onUnban, onShardUnban }) => (
  <div className="space-y-5">
    <div className={`${CARD} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold uppercase">
            Global Platform Bans ({bans.length})
          </h2>
          <p className="text-xs text-[#DADADA]">
            Full account suspension enforced server-side (permanent and temporary). Separate from Account-Only Shard Bans below.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onToggleActiveOnly(true)}
            className={activeOnly ? BTN_PRIMARY : BTN_OUTLINE}
          >
            Active Only
          </button>
          <button
            type="button"
            onClick={() => onToggleActiveOnly(false)}
            className={!activeOnly ? BTN_PRIMARY : BTN_OUTLINE}
          >
            All History
          </button>
        </div>
      </div>

      {bans.length === 0 ? (
        <p className="text-xs text-[#DADADA]">No platform ban records found.</p>
      ) : (
        <div className="space-y-2.5">
          {dedupeById(bans).map((b) => (
            <div key={b.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3`}>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-white">
                    {b.target?.display_name || b.target?.username || b.user_id}
                  </span>
                  <span className="px-2 py-0.5 rounded-[8px] bg-white text-black text-[10px] font-bold uppercase">
                    GLOBAL · {b.ban_type || 'permanent'}
                  </span>
                  <span className="text-[10px] font-mono text-[#BDBDBD]">
                    {b.is_active ? 'ACTIVE' : 'REVOKED'}
                  </span>
                </div>
                <p className="text-xs text-[#DADADA]">Reason: {b.reason || '—'}</p>
                <p className="text-[10px] font-mono text-[#BDBDBD]">
                  Account ID: {b.user_id} · Issued: {fmtDate(b.created_at)}
                  {b.expires_at ? ` · Expires: ${fmtDate(b.expires_at)}` : ' · Permanent'}
                </p>
              </div>
              {b.is_active && (
                <button
                  type="button"
                  onClick={() => void onUnban(b.user_id)}
                  className={BTN_OUTLINE}
                >
                  Unban
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>

    <div className={`${CARD} space-y-4 border-amber-400/50`}>
      <div>
        <h2 className="font-display text-lg font-bold uppercase text-amber-200">
          Account-Scoped Shard Bans ({shardRestrictions.length})
        </h2>
        <p className="text-xs text-[#DADADA]">
          Restricts Shards access strictly for the listed account UUID only. Never impacts other accounts.
        </p>
      </div>
      {shardRestrictions.length === 0 ? (
        <p className="text-xs text-[#DADADA]">No account-scoped Shard bans found.</p>
      ) : (
        <div className="space-y-2.5">
          {dedupeById(shardRestrictions).map((r) => (
            <div key={r.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3 border-amber-400/35`}>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-white">
                    {r.target?.display_name || r.target?.username || r.user_id}
                  </span>
                  {r.target?.username && (
                    <span className="text-xs text-[#BDBDBD]">@{r.target.username}</span>
                  )}
                  <span className="px-2 py-0.5 rounded-[8px] bg-amber-400 text-black text-[10px] font-black uppercase">
                    ACCOUNT ONLY
                  </span>
                  <span className="text-[10px] font-mono text-[#BDBDBD]">
                    {r.is_active ? 'ACTIVE' : 'REVOKED'}
                  </span>
                </div>
                <p className="text-xs text-[#DADADA]">Reason: {r.reason || '—'}</p>
                <p className="text-[10px] font-mono text-[#BDBDBD]">
                  Account ID: {r.user_id} · Issued: {fmtDate(r.created_at)}
                  {r.expires_at ? ` · Expires: ${fmtDate(r.expires_at)}` : ' · No expiry'}
                </p>
              </div>
              {r.is_active && onShardUnban && (
                <button
                  type="button"
                  onClick={() => void onShardUnban(r.user_id)}
                  className={BTN_OUTLINE}
                >
                  Revoke Shard Ban
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
);

export const OwnerMutesSection: React.FC<{
  mutes: any[];
  activeOnly: boolean;
  onToggleActiveOnly: (val: boolean) => void;
  onUnmute: (userId: string) => Promise<void>;
}> = ({ mutes, activeOnly, onToggleActiveOnly, onUnmute }) => (
  <div className={`${CARD} space-y-4`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-display text-lg font-bold uppercase">
          Mute Management ({mutes.length})
        </h2>
        <p className="text-xs text-[#DADADA]">
          Messaging mutes blocking outgoing chat delivery while active.
        </p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onToggleActiveOnly(true)}
          className={activeOnly ? BTN_PRIMARY : BTN_OUTLINE}
        >
          Active Only
        </button>
        <button
          type="button"
          onClick={() => onToggleActiveOnly(false)}
          className={!activeOnly ? BTN_PRIMARY : BTN_OUTLINE}
        >
          All History
        </button>
      </div>
    </div>

    {mutes.length === 0 ? (
      <p className="text-xs text-[#DADADA]">No platform mute records found.</p>
    ) : (
      <div className="space-y-2.5">
        {dedupeById(mutes).map((m) => (
          <div key={m.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3`}>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-white">
                  {m.target?.display_name || m.target?.username || m.user_id}
                </span>
                <span className="px-2 py-0.5 rounded-[8px] bg-white text-black text-[10px] font-bold uppercase">
                  {m.mute_type || 'temporary'}
                </span>
                <span className="text-[10px] font-mono text-[#BDBDBD]">
                  {m.is_active ? 'ACTIVE' : 'EXPIRED/LIFTED'}
                </span>
              </div>
              <p className="text-xs text-[#DADADA]">Reason: {m.reason || '—'}</p>
              <p className="text-[10px] font-mono text-[#BDBDBD]">
                Issued: {fmtDate(m.created_at)}
                {m.expires_at ? ` · Expires: ${fmtDate(m.expires_at)}` : ' · Permanent'}
              </p>
            </div>
            {m.is_active && (
              <button
                type="button"
                onClick={() => void onUnmute(m.user_id)}
                className={BTN_OUTLINE}
              >
                Unmute
              </button>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
);

// ── FRIEND MANAGEMENT SECTION ─────────────────────────────────────────────────

export const OwnerFriendsSection: React.FC<{
  friendships: any[];
  statusFilter: 'all' | 'accepted' | 'pending' | 'blocked';
  onStatusFilterChange: (val: 'all' | 'accepted' | 'pending' | 'blocked') => void;
  onDeleteFriendship: (id: string) => Promise<void>;
  onConfirmDialog: (d: ConfirmDialogRequest) => void;
}> = ({ friendships, statusFilter, onStatusFilterChange, onDeleteFriendship, onConfirmDialog }) => (
  <div className={`${CARD} space-y-4`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-lg font-bold uppercase">
        Friend Management ({friendships.length})
      </h2>
      <div className="flex flex-wrap gap-2">
        {(['all', 'accepted', 'pending', 'blocked'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => onStatusFilterChange(st)}
            className={statusFilter === st ? BTN_PRIMARY : BTN_OUTLINE}
          >
            {st}
          </button>
        ))}
      </div>
    </div>

    {friendships.length === 0 ? (
      <p className="text-xs text-[#DADADA]">No friendship records match this filter.</p>
    ) : (
      <div className="space-y-2.5">
        {dedupeById(friendships).map((f) => (
          <div key={f.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3`}>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white flex items-center gap-2 flex-wrap">
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>@{f.requester?.username || String(f.requester_id).slice(0, 8)}</span>
                <span className="text-[#BDBDBD]">→</span>
                <span>@{f.addressee?.username || String(f.addressee_id).slice(0, 8)}</span>
              </p>
              <p className="text-[11px] text-[#DADADA]">
                Status: {String(f.status).toUpperCase()} · {fmtDate(f.created_at)}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onConfirmDialog({
                  title: 'Remove Friendship Record',
                  message: 'Delete this friendship or request record?',
                  confirmLabel: 'Remove',
                  onConfirm: () => onDeleteFriendship(f.id),
                })
              }
              className={BTN_OUTLINE}
            >
              <UserX className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    )}
  </div>
);

// ── MEDIA MANAGEMENT SECTION ──────────────────────────────────────────────────

export const OwnerMediaSection: React.FC<{
  customMedia: any[];
  chatAttachments: any[];
  onDeleteMedia: (source: 'custom' | 'message', id: string) => Promise<void>;
  onConfirmDialog: (d: ConfirmDialogRequest) => void;
}> = ({ customMedia, chatAttachments, onDeleteMedia, onConfirmDialog }) => (
  <div className="space-y-4">
    <div className={`${CARD} space-y-3`}>
      <h2 className="font-display text-lg font-bold uppercase flex items-center gap-2">
        <ImageIcon className="w-5 h-5" /> Media Management
      </h2>
      <p className="text-xs text-[#DADADA]">
        Custom media uploads ({customMedia.length}) and recent chat media attachments ({chatAttachments.length}).
      </p>

      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase text-[#DADADA]">Chat Attachments</p>
        {chatAttachments.length === 0 ? (
          <p className="text-xs text-[#BDBDBD]">No recent chat attachments.</p>
        ) : (
          chatAttachments.map((item) => (
            <div key={item.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3`}>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  {item.attachment_name || item.message_type || 'Attachment'}
                </p>
                <p className="text-[11px] text-[#DADADA]">
                  Size: {fmtBytes(item.attachment_size)} · {fmtDate(item.created_at)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {item.attachment_url && (
                  <a
                    href={item.attachment_url}
                    target="_blank"
                    rel="noreferrer"
                    className={BTN_OUTLINE}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onConfirmDialog({
                      title: 'Delete Chat Attachment',
                      message: 'Remove this chat attachment and clear its URL?',
                      confirmLabel: 'Delete',
                      onConfirm: () => onDeleteMedia('message', item.id),
                    })
                  }
                  className={BTN_OUTLINE}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="space-y-2 pt-3 border-t border-white/15">
        <p className="text-[11px] font-bold uppercase text-[#DADADA]">Custom Media Items</p>
        {customMedia.length === 0 ? (
          <p className="text-xs text-[#BDBDBD]">No custom stickers/GIF media items uploaded yet.</p>
        ) : (
          customMedia.map((item) => (
            <div key={item.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-3`}>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">{item.title || item.kind}</p>
                <p className="text-[11px] text-[#DADADA]">
                  {item.mime_type || 'media'} · {fmtBytes(item.file_size)} · {fmtDate(item.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onConfirmDialog({
                    title: 'Delete Custom Media',
                    message: `Delete "${item.title || item.kind}" from storage and catalog?`,
                    confirmLabel: 'Delete',
                    onConfirm: () => onDeleteMedia('custom', item.id),
                  })
                }
                className={BTN_OUTLINE}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  </div>
);

// ── ACTIVITY LOGS, PERFORMANCE MONITORING & ANALYTICS ─────────────────────────

export const OwnerActivityLogsSection: React.FC<{ entries: any[] }> = ({ entries }) => {
  const [q, setQ] = useState('');
  const filtered = q.trim()
    ? entries.filter((e) =>
        `${e.action} ${e.target} ${e.summary}`.toLowerCase().includes(q.trim().toLowerCase())
      )
    : entries;

  return (
    <div className={`${CARD} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold uppercase flex items-center gap-2">
          <Activity className="w-5 h-5" /> Activity Logs ({filtered.length})
        </h2>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter action or target..."
          className={`${INPUT_CLS} max-w-xs`}
        />
      </div>
      {filtered.length === 0 ? (
        <p className="text-xs text-[#DADADA]">No recent activity entries found.</p>
      ) : (
        <div className="space-y-2">
          {filtered.map((entry) => (
            <div key={entry.id} className={`${INNER_CARD} text-xs space-y-1`}>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-bold text-white">
                  [{String(entry.source).toUpperCase()}] {entry.action}
                </span>
                <span className="font-mono text-[10px] text-[#BDBDBD]">{fmtDate(entry.created_at)}</span>
              </div>
              <p className="text-[#DADADA] font-mono text-[11px] truncate">
                {entry.target} · {entry.summary}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const OwnerPerformanceSection: React.FC<{ data: any }> = ({ data }) => {
  const runtime = data?.runtime;
  const routes: Array<any> = Array.isArray(runtime?.routes) ? runtime.routes : [];
  return (
    <div className="space-y-4">
      <div className={`${CARD} space-y-4`}>
        <h2 className="font-display text-lg font-bold uppercase flex items-center gap-2">
          <Cpu className="w-5 h-5" /> Performance Monitoring
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          <div className={INNER_CARD}>
            <p className="text-[10px] uppercase text-[#BDBDBD]">DB Latency</p>
            <p className="font-mono text-lg font-bold text-white">{data?.dbLatencyMs ?? '—'} ms</p>
          </div>
          <div className={INNER_CARD}>
            <p className="text-[10px] uppercase text-[#BDBDBD]">RSS Memory</p>
            <p className="font-mono text-lg font-bold text-white">{data?.memoryMb?.rss ?? 0} MB</p>
          </div>
          <div className={INNER_CARD}>
            <p className="text-[10px] uppercase text-[#BDBDBD]">Heap Used</p>
            <p className="font-mono text-lg font-bold text-white">{data?.memoryMb?.heapUsed ?? 0} MB</p>
          </div>
          <div className={INNER_CARD}>
            <p className="text-[10px] uppercase text-[#BDBDBD]">Requests Tracked</p>
            <p className="font-mono text-lg font-bold text-white">{runtime?.totalRequests ?? 0}</p>
          </div>
          <div className={INNER_CARD}>
            <p className="text-[10px] uppercase text-[#BDBDBD]">5xx Errors</p>
            <p className="font-mono text-lg font-bold text-white">{runtime?.totalErrors5xx ?? 0}</p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase text-[#DADADA]">Slowest / Hot API Endpoints</p>
          {routes.length === 0 ? (
            <p className="text-xs text-[#BDBDBD]">No API traffic recorded since last server start.</p>
          ) : (
            routes.slice(0, 15).map((r) => (
              <div key={r.route} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-2 text-xs font-mono`}>
                <span className="text-white truncate">{r.route}</span>
                <span className="text-[#DADADA]">
                  {r.count} req · avg {r.avgMs}ms · p95 {r.p95Ms}ms · err {r.errors5xx}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const OwnerAnalyticsSection: React.FC<{ summary: any; generatedAt?: string | null }> = ({
  summary,
  generatedAt,
}) => (
  <div className={`${CARD} space-y-4`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg font-bold uppercase flex items-center gap-2">
        <BarChart3 className="w-5 h-5" /> Analytics Dashboard
      </h2>
      {generatedAt && (
        <span className="text-[11px] font-mono text-[#BDBDBD]">Updated: {fmtDate(generatedAt)}</span>
      )}
    </div>
    {!summary ? (
      <p className="text-xs text-[#DADADA]">Analytics unavailable without database connection.</p>
    ) : (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {[
          { label: 'Total Users', value: summary.usersTotal },
          { label: 'New Users (24h)', value: summary.newUsers24h },
          { label: 'New Users (7d)', value: summary.newUsers7d },
          { label: 'Total Messages', value: summary.messagesTotal },
          { label: 'Messages (24h)', value: summary.messages24h },
          { label: 'Total Groups', value: summary.groupsTotal },
          { label: 'Active Bans', value: summary.activeBans },
          { label: 'Active Mutes', value: summary.activeMutes },
          { label: 'Open Reports', value: summary.openReports },
        ].map((kpi) => (
          <div key={kpi.label} className={INNER_CARD}>
            <p className="text-[10px] font-bold uppercase text-[#BDBDBD]">{kpi.label}</p>
            <p className="font-display text-2xl font-bold text-white mt-1">
              {Number(kpi.value ?? 0).toLocaleString()}
            </p>
          </div>
        ))}
      </div>
    )}
  </div>
);
