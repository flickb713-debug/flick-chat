import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BadgeCheck,
  Ban,
  CalendarPlus,
  Check,
  Copy,
  Flag,
  Forward,
  Hash,
  Loader2,
  Lock,
  MessageSquare,
  Search,
  Send,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { ProfileEffectOverlay } from './ProfileEffectOverlay';
import { BrandLogo } from './BrandLogo';
import {
  isSafeMediaUrl,
  sanitizeUsernameSearchQuery,
  validateUsernameSearchQuery,
} from '../lib/validation';
import { extractApiErrorMessage } from '../services/flickApi';
import type { Conversation, Friendship, Message, Profile } from '../types/flick';

function shuffleProfiles(list: Profile[]): Profile[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  reducedMotion: boolean;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  reducedMotion,
  children,
}) => {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#0A0A0C] border border-white/[0.08] overflow-hidden"
          >
            <div className="sm:hidden w-10 h-1 bg-[#292929] rounded-full mx-auto mt-3" />
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">{title}</h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#B3B3B3] hover:text-white hover:bg-[#181818] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 smooth-scroll-y">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface AddFriendModalProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  currentUserId: string;
  friendships: Friendship[];
  onSearchUsername: (query: string) => Promise<Profile[]>;
  onFetchRecommended: (userId: string) => Promise<Profile[]>;
  onSendRequest: (targetUserId: string) => Promise<void>;
  onRespondRequest: (friendshipId: string, action: 'accepted' | 'declined') => Promise<void>;
  onOpenFriendProfile?: (profile: Profile) => void;
  onOpenAllFriends?: () => void;
  onOpenAllRequests?: () => void;
  onStartDm?: (userId: string) => Promise<void>;
}

function formatPresenceStatusLabel(profile: Profile): string {
  if (!profile.show_online_status) return 'Offline';
  switch (profile.status) {
    case 'online':
      return 'Online';
    case 'away':
      return 'Away';
    case 'dnd':
      return 'Do Not Disturb';
    default:
      return 'Offline';
  }
}

export const AddFriendModal: React.FC<AddFriendModalProps> = ({
  open,
  onClose,
  reducedMotion,
  currentUserId,
  friendships,
  onSearchUsername,
  onFetchRecommended,
  onSendRequest,
  onRespondRequest,
  onOpenFriendProfile,
  onOpenAllFriends,
  onOpenAllRequests,
  onStartDm,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [recommended, setRecommended] = useState<Profile[]>([]);
  const [loadingRecommended, setLoadingRecommended] = useState(false);
  const [sendingIds, setSendingIds] = useState<Set<string>>(new Set());
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [justSentName, setJustSentName] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);
  const fetchRecommendedRef = React.useRef(onFetchRecommended);
  fetchRecommendedRef.current = onFetchRecommended;

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      setFeedback(null);
      setSendingIds(new Set());
      setSentIds(new Set());
      setJustSentName(null);
      return;
    }
    let isMounted = true;
    setLoadingRecommended(true);
    fetchRecommendedRef.current(currentUserId)
      .then((list) => {
        if (isMounted) {
          setRecommended(shuffleProfiles(list.filter((p) => p.id !== currentUserId)));
        }
      })
      .catch(() => {
        if (isMounted) setRecommended([]);
      })
      .finally(() => {
        if (isMounted) setLoadingRecommended(false);
      });
    return () => {
      isMounted = false;
    };
  }, [open, currentUserId]);

  useEffect(() => {
    if (!open) return;
    const cleaned = sanitizeUsernameSearchQuery(query);
    if (!cleaned) {
      setResults([]);
      setFeedback((prev) => (prev?.type === 'success' ? prev : null));
      return;
    }
    if (cleaned.length < 2 || validateUsernameSearchQuery(cleaned)) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      onSearchUsername(cleaned)
        .then((found) => {
          if (cancelled) return;
          const others = found.filter((p) => p.id !== currentUserId);
          setResults(others);
          setFeedback(null);
        })
        .catch(() => {
          // Live suggestions fail quietly; explicit submit displays full feedback
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, currentUserId, onSearchUsername]);

  const acceptedFriends = friendships.filter(
    (f) => f.status === 'accepted' && f.peer
  );

  const incoming = friendships.filter(
    (f) => f.status === 'pending' && f.addressee_id === currentUserId
  );

  const onlineFriendsCount = acceptedFriends.filter(
    (f) => f.peer && f.peer.show_online_status && f.peer.status === 'online'
  ).length;

  const onlineDiscoveredCount = recommended.filter(
    (p) => p.show_online_status && p.status === 'online'
  ).length;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeUsernameSearchQuery(query);
    const validationErr = validateUsernameSearchQuery(cleaned);
    if (validationErr) {
      setResults([]);
      setFeedback({ text: validationErr, type: 'error' });
      return;
    }
    setSearching(true);
    setFeedback(null);
    setJustSentName(null);
    try {
      const found = await onSearchUsername(cleaned);
      const others = found.filter((p) => p.id !== currentUserId);
      setResults(others);
      if (others.length === 0) {
        const matchedSelf = found.some((p) => p.id === currentUserId);
        setFeedback({
          text: matchedSelf
            ? 'That is your own FLICK CHAT account.'
            : 'No player found with that username.',
          type: 'info',
        });
      }
    } catch (err) {
      setFeedback({ text: extractApiErrorMessage(err, 'Search failed.'), type: 'error' });
    } finally {
      setSearching(false);
    }
  };

  const handleSend = async (player: Profile) => {
    if (sendingIds.has(player.id) || sentIds.has(player.id)) return;
    setSendingIds((prev) => new Set(prev).add(player.id));
    setFeedback(null);
    try {
      await onSendRequest(player.id);
      setSentIds((prev) => new Set(prev).add(player.id));
      setJustSentName(player.display_name);
      setFeedback({ text: `Friend Request Sent to ${player.display_name}`, type: 'success' });
    } catch (err) {
      setFeedback({ text: extractApiErrorMessage(err, 'Unable to send friend request.'), type: 'error' });
    } finally {
      setSendingIds((prev) => {
        const next = new Set(prev);
        next.delete(player.id);
        return next;
      });
    }
  };

  const renderRelationshipActions = (player: Profile, compact = false) => {
    const existing = friendships.find(
      (f) => f.requester_id === player.id || f.addressee_id === player.id
    );
    const isSent = sentIds.has(player.id);
    const isSending = sendingIds.has(player.id);
    const isFriend = existing?.status === 'accepted';
    const isIncomingPending = existing?.status === 'pending' && existing.addressee_id === currentUserId;
    const isOutgoingPending =
      (existing?.status === 'pending' && existing.requester_id === currentUserId) || isSent;
    const isBlocked = existing?.status === 'blocked';

    if (isFriend) {
      return (
        <button
          type="button"
          onClick={() => {
            if (onStartDm) {
              onClose();
              void onStartDm(player.id);
            }
          }}
          className="min-h-[40px] px-4 rounded-xl bg-[#121216] hover:bg-[#1C1C22] border border-white/[0.08] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
        >
          <MessageSquare className="w-4 h-4 text-white" />
          <span>Message</span>
        </button>
      );
    }

    if (isIncomingPending && existing) {
      return (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void onRespondRequest(existing.id, 'accepted')}
            className="min-h-[38px] px-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer press-scale"
          >
            Accept
          </button>
          <button
            type="button"
            onClick={() => void onRespondRequest(existing.id, 'declined')}
            className="min-h-[38px] px-2.5 rounded-xl bg-[#18181C] border border-white/[0.08] text-[#9E9EA8] hover:text-white text-xs cursor-pointer press-scale"
          >
            Reject
          </button>
        </div>
      );
    }

    if (isOutgoingPending) {
      return (
        <motion.span
          initial={reducedMotion ? false : { opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="inline-flex items-center gap-1.5 text-xs text-white font-medium px-3 py-2 rounded-xl bg-[#18181C] border border-[#DC2626]/40"
        >
          <Check className="w-3.5 h-3.5 text-[#DC2626]" />
          <span>Request Sent</span>
        </motion.span>
      );
    }

    if (isBlocked) {
      return (
        <span className="text-xs text-[#71717A] px-2.5 py-1 rounded-lg bg-[#18181C] border border-white/[0.08]">
          Blocked
        </span>
      );
    }

    return (
      <button
        type="button"
        disabled={isSending}
        onClick={() => void handleSend(player)}
        className={`${
          compact ? 'min-h-[40px] px-3.5' : 'min-h-[40px] px-4'
        } rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer press-scale disabled:opacity-55 transition-colors`}
      >
        <UserPlus className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        <span>{isSending ? 'Sending...' : 'Add Friend'}</span>
      </button>
    );
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Add Friends" reducedMotion={reducedMotion}>
      <div className="space-y-5 pb-2">
        {/* Cinematic Header with Anime Shark Logo */}
        <div className="flex flex-col items-center text-center space-y-2.5 pb-3 border-b border-white/[0.08]">
          <BrandLogo size="md" layout="stacked" />
          <h3 className="font-display text-xl font-bold text-white">Add Friends</h3>
          <p className="text-xs text-[#9E9EA8] max-w-sm">
            Connect with teammates and gaming squads instantly by username.
          </p>
        </div>

        {/* Search Form with @ Icon */}
        <form onSubmit={handleSearch} className="space-y-3">
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono-tabular text-[#9E9EA8] font-bold">
              @
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by username"
              className="w-full min-h-[48px] pl-10 pr-24 rounded-2xl bg-[#050505] border border-white/[0.08] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
            />
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[38px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold cursor-pointer press-scale disabled:opacity-45"
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </div>
        </form>

        <AnimatePresence>
          {justSentName && (
            <motion.div
              key={justSentName}
              initial={reducedMotion ? false : { opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="p-3.5 rounded-2xl bg-gradient-to-r from-[#DC2626]/20 via-[#111113] to-[#10B981]/15 border border-[#DC2626]/45 text-xs text-white flex items-center gap-2.5 shadow-lg"
            >
              <span className="w-6 h-6 rounded-full bg-[#DC2626] flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5 text-white" />
              </span>
              <div>
                <p className="font-semibold text-white">Friend Request Sent</p>
                <p className="text-[11px] text-[#C4C4CC]">
                  Waiting for {justSentName} to accept your request.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {feedback && !justSentName && (
          <div
            className={`p-3.5 rounded-2xl text-xs flex items-center gap-2.5 border ${
              feedback.type === 'success'
                ? 'bg-[#10B981]/10 border-[#10B981]/40 text-[#6EE7B7]'
                : feedback.type === 'error'
                ? 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#EF4444]'
                : 'bg-[#121215] border-white/[0.08] text-[#C4C4CC]'
            }`}
          >
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Search Results */}
        {results.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs font-display font-bold uppercase tracking-wider text-[#9E9EA8]">
              Search Results ({results.length})
            </p>
            <div className="space-y-3">
              {results.map((player) => {
                const effectiveStatus = player.show_online_status ? player.status : 'offline';
                return (
                  <div
                    key={player.id}
                    className="rounded-2xl bg-[#101014] border border-white/[0.08] overflow-hidden shadow-xl"
                  >
                    {isSafeMediaUrl(player.banner_url) ? (
                      <div className="h-20 w-full overflow-hidden bg-[#050505]">
                        <img
                          src={player.banner_url!}
                          alt="Banner"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="h-16 w-full bg-gradient-to-r from-[#18181D] via-[#08080A] to-[#DC2626]/20" />
                    )}

                    <div className="p-4 flex items-center justify-between gap-3 -mt-6 relative z-10">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="rounded-full p-1 bg-[#101014] shadow-lg">
                          <Avatar
                            src={player.avatar_url}
                            name={player.display_name}
                            size="lg"
                            shape="circle"
                            status={effectiveStatus}
                            showStatus
                            decorationId={player.equipped_decoration_id}
                          />
                        </div>
                        <div className="min-w-0 pt-3">
                          <p className="text-sm font-semibold text-white truncate">{player.display_name}</p>
                          <p className="text-xs font-mono-tabular text-[#9E9EA8] truncate">
                            {player.username ? `@${player.username} · ` : ''}
                            <span className={effectiveStatus === 'online' ? 'text-[#10B981]' : 'text-[#71717A]'}>
                              {formatPresenceStatusLabel(player)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-3">
                        {renderRelationshipActions(player, false)}

                        <button
                          type="button"
                          onClick={() => onOpenFriendProfile?.(player)}
                          aria-label={`View profile of ${player.display_name}`}
                          className="min-h-[40px] w-10 rounded-xl bg-[#18181C] hover:bg-[#222229] border border-white/[0.08] hover:border-[#DC2626]/50 text-[#9E9EA8] hover:text-white flex items-center justify-center cursor-pointer press-scale"
                        >
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Two Rounded Summary Cards Above Discover: Friends & Friend Requests */}
        <section
          aria-label="Friends and Requests summary"
          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          {/* Friends Card */}
          <div className="rounded-2xl bg-[#101014] border border-white/[0.08] p-4 flex flex-col justify-between gap-3.5 hover:border-[#DC2626]/40 transition-colors">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-xl bg-[#DC2626]/15 border border-[#DC2626]/35 flex items-center justify-center text-[#DC2626] shrink-0">
                    <Users className="w-4 h-4" />
                  </span>
                  <h4 className="font-display text-sm font-bold text-white">Friends</h4>
                </div>
                <p className="mt-2 text-xs font-mono-tabular text-[#A1A1AA]">
                  <span className="text-white font-semibold">{onlineFriendsCount}</span>{' '}
                  {onlineFriendsCount === 1 ? 'friend online' : 'friends online'}
                </p>
              </div>

              {acceptedFriends.length > 0 && (
                <div className="flex items-center -space-x-2 shrink-0" aria-label="Friend avatars">
                  {acceptedFriends.slice(0, 2).map((f) => (
                    <div
                      key={f.id}
                      className="rounded-full ring-2 ring-[#101014]"
                      title={f.peer?.display_name}
                    >
                      <Avatar
                        src={f.peer?.avatar_url}
                        name={f.peer?.display_name || 'Friend'}
                        size="sm"
                        shape="circle"
                        status={f.peer?.show_online_status ? f.peer?.status : 'offline'}
                        showStatus
                        decorationId={f.peer?.equipped_decoration_id}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAllFriends?.();
              }}
              className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#18181D] hover:bg-[#DC2626] border border-white/[0.08] hover:border-[#DC2626] text-xs font-semibold text-white flex items-center justify-between cursor-pointer press-scale transition-colors"
            >
              <span>See All Friends</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Friend Requests Card */}
          <div className="rounded-2xl bg-[#101014] border border-white/[0.08] p-4 flex flex-col justify-between gap-3.5 hover:border-[#DC2626]/40 transition-colors">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-xl bg-[#DC2626]/15 border border-[#DC2626]/35 flex items-center justify-center text-[#DC2626] shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </span>
                  <h4 className="font-display text-sm font-bold text-white">Friend Requests</h4>
                </div>
                <p className="mt-2 text-xs font-mono-tabular text-[#A1A1AA]">
                  <span className="text-white font-semibold">{incoming.length}</span>{' '}
                  {incoming.length === 1 ? 'pending request' : 'pending requests'}
                </p>
              </div>

              {incoming.length > 0 && (
                <div className="flex items-center -space-x-2 shrink-0" aria-label="Request avatars">
                  {incoming.slice(0, 2).map((req) => (
                    <div
                      key={req.id}
                      className="rounded-full ring-2 ring-[#101014]"
                      title={req.peer?.display_name}
                    >
                      <Avatar
                        src={req.peer?.avatar_url}
                        name={req.peer?.display_name || 'Player'}
                        size="sm"
                        shape="circle"
                        decorationId={req.peer?.equipped_decoration_id}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAllRequests?.();
              }}
              className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#18181D] hover:bg-[#DC2626] border border-white/[0.08] hover:border-[#DC2626] text-xs font-semibold text-white flex items-center justify-between cursor-pointer press-scale transition-colors"
            >
              <span>See All Requests</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* Friend Discovery: "Discover People" */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-display font-bold uppercase tracking-wider text-[#9E9EA8]">
              Discover People
            </p>
            <div className="flex items-center gap-2">
              {onlineDiscoveredCount > 0 && (
                <span className="text-[11px] font-medium text-[#10B981] bg-[#10B981]/15 px-2.5 py-0.5 rounded-full">
                  {onlineDiscoveredCount} online now
                </span>
              )}
            </div>
          </div>

          {loadingRecommended ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 rounded-2xl fc-skeleton border border-white/[0.08]" />
              ))}
            </div>
          ) : recommended.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#050505] border border-white/[0.08] text-center space-y-1.5">
              <Search className="w-5 h-5 text-[#71717A] mx-auto" />
              <p className="text-sm font-medium text-white">No players found yet.</p>
              <p className="text-xs text-[#71717A]">
                Real registered players will appear here as teammates join FLICK CHAT.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {recommended.map((player) => {
                const effectiveStatus = player.show_online_status ? player.status : 'offline';
                return (
                  <div
                    key={player.id}
                    className="rounded-2xl bg-[#101014] border border-white/[0.08] overflow-hidden hover:border-[#DC2626]/45 transition-colors duration-150"
                  >
                    {isSafeMediaUrl(player.banner_url) ? (
                      <div className="h-16 w-full overflow-hidden bg-[#050505]">
                        <img
                          src={player.banner_url!}
                          alt="Banner"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="h-12 w-full bg-gradient-to-r from-[#18181D] via-[#08080A] to-[#DC2626]/20" />
                    )}

                    <div className="p-3.5 sm:p-4 flex items-center justify-between gap-3 -mt-5 relative z-10">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="rounded-full p-1 bg-[#101014] shadow-md">
                          <Avatar
                            src={player.avatar_url}
                            name={player.display_name}
                            size="md"
                            shape="circle"
                            status={effectiveStatus}
                            showStatus
                            decorationId={player.equipped_decoration_id}
                          />
                        </div>
                        <div className="min-w-0 pt-2">
                          <p className="text-sm font-semibold text-white truncate">{player.display_name}</p>
                          <p className="text-xs font-mono-tabular text-[#9E9EA8] truncate">
                            {player.username ? `@${player.username} · ` : ''}
                            <span className={effectiveStatus === 'online' ? 'text-[#10B981]' : 'text-[#71717A]'}>
                              {formatPresenceStatusLabel(player)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-2">
                        {renderRelationshipActions(player, true)}

                        <button
                          type="button"
                          onClick={() => onOpenFriendProfile?.(player)}
                          aria-label={`View profile of ${player.display_name}`}
                          className="min-h-[40px] w-10 rounded-xl bg-[#18181C] hover:bg-[#222229] border border-white/[0.08] hover:border-[#DC2626]/50 text-[#9E9EA8] hover:text-white flex items-center justify-center cursor-pointer press-scale"
                        >
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
};

interface FriendProfileModalProps {
  profile: Profile | null;
  friendship?: Friendship;
  currentUserId?: string;
  onClose: () => void;
  reducedMotion: boolean;
  onStartDm: (userId: string) => Promise<void>;
  onSendFriendRequest?: (userId: string) => Promise<void>;
  onRespondFriendRequest?: (friendshipId: string, action: 'accepted' | 'declined') => Promise<void>;
  onRemoveFriend: (friendshipId: string) => Promise<void>;
  onBlockUser: (userId: string) => Promise<void>;
  onReportUser: (userId: string, reason: string) => Promise<void>;
}

export const FriendProfileModal: React.FC<FriendProfileModalProps> = ({
  profile,
  friendship,
  currentUserId,
  onClose,
  reducedMotion,
  onStartDm,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onBlockUser,
  onReportUser,
}) => {
  const [copied, setCopied] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [requestSentLocal, setRequestSentLocal] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setRequestSentLocal(false);
    setActionError(null);
    setReporting(false);
    setReportReason('');
  }, [profile?.id]);

  const isAcceptedFriend = friendship?.status === 'accepted';
  const isIncomingPending =
    friendship?.status === 'pending' && Boolean(currentUserId && friendship.addressee_id === currentUserId);
  const isOutgoingPending =
    (friendship?.status === 'pending' && (!currentUserId || friendship.requester_id === currentUserId)) ||
    requestSentLocal;
  const isBlocked = friendship?.status === 'blocked';
  const detailsHidden =
    profile &&
    ((profile.privacy_profile === 'private') ||
      (profile.privacy_profile === 'friends' && !isAcceptedFriend));

  return (
    <ModalShell
      open={Boolean(profile)}
      onClose={onClose}
      title="Player Profile"
      reducedMotion={reducedMotion}
    >
      {profile && (
        <div className="space-y-4">
          <div className="relative rounded-2xl p-2 -m-2 overflow-hidden">
            <ProfileEffectOverlay
              effectId={profile.equipped_profile_effect_id}
              animated={!reducedMotion}
              className="z-20"
            />

            <div className="relative z-10 space-y-4">
              {isSafeMediaUrl(profile.banner_url) && !detailsHidden ? (
                <div className="h-28 rounded-2xl overflow-hidden border border-[#292929]">
                  <img
                    src={profile.banner_url!}
                    alt="Profile banner"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="h-20 rounded-2xl border border-[#242429] bg-gradient-to-r from-[#18181B] via-[#09090B] to-[#DC2626]/20" />
              )}

              <div className="flex items-center gap-4">
                <Avatar
                  src={profile.avatar_url}
                  name={profile.display_name}
                  size="xl"
                  shape="circle"
                  status={profile.show_online_status ? profile.status : 'offline'}
                  showStatus
                  decorationId={profile.equipped_decoration_id}
                />
                <div className="min-w-0">
                  <h4 className="font-display text-xl font-bold text-white truncate">
                    {profile.display_name}
                  </h4>
                  {profile.username && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(profile.username!);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                      className="mt-1 inline-flex items-center gap-1.5 font-mono-tabular text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
                    >
                      <span>@{profile.username}</span>
                      {copied ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}
                  <div className="flex items-center gap-2 mt-1 text-xs">
                    <span
                      className={
                        profile.show_online_status && profile.status === 'online'
                          ? 'text-[#10B981] font-medium'
                          : 'text-[#9E9EA8]'
                      }
                    >
                      {formatPresenceStatusLabel(profile)}
                    </span>
                    <span className="text-[#52525B]">·</span>
                    <span className="text-[#777777]">
                      Joined {new Date(profile.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              </div>

              {detailsHidden ? (
                <div className="p-4 rounded-xl bg-black border border-[#292929] text-xs text-[#B3B3B3]">
                  This player&apos;s bio and favorite games are hidden by their privacy settings.
                </div>
              ) : (
                <>
                  <div className="p-3.5 rounded-xl bg-black border border-[#292929]">
                    <p className="text-xs text-[#777777] mb-1">Bio</p>
                    <p className="text-sm text-white">{profile.bio || 'No bio set yet.'}</p>
                  </div>
                  {profile.favorite_games?.length > 0 && (
                    <div>
                      <p className="text-xs text-[#777777] mb-1">Favorite Games</p>
                      <p className="text-sm text-white">{profile.favorite_games.join(' · ')}</p>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {actionError && (
            <div className="p-3 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs text-[#EF4444]">
              {actionError}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            {isAcceptedFriend ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={async () => {
                  setBusyAction(true);
                  setActionError(null);
                  try {
                    await onStartDm(profile.id);
                    onClose();
                  } catch (err) {
                    setActionError(extractApiErrorMessage(err, 'Unable to start chat.'));
                  } finally {
                    setBusyAction(false);
                  }
                }}
                className="flex-1 min-h-[44px] px-4 rounded-xl fc-btn-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                Message
              </button>
            ) : isIncomingPending && friendship && onRespondFriendRequest ? (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    setBusyAction(true);
                    setActionError(null);
                    try {
                      await onRespondFriendRequest(friendship.id, 'accepted');
                    } catch (err) {
                      setActionError(extractApiErrorMessage(err, 'Unable to accept friend request.'));
                    } finally {
                      setBusyAction(false);
                    }
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold cursor-pointer press-scale"
                >
                  Accept Friend Request
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    setBusyAction(true);
                    setActionError(null);
                    try {
                      await onRespondFriendRequest(friendship.id, 'declined');
                      onClose();
                    } catch (err) {
                      setActionError(extractApiErrorMessage(err, 'Unable to decline friend request.'));
                    } finally {
                      setBusyAction(false);
                    }
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#18181C] border border-[#27272D] text-[#B3B3B3] hover:text-white text-xs font-medium cursor-pointer"
                >
                  Reject
                </button>
              </>
            ) : isOutgoingPending ? (
              <div className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#18181C] border border-[#DC2626]/40 text-white text-xs font-semibold flex items-center justify-center gap-2">
                <Check className="w-4 h-4 text-[#DC2626]" />
                <span>Request Sent</span>
              </div>
            ) : isBlocked ? (
              <div className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#18181C] border border-[#27272D] text-[#71717A] text-xs font-medium flex items-center justify-center">
                Blocked
              </div>
            ) : (
              onSendFriendRequest &&
              profile.id !== currentUserId && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={async () => {
                    setBusyAction(true);
                    setActionError(null);
                    try {
                      await onSendFriendRequest(profile.id);
                      setRequestSentLocal(true);
                    } catch (err) {
                      setActionError(extractApiErrorMessage(err, 'Unable to send friend request.'));
                    } finally {
                      setBusyAction(false);
                    }
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-55"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{busyAction ? 'Sending...' : 'Add Friend'}</span>
                </button>
              )
            )}

            {isAcceptedFriend && friendship && (
              <button
                type="button"
                onClick={async () => {
                  await onRemoveFriend(friendship.id);
                  onClose();
                }}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#181818] border border-[#292929] text-[#B3B3B3] hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <UserMinus className="w-4 h-4" />
                Unfriend
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                await onBlockUser(profile.id);
                onClose();
              }}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#181818] border border-[#FF3333]/35 hover:bg-[#FF3333]/10 text-[#FF3333] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Ban className="w-4 h-4" />
              Block
            </button>

            <button
              type="button"
              onClick={() => setReporting((v) => !v)}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#181818] border border-[#292929] text-[#B3B3B3] hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Flag className="w-4 h-4" />
              Report
            </button>
          </div>

          {reporting && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (reportReason.trim().length < 4) return;
                await onReportUser(profile.id, reportReason);
                setReporting(false);
                setReportReason('');
              }}
              className="pt-2 space-y-2 border-t border-[#292929]"
            >
              <input
                type="text"
                required
                minLength={4}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Reason for reporting..."
                className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-white"
              />
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer"
              >
                Submit Report
              </button>
            </form>
          )}
        </div>
      )}
    </ModalShell>
  );
};

const GROUP_CREATE_CATEGORIES = [
  'Gaming',
  'Esports',
  'FPS',
  'MOBA',
  'RPG',
  'Battle Royale',
  'Streaming',
  'Community',
] as const;

const GROUP_ACCENT_SWATCHES = ['#DC2626', '#FF3333', '#FFFFFF', '#F59E0B', '#10B981', '#38BDF8'];

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  onCreateGroup: (params: {
    name: string;
    description: string;
    isPublic: boolean;
    iconFile?: File | null;
    bannerFile?: File | null;
    presetBanner?: string | null;
    category?: string;
    requireApproval?: boolean;
    accentColor?: string;
  }) => Promise<void>;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  open,
  onClose,
  reducedMotion,
  onCreateGroup,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Gaming');
  const [accentColor, setAccentColor] = useState('#DC2626');
  const [isPublic, setIsPublic] = useState(true);
  const [requireApproval, setRequireApproval] = useState(false);
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [presetBanner, setPresetBanner] = useState(
    '/src/assets/images/group_banner_arena_1796905960334.jpg'
  );
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string | null>(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!iconFile) {
      setIconPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(iconFile);
    setIconPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [iconFile]);

  useEffect(() => {
    if (!bannerFile) {
      setBannerPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(bannerFile);
    setBannerPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [bannerFile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Group name must be at least 2 characters.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreateGroup({
        name: name.trim(),
        description: description.trim(),
        isPublic,
        iconFile,
        bannerFile,
        presetBanner: bannerFile ? null : presetBanner,
        category,
        requireApproval,
        accentColor,
      });
      setName('');
      setDescription('');
      setCategory('Gaming');
      setRequireApproval(false);
      setIconFile(null);
      setBannerFile(null);
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to create group.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Create Community Group" reducedMotion={reducedMotion}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333]">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs text-[#B3B3B3] mb-1.5">Group Name</label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={48}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Obsidian Scrim Unit"
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1.5">Community Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-[#DC2626]"
            >
              {GROUP_CREATE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1.5">Accent Theme</label>
            <div className="min-h-[42px] px-2.5 rounded-xl bg-black border border-[#292929] flex items-center gap-2">
              {GROUP_ACCENT_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Select accent ${swatch}`}
                  onClick={() => setAccentColor(swatch)}
                  className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                    accentColor === swatch ? 'border-white scale-110' : 'border-transparent opacity-75'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs text-[#B3B3B3] mb-1.5">Group Information</label>
          <textarea
            rows={2}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Squad schedule, rank goals, voice rules"
            className="w-full p-3 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="p-3 rounded-xl bg-black border border-[#292929] text-xs text-[#B3B3B3] cursor-pointer hover:border-white/50">
            <span className="block font-semibold text-white mb-1.5">Group Logo</span>
            {iconPreviewUrl ? (
              <div className="flex items-center gap-2">
                <img
                  src={iconPreviewUrl}
                  alt="Selected group logo preview"
                  className="w-8 h-8 rounded-lg object-cover border border-[#292929] shrink-0"
                />
                <span className="truncate block text-white">{iconFile?.name}</span>
              </div>
            ) : (
              <span className="truncate block">Upload PNG/JPG</span>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                setError(null);
                setIconFile(e.target.files?.[0] ?? null);
              }}
            />
          </label>

          <label className="p-3 rounded-xl bg-black border border-[#292929] text-xs text-[#B3B3B3] cursor-pointer hover:border-white/50">
            <span className="block font-semibold text-white mb-1.5">Group Banner</span>
            {bannerPreviewUrl ? (
              <div className="flex items-center gap-2">
                <img
                  src={bannerPreviewUrl}
                  alt="Selected group banner preview"
                  className="w-12 h-8 rounded-lg object-cover border border-[#292929] shrink-0"
                />
                <span className="truncate block text-white">{bannerFile?.name}</span>
              </div>
            ) : (
              <span className="truncate block">Or preset below</span>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                setError(null);
                setBannerFile(e.target.files?.[0] ?? null);
              }}
            />
          </label>
        </div>

        {!bannerFile && (
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { label: 'Arena', url: '/src/assets/images/group_banner_arena_1796905960334.jpg' },
              { label: 'Hangar', url: '/src/assets/images/group_banner_hangar_1796905959717.jpg' },
            ].map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => setPresetBanner(preset.url)}
                className={`relative h-16 rounded-xl overflow-hidden border cursor-pointer ${
                  presetBanner === preset.url ? 'border-[#DC2626] ring-1 ring-[#DC2626]/50' : 'border-[#292929] opacity-65'
                }`}
              >
                <img
                  src={preset.url}
                  alt={preset.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-x-0 bottom-0 bg-black/80 text-[10px] py-0.5 text-center text-white">
                  {preset.label}
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <label className="flex items-center justify-between p-3 rounded-xl bg-black border border-[#292929] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Discoverable Public Group</p>
              <p className="text-xs text-[#B3B3B3]">Show in Discover gaming communities</p>
            </div>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="w-5 h-5 accent-[#DC2626]"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-black border border-[#292929] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Require Moderator Approval</p>
              <p className="text-xs text-[#B3B3B3]">Review new join requests before granting access</p>
            </div>
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="w-5 h-5 accent-[#DC2626]"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[46px] rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white font-semibold text-sm cursor-pointer press-scale disabled:opacity-50"
        >
          {submitting ? 'Creating Community...' : 'Create Group'}
        </button>
      </form>
    </ModalShell>
  );
};

interface JoinGroupModalProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  publicGroups: Conversation[];
  onJoinByCode: (
    codeOrId: string
  ) => Promise<void | { pending?: boolean; message?: string }>;
}

export const JoinGroupModal: React.FC<JoinGroupModalProps> = ({
  open,
  onClose,
  reducedMotion,
  publicGroups,
  onJoinByCode,
}) => {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const attemptJoin = async (target: string) => {
    setJoining(true);
    setError(null);
    setNotice(null);
    try {
      const result = await onJoinByCode(target);
      if (result && result.pending) {
        setNotice(result.message || 'Join request sent! Waiting for moderator approval.');
        setCode('');
        return;
      }
      setCode('');
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to join group.'));
    } finally {
      setJoining(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    await attemptJoin(code.trim());
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Join Group" reducedMotion={reducedMotion}>
      <div className="space-y-5">
        <form onSubmit={handleJoin} className="flex gap-2">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Invite Code (e.g. FLK-XXXXXX)"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm font-mono-tabular text-white placeholder:font-sans placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
          />
          <button
            type="submit"
            disabled={joining}
            className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold cursor-pointer press-scale disabled:opacity-50"
          >
            {joining ? 'Joining...' : 'Join'}
          </button>
        </form>

        {error && (
          <div className="p-3 rounded-xl bg-[#FF3333]/10 border border-[#FF3333]/40 text-xs text-[#FF3333]">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-[#10B981]/10 border border-[#10B981]/40 text-xs text-[#6EE7B7]">
            {notice}
          </div>
        )}

        {publicGroups.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-[#292929]">
            <p className="text-xs font-semibold text-[#B3B3B3]">Public Gaming Communities</p>
            {publicGroups.map((g) => (
              <div
                key={g.id}
                className="p-3.5 rounded-[18px] bg-[#181818] border border-[#292929] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={g.icon_url} name={g.name || 'Group'} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{g.name}</p>
                      {g.is_verified && (
                        <BadgeCheck className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-[#B3B3B3] truncate">
                      {g.category ? `${g.category} · ` : ''}
                      {g.description || 'Public group'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => void attemptJoin(g.invite_code || g.id)}
                  className="min-h-[36px] px-3 rounded-xl bg-white text-black hover:bg-[#E5E5E5] text-xs font-semibold cursor-pointer press-scale shrink-0"
                >
                  {g.require_approval ? 'Request' : 'Join'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

export {
  GroupSettingsModal,
  type GroupSettingsModalProps,
  type GroupSettingsSectionId,
} from './GroupSettingsModal';

interface DiscoverCreateModalProps {
  open: boolean;
  kind: 'event' | 'recruitment' | 'announcement' | null;
  onClose: () => void;
  reducedMotion: boolean;
  onCreateEvent: (p: {
    title: string;
    gameTitle: string;
    description: string;
    startsAt: string;
  }) => Promise<void>;
  onCreateRecruitment: (p: {
    title: string;
    gameTitle: string;
    rolesNeeded: string;
    rankRequirement: string;
    region: string;
  }) => Promise<void>;
  onCreateAnnouncement: (p: { title: string; body: string }) => Promise<void>;
}

export const DiscoverCreateModal: React.FC<DiscoverCreateModalProps> = ({
  open,
  kind,
  onClose,
  reducedMotion,
  onCreateEvent,
  onCreateRecruitment,
  onCreateAnnouncement,
}) => {
  const [title, setTitle] = useState('');
  const [gameTitle, setGameTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [rolesNeeded, setRolesNeeded] = useState('');
  const [rankReq, setRankReq] = useState('Any Rank');
  const [region, setRegion] = useState('Global');
  const [submitting, setSubmitting] = useState(false);

  const modalTitle =
    kind === 'event'
      ? 'Host Gaming Event'
      : kind === 'recruitment'
      ? 'Post Team Recruitment'
      : 'Post Community Announcement';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (kind === 'event') {
        await onCreateEvent({
          title,
          gameTitle,
          description,
          startsAt: new Date(startsAt || Date.now() + 86400000).toISOString(),
        });
      } else if (kind === 'recruitment') {
        await onCreateRecruitment({
          title,
          gameTitle,
          rolesNeeded,
          rankRequirement: rankReq,
          region,
        });
      } else if (kind === 'announcement') {
        await onCreateAnnouncement({ title, body: description });
      }
      setTitle('');
      setGameTitle('');
      setDescription('');
      setRolesNeeded('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell open={open && Boolean(kind)} onClose={onClose} title={modalTitle} reducedMotion={reducedMotion}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs text-[#B3B3B3] mb-1">Title</label>
          <input
            type="text"
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
          />
        </div>

        {(kind === 'event' || kind === 'recruitment') && (
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1">Game Title</label>
            <input
              type="text"
              required
              value={gameTitle}
              onChange={(e) => setGameTitle(e.target.value)}
              placeholder="e.g. Valorant, Counter-Strike 2, Apex Legends"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
          </div>
        )}

        {kind === 'event' && (
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1">Start Date & Time</label>
            <input
              type="datetime-local"
              required
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
            />
          </div>
        )}

        {kind === 'recruitment' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={rolesNeeded}
              onChange={(e) => setRolesNeeded(e.target.value)}
              placeholder="Roles (e.g. IGL, Flex)"
              className="min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
            <input
              type="text"
              value={rankReq}
              onChange={(e) => setRankReq(e.target.value)}
              placeholder="Rank Requirement"
              className="min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
            <input
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="Region"
              className="min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
          </div>
        )}

        {(kind === 'event' || kind === 'announcement') && (
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1">Details</label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-3 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[44px] rounded-xl fc-btn-primary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <CalendarPlus className="w-4 h-4" />
          {submitting ? 'Publishing...' : 'Publish'}
        </button>
      </form>
    </ModalShell>
  );
};

export const MediaLightboxModal: React.FC<{
  media: { url: string; alt: string } | null;
  onClose: () => void;
}> = ({ media, onClose }) => {
  if (!media) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image preview"
        className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-[#181818] border border-[#292929] text-white flex items-center justify-center cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
      <img
        src={media.url}
        alt={media.alt}
        referrerPolicy="no-referrer"
        onClick={(e) => e.stopPropagation()}
        className="max-w-full max-h-[88vh] rounded-2xl object-contain"
      />
    </div>
  );
};

interface ForwardMessageModalProps {
  open: boolean;
  message: Message | null;
  conversations: Conversation[];
  onClose: () => void;
  onForward: (targetConversationId: string, targetChannelId?: string | null) => Promise<void>;
  reducedMotion: boolean;
}

export const ForwardMessageModal: React.FC<ForwardMessageModalProps> = ({
  open,
  message,
  conversations,
  onClose,
  onForward,
  reducedMotion,
}) => {
  const [search, setSearch] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<string>('');
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [forwardingConvId, setForwardingConvId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredConversations = conversations.filter((conv) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const label =
      conv.type === 'group' ? conv.name || 'Group' : conv.peer?.display_name || 'Player';
    return label.toLowerCase().includes(q);
  });

  const selectedConv = conversations.find((c) => c.id === selectedConvId) ?? null;
  const targetChannels = (selectedConv?.channels ?? []).filter(
    (ch) => ch.channel_type !== 'voice' && !ch.is_readonly
  );

  useEffect(() => {
    if (!open) {
      setSearch('');
      setSelectedConvId('');
      setSelectedChannelId('');
      setForwardingConvId(null);
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!selectedConv || selectedConv.type !== 'group') {
      setSelectedChannelId('');
      return;
    }
    const first = (selectedConv.channels ?? []).find(
      (ch) => ch.channel_type !== 'voice' && !ch.is_readonly
    );
    setSelectedChannelId(first?.id ?? '');
  }, [selectedConv]);

  const executeForward = async (targetConvId: string, channelId: string | null) => {
    if (!targetConvId || forwardingConvId) return;
    setForwardingConvId(targetConvId);
    setError(null);
    try {
      await onForward(targetConvId, channelId);
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to forward message.'));
    } finally {
      setForwardingConvId(null);
    }
  };

  const resolveDefaultChannelId = (conv: Conversation): string | null => {
    if (conv.type !== 'group') return null;
    if (selectedConvId === conv.id && selectedChannelId) return selectedChannelId;
    const first = (conv.channels ?? []).find(
      (ch) => ch.channel_type !== 'voice' && !ch.is_readonly
    );
    return first?.id ?? null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConvId) return;
    const conv = conversations.find((c) => c.id === selectedConvId);
    await executeForward(selectedConvId, conv ? resolveDefaultChannelId(conv) : null);
  };

  return (
    <ModalShell
      open={open && Boolean(message)}
      onClose={onClose}
      title="Forward Message"
      reducedMotion={reducedMotion}
    >
      {message && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="p-3 rounded-xl bg-black border border-[#292929]">
            <p className="text-[11px] font-semibold text-[#DC2626] flex items-center gap-1.5 mb-1">
              <Forward className="w-3.5 h-3.5" />
              Message Preview
            </p>
            <p className="text-xs text-white line-clamp-3">
              {message.content ||
                message.attachment_name ||
                (message.attachment_url ? 'Media attachment' : 'Message')}
            </p>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats or communities..."
              className="w-full min-h-[40px] pl-10 pr-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
            />
          </div>

          <div className="max-h-60 smooth-scroll-y space-y-1.5">
            {filteredConversations.length === 0 ? (
              <p className="text-xs text-[#777777] py-4 text-center">No matching conversations.</p>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = conv.id === selectedConvId;
                const isSendingThis = forwardingConvId === conv.id;
                const title =
                  conv.type === 'group'
                    ? conv.name || 'Community'
                    : conv.peer?.display_name || 'Friend';
                return (
                  <div
                    key={conv.id}
                    className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-[#DC2626]/15 border-[#DC2626] text-white'
                        : 'bg-[#181818] border-[#292929] text-white hover:border-white/30'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={Boolean(forwardingConvId)}
                      onClick={() => setSelectedConvId(conv.id)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer disabled:opacity-60"
                    >
                      <Avatar
                        src={conv.type === 'group' ? conv.icon_url : conv.peer?.avatar_url}
                        name={title}
                        size="sm"
                        decorationId={conv.type === 'group' ? null : conv.peer?.equipped_decoration_id}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{title}</p>
                        <p className="text-[10px] text-[#777777] uppercase">
                          {conv.type === 'group'
                            ? `${conv.members?.length ?? 1} members`
                            : 'Direct Message'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(forwardingConvId)}
                      aria-label={`Forward to ${title}`}
                      title={`Forward to ${title}`}
                      onClick={() => void executeForward(conv.id, resolveDefaultChannelId(conv))}
                      className="min-h-[38px] min-w-[38px] rounded-xl bg-black/70 hover:bg-[#DC2626] border border-[#292929] hover:border-[#DC2626] text-white flex items-center justify-center shrink-0 cursor-pointer press-scale transition-colors disabled:opacity-50"
                    >
                      {isSendingThis ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Forward className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {selectedConv?.type === 'group' && targetChannels.length > 0 && (
            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">Target Channel</label>
              <div className="flex flex-wrap gap-1.5">
                {targetChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setSelectedChannelId(ch.id)}
                    className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                      selectedChannelId === ch.id
                        ? 'bg-[#DC2626] border-[#DC2626] text-white'
                        : 'bg-black border-[#292929] text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    {ch.is_private ? <Lock className="w-3 h-3" /> : <Hash className="w-3 h-3" />}
                    <span>{ch.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <p className="text-xs text-[#FF3333]">{error}</p>}

          <button
            type="submit"
            disabled={!selectedConvId || Boolean(forwardingConvId)}
            className="w-full min-h-[44px] rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <Send className="w-4 h-4" />
            {forwardingConvId ? 'Forwarding...' : 'Forward Message'}
          </button>
        </form>
      )}
    </ModalShell>
  );
};
