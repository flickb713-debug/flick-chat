import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  Clock,
  Crown,
  Edit3,
  ExternalLink,
  FileText,
  Film,
  Flag,
  Hash,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  Megaphone,
  MessageSquare,
  MoreVertical,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  SmilePlus,
  User,
  UserMinus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { ChannelSettingsSheet } from './ChannelSettingsSheet';
import { MemberProfilePanel } from './MemberProfilePanel';
import { ReportModal } from './ReportModal';
import { RoleBadge, VerifiedMemberBadge } from './RoleBadge';
import type { VideoFullscreenLaunchPayload } from './ChatVideoMessage';
import {
  computeEffectiveAuthorityScore,
  groupMembersByDisplayRole,
} from '../lib/rolePermissions';
import { useI18n } from '../lib/i18n';
import { captureVideoThumbnail, getCachedVideoThumbnail } from '../lib/videoMediaCache';
import { formatBytes, formatDuration, isSafeMediaUrl } from '../lib/validation';
import * as api from '../services/flickApi';
import type {
  ChannelDetailsOverview,
  ChannelDetailsTab,
  ChannelLinkItem,
  ChannelMemberItem,
  ChannelNotifyLevel,
  ChannelThreadItem,
  GroupCategory,
  GroupChannel,
  GroupRoleDef,
  Message,
  Profile,
} from '../types/flick';

const PAGE_LIMIT = 30;

const TABS: Array<{ id: ChannelDetailsTab; labelKey: string; fallback: string; icon: React.ReactNode }> = [
  { id: 'members', labelKey: 'channel.tabMembers', fallback: 'Members', icon: <Users className="w-3.5 h-3.5" /> },
  { id: 'media', labelKey: 'channel.tabMedia', fallback: 'Media', icon: <ImageIcon className="w-3.5 h-3.5" /> },
  { id: 'pins', labelKey: 'channel.tabPins', fallback: 'Pins', icon: <Pin className="w-3.5 h-3.5" /> },
  { id: 'threads', labelKey: 'channel.tabThreads', fallback: 'Threads', icon: <MessageSquare className="w-3.5 h-3.5" /> },
  { id: 'links', labelKey: 'channel.tabLinks', fallback: 'Links', icon: <Link2 className="w-3.5 h-3.5" /> },
  { id: 'files', labelKey: 'channel.tabFiles', fallback: 'Files', icon: <FileText className="w-3.5 h-3.5" /> },
];

function renderChannelTypeIcon(type: GroupChannel['channel_type'], className = 'w-5 h-5') {
  switch (type) {
    case 'announcement':
      return <Megaphone className={className} />;
    case 'media':
      return <ImageIcon className={className} />;
    case 'memes':
      return <SmilePlus className={className} />;
    case 'staff':
      return <Lock className={className} />;
    case 'voice':
      return <Volume2 className={className} />;
    default:
      return <Hash className={className} />;
  }
}

function channelTypeLabel(type: GroupChannel['channel_type'], t: (k: string) => string) {
  switch (type) {
    case 'announcement':
      return t('channel.typeAnnouncement');
    case 'media':
      return t('channel.typeMedia');
    case 'memes':
      return t('channel.typeMemes');
    case 'staff':
      return t('channel.typeStaff');
    case 'voice':
      return t('channel.typeVoice');
    case 'text':
      return t('channel.typeText');
    default:
      return t('channel.typeGeneral');
  }
}

function isSafeExternalHref(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface ChannelDetailsPageProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  channel: GroupChannel;
  categories: GroupCategory[];
  currentUser: Profile;
  reducedMotion: boolean;
  onJumpToMessage?: (messageId: string) => void;
  onPreviewMedia: (url: string, alt: string) => void;
  onOpenFullscreenVideo?: (payload: VideoFullscreenLaunchPayload) => void;
  onTogglePinMessage?: (messageId: string) => Promise<void>;
  onManageChannelPermissions?: (channel: GroupChannel) => void;
  onRefreshChannels?: () => Promise<void> | void;
  onStartDm?: (userId: string) => Promise<void>;
  onOpenConversation?: (conversationId: string) => void;
  onSendFriendRequest?: (userId: string) => Promise<void>;
  onBackInterceptChange?: (hasSubModal: boolean) => void;
}

type TabState<T> = {
  items: T[];
  total: number;
  hasMore: boolean;
  loaded: boolean;
  loading: boolean;
  error: string | null;
};

function makeEmptyTab<T>(): TabState<T> {
  return { items: [], total: 0, hasMore: false, loaded: false, loading: false, error: null };
}

const ChannelVideoGridThumb: React.FC<{
  url: string;
  cacheKey: string;
  name: string;
  durationSeconds?: number | null;
}> = ({ url, cacheKey, name, durationSeconds }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [thumb, setThumb] = useState<string | null>(() => getCachedVideoThumbnail(cacheKey));
  const [inView, setInView] = useState<boolean>(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin: '160px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || thumb || !url || url.startsWith('storage://')) return;
    const ac = new AbortController();
    void captureVideoThumbnail(url, cacheKey, { signal: ac.signal }).then((next) => {
      if (!ac.signal.aborted && next) setThumb(next);
    });
    return () => ac.abort();
  }, [cacheKey, inView, thumb, url]);

  return (
    <div ref={ref} className="relative w-full h-full flex items-center justify-center bg-black">
      {thumb ? (
        <img
          src={thumb}
          alt={name}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
        />
      ) : (
        <Film className="w-6 h-6 text-zinc-400" />
      )}
      <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
        <span className="h-9 w-9 rounded-full bg-black/70 border border-white/25 text-white flex items-center justify-center">
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </span>
      </div>
      {durationSeconds && durationSeconds > 0 ? (
        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-tabular text-white">
          {formatDuration(durationSeconds)}
        </span>
      ) : null}
    </div>
  );
};

export const ChannelDetailsPage: React.FC<ChannelDetailsPageProps> = ({
  open,
  onClose,
  groupId,
  channel,
  categories,
  currentUser,
  reducedMotion,
  onJumpToMessage,
  onPreviewMedia,
  onOpenFullscreenVideo,
  onTogglePinMessage,
  onManageChannelPermissions,
  onRefreshChannels,
  onStartDm,
  onOpenConversation,
  onSendFriendRequest,
  onBackInterceptChange,
}) => {
  const { t, formatDate } = useI18n();

  const [activeTab, setActiveTab] = useState<ChannelDetailsTab>('members');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [notifyMenuOpen, setNotifyMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [openMenuMemberId, setOpenMenuMemberId] = useState<string | null>(null);
  const [memberActionBusyId, setMemberActionBusyId] = useState<string | null>(null);
  const [quickConfirm, setQuickConfirm] = useState<{
    action: 'kick' | 'ban';
    member: ChannelMemberItem;
  } | null>(null);

  const [overview, setOverview] = useState<ChannelDetailsOverview | null>(null);
  const [groupRoles, setGroupRoles] = useState<GroupRoleDef[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [savingNotify, setSavingNotify] = useState(false);

  // Lazy tab states
  const [membersTab, setMembersTab] = useState<TabState<ChannelMemberItem>>(makeEmptyTab);
  const [mediaTab, setMediaTab] = useState<TabState<Message>>(makeEmptyTab);
  const [pinsTab, setPinsTab] = useState<TabState<Message>>(makeEmptyTab);
  const [threadsTab, setThreadsTab] = useState<TabState<ChannelThreadItem>>(makeEmptyTab);
  const [linksTab, setLinksTab] = useState<TabState<ChannelLinkItem>>(makeEmptyTab);
  const [filesTab, setFilesTab] = useState<TabState<Message>>(makeEmptyTab);

  // New Thread inline state
  const [newThreadOpen, setNewThreadOpen] = useState(false);
  const [newThreadTitle, setNewThreadTitle] = useState('');
  const [creatingThread, setCreatingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);

  // Keep track of which query each tab was loaded with
  const lastQueryByTabRef = useRef<Partial<Record<ChannelDetailsTab, string>>>({});
  const notifyMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onBackInterceptChange?.(
      Boolean(settingsOpen || selectedMemberId || notifyMenuOpen || reportOpen || quickConfirm)
    );
  }, [settingsOpen, selectedMemberId, notifyMenuOpen, reportOpen, quickConfirm, onBackInterceptChange]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!notifyMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (notifyMenuRef.current && !notifyMenuRef.current.contains(e.target as Node)) {
        setNotifyMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [notifyMenuOpen]);

  const resetAllTabs = useCallback(() => {
    lastQueryByTabRef.current = {};
    setMembersTab(makeEmptyTab());
    setMediaTab(makeEmptyTab());
    setPinsTab(makeEmptyTab());
    setThreadsTab(makeEmptyTab());
    setLinksTab(makeEmptyTab());
    setFilesTab(makeEmptyTab());
  }, []);

  const loadOverview = useCallback(
    async (force = false) => {
      if (!open || !groupId || !channel.id) return;
      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const res = await api.fetchChannelDetails(groupId, channel.id, {
          tab: 'overview',
          force,
        });
        if (res.overview) setOverview(res.overview);
      } catch (err) {
        setOverviewError(err instanceof Error ? err.message : 'Unable to load channel details.');
      } finally {
        setOverviewLoading(false);
      }
    },
    [open, groupId, channel.id]
  );

  const loadTab = useCallback(
    async (tab: ChannelDetailsTab, options: { offset?: number; force?: boolean; q?: string } = {}) => {
      if (!open || !groupId || !channel.id) return;
      const offset = options.offset ?? 0;
      const q = options.q ?? debouncedQuery;
      const append = offset > 0;

      const setLoading = (loading: boolean, error: string | null = null) => {
        const updater = <T,>(prev: TabState<T>): TabState<T> => ({ ...prev, loading, error });
        if (tab === 'members') setMembersTab(updater);
        else if (tab === 'media') setMediaTab(updater);
        else if (tab === 'pins') setPinsTab(updater);
        else if (tab === 'threads') setThreadsTab(updater);
        else if (tab === 'links') setLinksTab(updater);
        else if (tab === 'files') setFilesTab(updater);
      };

      setLoading(true, null);
      try {
        const res = await api.fetchChannelDetails(groupId, channel.id, {
          tab,
          q,
          limit: PAGE_LIMIT,
          offset,
          force: options.force,
        });
        if (!append) lastQueryByTabRef.current[tab] = q;

        const apply = <T,>(items: T[]) => (prev: TabState<T>): TabState<T> => ({
          items: append ? [...prev.items, ...items] : items,
          total: res.total,
          hasMore: res.hasMore,
          loaded: true,
          loading: false,
          error: null,
        });

        if (tab === 'members') {
          if (Array.isArray(res.roles)) setGroupRoles(res.roles);
          setMembersTab(apply(res.members ?? []));
        } else if (tab === 'media') setMediaTab(apply(res.media ?? []));
        else if (tab === 'pins') setPinsTab(apply(res.pins ?? []));
        else if (tab === 'threads') setThreadsTab(apply(res.threads ?? []));
        else if (tab === 'links') setLinksTab(apply(res.links ?? []));
        else if (tab === 'files') setFilesTab(apply(res.files ?? []));
      } catch (err) {
        setLoading(false, err instanceof Error ? err.message : 'Unable to load tab data.');
      }
    },
    [open, groupId, channel.id, debouncedQuery]
  );

  // Reset state whenever modal opens for a channel
  useEffect(() => {
    if (!open) {
      setSettingsOpen(false);
      setSelectedMemberId(null);
      setNotifyMenuOpen(false);
      setSearchOpen(false);
      setSearchInput('');
      setDebouncedQuery('');
      setNewThreadOpen(false);
      setNewThreadTitle('');
      setThreadError(null);
      return;
    }
    resetAllTabs();
    setActiveTab('members');
    void loadOverview(true);
    void loadTab('members', { q: '', force: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, groupId, channel.id]);

  // Lazy load active tab when switched or search query changes
  useEffect(() => {
    if (!open) return;
    if (lastQueryByTabRef.current[activeTab] === debouncedQuery) return;
    void loadTab(activeTab, { q: debouncedQuery });
  }, [open, activeTab, debouncedQuery, loadTab]);

  // Ensure pinned messages are populated when opening Channel Settings
  useEffect(() => {
    if (!open || !settingsOpen || pinsTab.loaded || pinsTab.loading) return;
    void loadTab('pins', { q: '' });
  }, [open, settingsOpen, pinsTab.loaded, pinsTab.loading, loadTab]);

  // Escape closes top-most sheet
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (selectedMemberId) setSelectedMemberId(null);
      else if (settingsOpen) setSettingsOpen(false);
      else if (notifyMenuOpen) setNotifyMenuOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selectedMemberId, settingsOpen, notifyMenuOpen, onClose]);

  const currentChannel = overview?.channel ?? channel;
  const currentCategory = useMemo(() => {
    if (overview?.category) return overview.category;
    return categories.find((c) => c.id === currentChannel.category_id) ?? null;
  }, [overview?.category, categories, currentChannel.category_id]);

  const notifyLevel: ChannelNotifyLevel = overview?.my_notify_level ?? 'all';

  const handleSetNotify = async (levelOrAction: ChannelNotifyLevel | { action: 'unmute' }) => {
    if (savingNotify) return;
    setSavingNotify(true);
    try {
      const res = await api.putChannelNotificationPref(groupId, channel.id, levelOrAction);
      setOverview((prev) => (prev ? { ...prev, my_notify_level: res.notify_level } : prev));
      setNotifyMenuOpen(false);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Unable to update notifications.');
    } finally {
      setSavingNotify(false);
    }
  };

  const callerMemberItem = useMemo(
    () => membersTab.items.find((m) => m.user_id === currentUser.id) ?? null,
    [membersTab.items, currentUser.id]
  );
  const callerEffectiveScore = useMemo(
    () =>
      callerMemberItem
        ? computeEffectiveAuthorityScore(callerMemberItem, groupRoles)
        : 100,
    [callerMemberItem, groupRoles]
  );
  const isCallerOwner = callerMemberItem?.role === 'owner';
  const callerHasModPerms = useMemo(() => {
    if (isCallerOwner || callerMemberItem?.role === 'admin') return true;
    if (!callerMemberItem) return false;
    return callerMemberItem.assigned_roles.some(
      (r) =>
        r.permissions?.administrator ||
        r.permissions?.manage_members ||
        r.permissions?.manage_roles ||
        r.permissions?.kick_members ||
        r.permissions?.ban_members ||
        r.permissions?.mute_members ||
        r.permissions?.change_nicknames
    );
  }, [isCallerOwner, callerMemberItem]);

  const memberBuckets = useMemo(
    () => groupMembersByDisplayRole(membersTab.items, groupRoles),
    [membersTab.items, groupRoles]
  );

  const handleQuickMemberAction = async (
    action: 'verify' | 'timeout' | 'untimeout' | 'message',
    m: ChannelMemberItem
  ) => {
    if (memberActionBusyId) return;
    setOpenMenuMemberId(null);
    if (action === 'message') {
      try {
        const res = await api.startDirectMessageWithPrivacy({
          targetUserId: m.user_id,
          groupId,
        });
        if (res.status === 'opened' && res.conversationId && onOpenConversation) {
          onOpenConversation(res.conversationId);
          onClose();
        } else if (res.status === 'opened' && onStartDm) {
          await onStartDm(m.user_id);
          onClose();
        } else {
          setOverviewError(null);
        }
      } catch (err) {
        setOverviewError(err instanceof Error ? err.message : 'Unable to start direct message.');
      }
      return;
    }

    setMemberActionBusyId(m.user_id);
    setOverviewError(null);
    try {
      if (action === 'verify') {
        await api.patchGroupMember(groupId, m.user_id, { is_verified: !m.is_verified });
      } else if (action === 'timeout') {
        await api.muteGroupMember(groupId, m.user_id, 10, 'Timed out from Channel Members');
      } else if (action === 'untimeout') {
        await api.muteGroupMember(groupId, m.user_id, 0);
      }
      await handleMemberUpdated();
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Member action failed.');
    } finally {
      setMemberActionBusyId(null);
    }
  };

  const handleConfirmKickOrBan = async () => {
    if (!quickConfirm || memberActionBusyId) return;
    const { action, member } = quickConfirm;
    setMemberActionBusyId(member.user_id);
    setOverviewError(null);
    try {
      if (action === 'kick') {
        await api.kickGroupMember(groupId, member.user_id);
      } else {
        await api.banGroupMember(groupId, member.user_id, 'Removed by moderator');
      }
      setQuickConfirm(null);
      await handleMemberUpdated();
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Moderation action failed.');
    } finally {
      setMemberActionBusyId(null);
    }
  };

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newThreadTitle.trim();
    if (!clean || creatingThread) return;
    setCreatingThread(true);
    setThreadError(null);
    try {
      await api.createChannelThread(groupId, channel.id, { title: clean });
      setNewThreadTitle('');
      setNewThreadOpen(false);
      await Promise.all([
        loadOverview(true),
        loadTab('threads', { q: debouncedQuery, force: true }),
      ]);
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Unable to create thread.');
    } finally {
      setCreatingThread(false);
    }
  };

  const handleUnpin = async (messageId: string) => {
    if (!onTogglePinMessage) return;
    await onTogglePinMessage(messageId);
    api.invalidateChannelDetailsCache(groupId, channel.id);
    await Promise.all([
      loadOverview(true),
      loadTab('pins', { q: debouncedQuery, force: true }),
    ]);
  };

  const handleMemberUpdated = async () => {
    api.invalidateChannelDetailsCache(groupId, channel.id);
    await Promise.all([
      loadOverview(true),
      loadTab('members', { q: debouncedQuery, force: true }),
      onRefreshChannels?.(),
    ]);
  };

  const renderSkeletonList = (rows = 5) => (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-16 rounded-2xl fc-skeleton border border-white/[0.06] light:border-zinc-200"
        />
      ))}
    </div>
  );

  const renderEmpty = (icon: React.ReactNode, title: string, desc?: string) => (
    <div className="py-12 px-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 flex flex-col items-center justify-center text-center gap-2">
      <div className="w-12 h-12 rounded-2xl bg-[#1a1a1a] light:bg-zinc-100 border border-[#2c2c2c] light:border-zinc-200 flex items-center justify-center text-zinc-400 light:text-zinc-500">
        {icon}
      </div>
      <p className="text-sm font-semibold text-white light:text-zinc-900">{title}</p>
      {desc && <p className="text-xs text-zinc-400 light:text-zinc-600 max-w-xs">{desc}</p>}
    </div>
  );

  const renderLoadMore = (tab: ChannelDetailsTab, state: TabState<unknown>) =>
    state.hasMore ? (
      <div className="pt-2 flex justify-center">
        <button
          type="button"
          disabled={state.loading}
          onClick={() => void loadTab(tab, { offset: state.items.length, q: debouncedQuery })}
          className="min-h-[40px] px-5 rounded-2xl bg-[#141414] light:bg-white border border-[#2c2c2c] light:border-zinc-300 hover:border-white/35 text-xs font-semibold text-white light:text-zinc-900 flex items-center gap-2 cursor-pointer press-scale disabled:opacity-50"
        >
          {state.loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{t('common.loadMore')}</span>
        </button>
      </div>
    ) : null;

  const renderTabError = (tab: ChannelDetailsTab, message: string) => (
    <div className="p-4 rounded-3xl bg-red-500/10 border border-red-500/25 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-xs text-red-200 light:text-red-700 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0 text-red-400 light:text-red-600" />
        <span className="truncate">{message}</span>
      </div>
      <button
        type="button"
        onClick={() => void loadTab(tab, { q: debouncedQuery, force: true })}
        className="min-h-[34px] px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-xs font-semibold text-red-200 light:text-red-700 flex items-center gap-1 cursor-pointer shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>{t('common.retry')}</span>
      </button>
    </div>
  );

  const countForTab = (tab: ChannelDetailsTab): number | null => {
    if (!overview) return null;
    if (tab === 'members') return overview.counts.members;
    if (tab === 'media') return overview.counts.media;
    if (tab === 'pins') return overview.counts.pins;
    if (tab === 'threads') return overview.counts.threads;
    if (tab === 'files') return overview.counts.files;
    return null;
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={currentChannel.name}
            initial={reducedMotion ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, x: 20 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-[70] flex flex-col bg-[#000000] light:bg-zinc-50 text-white light:text-zinc-900"
          >
            {/* Header */}
            <header className="px-3.5 sm:px-5 py-3 border-b border-[#222225] light:border-zinc-200 bg-[#08080a]/95 light:bg-white/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('common.back')}
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-2xl bg-[#141416] light:bg-zinc-100 border border-[#2a2a2e] light:border-zinc-200 text-white light:text-zinc-900 cursor-pointer press-scale shrink-0"
                >
                  <ArrowLeft className="w-5 h-5 rtl-flip" />
                </button>
                <div className="w-10 h-10 rounded-2xl bg-[#141416] light:bg-zinc-100 border border-[#2a2a2e] light:border-zinc-200 flex items-center justify-center text-white light:text-zinc-900 shrink-0">
                  {renderChannelTypeIcon(currentChannel.channel_type, 'w-4 h-4')}
                </div>
                <div className="min-w-0">
                  <h1 className="font-display text-base sm:text-lg font-bold text-white light:text-zinc-900 truncate">
                    {currentChannel.name}
                  </h1>
                  <p className="text-[11px] text-zinc-400 light:text-zinc-600 truncate">
                    {channelTypeLabel(currentChannel.channel_type, t)}
                    {currentCategory ? ` · ${currentCategory.name}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen((v) => {
                      if (v) setSearchInput('');
                      return !v;
                    });
                  }}
                  aria-label={t('common.search')}
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer press-scale ${
                    searchOpen
                      ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                      : 'bg-[#141416] light:bg-zinc-100 border-[#2a2a2e] light:border-zinc-200 text-zinc-300 light:text-zinc-700 hover:text-white light:hover:text-zinc-900'
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>

                <div className="relative" ref={notifyMenuRef}>
                  <button
                    type="button"
                    onClick={() => setNotifyMenuOpen((v) => !v)}
                    aria-label={t('channel.notifications')}
                    className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer press-scale ${
                      notifyLevel === 'mute'
                        ? 'bg-[#141416] light:bg-zinc-100 border-[#2a2a2e] light:border-zinc-200 text-zinc-500'
                        : notifyMenuOpen
                        ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                        : 'bg-[#141416] light:bg-zinc-100 border-[#2a2a2e] light:border-zinc-200 text-zinc-300 light:text-zinc-700 hover:text-white light:hover:text-zinc-900'
                    }`}
                  >
                    {notifyLevel === 'mute' ? (
                      <BellOff className="w-4 h-4" />
                    ) : (
                      <Bell className="w-4 h-4" />
                    )}
                  </button>

                  <AnimatePresence>
                    {notifyMenuOpen && (
                      <motion.div
                        initial={reducedMotion ? false : { opacity: 0, y: 6, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={reducedMotion ? undefined : { opacity: 0, y: 4, scale: 0.96 }}
                        transition={{ duration: reducedMotion ? 0 : 0.14 }}
                        className="absolute end-0 top-12 w-56 p-1.5 rounded-2xl bg-[#121214] light:bg-white border border-[#2c2c30] light:border-zinc-200 shadow-2xl z-20 space-y-1"
                      >
                        {(
                          [
                            ['all', t('channel.notifyAll')],
                            ['mentions', t('channel.notifyMentions')],
                            ['nothing', t('channel.notifyNothing')],
                            ['mute', t('channel.notifyMute')],
                          ] as Array<[ChannelNotifyLevel, string]>
                        ).map(([lvl, label]) => (
                          <button
                            key={lvl}
                            type="button"
                            disabled={savingNotify}
                            onClick={() => void handleSetNotify(lvl)}
                            className={`w-full min-h-[38px] px-3 rounded-xl flex items-center justify-between text-xs font-medium cursor-pointer ${
                              notifyLevel === lvl
                                ? 'bg-white text-black light:bg-zinc-900 light:text-white'
                                : 'text-zinc-200 light:text-zinc-800 hover:bg-white/10 light:hover:bg-zinc-100'
                            }`}
                          >
                            <span>{label}</span>
                            {lvl === 'mute' && <BellOff className="w-3.5 h-3.5 opacity-70" />}
                          </button>
                        ))}
                        {notifyLevel === 'mute' && (
                          <button
                            type="button"
                            disabled={savingNotify}
                            onClick={() => void handleSetNotify({ action: 'unmute' })}
                            className="w-full min-h-[36px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 light:text-emerald-700 text-xs font-semibold flex items-center justify-between cursor-pointer"
                          >
                            <span>{t('channel.unmuteRestore')}</span>
                            <Bell className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  aria-label={t('report.reportChannel')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#141416] light:bg-zinc-100 border border-[#2a2a2e] light:border-zinc-200 text-zinc-300 light:text-zinc-700 hover:text-red-400 cursor-pointer press-scale"
                >
                  <Flag className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  aria-label={t('channel.settings')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#141416] light:bg-zinc-100 border border-[#2a2a2e] light:border-zinc-200 text-zinc-300 light:text-zinc-700 hover:text-white light:hover:text-zinc-900 cursor-pointer press-scale"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Expandable Search Bar */}
            <AnimatePresence>
              {searchOpen && (
                <motion.div
                  initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                  className="overflow-hidden border-b border-[#222225] light:border-zinc-200 bg-[#08080a] light:bg-white shrink-0"
                >
                  <div className="px-4 py-2.5 max-w-4xl mx-auto">
                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-500 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        autoFocus
                        type="text"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder={t('channel.searchPlaceholder')}
                        className="w-full min-h-[42px] ps-10 pe-10 rounded-2xl bg-[#141416] light:bg-zinc-100 border border-[#2a2a2e] light:border-zinc-200 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-white/40 light:focus:border-zinc-400"
                      />
                      {searchInput && (
                        <button
                          type="button"
                          onClick={() => setSearchInput('')}
                          aria-label={t('common.clear')}
                          className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white light:hover:text-zinc-900 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Main Scroll Area */}
            <div className="flex-1 overflow-y-auto smooth-scroll-y">
              <div className="max-w-4xl mx-auto px-4 py-4 sm:py-5 space-y-4">
                {overviewError && (
                  <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-200 light:text-red-700 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{overviewError}</span>
                  </div>
                )}

                {/* Channel Information Card */}
                <section className="p-4 sm:p-5 rounded-3xl bg-[#111113] light:bg-white border border-[#242428] light:border-zinc-200 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-2xl bg-[#1a1a1d] light:bg-zinc-100 border border-[#2d2d32] light:border-zinc-200 flex items-center justify-center text-white light:text-zinc-900 shrink-0">
                        {renderChannelTypeIcon(currentChannel.channel_type, 'w-5 h-5')}
                      </div>
                      <div className="min-w-0">
                        <h2 className="font-display text-lg font-bold text-white light:text-zinc-900 truncate">
                          {currentChannel.name}
                        </h2>
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-zinc-400 light:text-zinc-600">
                          <span>{channelTypeLabel(currentChannel.channel_type, t)}</span>
                          {currentCategory && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{currentCategory.name}</span>
                            </>
                          )}
                          {currentChannel.is_readonly && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-white light:text-zinc-900 font-medium">
                                {t('channel.readOnlyBadge')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    {overviewLoading && (
                      <Loader2 className="w-4 h-4 animate-spin text-zinc-500 shrink-0" />
                    )}
                  </div>

                  {currentChannel.description ? (
                    <p className="text-sm text-zinc-200 light:text-zinc-700 leading-relaxed whitespace-pre-wrap break-words">
                      {currentChannel.description}
                    </p>
                  ) : (
                    <p className="text-xs text-zinc-500 light:text-zinc-500 italic">
                      {t('channel.noDescription')}
                    </p>
                  )}

                  <div className="pt-2 border-t border-white/[0.06] light:border-zinc-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <p className="text-zinc-500">{t('channel.memberCount')}</p>
                      <p className="text-white light:text-zinc-900 font-semibold font-mono-tabular mt-0.5">
                        {overview?.member_count ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-500">{t('channel.createdDate')}</p>
                      <p className="text-white light:text-zinc-900 font-semibold font-mono-tabular mt-0.5">
                        {currentChannel.created_at
                          ? formatDate(currentChannel.created_at)
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-500">{t('channel.tabMedia')}</p>
                      <p className="text-white light:text-zinc-900 font-semibold font-mono-tabular mt-0.5">
                        {overview?.counts.media ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-500">{t('channel.tabPins')}</p>
                      <p className="text-white light:text-zinc-900 font-semibold font-mono-tabular mt-0.5">
                        {overview?.counts.pins ?? '—'}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Navigation Tabs (6) */}
                <nav
                  role="tablist"
                  aria-label={t('channel.infoTitle')}
                  className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
                >
                  {TABS.map((tab) => {
                    const active = activeTab === tab.id;
                    const count = countForTab(tab.id);
                    return (
                      <button
                        key={tab.id}
                        role="tab"
                        aria-selected={active}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`min-h-[40px] px-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors press-scale ${
                          active
                            ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                            : 'bg-[#111113] light:bg-white border-[#242428] light:border-zinc-200 text-zinc-300 light:text-zinc-700 hover:border-white/30 light:hover:border-zinc-400'
                        }`}
                      >
                        {tab.icon}
                        <span>{t(tab.labelKey)}</span>
                        {typeof count === 'number' && count > 0 && (
                          <span
                            className={`text-[10px] font-mono-tabular ${
                              active ? 'opacity-70' : 'text-zinc-500'
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>

                {/* Tab Content Panels */}
                <div className="pb-10">
                  {/* MEMBERS (Grouped by Hoisted Roles -> Online -> Offline + 10-item Action Menu) */}
                  {activeTab === 'members' && (
                    <div className="space-y-4">
                      {membersTab.error && renderTabError('members', membersTab.error)}
                      {membersTab.loading && !membersTab.loaded ? (
                        renderSkeletonList(6)
                      ) : membersTab.items.length === 0 ? (
                        renderEmpty(
                          <Users className="w-5 h-5" />,
                          t('channel.emptyMembers'),
                          debouncedQuery
                            ? t('channel.emptySearchHint')
                            : undefined
                        )
                      ) : (
                        <>
                          {memberBuckets.map((bucket) => (
                            <section key={bucket.id} className="space-y-2">
                              <div className="flex items-center justify-between px-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    aria-hidden="true"
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: bucket.color || '#A1A1AA' }}
                                  />
                                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 light:text-zinc-600 truncate">
                                    {bucket.label}
                                  </h3>
                                </div>
                                <span className="text-[11px] font-mono-tabular text-zinc-500">
                                  {bucket.members.length}
                                </span>
                              </div>

                              <div className="space-y-2">
                                {bucket.members.map((m) => {
                                  const p = m.profile;
                                  const label = m.nickname || p?.display_name || 'Member';
                                  const onlineStatus = p?.show_online_status ? p.status : 'offline';
                                  const isSelf = m.user_id === currentUser.id;
                                  const isTargetOwner = m.role === 'owner';
                                  const targetScore = computeEffectiveAuthorityScore(m, groupRoles);
                                  const canModTarget =
                                    !isSelf &&
                                    !isTargetOwner &&
                                    callerHasModPerms &&
                                    (isCallerOwner || callerEffectiveScore > targetScore);
                                  const isTimedOut = Boolean(
                                    m.muted_until && new Date(m.muted_until).getTime() > Date.now()
                                  );
                                  const menuOpen = openMenuMemberId === m.user_id;

                                  return (
                                    <div
                                      key={m.user_id}
                                      className="relative rounded-2xl bg-[#111113] light:bg-white border border-[#242428] light:border-zinc-200 hover:border-white/30 light:hover:border-zinc-400 transition-colors"
                                    >
                                      <div className="p-3 flex items-center gap-3">
                                        <button
                                          type="button"
                                          onClick={() => setSelectedMemberId(m.user_id)}
                                          className="flex items-center gap-3 min-w-0 flex-1 text-start cursor-pointer"
                                        >
                                          <Avatar
                                            src={p?.avatar_url}
                                            name={label}
                                            size="md"
                                            status={onlineStatus}
                                            showStatus={true}
                                            decorationId={p?.equipped_decoration_id}
                                          />
                                          <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                              <span className="text-sm font-semibold text-white light:text-zinc-900 truncate">
                                                {label}
                                              </span>
                                              {isTargetOwner && (
                                                <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                              )}
                                              {m.is_verified && (
                                                <VerifiedMemberBadge className="w-3.5 h-3.5" />
                                              )}
                                              {isTimedOut && (
                                                <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                              )}
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              {p?.username && (
                                                <span className="text-xs text-zinc-400 light:text-zinc-600 truncate">
                                                  @{p.username}
                                                </span>
                                              )}
                                              {m.nickname && p?.display_name && m.nickname !== p.display_name && (
                                                <span className="text-[11px] text-zinc-500 truncate">
                                                  ({p.display_name})
                                                </span>
                                              )}
                                            </div>
                                            {(m.assigned_roles.length > 0 || m.role !== 'member') && (
                                              <div className="flex flex-wrap gap-1 pt-0.5">
                                                {m.assigned_roles.length > 0 ? (
                                                  m.assigned_roles.slice(0, 3).map((r) => (
                                                    <RoleBadge key={r.id} role={r} compact />
                                                  ))
                                                ) : (
                                                  <RoleBadge fallbackRole={m.role} compact />
                                                )}
                                              </div>
                                            )}
                                          </div>
                                        </button>

                                        <button
                                          type="button"
                                          aria-label={t('member.actions')}
                                          disabled={memberActionBusyId === m.user_id}
                                          onClick={() =>
                                            setOpenMenuMemberId((prev) =>
                                              prev === m.user_id ? null : m.user_id
                                            )
                                          }
                                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#18181c] light:bg-zinc-100 border border-[#2a2a30] light:border-zinc-200 text-zinc-300 light:text-zinc-700 hover:text-white cursor-pointer shrink-0"
                                        >
                                          {memberActionBusyId === m.user_id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                          ) : (
                                            <MoreVertical className="w-4 h-4" />
                                          )}
                                        </button>
                                      </div>

                                      {/* 10-Item Member Management Menu */}
                                      <AnimatePresence>
                                        {menuOpen && (
                                          <motion.div
                                            initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                                            className="mx-3 mb-3 p-2 rounded-2xl bg-[#16161a] light:bg-zinc-100 border border-[#2d2d34] light:border-zinc-300 grid grid-cols-2 sm:grid-cols-3 gap-1.5"
                                          >
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setOpenMenuMemberId(null);
                                                setSelectedMemberId(m.user_id);
                                              }}
                                              className="min-h-[40px] px-2.5 rounded-xl bg-[#101013] light:bg-white border border-[#26262c] light:border-zinc-200 text-xs font-medium text-white light:text-zinc-900 flex items-center gap-1.5 cursor-pointer"
                                            >
                                              <User className="w-3.5 h-3.5 shrink-0" />
                                              <span className="truncate">{t('member.viewProfile')}</span>
                                            </button>

                                            {!isSelf && (
                                              <button
                                                type="button"
                                                onClick={() => void handleQuickMemberAction('message', m)}
                                                className="min-h-[40px] px-2.5 rounded-xl bg-[#101013] light:bg-white border border-[#26262c] light:border-zinc-200 text-xs font-medium text-white light:text-zinc-900 flex items-center gap-1.5 cursor-pointer"
                                              >
                                                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                                <span className="truncate">{t('member.messageMember')}</span>
                                              </button>
                                            )}

                                            {canModTarget && (
                                              <>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setOpenMenuMemberId(null);
                                                    setSelectedMemberId(m.user_id);
                                                  }}
                                                  className="min-h-[40px] px-2.5 rounded-xl bg-[#101013] light:bg-white border border-[#26262c] light:border-zinc-200 text-xs font-medium text-white light:text-zinc-900 flex items-center gap-1.5 cursor-pointer"
                                                >
                                                  <Shield className="w-3.5 h-3.5 shrink-0" />
                                                  <span className="truncate">{t('member.editRoles')}</span>
                                                </button>

                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setOpenMenuMemberId(null);
                                                    setSelectedMemberId(m.user_id);
                                                  }}
                                                  className="min-h-[40px] px-2.5 rounded-xl bg-[#101013] light:bg-white border border-[#26262c] light:border-zinc-200 text-xs font-medium text-white light:text-zinc-900 flex items-center gap-1.5 cursor-pointer"
                                                >
                                                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                                                  <span className="truncate">{t('member.editNickname')}</span>
                                                </button>

                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setOpenMenuMemberId(null);
                                                    setSelectedMemberId(m.user_id);
                                                  }}
                                                  className="min-h-[40px] px-2.5 rounded-xl bg-[#101013] light:bg-white border border-[#26262c] light:border-zinc-200 text-xs font-medium text-white light:text-zinc-900 flex items-center gap-1.5 cursor-pointer"
                                                >
                                                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                                  <span className="truncate">{t('member.assignMultiRoles')}</span>
                                                </button>

                                                <button
                                                  type="button"
                                                  onClick={() => void handleQuickMemberAction('verify', m)}
                                                  className="min-h-[40px] px-2.5 rounded-xl bg-[#101013] light:bg-white border border-[#26262c] light:border-zinc-200 text-xs font-medium text-white light:text-zinc-900 flex items-center gap-1.5 cursor-pointer"
                                                >
                                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                                  <span className="truncate">
                                                    {m.is_verified ? t('mod.unverify') : t('mod.verifyMember')}
                                                  </span>
                                                </button>

                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    void handleQuickMemberAction(
                                                      isTimedOut ? 'untimeout' : 'timeout',
                                                      m
                                                    )
                                                  }
                                                  className="min-h-[40px] px-2.5 rounded-xl bg-[#101013] light:bg-white border border-[#26262c] light:border-zinc-200 text-xs font-medium text-white light:text-zinc-900 flex items-center gap-1.5 cursor-pointer"
                                                >
                                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                                  <span className="truncate">
                                                    {isTimedOut ? t('mod.removeTimeout') : t('mod.timeoutMember')}
                                                  </span>
                                                </button>

                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setOpenMenuMemberId(null);
                                                    setQuickConfirm({ action: 'kick', member: m });
                                                  }}
                                                  className="min-h-[40px] px-2.5 rounded-xl bg-red-500/12 border border-red-500/30 text-xs font-semibold text-red-400 light:text-red-600 flex items-center gap-1.5 cursor-pointer"
                                                >
                                                  <UserMinus className="w-3.5 h-3.5 shrink-0" />
                                                  <span className="truncate">{t('mod.kickMember')}</span>
                                                </button>

                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setOpenMenuMemberId(null);
                                                    setQuickConfirm({ action: 'ban', member: m });
                                                  }}
                                                  className="min-h-[40px] px-2.5 rounded-xl bg-red-500/12 border border-red-500/30 text-xs font-semibold text-red-400 light:text-red-600 flex items-center gap-1.5 cursor-pointer"
                                                >
                                                  <Ban className="w-3.5 h-3.5 shrink-0" />
                                                  <span className="truncate">{t('mod.banMember')}</span>
                                                </button>
                                              </>
                                            )}
                                          </motion.div>
                                        )}
                                      </AnimatePresence>
                                    </div>
                                  );
                                })}
                              </div>
                            </section>
                          ))}
                          {renderLoadMore('members', membersTab)}
                        </>
                      )}
                    </div>
                  )}

                  {/* MEDIA */}
                  {activeTab === 'media' && (
                    <div className="space-y-3">
                      {mediaTab.error && renderTabError('media', mediaTab.error)}
                      {mediaTab.loading && !mediaTab.loaded ? (
                        <div className="grid grid-cols-3 gap-2">
                          {Array.from({ length: 9 }).map((_, i) => (
                            <div key={i} className="aspect-square rounded-2xl fc-skeleton" />
                          ))}
                        </div>
                      ) : mediaTab.items.length === 0 ? (
                        renderEmpty(
                          <ImageIcon className="w-5 h-5" />,
                          t('channel.emptyMedia'),
                          t('channel.emptyMediaDesc')
                        )
                      ) : (
                        <>
                          <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
                            {mediaTab.items.map((item) => {
                              const url = item.attachment_url ?? '';
                              const safe = url && isSafeMediaUrl(url);
                              const isVideo =
                                item.message_type === 'video' ||
                                (item.attachment_mime ?? '').startsWith('video/');
                              if (!safe) return null;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => {
                                    if (isVideo && onOpenFullscreenVideo) {
                                      onOpenFullscreenVideo({
                                        message: {
                                          id: item.id,
                                          conversation_id: groupId,
                                          channel_id: channel.id,
                                          sender_id: item.sender_id,
                                          content: item.content ?? '',
                                          message_type: 'video',
                                          attachment_url: url,
                                          attachment_storage_ref:
                                            item.attachment_storage_ref ?? null,
                                          attachment_name: item.attachment_name ?? 'Video',
                                          attachment_mime: item.attachment_mime ?? 'video/mp4',
                                          attachment_size: item.attachment_size ?? null,
                                          duration_seconds: item.duration_seconds ?? null,
                                          reply_to_id: null,
                                          edited_at: null,
                                          deleted_at: null,
                                          created_at: item.created_at,
                                          sender: item.sender,
                                        },
                                        url,
                                        storageRef: item.attachment_storage_ref ?? null,
                                        posterUrl: getCachedVideoThumbnail(
                                          item.attachment_storage_ref || item.id
                                        ),
                                        startTime: 0,
                                        autoPlay: true,
                                      });
                                    } else if (isVideo && isSafeExternalHref(url)) {
                                      onPreviewMedia(url, item.attachment_name || 'Video');
                                    } else {
                                      onPreviewMedia(url, item.attachment_name || 'Media');
                                    }
                                  }}
                                  className="relative aspect-square rounded-2xl overflow-hidden bg-[#141416] light:bg-zinc-200 border border-[#26262a] light:border-zinc-200 group cursor-pointer press-scale"
                                >
                                  {isVideo ? (
                                    <ChannelVideoGridThumb
                                      url={url}
                                      cacheKey={item.attachment_storage_ref || item.id}
                                      name={item.attachment_name || 'Video'}
                                      durationSeconds={item.duration_seconds}
                                    />
                                  ) : (
                                    <img
                                      src={url}
                                      alt={item.attachment_name || 'Shared media'}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          {renderLoadMore('media', mediaTab)}
                        </>
                      )}
                    </div>
                  )}

                  {/* PINS */}
                  {activeTab === 'pins' && (
                    <div className="space-y-2.5">
                      {pinsTab.error && renderTabError('pins', pinsTab.error)}
                      {pinsTab.loading && !pinsTab.loaded ? (
                        renderSkeletonList(4)
                      ) : pinsTab.items.length === 0 ? (
                        renderEmpty(
                          <Pin className="w-5 h-5" />,
                          t('channel.emptyPins'),
                          t('channel.emptyPinsDesc')
                        )
                      ) : (
                        <>
                          {pinsTab.items.map((pm) => (
                            <article
                              key={pm.id}
                              className="p-4 rounded-3xl bg-[#111113] light:bg-white border border-[#242428] light:border-zinc-200 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedMemberId(pm.sender_id)}
                                  className="flex items-center gap-2 min-w-0 cursor-pointer"
                                >
                                  <Avatar
                                    src={pm.sender?.avatar_url}
                                    name={pm.sender?.display_name || 'Member'}
                                    size="xs"
                                  />
                                  <span className="text-xs font-semibold text-white light:text-zinc-900 truncate">
                                    {pm.sender?.display_name || 'Member'}
                                  </span>
                                  <span className="text-[11px] text-zinc-500 font-mono-tabular shrink-0">
                                    {formatDate(pm.created_at)}
                                  </span>
                                </button>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {onJumpToMessage && (
                                    <button
                                      type="button"
                                      onClick={() => onJumpToMessage(pm.id)}
                                      className="min-h-[32px] px-2.5 rounded-xl bg-[#1a1a1d] light:bg-zinc-100 border border-[#2c2c30] light:border-zinc-200 text-[11px] font-medium text-white light:text-zinc-900 cursor-pointer"
                                    >
                                      {t('channel.jump')}
                                    </button>
                                  )}
                                  {overview?.can_pin_messages && onTogglePinMessage && (
                                    <button
                                      type="button"
                                      onClick={() => void handleUnpin(pm.id)}
                                      className="min-h-[32px] px-2.5 rounded-xl bg-[#1a1a1d] light:bg-zinc-100 border border-[#2c2c30] light:border-zinc-200 text-[11px] font-medium text-zinc-300 light:text-zinc-700 cursor-pointer"
                                    >
                                      {t('channel.unpin')}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="text-sm text-zinc-200 light:text-zinc-800 whitespace-pre-wrap break-words leading-relaxed">
                                {pm.content || pm.attachment_name || t('channel.mediaAttachment')}
                              </p>
                            </article>
                          ))}
                          {renderLoadMore('pins', pinsTab)}
                        </>
                      )}
                    </div>
                  )}

                  {/* THREADS */}
                  {activeTab === 'threads' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-zinc-400 light:text-zinc-600">
                          {t('channel.tabThreads')}
                        </h3>
                        <button
                          type="button"
                          onClick={() => setNewThreadOpen((v) => !v)}
                          className="min-h-[36px] px-3 rounded-xl bg-white text-black hover:bg-zinc-200 light:bg-zinc-900 light:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer press-scale"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{t('channel.newThread')}</span>
                        </button>
                      </div>

                      <AnimatePresence>
                        {newThreadOpen && (
                          <motion.form
                            onSubmit={(e) => void handleCreateThread(e)}
                            initial={reducedMotion ? false : { opacity: 0, y: -6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                            className="p-3.5 rounded-3xl bg-[#111113] light:bg-white border border-[#2a2a2e] light:border-zinc-200 space-y-2.5"
                          >
                            <input
                              type="text"
                              maxLength={100}
                              value={newThreadTitle}
                              onChange={(e) => setNewThreadTitle(e.target.value)}
                              placeholder={t('channel.threadTitlePlaceholder')}
                              className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none"
                            />
                            {threadError && (
                              <p className="text-xs text-red-400 light:text-red-600">{threadError}</p>
                            )}
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setNewThreadOpen(false);
                                  setThreadError(null);
                                }}
                                className="min-h-[36px] px-3 rounded-xl border border-[#2e2e32] light:border-zinc-300 text-xs text-zinc-300 light:text-zinc-700 cursor-pointer"
                              >
                                {t('common.cancel')}
                              </button>
                              <button
                                type="submit"
                                disabled={creatingThread || !newThreadTitle.trim()}
                                className="min-h-[36px] px-4 rounded-xl bg-white text-black light:bg-zinc-900 light:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                {creatingThread && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>{t('common.create')}</span>
                              </button>
                            </div>
                          </motion.form>
                        )}
                      </AnimatePresence>

                      {threadsTab.error && renderTabError('threads', threadsTab.error)}
                      {threadsTab.loading && !threadsTab.loaded ? (
                        renderSkeletonList(4)
                      ) : threadsTab.items.length === 0 ? (
                        renderEmpty(
                          <MessageSquare className="w-5 h-5" />,
                          t('channel.emptyThreads'),
                          t('channel.emptyThreadsDesc')
                        )
                      ) : (
                        <>
                          {threadsTab.items.map((th) => (
                            <button
                              key={th.id}
                              type="button"
                              onClick={() => {
                                if (th.starter_message_id && onJumpToMessage) {
                                  onJumpToMessage(th.starter_message_id);
                                }
                              }}
                              className="w-full p-4 rounded-3xl bg-[#111113] light:bg-white border border-[#242428] light:border-zinc-200 hover:border-white/30 light:hover:border-zinc-400 text-start flex items-start justify-between gap-3 cursor-pointer transition-colors press-scale"
                            >
                              <div className="min-w-0 space-y-1 flex-1">
                                <p className="text-sm font-semibold text-white light:text-zinc-900 line-clamp-2 break-words">
                                  {th.title}
                                </p>
                                <div className="flex items-center flex-wrap gap-x-2 text-xs text-zinc-400 light:text-zinc-600">
                                  <span>{th.creator?.display_name || 'Member'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono-tabular">
                                    {formatDate(th.last_message_at)}
                                  </span>
                                </div>
                              </div>
                              <div className="px-2.5 py-1 rounded-xl bg-[#1a1a1d] light:bg-zinc-100 border border-[#2c2c30] light:border-zinc-200 text-xs font-mono-tabular text-white light:text-zinc-900 shrink-0">
                                {th.reply_count} {t('channel.replies')}
                              </div>
                            </button>
                          ))}
                          {renderLoadMore('threads', threadsTab)}
                        </>
                      )}
                    </div>
                  )}

                  {/* LINKS */}
                  {activeTab === 'links' && (
                    <div className="space-y-2.5">
                      {linksTab.error && renderTabError('links', linksTab.error)}
                      {linksTab.loading && !linksTab.loaded ? (
                        renderSkeletonList(5)
                      ) : linksTab.items.length === 0 ? (
                        renderEmpty(
                          <Link2 className="w-5 h-5" />,
                          t('channel.emptyLinks'),
                          t('channel.emptyLinksDesc')
                        )
                      ) : (
                        <>
                          {linksTab.items
                            .filter((l) => isSafeExternalHref(l.url))
                            .map((link) => (
                              <a
                                key={link.id}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block p-4 rounded-3xl bg-[#111113] light:bg-white border border-[#242428] light:border-zinc-200 hover:border-white/35 light:hover:border-zinc-400 transition-colors space-y-1.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold text-zinc-300 light:text-zinc-700 truncate">
                                      {link.hostname}
                                    </p>
                                    <p className="text-sm font-medium text-white light:text-zinc-900 truncate mt-0.5">
                                      {link.url}
                                    </p>
                                  </div>
                                  <ExternalLink className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
                                </div>
                                {link.context && link.context !== link.url && (
                                  <p className="text-xs text-zinc-400 light:text-zinc-600 line-clamp-2 break-words">
                                    {link.context}
                                  </p>
                                )}
                                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                                  <span>{link.sender?.display_name || 'Member'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono-tabular">
                                    {formatDate(link.created_at)}
                                  </span>
                                </div>
                              </a>
                            ))}
                          {renderLoadMore('links', linksTab)}
                        </>
                      )}
                    </div>
                  )}

                  {/* FILES */}
                  {activeTab === 'files' && (
                    <div className="space-y-2.5">
                      {filesTab.error && renderTabError('files', filesTab.error)}
                      {filesTab.loading && !filesTab.loaded ? (
                        renderSkeletonList(5)
                      ) : filesTab.items.length === 0 ? (
                        renderEmpty(
                          <FileText className="w-5 h-5" />,
                          t('channel.emptyFiles'),
                          t('channel.emptyFilesDesc')
                        )
                      ) : (
                        <>
                          {filesTab.items.map((f) => {
                            const href = f.attachment_url ?? '';
                            const safeHref = href && isSafeExternalHref(href);
                            return (
                              <div
                                key={f.id}
                                className="p-3.5 rounded-2xl bg-[#111113] light:bg-white border border-[#242428] light:border-zinc-200 flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div className="w-10 h-10 rounded-2xl bg-[#1a1a1d] light:bg-zinc-100 border border-[#2c2c30] light:border-zinc-200 flex items-center justify-center text-white light:text-zinc-900 shrink-0">
                                    <FileText className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-white light:text-zinc-900 truncate">
                                      {f.attachment_name || t('channel.untitledFile')}
                                    </p>
                                    <div className="flex items-center flex-wrap gap-x-2 text-[11px] text-zinc-400 light:text-zinc-600">
                                      <span>{f.attachment_mime || f.message_type}</span>
                                      {typeof f.attachment_size === 'number' && f.attachment_size > 0 && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="font-mono-tabular">
                                            {formatBytes(f.attachment_size)}
                                          </span>
                                        </>
                                      )}
                                      <span aria-hidden="true">·</span>
                                      <span>{f.sender?.display_name || 'Member'}</span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono-tabular">
                                        {formatDate(f.created_at)}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {safeHref && (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={t('common.open')}
                                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-[#1a1a1d] light:bg-zinc-100 border border-[#2c2c30] light:border-zinc-200 text-zinc-200 light:text-zinc-800 hover:text-white shrink-0"
                                  >
                                    <ExternalLink className="w-4 h-4" />
                                  </a>
                                )}
                              </div>
                            );
                          })}
                          {renderLoadMore('files', filesTab)}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Channel Settings Sheet */}
      <ChannelSettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        groupId={groupId}
        channel={currentChannel}
        categories={categories}
        myNotifyLevel={notifyLevel}
        pinnedMessages={pinsTab.items}
        canManageChannel={Boolean(overview?.can_manage_channel)}
        canPinMessages={Boolean(overview?.can_pin_messages)}
        reducedMotion={reducedMotion}
        onNotifyLevelChange={(level) => {
          setOverview((prev) => (prev ? { ...prev, my_notify_level: level } : prev));
        }}
        onJumpToMessage={onJumpToMessage}
        onUnpinMessage={onTogglePinMessage ? handleUnpin : undefined}
        onManageChannelPermissions={onManageChannelPermissions}
        onSaved={async (updated) => {
          setOverview((prev) => (prev ? { ...prev, channel: updated } : prev));
          await onRefreshChannels?.();
          await loadOverview(true);
        }}
      />

      {/* Member Profile Panel */}
      {selectedMemberId && (
        <MemberProfilePanel
          open={Boolean(selectedMemberId)}
          onClose={() => setSelectedMemberId(null)}
          groupId={groupId}
          userId={selectedMemberId}
          currentUser={currentUser}
          reducedMotion={reducedMotion}
          onStartDm={onStartDm}
          onOpenConversation={onOpenConversation}
          onSendFriendRequest={onSendFriendRequest}
          onMemberUpdated={handleMemberUpdated}
        />
      )}

      {/* Kick / Ban Confirmation Modal */}
      {quickConfirm && (
        <div className="fixed inset-0 z-[95] bg-black/80 light:bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm p-5 rounded-3xl bg-[#101012] light:bg-white border border-red-500/35 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <h3 className="font-display text-base font-bold text-red-400 light:text-red-600">
                {quickConfirm.action === 'kick' ? t('mod.kickMember') : t('mod.banMember')}
              </h3>
              <p className="text-xs text-zinc-300 light:text-zinc-700">
                {quickConfirm.action === 'kick'
                  ? t('mod.confirmKick', {
                      name: quickConfirm.member.nickname || quickConfirm.member.profile?.display_name || 'Member',
                    })
                  : t('mod.confirmBan', {
                      name: quickConfirm.member.nickname || quickConfirm.member.profile?.display_name || 'Member',
                    })}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickConfirm(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#2c2c32] light:border-zinc-300 text-xs font-semibold text-zinc-300 light:text-zinc-700 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={Boolean(memberActionBusyId)}
                onClick={() => void handleConfirmKickOrBan()}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {memberActionBusyId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t('common.confirm')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Channel Report Modal */}
      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        groupId={groupId}
        currentUserId={currentUser.id}
        targetType="channel"
        targetChannelId={channel.id}
        targetLabel={`#${currentChannel.name}`}
        reducedMotion={reducedMotion}
      />
    </>
  );
};

