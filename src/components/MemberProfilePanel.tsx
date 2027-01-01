import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Check,
  Clock,
  Copy,
  Flag,
  Loader2,
  MessageSquare,
  Phone,
  Settings2,
  Shield,
  ShieldAlert,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { EditMemberModal } from './EditMemberModal';
import { ReportModal } from './ReportModal';
import { ProfileEffectOverlay } from './ProfileEffectOverlay';
import { NewYear2027FireworksOverlay } from './NewYear2027FireworksOverlay';
import { ProfileTagBadge } from './ProfileTagBadge';
import { RoleBadge, StaffTeamBadge, VerifiedMemberBadge } from './RoleBadge';
import { callManager } from '../lib/callManager';
import { loadProfileEffectDurationSec } from '../lib/profileEffectPrefs';
import { useI18n } from '../lib/i18n';
import * as api from '../services/flickApi';
import type {
  MemberDetailProfileResponse,
  Profile,
} from '../types/flick';

export interface MemberProfilePanelProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  userId: string;
  currentUser: Profile;
  reducedMotion: boolean;
  onStartDm?: (userId: string) => Promise<void>;
  onOpenConversation?: (conversationId: string) => void;
  onSendFriendRequest?: (userId: string) => Promise<void>;
  onMemberUpdated?: () => Promise<void> | void;
  profileOpeningFireworksEnabled?: boolean;
}

type InlineModConfirm = null | 'timeout' | 'kick' | 'ban';

const TIMEOUT_PRESETS = [
  { minutes: 5, label: '5m' },
  { minutes: 10, label: '10m' },
  { minutes: 60, label: '1h' },
  { minutes: 1440, label: '1d' },
  { minutes: 10080, label: '1w' },
];

export const MemberProfilePanel: React.FC<MemberProfilePanelProps> = ({
  open,
  onClose,
  groupId,
  userId,
  currentUser,
  reducedMotion,
  onStartDm,
  onOpenConversation,
  onSendFriendRequest,
  onMemberUpdated,
  profileOpeningFireworksEnabled = true,
}) => {
  const { t, formatDate } = useI18n();
  const [data, setData] = useState<MemberDetailProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [modConfirm, setModConfirm] = useState<InlineModConfirm>(null);
  const [timeoutMinutes, setTimeoutMinutes] = useState(10);
  const [modReason, setModReason] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nyFireworksOpen, setNyFireworksOpen] = useState(false);

  const loadMember = useCallback(async () => {
    if (!open || !groupId || !userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.fetchGroupMemberProfile(groupId, userId);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load member profile.');
    } finally {
      setLoading(false);
    }
  }, [open, groupId, userId]);

  useEffect(() => {
    if (open) {
      setModConfirm(null);
      setFeedback(null);
      setCopiedId(false);
      if (profileOpeningFireworksEnabled && userId && userId !== currentUser.id) {
        setNyFireworksOpen(true);
      } else {
        setNyFireworksOpen(false);
      }
      void loadMember();
    } else {
      setEditOpen(false);
      setNyFireworksOpen(false);
    }
  }, [open, userId, currentUser.id, profileOpeningFireworksEnabled, loadMember]);

  const member = data?.member;
  const profile = member?.profile;
  const perms = data?.permissions;
  const isSelf = userId === currentUser.id;
  const isMuted = Boolean(
    member?.muted_until && new Date(member.muted_until).getTime() > Date.now()
  );

  const handleCopyFlickId = async () => {
    if (!profile?.flick_id) return;
    try {
      await navigator.clipboard.writeText(profile.flick_id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // clipboard blocked in restricted WebView
    }
  };

  const handleAddFriend = async () => {
    if (!onSendFriendRequest || busyAction) return;
    setBusyAction('friend');
    setFeedback(null);
    try {
      await onSendFriendRequest(userId);
      setData((prev) =>
        prev ? { ...prev, friendshipStatus: 'pending_outgoing' } : prev
      );
      setFeedback(t('member.friendRequestSent'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send friend request.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMessage = async () => {
    if (busyAction) return;
    setBusyAction('dm');
    setError(null);
    setFeedback(null);
    try {
      if (data?.friendshipStatus === 'accepted' && onStartDm) {
        await onStartDm(userId);
        onClose();
        return;
      }
      const res = await api.startDirectMessageWithPrivacy({
        targetUserId: userId,
        groupId,
      });
      if (res.status === 'opened' && res.conversationId) {
        if (onOpenConversation) {
          onOpenConversation(res.conversationId);
        } else if (onStartDm) {
          await onStartDm(userId);
        }
        onClose();
      } else {
        setFeedback(t('member.messageRequestSent'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open direct message.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleVoiceCall = () => {
    if (!profile) return;
    void callManager.startCall(currentUser, profile, 'voice');
    onClose();
  };

  const handleToggleVerify = async () => {
    if (!member || !perms?.canVerify || busyAction) return;
    setBusyAction('verify');
    setError(null);
    setFeedback(null);
    try {
      const next = !member.is_verified;
      await api.patchGroupMember(groupId, userId, { is_verified: next });
      await loadMember();
      await onMemberUpdated?.();
      setFeedback(
        next
          ? t('mod.memberVerified')
          : t('mod.verificationRemoved')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update verification.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleRestrict = async () => {
    if (!member || (!perms?.canManage && !perms?.canTimeout) || busyAction) return;
    setBusyAction('restrict');
    setError(null);
    setFeedback(null);
    try {
      const next = !member.is_restricted;
      await api.patchGroupMember(groupId, userId, { is_restricted: next });
      await loadMember();
      await onMemberUpdated?.();
      setFeedback(next ? t('mod.memberRestricted') : t('mod.memberUnrestricted'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update restriction.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteMod = async () => {
    if (!modConfirm || busyAction) return;
    setBusyAction(modConfirm);
    setError(null);
    try {
      if (modConfirm === 'timeout') {
        await api.muteGroupMember(groupId, userId, timeoutMinutes, modReason.trim() || undefined);
        setModConfirm(null);
        setModReason('');
        await loadMember();
        await onMemberUpdated?.();
        setFeedback(
          timeoutMinutes > 0
            ? t('mod.timeoutApplied')
            : t('mod.timeoutRemoved')
        );
      } else if (modConfirm === 'kick') {
        await api.kickGroupMember(groupId, userId);
        await onMemberUpdated?.();
        onClose();
      } else if (modConfirm === 'ban') {
        await api.banGroupMember(groupId, userId, modReason.trim() || undefined);
        await onMemberUpdated?.();
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderation action failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const hasAnyModAction = Boolean(
    perms && (perms.canManage || perms.canVerify || perms.canTimeout || perms.canKick || perms.canBan)
  );

  return (
    <>
      <AnimatePresence>
        {open && !editOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t('member.profileTitle')}
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) onClose();
            }}
            className="fixed inset-0 z-[80] bg-black/75 light:bg-black/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 28, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 20, scale: 0.98 }}
              transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-full sm:max-w-md max-h-[90vh] flex flex-col bg-[#0a0a0a] light:bg-zinc-50 border border-[#262626] light:border-zinc-200 rounded-t-[28px] sm:rounded-[28px] overflow-hidden shadow-2xl"
            >
              <ProfileEffectOverlay
                effectId={profile?.equipped_profile_effect_id}
                animated={!reducedMotion}
                active={open && !editOpen}
                playOnce={true}
                durationSec={loadProfileEffectDurationSec(currentUser.id)}
                replayKey={`${userId}-${open ? 'open' : 'closed'}`}
                className="z-[5]"
              />
              <NewYear2027FireworksOverlay
                open={nyFireworksOpen}
                userName={profile?.display_name || member?.nickname || 'Friend'}
                reducedMotion={reducedMotion}
                durationMs={3000}
                onComplete={() => setNyFireworksOpen(false)}
              />
              {/* Subtle top handle for mobile */}
              <div className="sm:hidden pt-2.5 flex justify-center shrink-0">
                <div className="w-10 h-1 rounded-full bg-zinc-700 light:bg-zinc-300" />
              </div>

              {/* Banner & Close */}
              <div className="relative h-24 shrink-0 bg-[#141414] light:bg-zinc-200">
                {profile?.banner_url && (
                  <img
                    src={profile.banner_url}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-80"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0a] light:from-zinc-50 via-transparent to-black/30" />
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('common.close')}
                  className="absolute top-3 end-3 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 backdrop-blur-md cursor-pointer press-scale"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative z-10 flex-1 overflow-y-auto smooth-scroll-y px-4 pb-5 -mt-10 space-y-4">
                {loading && !data ? (
                  <div className="pt-12 space-y-4">
                    <div className="h-6 w-40 rounded-xl fc-skeleton" />
                    <div className="h-20 w-full rounded-3xl fc-skeleton" />
                    <div className="h-24 w-full rounded-3xl fc-skeleton" />
                  </div>
                ) : error && !data ? (
                  <div className="mt-12 p-4 rounded-3xl bg-red-500/10 border border-red-500/25 text-sm text-red-200 light:text-red-700 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                ) : member && profile ? (
                  <>
                    {/* Avatar + Identity */}
                    <div className="flex items-end justify-between gap-3">
                      <div className="rounded-full p-1 bg-[#0a0a0a] light:bg-zinc-50 shrink-0">
                        <Avatar
                          src={profile.avatar_url}
                          name={member.nickname || profile.display_name}
                          size="xl"
                          status={profile.show_online_status ? profile.status : 'offline'}
                          showStatus={true}
                          decorationId={profile.equipped_decoration_id}
                        />
                      </div>
                      {isMuted && (
                        <div className="mb-1 px-2.5 py-1 rounded-xl bg-white/[0.08] light:bg-zinc-200 text-xs text-zinc-200 light:text-zinc-800 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('mod.timedOut')}</span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h2 className="font-display text-xl font-bold text-white light:text-zinc-900">
                          {member.nickname || profile.display_name}
                        </h2>
                        {member.is_verified && (
                          <VerifiedMemberBadge title={t('mod.verifiedMember')} />
                        )}
                        <StaffTeamBadge
                          isStaff={profile.is_staff}
                          label={profile.staff_badge_label}
                        />
                        <ProfileTagBadge profile={profile} />
                      </div>
                      <div className="flex items-center gap-2 flex-wrap text-xs text-zinc-400 light:text-zinc-600">
                        {profile.username && <span>@{profile.username}</span>}
                        {member.nickname && profile.display_name !== member.nickname && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{profile.display_name}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">
                          {profile.show_online_status ? profile.status : 'offline'}
                        </span>
                      </div>

                      {/* FLICK ID */}
                      <button
                        type="button"
                        onClick={() => void handleCopyFlickId()}
                        className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-mono-tabular text-zinc-300 light:text-zinc-700 hover:text-white light:hover:text-zinc-950 cursor-pointer"
                      >
                        <span>{profile.flick_id}</span>
                        {copiedId ? (
                          <Check className="w-3.5 h-3.5 text-white light:text-zinc-900" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 opacity-70" />
                        )}
                      </button>
                    </div>

                    {feedback && (
                      <div className="px-3.5 py-2.5 rounded-2xl bg-white/[0.07] light:bg-zinc-200/80 border border-white/15 light:border-zinc-300 text-xs text-white light:text-zinc-900">
                        {feedback}
                      </div>
                    )}
                    {error && (
                      <div className="px-3.5 py-2.5 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 light:text-red-700">
                        {error}
                      </div>
                    )}

                    {/* Action Buttons (Add Friend / Message / Voice Call) */}
                    {!isSelf && (
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          disabled={
                            busyAction === 'friend' ||
                            data?.friendshipStatus === 'accepted' ||
                            data?.friendshipStatus === 'pending_outgoing' ||
                            data?.friendshipStatus === 'blocked' ||
                            !onSendFriendRequest
                          }
                          onClick={() => void handleAddFriend()}
                          className="min-h-[48px] px-2 rounded-2xl bg-[#141414] light:bg-white border border-[#292929] light:border-zinc-200 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer press-scale disabled:opacity-55 disabled:cursor-not-allowed"
                        >
                          {data?.friendshipStatus === 'accepted' ? (
                            <UserCheck className="w-4 h-4" />
                          ) : (
                            <UserPlus className="w-4 h-4" />
                          )}
                          <span className="truncate max-w-full">
                            {data?.friendshipStatus === 'accepted'
                              ? t('member.friends')
                              : data?.friendshipStatus === 'pending_outgoing'
                              ? t('member.pending')
                              : t('home.addFriend')}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={busyAction === 'dm' || data?.friendshipStatus === 'blocked'}
                          onClick={() => void handleMessage()}
                          className="min-h-[48px] px-2 rounded-2xl bg-white text-black hover:bg-zinc-200 light:bg-zinc-900 light:text-white light:hover:bg-zinc-800 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer press-scale disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {busyAction === 'dm' ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <MessageSquare className="w-4 h-4" />
                          )}
                          <span>{t('home.message')}</span>
                        </button>

                        <button
                          type="button"
                          disabled={data?.friendshipStatus !== 'accepted'}
                          onClick={handleVoiceCall}
                          className="min-h-[48px] px-2 rounded-2xl bg-[#141414] light:bg-white border border-[#292929] light:border-zinc-200 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer press-scale disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          <Phone className="w-4 h-4" />
                          <span>{t('member.voiceCall')}</span>
                        </button>
                      </div>
                    )}

                    {/* Bio & Member Info Card */}
                    <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-3">
                      {profile.bio && (
                        <div>
                          <p className="text-xs font-semibold text-zinc-400 light:text-zinc-500 mb-1">
                            {t('member.about')}
                          </p>
                          <p className="text-sm text-white light:text-zinc-900 leading-relaxed whitespace-pre-wrap break-words">
                            {profile.bio}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
                        <div>
                          <p className="text-zinc-500 light:text-zinc-500">
                            {t('member.memberSince')}
                          </p>
                          <p className="text-white light:text-zinc-900 font-medium font-mono-tabular mt-0.5">
                            {formatDate(member.joined_at)}
                          </p>
                        </div>
                        {profile.last_seen_at && (
                          <div>
                            <p className="text-zinc-500 light:text-zinc-500">
                              {t('member.activity')}
                            </p>
                            <p className="text-white light:text-zinc-900 font-medium font-mono-tabular mt-0.5">
                              {profile.show_online_status && profile.status === 'online'
                                ? t('member.activeNow')
                                : formatDate(profile.last_seen_at)}
                            </p>
                          </div>
                        )}
                      </div>
                    </section>

                    {/* Assigned Roles Card */}
                    <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-2.5">
                      <h3 className="text-xs font-semibold text-zinc-400 light:text-zinc-600 flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5" />
                        <span>{t('member.roles')}</span>
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {member.assigned_roles.length > 0 ? (
                          member.assigned_roles.map((r) => (
                            <RoleBadge key={r.id} role={r} showHierarchy />
                          ))
                        ) : (
                          <RoleBadge fallbackRole={member.role} />
                        )}
                        {member.assigned_roles.length === 0 && member.role === 'member' && (
                          <span className="text-xs text-zinc-500">
                            @everyone
                          </span>
                        )}
                      </div>
                    </section>

                    {/* Mutual Groups */}
                    {!isSelf && data && data.mutualGroups.length > 0 && (
                      <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-2.5">
                        <h3 className="text-xs font-semibold text-zinc-400 light:text-zinc-600 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5" />
                          <span>
                            {t('member.mutualGroups')} ({data.mutualGroups.length})
                          </span>
                        </h3>
                        <div className="space-y-2">
                          {data.mutualGroups.slice(0, 5).map((g) => (
                            <div
                              key={g.id}
                              className="flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-xl bg-[#1a1a1a] light:bg-zinc-200 overflow-hidden flex items-center justify-center shrink-0">
                                  {g.icon_url ? (
                                    <img
                                      src={g.icon_url}
                                      alt=""
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <span className="text-xs font-bold text-white light:text-zinc-800">
                                      {g.name.slice(0, 1).toUpperCase()}
                                    </span>
                                  )}
                                </div>
                                <span className="text-sm font-medium text-white light:text-zinc-900 truncate">
                                  {g.name}
                                </span>
                              </div>
                              <span className="text-xs text-zinc-500 font-mono-tabular shrink-0">
                                {g.member_count}
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Moderator Actions Section */}
                    {hasAnyModAction && perms && (
                      <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-2.5">
                        <h3 className="text-xs font-semibold text-zinc-400 light:text-zinc-600">
                          {t('mod.title')}
                        </h3>

                        <div className="grid grid-cols-2 gap-2">
                          {perms.canManage && (
                            <button
                              type="button"
                              onClick={() => setEditOpen(true)}
                              className="min-h-[44px] px-3 rounded-2xl bg-[#191919] light:bg-zinc-100 border border-[#2d2d2d] light:border-zinc-300 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                            >
                              <Settings2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('mod.manage')}</span>
                            </button>
                          )}

                          {perms.canVerify && (
                            <button
                              type="button"
                              disabled={busyAction === 'verify'}
                              onClick={() => void handleToggleVerify()}
                              className="min-h-[44px] px-3 rounded-2xl bg-[#191919] light:bg-zinc-100 border border-[#2d2d2d] light:border-zinc-300 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale disabled:opacity-50"
                            >
                              {busyAction === 'verify' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span className="truncate">
                                {member.is_verified
                                  ? t('mod.unverify')
                                  : t('mod.verifyMember')}
                              </span>
                            </button>
                          )}

                          {perms.canTimeout && (
                            <button
                              type="button"
                              onClick={() => {
                                setTimeoutMinutes(isMuted ? 0 : 10);
                                setModConfirm('timeout');
                              }}
                              className="min-h-[44px] px-3 rounded-2xl bg-[#191919] light:bg-zinc-100 border border-[#2d2d2d] light:border-zinc-300 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                            >
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {isMuted
                                  ? t('mod.removeTimeout')
                                  : t('mod.timeout')}
                              </span>
                            </button>
                          )}

                          {(perms.canManage || perms.canTimeout) && (
                            <button
                              type="button"
                              disabled={busyAction === 'restrict'}
                              onClick={() => void handleToggleRestrict()}
                              className="min-h-[44px] px-3 rounded-2xl bg-[#191919] light:bg-zinc-100 border border-[#2d2d2d] light:border-zinc-300 hover:border-white/35 light:hover:border-zinc-400 text-white light:text-zinc-900 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale disabled:opacity-50"
                            >
                              {busyAction === 'restrict' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span className="truncate">
                                {member.is_restricted ? t('mod.unrestrict') : t('mod.restrict')}
                              </span>
                            </button>
                          )}

                          {perms.canKick && (
                            <button
                              type="button"
                              onClick={() => setModConfirm('kick')}
                              className="min-h-[44px] px-3 rounded-2xl bg-red-500/10 border border-red-500/25 hover:border-red-500/55 text-red-400 light:text-red-600 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                            >
                              <UserMinus className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('mod.kick')}</span>
                            </button>
                          )}

                          {perms.canBan && (
                            <button
                              type="button"
                              onClick={() => setModConfirm('ban')}
                              className="col-span-2 min-h-[44px] px-3 rounded-2xl bg-red-500/12 border border-red-500/30 hover:border-red-500/60 text-red-400 light:text-red-600 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                            >
                              <Ban className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('mod.ban')}</span>
                            </button>
                          )}
                        </div>

                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => setReportOpen(true)}
                            className="w-full min-h-[42px] px-3 rounded-2xl bg-red-500/8 border border-red-500/20 hover:border-red-500/45 text-red-300 light:text-red-600 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                          >
                            <Flag className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('report.reportMember')}</span>
                          </button>
                        )}

                        {/* Inline Confirmation */}
                        <AnimatePresence>
                          {modConfirm && (
                            <motion.div
                              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={reducedMotion ? undefined : { opacity: 0, y: 4 }}
                              className="mt-2 p-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-100 border border-white/15 light:border-zinc-300 space-y-2.5"
                            >
                              <p className="text-xs font-semibold text-white light:text-zinc-900">
                                {modConfirm === 'timeout'
                                  ? t('mod.confirmTimeout', {
                                      name: profile.display_name,
                                    })
                                  : modConfirm === 'kick'
                                  ? t('mod.confirmKick', {
                                      name: profile.display_name,
                                    })
                                  : t('mod.confirmBan', {
                                      name: profile.display_name,
                                    })}
                              </p>

                              {modConfirm === 'timeout' && (
                                <div className="flex flex-wrap gap-1.5">
                                  {TIMEOUT_PRESETS.map((p) => (
                                    <button
                                      key={p.minutes}
                                      type="button"
                                      onClick={() => setTimeoutMinutes(p.minutes)}
                                      className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                                        timeoutMinutes === p.minutes
                                          ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                                          : 'bg-[#141414] light:bg-white text-zinc-300 light:text-zinc-700 border-[#292929] light:border-zinc-300'
                                      }`}
                                    >
                                      {p.label}
                                    </button>
                                  ))}
                                  {isMuted && (
                                    <button
                                      type="button"
                                      onClick={() => setTimeoutMinutes(0)}
                                      className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                                        timeoutMinutes === 0
                                          ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                                          : 'bg-[#141414] light:bg-white text-zinc-300 light:text-zinc-700 border-[#292929] light:border-zinc-300'
                                      }`}
                                    >
                                      {t('common.clear')}
                                    </button>
                                  )}
                                </div>
                              )}

                              {(modConfirm === 'timeout' || modConfirm === 'ban') && (
                                <input
                                  type="text"
                                  value={modReason}
                                  onChange={(e) => setModReason(e.target.value)}
                                  maxLength={200}
                                  placeholder={t('mod.reasonPlaceholder')}
                                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#141414] light:bg-white border border-[#2a2a2a] light:border-zinc-300 text-xs text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none"
                                />
                              )}

                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setModConfirm(null);
                                    setModReason('');
                                  }}
                                  className="min-h-[36px] px-3 rounded-xl border border-[#303030] light:border-zinc-300 text-xs text-zinc-300 light:text-zinc-700 cursor-pointer"
                                >
                                  {t('common.cancel')}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => void handleExecuteMod()}
                                  className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                                    modConfirm === 'kick' || modConfirm === 'ban'
                                      ? 'bg-red-600 text-white hover:bg-red-500'
                                      : 'bg-white text-black hover:bg-zinc-200 light:bg-zinc-900 light:text-white'
                                  }`}
                                >
                                  {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                  <span>{t('common.confirm')}</span>
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </section>
                    )}
                  </>
                ) : null}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {editOpen && data && (
        <EditMemberModal
          open={editOpen}
          onClose={() => setEditOpen(false)}
          groupId={groupId}
          member={data.member}
          availableRoles={data.availableRoles}
          permissions={data.permissions}
          reducedMotion={reducedMotion}
          onSaved={async () => {
            await loadMember();
            await onMemberUpdated?.();
          }}
          onMemberRemoved={async () => {
            await onMemberUpdated?.();
            onClose();
          }}
        />
      )}

      {reportOpen && profile && (
        <ReportModal
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          groupId={groupId}
          currentUserId={currentUser.id}
          targetType="user"
          targetUserId={userId}
          targetLabel={member?.nickname || profile.display_name}
          reducedMotion={reducedMotion}
        />
      )}
    </>
  );
};

