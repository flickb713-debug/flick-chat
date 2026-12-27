import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Loader2,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { RoleBadge, VerifiedMemberBadge } from './RoleBadge';
import { formatRoleDisplayName } from '../lib/rolePermissions';
import { useI18n } from '../lib/i18n';
import * as api from '../services/flickApi';
import type { ConversationMember, GroupRoleDef } from '../types/flick';

export interface AssignMembersModalProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  role: GroupRoleDef;
  members: ConversationMember[];
  reducedMotion: boolean;
  /** Optional label for secondary dismiss CTA ("Skip for Now" after creation, "Cancel" from Edit Role) */
  dismissLabel?: string;
  onAssigned?: (assignedCount: number, userIds: string[]) => Promise<void> | void;
}

export const AssignMembersModal: React.FC<AssignMembersModalProps> = ({
  open,
  onClose,
  groupId,
  role,
  members,
  reducedMotion,
  dismissLabel,
  onAssigned,
}) => {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Members who ALREADY hold this role
  const alreadyAssignedSet = useMemo(() => {
    const set = new Set<string>();
    const slug = String(role.slug ?? '').toLowerCase();
    for (const m of members) {
      const hasPrimary = m.custom_role_id === role.id;
      const hasAdditional =
        Array.isArray(m.additional_role_ids) && m.additional_role_ids.includes(role.id);
      const hasBase = Boolean(role.is_system && slug && String(m.role ?? '').toLowerCase() === slug);
      if (hasPrimary || hasAdditional || hasBase) {
        set.add(m.user_id);
      }
    }
    return set;
  }, [members, role]);

  useEffect(() => {
    if (open) {
      setSearch('');
      setSelectedIds(new Set());
      setSubmitting(false);
      setError(null);
    }
  }, [open, role.id]);

  // Exclude owner if trying to assign a non-owner role or keep eligible members sorted cleanly
  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...members]
      .filter((m) => {
        if (m.role === 'owner' && String(role.slug).toLowerCase() !== 'owner') {
          return false;
        }
        if (!q) return true;
        const p = m.profile;
        const hay = `${p?.display_name || ''} ${p?.username || ''} ${m.nickname || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const aAssigned = alreadyAssignedSet.has(a.user_id) ? 1 : 0;
        const bAssigned = alreadyAssignedSet.has(b.user_id) ? 1 : 0;
        if (aAssigned !== bAssigned) return aAssigned - bAssigned;
        const nameA = a.nickname || a.profile?.display_name || '';
        const nameB = b.nickname || b.profile?.display_name || '';
        return nameA.localeCompare(nameB);
      });
  }, [members, role.slug, search, alreadyAssignedSet]);

  const toggleMember = (userId: string) => {
    if (submitting || alreadyAssignedSet.has(userId)) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const handleAssign = async () => {
    if (submitting || selectedIds.size === 0) return;
    setSubmitting(true);
    setError(null);
    const ids = Array.from(selectedIds);
    try {
      const res = await api.assignRoleMembers(groupId, role.id, ids);
      await onAssigned?.(res.assignedCount ?? ids.length, ids);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign role to selected members.');
    } finally {
      setSubmitting(false);
    }
  };

  const eligibleCount = useMemo(
    () =>
      members.filter(
        (m) =>
          !(m.role === 'owner' && String(role.slug).toLowerCase() !== 'owner') &&
          !alreadyAssignedSet.has(m.user_id)
      ).length,
    [members, role.slug, alreadyAssignedSet]
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t('role.assignMembers')}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-[95] bg-black/80 light:bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full sm:max-w-lg max-h-[90vh] sm:max-h-[85vh] flex flex-col bg-[#0a0a0c] light:bg-zinc-50 border border-[#2a2a2e] light:border-zinc-200 rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <header className="px-4 py-3.5 border-b border-[#222226] light:border-zinc-200 flex items-center justify-between gap-3 shrink-0 bg-[#0e0e11] light:bg-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('common.back')}
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-2xl bg-[#16161a] light:bg-zinc-100 border border-[#2c2c32] light:border-zinc-200 text-white light:text-zinc-900 cursor-pointer press-scale shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 rtl-flip" />
                </button>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-white light:text-zinc-900 truncate">
                    {t('role.assignMembers')}
                  </h2>
                  <p className="text-xs text-zinc-400 light:text-zinc-600 truncate">
                    {selectedIds.size > 0
                      ? `${selectedIds.size} ${t('common.selected')}`
                      : `${eligibleCount} ${t('role.availableMembers')}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-2xl bg-[#16161a] light:bg-zinc-100 border border-[#2c2c32] light:border-zinc-200 text-zinc-400 hover:text-white light:text-zinc-600 light:hover:text-zinc-900 cursor-pointer press-scale shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            {/* Role Preview + Search */}
            <div className="px-4 pt-3.5 pb-3 border-b border-[#1c1c20] light:border-zinc-200 space-y-3 shrink-0 bg-[#0d0d10] light:bg-white">
              <div className="p-3 rounded-2xl bg-[#141418] light:bg-zinc-100 border border-[#26262c] light:border-zinc-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <RoleBadge role={role} />
                  {role.description && (
                    <span className="text-xs text-zinc-400 light:text-zinc-600 truncate">
                      {role.description}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-mono-tabular text-zinc-400 light:text-zinc-600 shrink-0">
                  {alreadyAssignedSet.size} {t('role.currentHolders')}
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('role.searchMembersPlaceholder')}
                  className="w-full min-h-[44px] ps-10 pe-9 rounded-2xl bg-[#141418] light:bg-zinc-100 border border-[#2c2c32] light:border-zinc-200 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500/60"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label={t('common.clear')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {error && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 light:text-red-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            {/* Member List (Only current server members) */}
            <div className="flex-1 overflow-y-auto smooth-scroll-y p-3.5 space-y-2">
              {filteredMembers.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center text-center gap-2">
                  <div className="w-12 h-12 rounded-2xl bg-[#151519] light:bg-zinc-200 flex items-center justify-center text-zinc-400">
                    <Users className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-white light:text-zinc-900">
                    {t('channel.emptyMembers')}
                  </p>
                  <p className="text-xs text-zinc-400 light:text-zinc-600 max-w-xs">
                    {search ? t('channel.emptySearchHint') : t('role.noMembersAvailable')}
                  </p>
                </div>
              ) : (
                filteredMembers.map((m) => {
                  const p = m.profile;
                  const label = m.nickname || p?.display_name || 'Member';
                  const isAlready = alreadyAssignedSet.has(m.user_id);
                  const isSelected = selectedIds.has(m.user_id);

                  return (
                    <button
                      key={m.user_id}
                      type="button"
                      disabled={isAlready || submitting}
                      onClick={() => toggleMember(m.user_id)}
                      aria-pressed={isSelected}
                      className={`w-full min-h-[60px] p-3 rounded-2xl border flex items-center justify-between gap-3 text-start transition-all duration-150 ${
                        isAlready
                          ? 'bg-[#101013] light:bg-zinc-100 border-[#202026] light:border-zinc-200 opacity-60 cursor-not-allowed'
                          : isSelected
                          ? 'bg-blue-600/20 light:bg-blue-50 border-blue-500 ring-1 ring-blue-500/40 cursor-pointer press-scale'
                          : 'bg-[#121216] light:bg-white border-[#25252b] light:border-zinc-200 hover:border-white/30 light:hover:border-zinc-400 cursor-pointer press-scale'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Avatar
                          src={p?.avatar_url}
                          name={label}
                          size="md"
                          status={p?.show_online_status ? p.status : 'offline'}
                          showStatus={true}
                          decorationId={p?.equipped_decoration_id}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`text-sm font-semibold truncate ${
                                isSelected
                                  ? 'text-blue-100 light:text-blue-950'
                                  : 'text-white light:text-zinc-900'
                              }`}
                            >
                              {label}
                            </span>
                            {m.is_verified && <VerifiedMemberBadge className="w-3.5 h-3.5" />}
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-zinc-400 light:text-zinc-600 truncate">
                            {p?.username && <span>@{p.username}</span>}
                            {isAlready && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 light:text-zinc-500">
                                <UserCheck className="w-3 h-3" />
                                {t('role.alreadyAssigned')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Selection Indicator: BLUE card + animated white checkmark */}
                      {isAlready ? (
                        <span className="w-6 h-6 rounded-full bg-zinc-800 light:bg-zinc-200 text-zinc-400 light:text-zinc-600 flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      ) : (
                        <motion.span
                          initial={false}
                          animate={
                            isSelected && !reducedMotion
                              ? { scale: [0.85, 1.08, 1] }
                              : { scale: 1 }
                          }
                          transition={{ duration: 0.16 }}
                          className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-blue-500 border-blue-400 text-white shadow-sm shadow-blue-500/40'
                              : 'bg-transparent border-zinc-600 light:border-zinc-300 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                        </motion.span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <footer className="px-4 py-3.5 border-t border-[#222226] light:border-zinc-200 bg-[#0e0e11] light:bg-white flex items-center justify-between gap-2.5 shrink-0">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-2xl bg-[#16161a] light:bg-zinc-100 border border-[#2c2c32] light:border-zinc-300 text-xs font-semibold text-zinc-200 light:text-zinc-800 hover:border-white/30 cursor-pointer press-scale disabled:opacity-50"
              >
                {dismissLabel || t('role.skipForNow')}
              </button>

              <button
                type="button"
                disabled={submitting || selectedIds.size === 0}
                onClick={() => void handleAssign()}
                className="min-h-[44px] px-5 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer press-scale disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {t('role.assignRoleBtn')}
                  {selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
                </span>
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
