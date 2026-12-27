import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  Clock,
  Crown,
  Loader2,
  Search,
  Shield,
  UserMinus,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { RoleBadge, VerifiedMemberBadge, renderRoleIcon } from './RoleBadge';
import {
  computeEffectiveAuthorityScore,
  formatRoleDisplayName,
  isEveryoneRole,
} from '../lib/rolePermissions';
import { useI18n } from '../lib/i18n';
import * as api from '../services/flickApi';
import type {
  ChannelMemberItem,
  GroupRole,
  GroupRoleDef,
  MemberDetailPermissions,
} from '../types/flick';

const TIMEOUT_OPTIONS = [
  { minutes: 5, labelKey: 'mod.timeout5m', fallback: '5 min' },
  { minutes: 10, labelKey: 'mod.timeout10m', fallback: '10 min' },
  { minutes: 60, labelKey: 'mod.timeout1h', fallback: '1 hour' },
  { minutes: 1440, labelKey: 'mod.timeout1d', fallback: '1 day' },
  { minutes: 10080, labelKey: 'mod.timeout1w', fallback: '1 week' },
];

export interface EditMemberModalProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  member: ChannelMemberItem;
  availableRoles: GroupRoleDef[];
  permissions: MemberDetailPermissions;
  reducedMotion: boolean;
  onSaved: () => Promise<void> | void;
  onMemberRemoved: () => Promise<void> | void;
}

type ConfirmAction = null | 'kick' | 'ban' | 'transfer' | 'timeout';

export const EditMemberModal: React.FC<EditMemberModalProps> = ({
  open,
  onClose,
  groupId,
  member,
  availableRoles,
  permissions,
  reducedMotion,
  onSaved,
  onMemberRemoved,
}) => {
  const { t } = useI18n();
  const profile = member.profile;
  const displayName = profile?.display_name || 'Member';
  const username = profile?.username ? `@${profile.username}` : '';

  const [nickname, setNickname] = useState(member.nickname ?? '');
  const [selectedPrimaryRole, setSelectedPrimaryRole] = useState<GroupRole>(member.role);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>(() => {
    const ids = new Set<string>();
    if (member.custom_role_id) ids.add(member.custom_role_id);
    if (Array.isArray(member.additional_role_ids)) {
      for (const id of member.additional_role_ids) ids.add(id);
    }
    return Array.from(ids);
  });
  const [roleSearch, setRoleSearch] = useState('');
  const [timeoutMinutes, setTimeoutMinutes] = useState<number>(10);
  const [actionReason, setActionReason] = useState('');
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isMuted = Boolean(
    member.muted_until && new Date(member.muted_until).getTime() > Date.now()
  );

  // Filter roles cleanly & exclude @everyone and owner (owner changed via Transfer Ownership)
  const sortedRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    return [...availableRoles]
      .filter((r) => {
        if (isEveryoneRole(r)) return false;
        if (String(r.slug).toLowerCase() === 'owner') return false;
        if (!q) return true;
        return `${r.name} ${r.slug}`.toLowerCase().includes(q);
      })
      .sort((a, b) => Number(a.position ?? 99) - Number(b.position ?? 99));
  }, [availableRoles, roleSearch]);

  const SYSTEM_ROLE_OPTIONS: Array<{ slug: GroupRole; label: string; rank: number }> = [
    { slug: 'admin', label: 'Admin', rank: 6000 },
    { slug: 'moderator', label: 'Moderator', rank: 4000 },
    { slug: 'staff', label: 'Staff', rank: 2500 },
    { slug: 'member', label: 'Member', rank: 100 },
  ];

  const isRoleDisabled = (role: GroupRoleDef): boolean => {
    if (!permissions.canManageRoles) return true;
    const slug = String(role.slug ?? '').toLowerCase();
    if (permissions.callerRole !== 'owner' && slug === 'admin') return true;
    if (permissions.callerRole !== 'owner' && Boolean(role.permissions?.administrator)) return true;
    const roleScore = computeEffectiveAuthorityScore(
      { role: slug || 'member', custom_role_id: role.id },
      availableRoles
    );
    if (permissions.callerRole !== 'owner' && roleScore >= permissions.callerRank && !isRoleChecked(role)) {
      return true;
    }
    return false;
  };

  const toggleRole = (role: GroupRoleDef) => {
    if (isRoleDisabled(role)) return;
    if (role.is_system && ['admin', 'moderator', 'staff', 'member'].includes(role.slug.toLowerCase())) {
      const targetSlug = role.slug.toLowerCase() as GroupRole;
      setSelectedPrimaryRole((prev) => (prev === targetSlug ? 'member' : targetSlug));
      return;
    }
    setSelectedRoleIds((prev) =>
      prev.includes(role.id) ? prev.filter((id) => id !== role.id) : [...prev, role.id]
    );
  };

  const isRoleChecked = (role: GroupRoleDef): boolean => {
    if (role.is_system && ['admin', 'moderator', 'staff', 'member'].includes(role.slug.toLowerCase())) {
      return selectedPrimaryRole === role.slug.toLowerCase();
    }
    return selectedRoleIds.includes(role.id);
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload: Parameters<typeof api.patchGroupMember>[2] = {};
      if (permissions.canChangeNickname) {
        const cleanNick = nickname.trim();
        if (cleanNick !== (member.nickname ?? '')) {
          payload.nickname = cleanNick || null;
        }
      }
      if (permissions.canManageRoles && member.role !== 'owner') {
        if (selectedPrimaryRole !== member.role) {
          payload.role = selectedPrimaryRole;
        }
        const customIds = selectedRoleIds.filter((id) => {
          const r = availableRoles.find((item) => item.id === id);
          return r && !r.is_system;
        });
        payload.custom_role_id = customIds[0] ?? null;
        payload.additional_role_ids = customIds;
      }

      if (Object.keys(payload).length === 0) {
        onClose();
        return;
      }

      await api.patchGroupMember(groupId, member.user_id, payload);
      setNotice(t('member.saved'));
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save member changes.');
    } finally {
      setSaving(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (confirmAction === 'timeout') {
        await api.muteGroupMember(groupId, member.user_id, timeoutMinutes, actionReason.trim() || undefined);
        await onSaved();
        setConfirmAction(null);
        setActionReason('');
        setNotice(timeoutMinutes > 0 ? t('mod.timeoutApplied') : t('mod.timeoutRemoved'));
      } else if (confirmAction === 'kick') {
        await api.kickGroupMember(groupId, member.user_id);
        setConfirmAction(null);
        await onMemberRemoved();
        onClose();
      } else if (confirmAction === 'ban') {
        await api.banGroupMember(groupId, member.user_id, actionReason.trim() || undefined);
        setConfirmAction(null);
        await onMemberRemoved();
        onClose();
      } else if (confirmAction === 'transfer') {
        await api.transferGroupOwnership(groupId, member.user_id);
        setConfirmAction(null);
        await onSaved();
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t('member.editMember')}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-[90] bg-black/80 light:bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full sm:max-w-xl max-h-[92vh] sm:max-h-[86vh] flex flex-col bg-[#0a0a0a] light:bg-zinc-50 border border-[#292929] light:border-zinc-200 rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-[#222] light:border-zinc-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('common.back')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-2xl bg-[#141414] light:bg-white border border-[#292929] light:border-zinc-200 text-white light:text-zinc-900 cursor-pointer press-scale shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 rtl-flip" />
                </button>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-white light:text-zinc-900 truncate">
                    {t('member.editMember')}
                  </h2>
                  <p className="text-xs text-zinc-400 light:text-zinc-600 truncate">
                    {displayName}
                    {username ? ` · ${username}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-2xl bg-[#141414] light:bg-white border border-[#292929] light:border-zinc-200 text-zinc-400 hover:text-white light:text-zinc-600 light:hover:text-zinc-900 cursor-pointer press-scale shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto smooth-scroll-y p-4 space-y-4">
              {error && (
                <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-sm text-red-200 light:text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400 light:text-red-600" />
                  <span>{error}</span>
                </div>
              )}
              {notice && (
                <div className="p-3.5 rounded-2xl bg-white/[0.06] light:bg-zinc-200/70 border border-white/15 light:border-zinc-300 text-sm text-white light:text-zinc-900">
                  {notice}
                </div>
              )}

              {/* Member Header Card */}
              <div className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 flex items-center gap-3.5">
                <Avatar
                  src={profile?.avatar_url}
                  name={displayName}
                  size="lg"
                  status={profile?.status ?? 'offline'}
                  showStatus={true}
                  decorationId={profile?.equipped_decoration_id}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-display text-base font-bold text-white light:text-zinc-900 truncate">
                      {displayName}
                    </span>
                    {member.is_verified && <VerifiedMemberBadge className="w-4 h-4" />}
                  </div>
                  {username && (
                    <p className="text-xs text-zinc-400 light:text-zinc-600 font-mono-tabular truncate">
                      {username}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <RoleBadge fallbackRole={selectedPrimaryRole} compact />
                    {member.assigned_roles
                      .filter((r) => !r.is_system)
                      .map((r) => (
                        <RoleBadge key={r.id} role={r} compact />
                      ))}
                  </div>
                </div>
              </div>

              {/* Nickname Input Card */}
              {permissions.canChangeNickname && (
                <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-2.5">
                  <label
                    htmlFor="fc-edit-member-nickname"
                    className="block text-sm font-semibold text-white light:text-zinc-900"
                  >
                    {t('member.nickname')}
                  </label>
                  <input
                    id="fc-edit-member-nickname"
                    type="text"
                    maxLength={32}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder={displayName}
                    className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-white/50 light:focus:border-zinc-500"
                  />
                  <p className="text-xs text-zinc-400 light:text-zinc-600">
                    {t('member.nicknameHint')}
                  </p>
                </section>
              )}

              {/* Edit Roles Section */}
              {permissions.canManageRoles && (
                <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white light:text-zinc-900 flex items-center gap-2">
                      <Shield className="w-4 h-4 text-zinc-300 light:text-zinc-700" />
                      <span>{t('member.editRoles')}</span>
                    </h3>
                    <span className="text-xs text-zinc-400 light:text-zinc-500 font-mono-tabular">
                      {selectedRoleIds.length + (selectedPrimaryRole !== 'member' ? 1 : 0)} {t('common.selected')}
                    </span>
                  </div>

                  {/* Role Search */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-500 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={roleSearch}
                      onChange={(e) => setRoleSearch(e.target.value)}
                      placeholder={t('member.searchRoles')}
                      className="w-full min-h-[42px] ps-10 pe-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-white/50 light:focus:border-zinc-500"
                    />
                  </div>

                  {/* Primary System Role Picker */}
                  <div className="space-y-1.5">
                    <p className="text-xs text-zinc-400 light:text-zinc-600 font-medium">
                      {t('member.primaryRole')}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {SYSTEM_ROLE_OPTIONS.map((opt) => {
                        const locked =
                          permissions.callerRole !== 'owner' && opt.rank >= permissions.callerRank;
                        const active = selectedPrimaryRole === opt.slug;
                        return (
                          <button
                            key={opt.slug}
                            type="button"
                            disabled={locked}
                            onClick={() => setSelectedPrimaryRole(opt.slug)}
                            className={`min-h-[42px] px-3 rounded-2xl border flex items-center justify-between gap-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              active
                                ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                                : 'bg-[#0a0a0a] light:bg-zinc-50 text-white light:text-zinc-900 border-[#292929] light:border-zinc-200 hover:border-white/35 light:hover:border-zinc-400'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              {renderRoleIcon(opt.slug, null, 'w-3.5 h-3.5')}
                              <span>{opt.label}</span>
                            </span>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom & Additional Group Roles List */}
                  <div className="space-y-1.5 max-h-56 overflow-y-auto smooth-scroll-y pt-1">
                    {sortedRoles.filter((r) => !r.is_system).length === 0 ? (
                      <p className="text-xs text-zinc-500 light:text-zinc-500 py-2">
                        {t('member.noCustomRoles')}
                      </p>
                    ) : (
                      sortedRoles
                        .filter((r) => !r.is_system)
                        .map((role) => {
                          const checked = isRoleChecked(role);
                          const disabled = isRoleDisabled(role);
                          return (
                            <button
                              key={role.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => toggleRole(role)}
                              className={`w-full min-h-[46px] px-3.5 py-2 rounded-2xl border flex items-center justify-between gap-3 text-start transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                checked
                                  ? 'bg-white/[0.08] light:bg-zinc-100 border-white/40 light:border-zinc-400'
                                  : 'bg-[#0a0a0a] light:bg-zinc-50 border-[#242424] light:border-zinc-200 hover:border-white/25 light:hover:border-zinc-300'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  aria-hidden="true"
                                  className="w-3 h-3 rounded-full shrink-0 border border-black/30 light:border-zinc-300"
                                  style={{ backgroundColor: role.color || '#A1A1AA' }}
                                />
                                {renderRoleIcon(role.slug, role.icon_emoji, 'w-3.5 h-3.5')}
                                <span className="text-sm font-medium text-white light:text-zinc-900 truncate">
                                  {formatRoleDisplayName(role)}
                                </span>
                                <span className="text-[11px] text-zinc-500 font-mono-tabular shrink-0">
                                  #{role.position}
                                </span>
                              </div>
                              <span
                                className={`w-5 h-5 rounded-lg flex items-center justify-center border shrink-0 ${
                                  checked
                                    ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                                    : 'border-zinc-600 light:border-zinc-300'
                                }`}
                              >
                                {checked && <Check className="w-3.5 h-3.5" />}
                              </span>
                            </button>
                          );
                        })
                    )}
                  </div>
                </section>
              )}

              {/* Moderation Controls */}
              {(permissions.canTimeout ||
                permissions.canKick ||
                permissions.canBan ||
                permissions.canTransferOwnership) && (
                <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-3">
                  <h3 className="text-sm font-semibold text-white light:text-zinc-900">
                    {t('mod.title')}
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {permissions.canTimeout && (
                      <button
                        type="button"
                        onClick={() => {
                          setTimeoutMinutes(isMuted ? 0 : 10);
                          setConfirmAction('timeout');
                        }}
                        className="min-h-[44px] px-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#292929] light:border-zinc-200 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 text-sm font-medium flex items-center gap-2.5 cursor-pointer press-scale"
                      >
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>
                          {isMuted
                            ? t('mod.removeTimeout')
                            : t('mod.timeoutMember')}
                        </span>
                      </button>
                    )}

                    {permissions.canTransferOwnership && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction('transfer')}
                        className="min-h-[44px] px-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#292929] light:border-zinc-200 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 text-sm font-medium flex items-center gap-2.5 cursor-pointer press-scale"
                      >
                        <Crown className="w-4 h-4 shrink-0" />
                        <span>{t('mod.transferOwnership')}</span>
                      </button>
                    )}

                    {permissions.canKick && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction('kick')}
                        className="min-h-[44px] px-3.5 rounded-2xl bg-red-500/10 border border-red-500/25 hover:border-red-500/50 text-red-400 light:text-red-600 text-sm font-medium flex items-center gap-2.5 cursor-pointer press-scale"
                      >
                        <UserMinus className="w-4 h-4 shrink-0" />
                        <span>{t('mod.kickMember')}</span>
                      </button>
                    )}

                    {permissions.canBan && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction('ban')}
                        className="min-h-[44px] px-3.5 rounded-2xl bg-red-500/12 border border-red-500/30 hover:border-red-500/60 text-red-400 light:text-red-600 text-sm font-medium flex items-center gap-2.5 cursor-pointer press-scale"
                      >
                        <Ban className="w-4 h-4 shrink-0" />
                        <span>{t('mod.banMember')}</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Inline Confirmation Dialog */}
              <AnimatePresence>
                {confirmAction && (
                  <motion.div
                    initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? undefined : { opacity: 0, y: 6 }}
                    className="p-4 rounded-3xl bg-[#161616] light:bg-zinc-100 border border-white/20 light:border-zinc-300 space-y-3"
                  >
                    <p className="text-sm font-semibold text-white light:text-zinc-900">
                      {confirmAction === 'timeout'
                        ? t('mod.confirmTimeout', { name: displayName })
                        : confirmAction === 'kick'
                        ? t('mod.confirmKick', { name: displayName })
                        : confirmAction === 'ban'
                        ? t('mod.confirmBan', { name: displayName })
                        : t('mod.confirmTransfer', { name: displayName })}
                    </p>

                    {confirmAction === 'timeout' && (
                      <div className="flex flex-wrap gap-1.5">
                        {TIMEOUT_OPTIONS.map((opt) => (
                          <button
                            key={opt.minutes}
                            type="button"
                            onClick={() => setTimeoutMinutes(opt.minutes)}
                            className={`min-h-[36px] px-3 rounded-xl text-xs font-medium border cursor-pointer ${
                              timeoutMinutes === opt.minutes
                                ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                                : 'bg-[#0a0a0a] light:bg-white text-zinc-300 light:text-zinc-700 border-[#2c2c2c] light:border-zinc-300'
                            }`}
                          >
                            {t(opt.labelKey)}
                          </button>
                        ))}
                        {isMuted && (
                          <button
                            type="button"
                            onClick={() => setTimeoutMinutes(0)}
                            className={`min-h-[36px] px-3 rounded-xl text-xs font-medium border cursor-pointer ${
                              timeoutMinutes === 0
                                ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                                : 'bg-[#0a0a0a] light:bg-white text-zinc-300 light:text-zinc-700 border-[#2c2c2c] light:border-zinc-300'
                            }`}
                          >
                            {t('mod.removeTimeout')}
                          </button>
                        )}
                      </div>
                    )}

                    {(confirmAction === 'timeout' || confirmAction === 'ban') && (
                      <input
                        type="text"
                        value={actionReason}
                        onChange={(e) => setActionReason(e.target.value)}
                        maxLength={200}
                        placeholder={t('mod.reasonPlaceholder')}
                        className="w-full min-h-[40px] px-3 rounded-2xl bg-[#0a0a0a] light:bg-white border border-[#2a2a2a] light:border-zinc-300 text-xs text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none"
                      />
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmAction(null);
                          setActionReason('');
                        }}
                        className="min-h-[40px] px-4 rounded-2xl bg-transparent border border-[#303030] light:border-zinc-300 text-zinc-300 light:text-zinc-700 text-xs font-medium cursor-pointer"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void executeConfirmedAction()}
                        className={`min-h-[40px] px-4 rounded-2xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                          confirmAction === 'kick' || confirmAction === 'ban'
                            ? 'bg-red-600 hover:bg-red-500 text-white'
                            : 'bg-white text-black hover:bg-zinc-200 light:bg-zinc-900 light:text-white light:hover:bg-zinc-800'
                        }`}
                      >
                        {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>
                          {confirmAction === 'kick'
                            ? t('mod.kick')
                            : confirmAction === 'ban'
                            ? t('mod.ban')
                            : t('common.confirm')}
                        </span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Footer */}
            <div className="px-4 py-3.5 border-t border-[#222] light:border-zinc-200 bg-[#0a0a0a] light:bg-white flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-h-[44px] px-5 rounded-2xl bg-[#141414] light:bg-zinc-100 border border-[#2c2c2c] light:border-zinc-300 text-sm font-medium text-white light:text-zinc-900 cursor-pointer press-scale"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="min-h-[44px] px-5 rounded-2xl bg-white text-black hover:bg-zinc-200 light:bg-zinc-900 light:text-white light:hover:bg-zinc-800 text-sm font-semibold flex items-center gap-2 cursor-pointer press-scale disabled:opacity-50"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t('common.save')}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
