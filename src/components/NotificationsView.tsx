import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AtSign,
  BarChart2,
  Bell,
  Check,
  CheckCheck,
  Gift,
  Info,
  MessageSquare,
  Radio,
  Settings,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { LoadingSpinner } from './LoadingSpinner';
import { PollIconDisplay } from './polls/PollIconDisplay';
import { dedupeById } from '../lib/dedupe';
import { formatRelativeTime } from '../lib/validation';
import { useI18n } from '../lib/i18n';
import type { AppNotification, DmMessageRequest } from '../types/flick';

type NotifCategory =
  | 'all'
  | 'polls'
  | 'messages'
  | 'message_requests'
  | 'friend_requests'
  | 'group_invitations'
  | 'mentions'
  | 'system';

interface NotificationsViewProps {
  notifications: AppNotification[];
  dmRequests?: DmMessageRequest[];
  reducedMotion: boolean;
  loading?: boolean;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onOpenEntity: (notif: AppNotification) => void;
  onOpenPreferences: () => void;
  onAcceptFriendFromNotif: (friendshipId: string, notifId: string) => Promise<void>;
  onDeclineFriendFromNotif: (friendshipId: string, notifId: string) => Promise<void>;
  onAcceptGroupInvite?: (token: string, notifId: string, groupId?: string | null) => Promise<void>;
  onDeclineGroupInvite?: (token: string, notifId: string, groupId?: string | null) => Promise<void>;
  onRespondDmRequest?: (
    requestId: string,
    action: 'accept' | 'decline' | 'block'
  ) => Promise<void>;
}

const CATEGORIES: Array<{ id: NotifCategory; labelKey: string; fallbackLabel?: string }> = [
  { id: 'all', labelKey: 'notif.all' },
  { id: 'polls', labelKey: 'notif.polls', fallbackLabel: 'Polls' },
  { id: 'messages', labelKey: 'notif.messages' },
  { id: 'message_requests', labelKey: 'notif.messageRequests', fallbackLabel: 'Message Requests' },
  { id: 'friend_requests', labelKey: 'notif.friendRequests' },
  { id: 'group_invitations', labelKey: 'notif.groupInvitations' },
  { id: 'mentions', labelKey: 'notif.mentions' },
  { id: 'system', labelKey: 'notif.system' },
];

function extractInviteTokenFromNotif(notif: AppNotification): string | null {
  if (notif.metadata?.invite_token) return notif.metadata.invite_token;
  const codeMatch = notif.body.match(/\[code:([^\]]+)\]/i);
  if (codeMatch?.[1]) return codeMatch[1].trim();
  const tokenMatch = notif.body.match(/\bFLK-[A-Z0-9]{6,32}\b/i);
  if (tokenMatch?.[0]) return tokenMatch[0].trim();
  return null;
}

function cleanNotifBody(body: string): string {
  return body.replace(/\s*\[code:[^\]]+\]/gi, '').trim();
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  dmRequests = [],
  reducedMotion,
  loading = false,
  onMarkRead,
  onMarkAllRead,
  onClearAll,
  onOpenEntity,
  onOpenPreferences,
  onAcceptFriendFromNotif,
  onDeclineFriendFromNotif,
  onAcceptGroupInvite,
  onDeclineGroupInvite,
  onRespondDmRequest,
}) => {
  const { t } = useI18n();
  const [category, setCategory] = useState<NotifCategory>('all');
  const [busyNotifId, setBusyNotifId] = useState<string | null>(null);
  const [busyDmReqId, setBusyDmReqId] = useState<string | null>(null);
  const [resolvedInviteState, setResolvedInviteState] = useState<Record<string, 'accepted' | 'declined'>>({});
  const [inlineError, setInlineError] = useState<string | null>(null);

  const pendingDmRequests = useMemo(
    () => dedupeById(dmRequests).filter((r) => r.status === 'pending'),
    [dmRequests]
  );

  const filtered = useMemo(() => {
    if (category === 'message_requests') return [];
    return dedupeById(
      notifications.filter((n) => {
        // Hide completed poll notifications from the active notification view without deleting poll/history
        if (
          (n.type === 'poll' || n.type === 'poll_announcement') &&
          Boolean(n.metadata?.poll_completed)
        ) {
          return false;
        }
        if (category === 'all') return true;
        if (category === 'polls')
          return n.type === 'poll' || n.type === 'poll_announcement';
        if (category === 'messages') return n.type === 'dm_message';
        if (category === 'friend_requests')
          return n.type === 'friend_request' || n.type === 'friend_accepted';
        if (category === 'group_invitations') return n.type === 'group_invite';
        if (category === 'mentions') return n.type === 'mention';
        if (category === 'system')
          return (
            n.type === 'system' ||
            n.type === 'group_role' ||
            n.type === 'voice_started' ||
            n.type === 'gift_received' ||
            n.type === 'announcement'
          );
        return true;
      })
    );
  }, [notifications, category]);

  const getIcon = (type: AppNotification['type']) => {
    switch (type) {
      case 'poll':
      case 'poll_announcement':
        return <BarChart2 className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'gift_received':
        return <Gift className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'friend_request':
        return <UserPlus className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'friend_accepted':
        return <UserCheck className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'group_invite':
        return <Users className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'mention':
        return <AtSign className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'voice_started':
        return <Radio className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'group_role':
        return <Shield className="w-4 h-4 text-[#B3B3B3] light:text-[#555555]" />;
      case 'system':
      case 'announcement':
        return <Info className="w-4 h-4 text-[#B3B3B3] light:text-[#555555]" />;
      default:
        return <MessageSquare className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
    }
  };

  const runNotifAction = async (notifId: string, fn: () => Promise<void>) => {
    if (busyNotifId) return;
    setBusyNotifId(notifId);
    setInlineError(null);
    try {
      await fn();
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to complete action.');
    } finally {
      setBusyNotifId(null);
    }
  };

  return (
    <div className="h-full smooth-scroll-y px-4 sm:px-8 py-6 pb-28 lg:pb-8 bg-black light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] transition-colors duration-200">
      <div className="max-w-3xl mx-auto space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#292929] light:border-black/10 pb-4">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" showWordmark={false} />
            <div>
              <h1 className="font-display text-2xl font-bold tracking-wide">
                {t('notif.title')}
              </h1>
              <p className="text-xs text-[#B3B3B3] light:text-[#555555] mt-0.5">
                {t('notif.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {notifications.some((n) => !n.is_read) && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="min-h-[38px] px-3 rounded-xl bg-[#111111] light:bg-white border border-[#292929] light:border-black/15 hover:border-white/40 light:hover:border-black/35 text-xs font-medium flex items-center gap-1.5 cursor-pointer press-scale"
              >
                <CheckCheck className="w-4 h-4" />
                {t('notif.markAllRead')}
              </button>
            )}

            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => void onClearAll()}
                className="min-h-[38px] px-3 rounded-xl bg-[#111111] light:bg-white border border-[#292929] light:border-black/15 hover:border-white/45 light:hover:border-black/35 text-xs font-medium text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] flex items-center gap-1.5 cursor-pointer press-scale"
              >
                <Trash2 className="w-4 h-4" />
                {t('notif.clear')}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenPreferences}
              aria-label={t('notif.preferences')}
              className="min-h-[38px] px-3 rounded-xl bg-[#111111] light:bg-white border border-[#292929] light:border-black/15 hover:border-white/40 light:hover:border-black/35 text-xs font-medium text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] flex items-center gap-1.5 cursor-pointer press-scale"
            >
              <Settings className="w-4 h-4" />
              {t('notif.preferences')}
            </button>
          </div>
        </header>

        {/* Categories Bar */}
        <div className="flex items-center gap-1.5 smooth-scroll-x pb-1">
          {CATEGORIES.map((c) => {
            const active = category === c.id;
            const rawLabel = t(c.labelKey);
            const label =
              rawLabel === c.labelKey && c.fallbackLabel ? c.fallbackLabel : rawLabel;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-white border-white text-black light:bg-[#0A0A0A] light:border-[#0A0A0A] light:text-white'
                    : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white light:bg-white light:border-black/12 light:text-[#555555] light:hover:text-[#0A0A0A]'
                }`}
              >
                <span>{label}</span>
                {c.id === 'message_requests' && pendingDmRequests.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] font-bold">
                    {pendingDmRequests.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {inlineError && (
          <div
            role="alert"
            className="p-3 rounded-2xl bg-[#1A1214] border border-[#DC2626]/40 text-xs text-white flex items-center justify-between gap-2"
          >
            <span>{inlineError}</span>
            <button
              type="button"
              onClick={() => setInlineError(null)}
              aria-label="Dismiss error"
              className="cursor-pointer opacity-75 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* DM Message Requests Section */}
        {onRespondDmRequest &&
          (category === 'all' || category === 'messages' || category === 'message_requests') &&
          pendingDmRequests.length > 0 && (
            <section aria-label="Message Requests" className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA] light:text-zinc-600">
                  Message Requests ({pendingDmRequests.length})
                </h2>
              </div>
              {pendingDmRequests.map((req) => {
                const isBusy = busyDmReqId === req.id;
                const senderName =
                  req.sender?.display_name || req.sender?.username || 'Player';
                return (
                  <article
                    key={req.id}
                    className="p-4 rounded-[20px] bg-[#141418] light:bg-white border border-white/25 light:border-black/15 flex items-start gap-3.5"
                  >
                    <Avatar
                      src={req.sender?.avatar_url}
                      name={senderName}
                      size="md"
                      decorationId={req.sender?.equipped_decoration_id}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{senderName}</p>
                          {req.sender?.username && (
                            <p className="text-[11px] text-[#9E9EA8] light:text-zinc-500 font-mono-tabular truncate">
                              @{req.sender.username}
                            </p>
                          )}
                        </div>
                        <span className="text-[11px] font-mono-tabular text-[#777777] light:text-[#666666] shrink-0">
                          {formatRelativeTime(req.created_at)}
                        </span>
                      </div>
                      {req.initial_message && (
                        <p className="text-xs text-[#D4D4D8] light:text-zinc-700 mt-1.5 leading-relaxed">
                          &ldquo;{req.initial_message}&rdquo;
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (busyDmReqId) return;
                            setBusyDmReqId(req.id);
                            setInlineError(null);
                            void onRespondDmRequest(req.id, 'accept')
                              .catch((err) =>
                                setInlineError(
                                  err instanceof Error ? err.message : 'Unable to accept message request.'
                                )
                              )
                              .finally(() => setBusyDmReqId(null));
                          }}
                          className="min-h-[34px] px-3.5 rounded-lg fc-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isBusy && <LoadingSpinner size="xs" inverted />}
                          <span>Accept</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (busyDmReqId) return;
                            setBusyDmReqId(req.id);
                            setInlineError(null);
                            void onRespondDmRequest(req.id, 'decline')
                              .catch((err) =>
                                setInlineError(
                                  err instanceof Error ? err.message : 'Unable to decline message request.'
                                )
                              )
                              .finally(() => setBusyDmReqId(null));
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/15 text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] text-xs cursor-pointer disabled:opacity-50"
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (busyDmReqId) return;
                            setBusyDmReqId(req.id);
                            setInlineError(null);
                            void onRespondDmRequest(req.id, 'block')
                              .catch((err) =>
                                setInlineError(
                                  err instanceof Error ? err.message : 'Unable to block sender.'
                                )
                              )
                              .finally(() => setBusyDmReqId(null));
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#FF5555] light:text-[#DC2626] hover:bg-[#DC2626]/25 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Block
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          )}

        {loading ? (
          <div className="py-16 flex justify-center">
            <LoadingSpinner size="lg" label="Loading notifications" />
          </div>
        ) : filtered.length === 0 &&
          !(
            (category === 'all' || category === 'messages' || category === 'message_requests') &&
            pendingDmRequests.length > 0
          ) ? (
          <div className="py-16 text-center rounded-[24px] bg-[#111111] light:bg-white border border-[#292929] light:border-black/10 space-y-2">
            <Bell className="w-8 h-8 text-[#777777] mx-auto" />
            <p className="font-display text-base font-semibold">
              {category === 'message_requests' ? 'No pending message requests' : t('notif.caughtUp')}
            </p>
            <p className="text-xs text-[#B3B3B3] light:text-[#555555]">
              {category === 'message_requests'
                ? 'Incoming message requests from server members will appear here.'
                : t('notif.caughtUpBody')}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((notif, idx) => {
              const isBusy = busyNotifId === notif.id;
              const isPollNotif = notif.type === 'poll' || notif.type === 'poll_announcement';
              if (isPollNotif) {
                const pollTitle = String(notif.metadata?.poll_title || notif.title);
                const pollDesc = String(notif.metadata?.poll_description || cleanNotifBody(notif.body));
                const pollEmoji = String(notif.metadata?.poll_icon || '📊');
                const pollIconUrl =
                  typeof notif.metadata?.poll_icon_url === 'string'
                    ? notif.metadata.poll_icon_url
                    : null;
                const pollTotalVotes = Number(notif.metadata?.poll_total_votes ?? 0);
                return (
                  <motion.article
                    key={notif.id}
                    initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.18,
                      delay: reducedMotion ? 0 : Math.min(idx * 0.03, 0.2),
                    }}
                    className={`p-4 rounded-[20px] border transition-colors ${
                      notif.is_read
                        ? 'bg-[#111111] border-[#292929] light:bg-white light:border-black/10'
                        : 'bg-[#141414] border-white/45 light:bg-white light:border-[#0A0A0A]/45'
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <PollIconDisplay
                        iconEmoji={pollEmoji}
                        iconUrl={pollIconUrl}
                        alt={pollTitle}
                        sizeClass="w-12 h-12 rounded-2xl"
                        textClass="text-2xl"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-sm font-bold text-white light:text-[#0A0A0A] truncate flex items-center gap-2">
                            {!notif.is_read && (
                              <span className="w-2 h-2 rounded-full bg-white light:bg-[#0A0A0A] shrink-0" />
                            )}
                            <span className="truncate">{pollTitle}</span>
                          </h2>
                          <span className="text-[11px] font-mono-tabular text-[#777777] light:text-[#666666] shrink-0">
                            {formatRelativeTime(notif.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-[#B3B3B3] light:text-[#555555] mt-1 leading-relaxed">
                          {pollDesc}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 light:border-black/10 pt-2.5">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-white/85 light:text-[#222222]">
                            <BarChart2 className="w-3.5 h-3.5" />
                            Total Votes: {pollTotalVotes}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              void onMarkRead(notif.id);
                              onOpenEntity(notif);
                            }}
                            className="min-h-[34px] px-4 rounded-xl bg-white text-black light:bg-[#0A0A0A] light:text-white text-xs font-extrabold uppercase tracking-wide hover:opacity-90 cursor-pointer press-scale"
                          >
                            VOTE NOW
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.article>
                );
              }
              const isGroupInvite = notif.type === 'group_invite';
              const inviteToken = isGroupInvite ? extractInviteTokenFromNotif(notif) : null;
              const inviteGroupId = notif.metadata?.group_id || notif.entity_id || null;
              const groupIconUrl = notif.metadata?.group_icon_url || null;
              const groupName = notif.metadata?.group_name || notif.title;
              const inviterName = notif.actor?.display_name || notif.metadata?.inviter_name || null;
              const inviteStatus =
                resolvedInviteState[notif.id] || notif.metadata?.invite_status || null;

              return (
                <motion.article
                  key={notif.id}
                  initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.18,
                    delay: reducedMotion ? 0 : Math.min(idx * 0.03, 0.2),
                  }}
                  className={`p-4 rounded-[20px] border transition-colors ${
                    notif.is_read
                      ? 'bg-[#111111] border-[#292929] light:bg-white light:border-black/10'
                      : 'bg-[#181818] border-white/40 light:bg-white light:border-[#0A0A0A]/40'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    {isGroupInvite && groupIconUrl ? (
                      <div className="relative shrink-0">
                        <img
                          src={groupIconUrl}
                          alt={groupName}
                          className="w-11 h-11 rounded-xl object-cover border border-white/15"
                        />
                        {notif.actor && (
                          <div className="absolute -bottom-1 -right-1 rounded-full ring-2 ring-[#181818]">
                            <Avatar
                              src={notif.actor.avatar_url}
                              name={notif.actor.display_name}
                              size="xs"
                            />
                          </div>
                        )}
                      </div>
                    ) : notif.actor ? (
                      <Avatar
                        src={notif.actor.avatar_url}
                        name={notif.actor.display_name}
                        size="md"
                        decorationId={notif.actor.equipped_decoration_id}
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/12 flex items-center justify-center shrink-0">
                        {getIcon(notif.type)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold truncate flex items-center gap-2">
                          {!notif.is_read && (
                            <span className="w-2 h-2 rounded-full bg-white light:bg-[#0A0A0A] shrink-0" />
                          )}
                          <span className="truncate">
                            {isGroupInvite
                              ? groupName
                              : notif.type === 'friend_accepted' && notif.actor?.display_name
                              ? notif.actor.display_name
                              : notif.title}
                          </span>
                        </h2>
                        <span className="text-[11px] font-mono-tabular text-[#777777] light:text-[#666666] shrink-0">
                          {formatRelativeTime(notif.created_at)}
                        </span>
                      </div>

                      {isGroupInvite && inviterName && (
                        <p className="text-[11px] font-medium text-white/85 light:text-[#222222] mt-0.5">
                          Invited by {inviterName}
                        </p>
                      )}

                      <p className="text-xs text-[#B3B3B3] light:text-[#555555] mt-1 leading-relaxed">
                        {notif.type === 'friend_accepted'
                          ? t('notif.friendRequestAccepted')
                          : cleanNotifBody(notif.body)}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {notif.type === 'friend_request' && notif.entity_id && !notif.is_read && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void runNotifAction(notif.id, () =>
                                  onAcceptFriendFromNotif(notif.entity_id!, notif.id)
                                )
                              }
                              className="min-h-[34px] px-3 rounded-lg fc-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {isBusy && <LoadingSpinner size="xs" inverted />}
                              <span>{t('notif.accept')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void runNotifAction(notif.id, () =>
                                  onDeclineFriendFromNotif(notif.entity_id!, notif.id)
                                )
                              }
                              className="min-h-[34px] px-3 rounded-lg bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/15 text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] text-xs cursor-pointer disabled:opacity-50"
                            >
                              {t('notif.reject')}
                            </button>
                          </>
                        )}

                        {isGroupInvite && (
                          <>
                            {inviteStatus === 'accepted' ? (
                              <span className="min-h-[34px] px-3 rounded-lg bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5">
                                <Check className="w-3.5 h-3.5" />
                                <span>Joined</span>
                              </span>
                            ) : inviteStatus === 'declined' ? (
                              <span className="min-h-[34px] px-3 rounded-lg bg-black border border-[#292929] text-xs text-[#888888] inline-flex items-center">
                                Declined
                              </span>
                            ) : (
                              <>
                                {(inviteToken || inviteGroupId) && onAcceptGroupInvite && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void runNotifAction(notif.id, async () => {
                                        await onAcceptGroupInvite(
                                          inviteToken || inviteGroupId!,
                                          notif.id,
                                          inviteGroupId
                                        );
                                        setResolvedInviteState((prev) => ({
                                          ...prev,
                                          [notif.id]: 'accepted',
                                        }));
                                      })
                                    }
                                    className="min-h-[34px] px-3.5 rounded-lg fc-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy && <LoadingSpinner size="xs" inverted />}
                                    <span>Accept</span>
                                  </button>
                                )}
                                {onDeclineGroupInvite && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void runNotifAction(notif.id, async () => {
                                        await onDeclineGroupInvite(
                                          inviteToken || inviteGroupId || 'invite',
                                          notif.id,
                                          inviteGroupId
                                        );
                                        setResolvedInviteState((prev) => ({
                                          ...prev,
                                          [notif.id]: 'declined',
                                        }));
                                      })
                                    }
                                    className="min-h-[34px] px-3 rounded-lg bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/15 text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] text-xs cursor-pointer disabled:opacity-50"
                                  >
                                    Decline
                                  </button>
                                )}
                              </>
                            )}
                          </>
                        )}

                        {notif.type === 'friend_accepted' && (notif.actor_id || notif.entity_id) && (
                          <button
                            type="button"
                            onClick={() => {
                              void onMarkRead(notif.id);
                              onOpenEntity(notif);
                            }}
                            className="min-h-[34px] px-3.5 rounded-lg bg-[#18181D] light:bg-[#F1F1F4] hover:bg-[#222229] light:hover:bg-[#E4E4EA] border border-white/25 light:border-black/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>{t('home.message')}</span>
                          </button>
                        )}

                        {(notif.type === 'gift_received' ||
                          (notif.type === 'system' &&
                            notif.title.toLowerCase().includes('gift'))) && (
                          <button
                            type="button"
                            onClick={() => {
                              void onMarkRead(notif.id);
                              onOpenEntity(notif);
                            }}
                            className="min-h-[34px] px-3.5 rounded-lg bg-white text-black light:bg-[#0A0A0A] light:text-white hover:opacity-90 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-opacity"
                          >
                            <Gift className="w-3.5 h-3.5" />
                            <span>{t('notif.openGift')}</span>
                          </button>
                        )}

                        {(notif.type === 'dm_message' ||
                          notif.type === 'group_invite' ||
                          notif.type === 'mention' ||
                          notif.type === 'voice_started' ||
                          notif.type === 'group_role') &&
                          (notif.entity_id || inviteToken) && (
                            <button
                              type="button"
                              onClick={() => {
                                void onMarkRead(notif.id);
                                onOpenEntity(notif);
                              }}
                              className="min-h-[34px] px-3 rounded-lg bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/15 hover:border-white/45 light:hover:border-black/35 text-xs font-medium cursor-pointer press-scale"
                            >
                              {t('common.open')}
                            </button>
                          )}

                        {!notif.is_read && (
                          <button
                            type="button"
                            onClick={() => void onMarkRead(notif.id)}
                            className="min-h-[34px] px-2.5 text-xs text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] cursor-pointer"
                          >
                            {t('notif.markAsRead')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
