import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { WifiOff } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { BottomNav } from './components/BottomNav';
import { BrandLogo } from './components/BrandLogo';
import type { VideoFullscreenLaunchPayload } from './components/ChatVideoMessage';
import { FullscreenVideoPlayer } from './components/FullscreenVideoPlayer';
import { HomeWorkspace } from './components/HomeWorkspace';
import {
  InviteLandingPage,
  readPendingInviteToken,
  savePendingInviteToken,
} from './components/InviteLandingPage';
import { LoadingSpinner } from './components/LoadingSpinner';
import { NativeGoogleLoginBridge } from './components/NativeGoogleLoginBridge';
import {
  AddFriendModal,
  CreateGroupModal,
  DiscoverCreateModal,
  ForwardMessageModal,
  FriendProfileModal,
  GroupSettingsModal,
  JoinGroupModal,
  MediaLightboxModal,
} from './components/Modals';
import { NotificationsView } from './components/NotificationsView';
import {
  ProfileView,
  type ProfileSubView,
  type SettingsSectionId,
} from './components/ProfileView';
import { GiftReceivePopup } from './components/GiftReceivePopup';
import type { GroupSettingsSectionId } from './components/GroupSettingsModal';
import type { ShopSubView } from './components/ShopView';
import { FullViewSkeleton } from './components/Skeletons';
import {
  APP_EVENTS,
  getLanguage,
  getTheme,
  setLanguage as persistAppLanguage,
  setTheme as persistAppTheme,
  type ThemeMode,
} from './lib/appPreferences';
import { resolveChannelPermissions } from './lib/channelPermissions';
import { useI18n } from './lib/i18n';
import { createDebouncedTask } from './lib/perfUtils';
import { isEveryoneRole } from './lib/rolePermissions';

const ChannelPermissionsModal = lazy(() =>
  import('./components/ChannelPermissionsModal').then((m) => ({ default: m.ChannelPermissionsModal }))
);
const CoinCenterView = lazy(() =>
  import('./components/CoinCenterView').then((m) => ({ default: m.CoinCenterView }))
);
const CommunityEventsModal = lazy(() =>
  import('./components/CommunityEventsModal').then((m) => ({ default: m.CommunityEventsModal }))
);
const CommunityOverviewModal = lazy(() =>
  import('./components/CommunityOverviewModal').then((m) => ({ default: m.CommunityOverviewModal }))
);
const ShardsView = lazy(() =>
  import('./components/ShardsView').then((m) => ({ default: m.ShardsView }))
);
const ShopView = lazy(() =>
  import('./components/ShopView').then((m) => ({ default: m.ShopView }))
);
const CallOverlay = lazy(() =>
  import('./components/CallOverlay').then((m) => ({ default: m.CallOverlay }))
);
const ReportModal = lazy(() =>
  import('./components/ReportModal').then((m) => ({ default: m.ReportModal }))
);
const ServerInviteView = lazy(() =>
  import('./components/ServerInviteView').then((m) => ({ default: m.ServerInviteView }))
);
import { DEFAULT_AVATAR_DECORATIONS, DEFAULT_PROFILE_EFFECTS } from './data/shopCatalog';
import { onAuthStateChanged, onIdTokenChanged } from 'firebase/auth';
import {
  hideNativeSplashScreen,
  initializeCapacitorRuntime,
  subscribeAppResume,
  subscribeDeepLinkAuthCallback,
  subscribeInviteDeepLinks,
  subscribePushNotificationActions,
} from './lib/capacitorBridge';
import { logSafeStartupConfigDiagnostics } from './lib/configDiagnostics';
import {
  canHideNativeSplash,
  deriveAuthScreenView,
  type AuthStatus,
} from './lib/authStateMachine';
import { firebaseAuth, waitForFirebaseAuthReady } from './lib/firebase';
import {
  clearSupabaseBridgeToken,
  initializeSupabaseFromRuntime,
  isFirebaseIdTokenValid,
  isSupabaseConfigured,
  setSupabaseBridgeToken,
  supabase,
} from './lib/supabase';
import { callManager, type CallSession } from './lib/callManager';
import { dedupeById, dedupeByKey } from './lib/dedupe';
import { mergeMessageReadReceipt } from './lib/readReceipts';
import { joinGroupVoiceRoom, type VoiceRoomSession } from './lib/voiceRoom';
import * as api from './services/flickApi';
import type { ChannelPermissionOverrideRecord } from './lib/channelPermissions';
import type {
  AppNotification,
  AvatarDecoration,
  CommunityAnnouncement,
  Conversation,
  DmMessageRequest,
  Friendship,
  GamingEvent,
  GroupCategory,
  GroupPermissions,
  GroupRole,
  GroupRoleDef,
  MainTab,
  Message,
  MotionPreferences,
  Profile,
  ProfileEffect,
  ShopGiftRecord,
  TeamRecruitment,
  UserDecoration,
  UserProfileEffect,
  VoiceParticipant,
} from './types/flick';

const TAB_ORDER: Record<MainTab, number> = {
  home: 0,
  notification: 1,
  profile: 2,
};

function parseTabFromPath(pathname: string): MainTab {
  if (pathname.startsWith('/notifications')) return 'notification';
  if (pathname.startsWith('/profile') || pathname.startsWith('/account')) return 'profile';
  return 'home';
}

function pathForTab(tab: MainTab): string {
  if (tab === 'notification') return '/notifications';
  if (tab === 'profile') return '/profile';
  return '/home';
}

function parseInviteTokenFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/invite\/([^/?#]+)/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]).trim() || null;
    } catch {
      return match[1].trim() || null;
    }
  }
  const param = new URLSearchParams(window.location.search).get('invite');
  return param?.trim() || null;
}

export default function App() {
  const { t } = useI18n();
  const isNativeGoogleBridgeRoute =
    typeof window !== 'undefined' && window.location.pathname === '/native-google-login';
  const [authStatus, setAuthStatus] = useState<AuthStatus>('INITIALIZING');
  const [authRestoreError, setAuthRestoreError] = useState<string | null>(null);
  const [isRetryingAuth, setIsRetryingAuth] = useState(false);
  const authListenersAttachedRef = useRef(false);
  const loadWorkspaceDataRef = useRef<(userId: string) => Promise<void>>(async () => {});
  const authStatusRef = useRef<AuthStatus>('INITIALIZING');
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [inviteRouteToken, setInviteRouteToken] = useState<string | null>(() => {
    const fromUrl = parseInviteTokenFromLocation();
    if (fromUrl) {
      savePendingInviteToken(fromUrl);
      return fromUrl;
    }
    return readPendingInviteToken();
  });
  const [inviteAuthPrompt, setInviteAuthPrompt] = useState(false);

  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const profileRef = useRef<Profile | null>(null);
  const [pendingAuthSuccess, setPendingAuthSuccess] = useState(false);
  const pendingAuthSuccessRef = useRef(false);
  const [redirectSuccessKind, setRedirectSuccessKind] = useState<'login' | 'signup' | null>(null);
  const [redirectAuthError, setRedirectAuthError] = useState<string | null>(null);
  const [redirectPendingLink, setRedirectPendingLink] =
    useState<api.AuthAccountConflictError | null>(null);

  useEffect(() => {
    authStatusRef.current = authStatus;
  }, [authStatus]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const [activeTab, setActiveTab] = useState<MainTab>(() =>
    parseTabFromPath(typeof window !== 'undefined' ? window.location.pathname : '/home')
  );
  const [tabDirection, setTabDirection] = useState<number>(1);

  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [publicGroups, setPublicGroups] = useState<Conversation[]>([]);
  const [recommendedPlayers, setRecommendedPlayers] = useState<Profile[]>([]);
  const [gamingEvents, setGamingEvents] = useState<GamingEvent[]>([]);
  const [teamRecruitments, setTeamRecruitments] = useState<TeamRecruitment[]>([]);
  const [communityAnnouncements, setCommunityAnnouncements] = useState<CommunityAnnouncement[]>([]);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeChannelByConv, setActiveChannelByConv] = useState<Record<string, string | null>>({});
  const activeChannelByConvRef = useRef<Record<string, string | null>>({});
  const groupBackHandlerRef = useRef<(() => boolean) | null>(null);
  const videoBackHandlerRef = useRef<(() => boolean) | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, Message[]>>({});
  const [hasMoreByConv, setHasMoreByConv] = useState<Record<string, boolean>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [typingUsersByConv, setTypingUsersByConv] = useState<Record<string, string[]>>({});
  const [voiceByConv, setVoiceByConv] = useState<Record<string, VoiceParticipant[]>>({});
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dmRequests, setDmRequests] = useState<DmMessageRequest[]>([]);

  // Voice Room Live Session
  const voiceSessionRef = useRef<VoiceRoomSession | null>(null);
  const [activeVoiceConvId, setActiveVoiceConvId] = useState<string | null>(null);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState<string | null>(null);
  const [isJoiningVoice, setIsJoiningVoice] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVoiceScreenSharing, setIsVoiceScreenSharing] = useState(false);
  const [localVoiceScreenStream, setLocalVoiceScreenStream] = useState<MediaStream | null>(null);
  const [remoteVoiceScreenShare, setRemoteVoiceScreenShare] = useState<{
    userId: string;
    userName: string;
    stream: MediaStream;
  } | null>(null);
  const [voicePeerStates, setVoicePeerStates] = useState<Record<string, 'connecting' | 'connected'>>({});
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [callSession, setCallSession] = useState<CallSession | null>(null);

  // Modals
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [discoverCreateKind, setDiscoverCreateKind] = useState<
    'event' | 'recruitment' | 'announcement' | null
  >(null);
  const [inspectedProfile, setInspectedProfile] = useState<Profile | null>(null);
  const [settingsGroupId, setSettingsGroupId] = useState<string | null>(null);
  const [groupSettingsInitialSection, setGroupSettingsInitialSection] =
    useState<GroupSettingsSectionId>('overview');
  const [communityOverviewGroupId, setCommunityOverviewGroupId] = useState<string | null>(null);
  const [inviteGroupId, setInviteGroupId] = useState<string | null>(null);
  const [overviewReportTarget, setOverviewReportTarget] = useState<{
    groupId: string;
    targetLabel: string;
  } | null>(null);
  const [communityEventsGroupId, setCommunityEventsGroupId] = useState<string | null>(null);
  const [communityEventsInitialCreate, setCommunityEventsInitialCreate] = useState(false);
  const [groupCategoriesByConv, setGroupCategoriesByConv] = useState<
    Record<string, GroupCategory[]>
  >({});
  const [groupPermissionsByConv, setGroupPermissionsByConv] = useState<
    Record<string, GroupPermissions>
  >({});
  const [groupRolesByConv, setGroupRolesByConv] = useState<Record<string, GroupRoleDef[]>>({});
  const [groupOverridesByConv, setGroupOverridesByConv] = useState<
    Record<string, ChannelPermissionOverrideRecord[]>
  >({});
  const [groupMigration028ByConv, setGroupMigration028ByConv] = useState<Record<string, boolean>>(
    {}
  );
  const [permModalTarget, setPermModalTarget] = useState<{
    groupId: string;
    targetType: 'category' | 'channel';
    targetId: string;
  } | null>(null);
  const [hideMutedChannelsByConv, setHideMutedChannelsByConv] = useState<Record<string, boolean>>(
    () => {
      try {
        const raw = localStorage.getItem('flick_hide_muted_channels_v1');
        return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
      } catch {
        return {};
      }
    }
  );
  const [developerMode, setDeveloperMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('flick_dev_mode_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; alt: string } | null>(null);
  const [videoPlayerSession, setVideoPlayerSession] =
    useState<VideoFullscreenLaunchPayload | null>(null);

  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [coinCenterOpen, setCoinCenterOpen] = useState(false);
  const [streaksByConv, setStreaksByConv] = useState<
    Record<string, import('./types/flick').ChatStreakState>
  >({});
  const [shardsOpen, setShardsOpen] = useState(false);
  const [shardsState, setShardsState] = useState<import('./types/flick').ShardsStatePayload | null>(
    null
  );
  const [shopOpen, setShopOpen] = useState(false);
  const [shopInitialView, setShopInitialView] = useState<ShopSubView>('home');
  const [shopInitialDecorationId, setShopInitialDecorationId] = useState<string | null>(null);
  const [shopCatalog, setShopCatalog] = useState<AvatarDecoration[]>(DEFAULT_AVATAR_DECORATIONS);
  const [profileEffectsCatalog, setProfileEffectsCatalog] =
    useState<ProfileEffect[]>(DEFAULT_PROFILE_EFFECTS);
  const [ownedDecorationIds, setOwnedDecorationIds] = useState<string[]>([]);
  const [ownedDecorationRecords, setOwnedDecorationRecords] = useState<UserDecoration[]>([]);
  const [ownedProfileEffectIds, setOwnedProfileEffectIds] = useState<string[]>([]);
  const [ownedProfileEffectRecords, setOwnedProfileEffectRecords] = useState<UserProfileEffect[]>([]);
  const [lastCoinClaimAt, setLastCoinClaimAt] = useState<string | null>(null);
  const [shopGifts, setShopGifts] = useState<ShopGiftRecord[]>([]);
  const [dismissedGiftIds, setDismissedGiftIds] = useState<string[]>([]);
  const [manualOpenGift, setManualOpenGift] = useState<ShopGiftRecord | null>(null);

  const [requestedSettingsSection, setRequestedSettingsSection] = useState<{
    section: SettingsSectionId;
    nonce: number;
  } | null>(null);
  const [requestedProfileSubView, setRequestedProfileSubView] = useState<{
    view: ProfileSubView;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    activeChannelByConvRef.current = activeChannelByConv;
  }, [activeChannelByConv]);

  // Motion & Battery Preferences
  const [motionPrefs, setMotionPrefs] = useState<MotionPreferences>(() => {
    try {
      const saved = localStorage.getItem('flick_motion_prefs');
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<MotionPreferences>;
        return {
          reducedMotion: Boolean(parsed.reducedMotion),
          redGlowBorders: parsed.redGlowBorders ?? true,
          soundEffects: parsed.soundEffects ?? true,
        };
      }
    } catch {
      // Ignore storage error
    }
    return {
      reducedMotion: false,
      redGlowBorders: true,
      soundEffects: true,
    };
  });

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', motionPrefs.reducedMotion);
    document.documentElement.style.setProperty(
      '--red-glow-intensity',
      motionPrefs.redGlowBorders ? '1' : '0'
    );
    try {
      localStorage.setItem('flick_motion_prefs', JSON.stringify(motionPrefs));
    } catch {
      // Ignore storage error
    }
  }, [motionPrefs]);

  // Network Connectivity Listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // URL Routing
  const navigateToTab = useCallback(
    (nextTab: MainTab) => {
      setShopOpen(false);
      setCoinCenterOpen(false);
      if (nextTab === activeTab) return;
      setTabDirection(TAB_ORDER[nextTab] >= TAB_ORDER[activeTab] ? 1 : -1);
      setActiveTab(nextTab);
      const nextPath = pathForTab(nextTab);
      if (window.location.pathname !== nextPath) {
        window.history.pushState({ tab: nextTab }, '', nextPath);
      }
    },
    [activeTab]
  );

  useEffect(() => {
    document.title =
      activeTab === 'home'
        ? 'Home · flick • Chat'
        : activeTab === 'notification'
        ? 'Notifications · flick • Chat'
        : 'Profile · flick • Chat';
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      const nextInvite = parseInviteTokenFromLocation();
      setInviteRouteToken(nextInvite);
      if (nextInvite) savePendingInviteToken(nextInvite);
      setActiveTab(parseTabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let cleanupInviteLinks = () => {};
    void subscribeInviteDeepLinks((token) => {
      savePendingInviteToken(token);
      setInviteRouteToken(token);
      setInviteAuthPrompt(false);
    }).then((fn) => {
      cleanupInviteLinks = fn;
    });
    return () => cleanupInviteLinks();
  }, []);

  // Capacitor Android Native Bridge (Back button, SplashScreen, Keyboard, StatusBar)
  useEffect(() => {
    let cleanup = () => {};
    void initializeCapacitorRuntime(() => {
      if (callSession) {
        if (callSession.state === 'failed') {
          callManager.cleanup();
        }
        return true;
      }
      if (inviteRouteToken) {
        setInviteRouteToken(null);
        savePendingInviteToken(null);
        return true;
      }
      if (videoPlayerSession) {
        if (videoBackHandlerRef.current && videoBackHandlerRef.current()) {
          return true;
        }
        setVideoPlayerSession(null);
        return true;
      }
      if (lightboxMedia) {
        setLightboxMedia(null);
        return true;
      }
      if (forwardingMessage) {
        setForwardingMessage(null);
        return true;
      }
      if (discoverCreateKind) {
        setDiscoverCreateKind(null);
        return true;
      }
      if (settingsGroupId) {
        setSettingsGroupId(null);
        return true;
      }
      if (inspectedProfile) {
        setInspectedProfile(null);
        return true;
      }
      if (addFriendOpen) {
        setAddFriendOpen(false);
        return true;
      }
      if (createGroupOpen) {
        setCreateGroupOpen(false);
        return true;
      }
      if (joinGroupOpen) {
        setJoinGroupOpen(false);
        return true;
      }
      if (coinCenterOpen) {
        setCoinCenterOpen(false);
        return true;
      }
      if (shardsOpen) {
        setShardsOpen(false);
        return true;
      }
      if (shopOpen) {
        setShopOpen(false);
        return true;
      }
      if (activeTab === 'home' && activeConversationId) {
        if (groupBackHandlerRef.current && groupBackHandlerRef.current()) {
          return true;
        }
        setActiveConversationId(null);
        return true;
      }
      if (activeTab !== 'home') {
        navigateToTab('home');
        return true;
      }
      return false;
    }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup();
  }, [
    inviteRouteToken,
    videoPlayerSession,
    lightboxMedia,
    forwardingMessage,
    discoverCreateKind,
    settingsGroupId,
    inspectedProfile,
    addFriendOpen,
    createGroupOpen,
    joinGroupOpen,
    coinCenterOpen,
    shardsOpen,
    shopOpen,
    activeTab,
    activeConversationId,
    navigateToTab,
    callSession,
  ]);

  const conversationsRef = useRef<Conversation[]>([]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const resolveActiveChannelId = useCallback(
    (convId: string, convList?: Conversation[]): string | null => {
      const explicit = activeChannelByConvRef.current[convId];
      const list = convList ?? conversationsRef.current;
      const conv = list.find((c) => c.id === convId);
      if (!conv || conv.type !== 'group') return null;
      if (explicit && conv.channels?.some((ch) => ch.id === explicit)) return explicit;
      return (
        conv.channels?.find((ch) => ch.channel_type !== 'voice')?.id ??
        conv.channels?.[0]?.id ??
        null
      );
    },
    []
  );

  const refreshShardsState = useCallback(async () => {
    if (!firebaseAuth?.currentUser) return;
    const next = await api.fetchShardsState().catch(() => null);
    if (next) setShardsState(next);
  }, []);

  const refreshShopGifts = useCallback(async () => {
    if (!firebaseAuth?.currentUser) return;
    const res = await api.fetchShopGiftsHistory().catch(() => null);
    if (res && Array.isArray(res.gifts)) {
      setShopGifts(dedupeById(res.gifts));
    }
  }, []);

  const loadWorkspaceData = useCallback(async (uid: string) => {
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    // Wave 1: Critical path for fast interactive Home rendering
    let myProf: Profile | null = null;
    let friends: Friendship[] = [];
    let convRes: Awaited<ReturnType<typeof api.fetchConversations>> = {
      memberConversations: [],
      discoverPublicGroups: [],
    };
    let notifs: AppNotification[] = [];
    try {
      [myProf, friends, convRes, notifs] = await Promise.all([
        api.fetchMyProfile(uid),
        api.fetchFriendships(uid),
        api.fetchConversations(uid),
        api.fetchNotifications(uid),
      ]);
    } catch (err) {
      setWorkspaceError(api.extractApiErrorMessage(err, 'Unable to load workspace data.'));
      setWorkspaceLoading(false);
      throw err;
    }
    setWorkspaceLoading(false);

    if (myProf) {
      setProfile((prev) => ({
        ...myProf,
        ...(prev?.id === myProf.id && typeof prev.coins === 'number'
          ? { coins: prev.coins }
          : {}),
      }));
      // Restore cloud-synced language/theme preferences only when user hasn't set an override locally
      if (myProf.preferred_language && !getLanguage(myProf.id)) {
        persistAppLanguage(myProf.preferred_language, myProf.id);
      }
      if (
        (myProf.theme_mode === 'dark' || myProf.theme_mode === 'light') &&
        getTheme(myProf.id) !== myProf.theme_mode
      ) {
        persistAppTheme(myProf.theme_mode, myProf.id);
      }
    }

    const uniqueFriends = dedupeById(friends);
    const uniqueConvs = dedupeById(convRes.memberConversations);
    const uniqueNotifs = dedupeById(notifs);
    setFriendships(uniqueFriends);
    setConversations(uniqueConvs);
    conversationsRef.current = uniqueConvs;
    setGroupCategoriesByConv((prev) => {
      const next = { ...prev };
      for (const c of uniqueConvs) {
        if (c.type === 'group' && Array.isArray(c.categories) && c.categories.length > 0) {
          next[c.id] = dedupeById(c.categories);
        }
      }
      return next;
    });
    setPublicGroups(dedupeById(convRes.discoverPublicGroups));
    setNotifications(uniqueNotifs);

    // Wave 2: Deferred non-blocking enrichment (shop, shards, discover, streaks, gifts)
    void Promise.all([
      api.fetchDiscoverFeed(uid).catch(() => null),
      firebaseAuth?.currentUser
        ? api.fetchDiscoverCommunities().catch(() => null)
        : Promise.resolve(null),
      firebaseAuth?.currentUser
        ? api.fetchShopState().catch(() => null)
        : Promise.resolve(null),
      firebaseAuth?.currentUser
        ? api.fetchShardsState().catch(() => null)
        : Promise.resolve(null),
      firebaseAuth?.currentUser
        ? api.fetchAllChatStreaks().catch(() => null)
        : Promise.resolve(null),
      firebaseAuth?.currentUser
        ? api.fetchShopGiftsHistory().catch(() => null)
        : Promise.resolve(null),
      firebaseAuth?.currentUser
        ? api.fetchDmMessageRequests().catch(() => null)
        : Promise.resolve(null),
    ]).then(([discover, discoverGroups, shopRes, shardsRes, streaksRes, giftsRes, dmReqRes]) => {
      if (dmReqRes && Array.isArray(dmReqRes.incoming)) {
        setDmRequests(dedupeById(dmReqRes.incoming));
      }
      if (giftsRes && Array.isArray(giftsRes.gifts)) {
        setShopGifts(dedupeById(giftsRes.gifts));
      }
      if (streaksRes && Array.isArray(streaksRes.streaks)) {
        setStreaksByConv((prev) => {
          const next = { ...prev };
          for (const s of streaksRes.streaks) {
            const existing = next[s.conversationId];
            next[s.conversationId] = {
              ...s,
              iSentToday: existing?.iSentToday ?? false,
              peerSentToday: existing?.peerSentToday ?? false,
              qualifiedToday: existing?.qualifiedToday ?? false,
              historyDays: existing?.historyDays ?? [],
            };
          }
          return next;
        });
      }
      if (shardsRes) {
        setShardsState(shardsRes);
      }
      if (shopRes) {
        if (Array.isArray(shopRes.catalog) && shopRes.catalog.length > 0) {
          setShopCatalog(dedupeById(shopRes.catalog));
        }
        if (
          Array.isArray(shopRes.profileEffectsCatalog) &&
          shopRes.profileEffectsCatalog.length > 0
        ) {
          setProfileEffectsCatalog(dedupeById(shopRes.profileEffectsCatalog));
        }
        setOwnedDecorationIds(
          Array.isArray(shopRes.ownedDecorationIds) ? shopRes.ownedDecorationIds : []
        );
        setOwnedDecorationRecords(Array.isArray(shopRes.ownedRecords) ? shopRes.ownedRecords : []);
        setOwnedProfileEffectIds(
          Array.isArray(shopRes.ownedProfileEffectIds) ? shopRes.ownedProfileEffectIds : []
        );
        setOwnedProfileEffectRecords(
          Array.isArray(shopRes.ownedProfileEffectRecords) ? shopRes.ownedProfileEffectRecords : []
        );
        setLastCoinClaimAt(shopRes.lastCoinClaimAt ?? null);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                coins: shopRes.coins,
                shards: shopRes.shards,
                equipped_decoration_id: shopRes.equippedDecorationId,
                equipped_profile_effect_id: shopRes.equippedProfileEffectId ?? null,
                last_coin_claim_at: shopRes.lastCoinClaimAt,
              }
            : prev
        );
      }
      if (Array.isArray(discoverGroups)) {
        setPublicGroups(dedupeById(discoverGroups.filter((g) => !g.is_member)));
      }
      if (discover) {
        setRecommendedPlayers(dedupeById(discover.recommendedPlayers));
        setGamingEvents(dedupeById(discover.events));
        setTeamRecruitments(dedupeById(discover.recruitments));
        setCommunityAnnouncements(dedupeById(discover.announcements));
      }
    });
  }, []);

  useEffect(() => {
    loadWorkspaceDataRef.current = loadWorkspaceData;
  }, [loadWorkspaceData]);

  // Retry restoring the active Firebase user session without signing out or creating a new account.
  const retryAuthRestore = useCallback(async () => {
    if (!firebaseAuth) {
      setAuthRestoreError(null);
      setAuthStatus('UNAUTHENTICATED');
      return;
    }
    setIsRetryingAuth(true);
    setAuthRestoreError(null);
    setAuthStatus('RESTORING_SESSION');
    try {
      await waitForFirebaseAuthReady();
      const fbUser = firebaseAuth.currentUser;
      if (!fbUser) {
        clearSupabaseBridgeToken();
        api.clearCachedProfile();
        setSessionUserId(null);
        setProfile(null);
        setAuthStatus('UNAUTHENTICATED');
        return;
      }

      const cachedProfile = api.readCachedProfile(fbUser.uid);
      if (cachedProfile) {
        setProfile(cachedProfile);
        setSessionUserId(cachedProfile.id);
      }

      const supaOk = isSupabaseConfigured || (await initializeSupabaseFromRuntime());
      if (!supaOk) {
        if (cachedProfile) {
          setAuthStatus('AUTHENTICATED');
          setGlobalNotice('Unable to reach server configuration. Showing saved session.');
        } else {
          setAuthRestoreError('Unable to reach FLICK CHAT servers. Check your connection and retry.');
          setAuthStatus('ERROR');
        }
        return;
      }

      const synced = await api.syncFirebaseSessionWithBackend(fbUser);
      setProfile(synced.profile);
      setSessionUserId(synced.profile.id);
      setAuthRestoreError(null);
      setAuthStatus('AUTHENTICATED');
      if (!synced.hasAuthenticatedRoleClaim && synced.claimError) {
        setGlobalNotice(synced.claimError);
      }
      await loadWorkspaceDataRef.current(synced.profile.id);
    } catch (err) {
      const formatted = api.formatWorkspaceAuthError(err, null);
      if (profileRef.current) {
        setGlobalNotice(formatted);
        setAuthStatus('AUTHENTICATED');
      } else {
        setAuthRestoreError(formatted);
        setAuthStatus('ERROR');
      }
    } finally {
      setIsRetryingAuth(false);
    }
  }, []);

  // Bootstrap & Monitor Real Firebase Authentication State + Sync Verified Supabase Session
  useEffect(() => {
    let mounted = true;
    let unsubscribeAuth: (() => void) | undefined;
    let unsubscribeIdToken: (() => void) | undefined;
    let unsubscribeDeepLink: (() => void) | undefined;

    if (isNativeGoogleBridgeRoute) {
      return;
    }

    if (authListenersAttachedRef.current) {
      return;
    }
    authListenersAttachedRef.current = true;

    const initAuth = async () => {
      // Kick off runtime config hydration concurrently without flashing AuthGate prematurely
      const runtimeReadyPromise = initializeSupabaseFromRuntime().then((ok) => {
        logSafeStartupConfigDiagnostics();
        return ok;
      });

      if (firebaseAuth) {
        const auth = firebaseAuth;
        unsubscribeIdToken = onIdTokenChanged(auth, async (fbUser) => {
          if (!mounted) return;
          if (!fbUser) {
            // Only clear bridge token when Firebase has finished initializing persistence
            await waitForFirebaseAuthReady();
            if (!mounted || auth.currentUser) return;
            clearSupabaseBridgeToken();
            return;
          }
          try {
            const idToken = await fbUser.getIdToken(false);
            if (mounted && isFirebaseIdTokenValid(idToken, 5_000)) {
              setSupabaseBridgeToken(idToken);
            }
          } catch {
            // accessToken callback will force-refresh on the next Supabase request
          }
        });

        // Await initial persistence restoration before accepting any null auth callback
        const authReadyPromise = waitForFirebaseAuthReady();

        unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
          if (!mounted) return;

          if (!fbUser) {
            await authReadyPromise;
            if (!mounted || auth.currentUser) return;
            clearSupabaseBridgeToken();
            api.clearCachedProfile();
            setSessionUserId(null);
            setProfile(null);
            setAuthRestoreError(null);
            setAuthStatus('UNAUTHENTICATED');
            return;
          }

          // When AuthGate is actively driving interactive login/signup, let AuthGate finish
          // syncing profile metadata and showing the cinematic checkmark before entering Home.
          if (pendingAuthSuccessRef.current) {
            return;
          }

          setAuthRestoreError(null);

          // Immediately restore the verified UID-scoped display profile snapshot so returning
          // users open Home directly while the backend verifies/refreshes in the background.
          const cachedProfile = api.readCachedProfile(fbUser.uid);
          if (cachedProfile) {
            setProfile(cachedProfile);
            setSessionUserId(cachedProfile.id);
            setAuthStatus('AUTHENTICATED');
          } else {
            setAuthStatus('RESTORING_SESSION');
          }

          await runtimeReadyPromise;
          if (!mounted || pendingAuthSuccessRef.current) return;

          if (!isSupabaseConfigured) {
            if (cachedProfile) {
              setAuthStatus('AUTHENTICATED');
              setGlobalNotice('Unable to reach server configuration. Showing saved session.');
            } else {
              setAuthRestoreError(
                'Unable to connect to FLICK CHAT backend. Your session is preserved — please retry.'
              );
              setAuthStatus('ERROR');
            }
            return;
          }

          let claimErrorNotice: string | null = null;
          try {
            const synced = await api.syncFirebaseSessionWithBackend(fbUser);
            if (!mounted || pendingAuthSuccessRef.current) return;
            setProfile(synced.profile);
            setSessionUserId(synced.profile.id);
            setAuthRestoreError(null);
            setAuthStatus('AUTHENTICATED');
            if (!synced.hasAuthenticatedRoleClaim && synced.claimError) {
              claimErrorNotice = synced.claimError;
              setGlobalNotice(synced.claimError);
            }
            await loadWorkspaceDataRef.current(synced.profile.id);
          } catch (err) {
            if (!mounted || pendingAuthSuccessRef.current) return;
            const formatted = api.formatWorkspaceAuthError(err, claimErrorNotice);
            console.error('[FLICK GoogleAuth] Backend session sync failed in onAuthStateChanged:', formatted);
            setGlobalNotice(formatted);
            if (cachedProfile || profileRef.current) {
              setAuthStatus('AUTHENTICATED');
            } else {
              // Keep Firebase session intact and show Retry state — never flash Signup/Login!
              setAuthRestoreError(formatted);
              setAuthStatus('ERROR');
            }
          }
        });
      } else if (mounted) {
        setAuthStatus('UNAUTHENTICATED');
      }

      if (firebaseAuth) {
        const redirectRes = await api.consumeGoogleRedirectResult();
        if (redirectRes && mounted) {
          if (redirectRes.conflict) {
            setRedirectPendingLink(redirectRes.conflict);
            setRedirectAuthError(redirectRes.conflict.message);
          } else if (redirectRes.errorMessage) {
            pendingAuthSuccessRef.current = false;
            setPendingAuthSuccess(false);
            setRedirectAuthError(redirectRes.errorMessage);
          } else if (redirectRes.user) {
            pendingAuthSuccessRef.current = true;
            setPendingAuthSuccess(true);
            setRedirectSuccessKind(redirectRes.isNewUser ? 'signup' : 'login');
          }
        }
      }

      unsubscribeDeepLink = await subscribeDeepLinkAuthCallback(async (rawUrl) => {
        if (!mounted || !firebaseAuth) return;
        try {
          const parsed = new URL(rawUrl);
          const handoffCode = parsed.searchParams.get('code');
          const handoffState = parsed.searchParams.get('state');
          if (handoffCode && handoffState) {
            pendingAuthSuccessRef.current = true;
            setPendingAuthSuccess(true);
            try {
              const completed = await api.completeNativeBrowserGoogleAuth(handoffCode, handoffState);
              if (!mounted) return;
              setRedirectPendingLink(null);
              setRedirectAuthError(null);
              setAuthRestoreError(null);
              setRedirectSuccessKind(completed.isNewUser ? 'signup' : 'login');
              setProfile(completed.profile);
              setSessionUserId(completed.profile.id);
              setAuthStatus('AUTHENTICATED');
              await loadWorkspaceDataRef.current(completed.profile.id);
            } catch (err) {
              if (!mounted) return;
              pendingAuthSuccessRef.current = false;
              setPendingAuthSuccess(false);
              if (err instanceof api.AuthAccountConflictError && err.kind === 'link_google_to_password') {
                setRedirectPendingLink(err);
                setRedirectAuthError(err.message);
              } else {
                setRedirectAuthError(
                  err instanceof Error ? err.message : 'Unable to finish Google sign-in.'
                );
              }
            }
            return;
          }
        } catch {
          // Non-URL or redirect fallback
        }
        const redirectRes = await api.consumeGoogleRedirectResult();
        if (redirectRes && mounted) {
          if (redirectRes.conflict) {
            setRedirectPendingLink(redirectRes.conflict);
            setRedirectAuthError(redirectRes.conflict.message);
            return;
          }
          if (redirectRes.errorMessage) {
            setRedirectAuthError(redirectRes.errorMessage);
            return;
          }
          if (redirectRes.user) {
            pendingAuthSuccessRef.current = true;
            setPendingAuthSuccess(true);
            setRedirectSuccessKind(redirectRes.isNewUser ? 'signup' : 'login');
            return;
          }
        }
        await runtimeReadyPromise;
        if (firebaseAuth.currentUser && !pendingAuthSuccessRef.current && isSupabaseConfigured) {
          try {
            const synced = await api.syncFirebaseSessionWithBackend(firebaseAuth.currentUser);
            if (!mounted) return;
            setProfile(synced.profile);
            setSessionUserId(synced.profile.id);
            setAuthRestoreError(null);
            setAuthStatus('AUTHENTICATED');
            await loadWorkspaceDataRef.current(synced.profile.id);
          } catch (err) {
            if (!mounted) return;
            const formatted = api.formatWorkspaceAuthError(err, null);
            setGlobalNotice(formatted);
            if (!profileRef.current) {
              setAuthRestoreError(formatted);
              setAuthStatus('ERROR');
            }
          }
        }
      });
    };

    void initAuth();

    return () => {
      mounted = false;
      authListenersAttachedRef.current = false;
      unsubscribeAuth?.();
      unsubscribeIdToken?.();
      unsubscribeDeepLink?.();
    };
  }, [isNativeGoogleBridgeRoute]);

  // Select Conversation & Load Paginated Messages
  const handleSelectConversation = useCallback(
    async (convId: string | null, opts?: { isGroup?: boolean }) => {
      setActiveConversationId(convId);
      if (!convId || !sessionUserId) return;

      const channelId = resolveActiveChannelId(convId);
      if (channelId) {
        setActiveChannelByConv((prev) => ({ ...prev, [convId]: channelId }));
      }

      setLoadingMessages(true);
      try {
        const msgs = dedupeById(await api.fetchMessages(convId, 40, undefined, channelId));
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
        setHasMoreByConv((prev) => ({ ...prev, [convId]: msgs.length === 40 }));
        if (channelId) {
          void api.markChannelRead(channelId, sessionUserId);
        }
        const targetConv = conversationsRef.current.find((c) => c.id === convId);
        if (targetConv?.type === 'dm' && firebaseAuth?.currentUser) {
          void api
            .fetchChatStreak(convId)
            .then((streakState) => {
              setStreaksByConv((prev) => ({ ...prev, [convId]: streakState }));
            })
            .catch(() => {});
        }
        if (opts?.isGroup || targetConv?.type === 'group') {
          void api
            .fetchGroupWorkspace(convId)
            .then((ws) => {
              if (Array.isArray(ws.categories)) {
                setGroupCategoriesByConv((prev) => ({
                  ...prev,
                  [convId]: dedupeById(ws.categories ?? []),
                }));
              }
              if (ws.myPermissions) {
                setGroupPermissionsByConv((prev) => ({ ...prev, [convId]: ws.myPermissions }));
              }
              if (Array.isArray(ws.roles)) {
                setGroupRolesByConv((prev) => ({ ...prev, [convId]: dedupeById(ws.roles ?? []) }));
              }
              if (Array.isArray(ws.permissionOverrides)) {
                setGroupOverridesByConv((prev) => ({
                  ...prev,
                  [convId]: dedupeById(ws.permissionOverrides ?? []),
                }));
              }
              if (typeof ws.migration028Applied === 'boolean') {
                setGroupMigration028ByConv((prev) => ({
                  ...prev,
                  [convId]: Boolean(ws.migration028Applied),
                }));
              }
              if (ws.group || Array.isArray(ws.channels) || Array.isArray(ws.categories)) {
                setConversations((prev) => {
                  const updated = dedupeById(
                    prev.map((c) =>
                      c.id === convId
                        ? {
                            ...c,
                            ...(ws.group ? ws.group : {}),
                            categories: Array.isArray(ws.categories)
                              ? dedupeById(ws.categories)
                              : c.categories,
                            channels: Array.isArray(ws.channels)
                              ? dedupeById(ws.channels)
                              : c.channels,
                            members: c.members,
                          }
                        : c
                    )
                  );
                  conversationsRef.current = updated;
                  return updated;
                });
                if (!activeChannelByConvRef.current[convId] && Array.isArray(ws.channels) && ws.channels.length > 0) {
                  const firstText =
                    ws.channels.find((ch) => ch.channel_type !== 'voice')?.id ?? ws.channels[0].id;
                  if (firstText) {
                    setActiveChannelByConv((prev) => ({ ...prev, [convId]: firstText }));
                    activeChannelByConvRef.current = {
                      ...activeChannelByConvRef.current,
                      [convId]: firstText,
                    };
                  }
                }
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        setGlobalNotice(api.extractApiErrorMessage(err, 'Failed to load messages.'));
      } finally {
        setLoadingMessages(false);
      }
    },
    [sessionUserId, resolveActiveChannelId]
  );

  const canManageSettingsByConv = useMemo(() => {
    const map: Record<string, boolean> = {};
    const uid = profile?.id ?? sessionUserId;
    if (!uid) return map;
    for (const c of conversations) {
      if (c.type !== 'group') continue;
      const member = c.members?.find((m) => m.user_id === uid);
      const isOwner = c.created_by === uid || member?.role === 'owner';
      const isStaffRole =
        isOwner || member?.role === 'admin' || member?.role === 'moderator' || member?.role === 'staff';
      const perms = groupPermissionsByConv[c.id];
      const hasMgmtPerm = Boolean(
        perms &&
          (perms.manage_group_settings ||
            perms.manage_community ||
            perms.manage_channels ||
            perms.create_channels ||
            perms.manage_categories ||
            perms.edit_group_info ||
            perms.manage_banner ||
            perms.manage_logo ||
            perms.manage_roles ||
            perms.manage_members ||
            perms.manage_security ||
            perms.manage_automod ||
            perms.view_audit_log)
      );
      map[c.id] = isStaffRole || hasMgmtPerm;
    }
    return map;
  }, [conversations, groupPermissionsByConv, profile?.id, sessionUserId]);

  const handleStartDm = useCallback(
    async (targetUserId: string) => {
      if (!profile) return;
      const existing = conversations.find(
        (c) => c.type === 'dm' && c.members?.some((m) => m.user_id === targetUserId)
      );

      const targetFriendProfile =
        friendships.find(
          (f) =>
            (f.requester_id === targetUserId || f.addressee_id === targetUserId) &&
            Boolean(f.peer)
        )?.peer ?? null;

      if (existing) {
        if (activeTab !== 'home') {
          setActiveTab('home');
        }
        await handleSelectConversation(existing.id);
        return;
      }

      try {
        const convId = await api.createOrGetDm(targetUserId);

        setConversations((prev) => {
          if (prev.some((c) => c.id === convId)) return prev;
          const newDm: Conversation = {
            id: convId,
            name: null,
            type: 'dm',
            dm_pair_key: null,
            description: '',
            icon_url: null,
            banner_url: null,
            invite_code: null,
            is_public: false,
            voice_room_enabled: false,
            announcements_only: false,
            created_by: profile.id,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            peer: targetFriendProfile ?? undefined,
            members: [
              {
                conversation_id: convId,
                user_id: profile.id,
                role: 'member',
                joined_at: new Date().toISOString(),
                last_read_at: new Date().toISOString(),
                muted: false,
                profile,
              },
              {
                conversation_id: convId,
                user_id: targetUserId,
                role: 'member',
                joined_at: new Date().toISOString(),
                last_read_at: new Date().toISOString(),
                muted: false,
                profile: targetFriendProfile ?? undefined,
              },
            ],
            channels: [],
            unread_count: 0,
            last_message: null,
          };
          return [newDm, ...prev];
        });

        if (activeTab !== 'home') {
          setActiveTab('home');
        }

        await handleSelectConversation(convId);

        void api.fetchConversations(profile.id).then((res) => {
          const unique = dedupeById(res.memberConversations);
          conversationsRef.current = unique;
          setConversations(unique);
        });
      } catch (err) {
        setGlobalNotice(api.extractApiErrorMessage(err, 'Failed to open conversation.'));
      }
    },
    [profile, conversations, friendships, activeTab, handleSelectConversation]
  );

  const handleSelectChannel = useCallback(
    async (convId: string, channelId: string) => {
      if (!sessionUserId) return;
      setActiveChannelByConv((prev) => ({ ...prev, [convId]: channelId }));
      activeChannelByConvRef.current = { ...activeChannelByConvRef.current, [convId]: channelId };
      setLoadingMessages(true);
      try {
        const msgs = dedupeById(await api.fetchMessages(convId, 40, undefined, channelId));
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
        setHasMoreByConv((prev) => ({ ...prev, [convId]: msgs.length === 40 }));
        void api.markChannelRead(channelId, sessionUserId);
      } catch (err) {
        setGlobalNotice(api.extractApiErrorMessage(err, 'Failed to load channel messages.'));
      } finally {
        setLoadingMessages(false);
      }
    },
    [sessionUserId]
  );

  // Realtime Subscriptions (User-level + Active Conversation-level, deduplicated & cleaned up)
  const typingTimeoutsRef = useRef<Record<string, number>>({});
  const activeChannelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  useEffect(() => {
    if (!supabase || !sessionUserId) return;

    const debouncedNotifs = createDebouncedTask(() => {
      void api.fetchNotifications(sessionUserId).then((list) => setNotifications(dedupeById(list)));
    }, 250);
    const debouncedConvs = createDebouncedTask(() => {
      void api.fetchConversations(sessionUserId).then((res) => {
        setConversations(dedupeById(res.memberConversations));
        setPublicGroups(dedupeById(res.discoverPublicGroups));
      });
    }, 300);
    const debouncedProfiles = createDebouncedTask(() => {
      void api.fetchFriendships(sessionUserId).then((list) => setFriendships(dedupeById(list)));
      void api
        .fetchRecommendedPlayers(sessionUserId)
        .then((list) => setRecommendedPlayers(dedupeById(list)));
    }, 350);
    const debouncedStreaks = createDebouncedTask(() => {
      if (!firebaseAuth?.currentUser) return;
      void api
        .fetchAllChatStreaks()
        .then((res) => {
          if (!Array.isArray(res.streaks)) return;
          setStreaksByConv((prev) => {
            const next = { ...prev };
            for (const s of res.streaks) {
              const existing = next[s.conversationId];
              next[s.conversationId] = {
                ...s,
                iSentToday: existing?.iSentToday ?? false,
                peerSentToday: existing?.peerSentToday ?? false,
                qualifiedToday: existing?.qualifiedToday ?? false,
                historyDays: existing?.historyDays ?? [],
              };
            }
            return next;
          });
        })
        .catch(() => {});
    }, 350);

    const globalChannel = supabase
      .channel(`flick-user:${sessionUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => {
        debouncedProfiles.schedule();
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${sessionUserId}`,
        },
        (payload) => {
          debouncedNotifs.schedule();
          const row = payload.new as { type?: string; title?: string } | null;
          if (
            row?.type === 'gift_received' ||
            (typeof row?.title === 'string' && row.title.toLowerCase().includes('gift'))
          ) {
            void refreshShopGifts();
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'shop_gifts',
          filter: `recipient_id=eq.${sessionUserId}`,
        },
        (payload) => {
          const inserted = payload.new as { id?: string } | null;
          if (payload.eventType === 'INSERT' && inserted?.id) {
            setDismissedGiftIds((prev) => prev.filter((id) => id !== inserted.id));
          }
          void refreshShopGifts();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'shop_gifts',
          filter: `sender_id=eq.${sessionUserId}`,
        },
        () => {
          void refreshShopGifts();
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
        debouncedConvs.schedule();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        debouncedProfiles.schedule();
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_coin_balances',
          filter: `user_id=eq.${sessionUserId}`,
        },
        (payload) => {
          const nextRow = payload.new as { balance?: number } | null;
          if (typeof nextRow?.balance === 'number') {
            setProfile((prev) => (prev ? { ...prev, coins: nextRow.balance } : prev));
          }
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_streaks' }, () => {
        debouncedStreaks.schedule();
      })
      .subscribe();

    return () => {
      debouncedNotifs.cancel();
      debouncedConvs.cancel();
      debouncedProfiles.cancel();
      debouncedStreaks.cancel();
      void globalChannel.unsubscribe();
    };
  }, [sessionUserId, refreshShopGifts]);

  // Persist user language & theme preferences to Supabase asynchronously (graceful no-op pre-migration-036)
  useEffect(() => {
    const uid = profile?.id;
    if (!uid) return;
    const onLang = (ev: Event) => {
      const code = (ev as CustomEvent<string>).detail;
      if (typeof code === 'string' && code) {
        void api.updateUserPreferences(uid, { preferred_language: code });
      }
    };
    const onTheme = (ev: Event) => {
      const mode = (ev as CustomEvent<ThemeMode>).detail;
      if (mode === 'dark' || mode === 'light') {
        void api.updateUserPreferences(uid, { theme_mode: mode });
      }
    };
    window.addEventListener(APP_EVENTS.languageChange, onLang);
    window.addEventListener(APP_EVENTS.themeChange, onTheme);
    return () => {
      window.removeEventListener(APP_EVENTS.languageChange, onLang);
      window.removeEventListener(APP_EVENTS.themeChange, onTheme);
    };
  }, [profile?.id]);

  // Global 1:1 Voice & Video Call session + incoming call inbox + pending call recovery + push action routing
  useEffect(() => {
    const unsubSession = callManager.subscribe(setCallSession);
    if (!profile) {
      callManager.stopListeningForIncomingCalls();
      return () => {
        unsubSession();
      };
    }
    const stopInbox = callManager.listenForIncomingCalls(profile);
    void callManager.recoverPendingCalls(profile);

    let stopResume = () => {};
    let stopPushActions = () => {};
    void subscribeAppResume(() => {
      void callManager.recoverPendingCalls(profile);
      // Silently refresh Firebase ID token on Android WebView resume without flashing AuthGate
      const currentFbUser = firebaseAuth?.currentUser;
      if (currentFbUser && !pendingAuthSuccessRef.current) {
        void currentFbUser
          .getIdToken(false)
          .then((token) => {
            if (isFirebaseIdTokenValid(token, 5_000)) {
              setSupabaseBridgeToken(token);
            }
          })
          .catch(() => {
            // Transient network error on resume must never destroy an existing session
          });
      }
    }).then((fn) => {
      stopResume = fn;
    });
    void subscribePushNotificationActions({
      onForegroundReceived: (data) => {
        if (data.type === 'incoming_call') {
          void callManager.recoverPendingCalls(profile);
        }
        void api.fetchNotifications(profile.id).then((list) => setNotifications(dedupeById(list))).catch(() => {});
      },
      onActionPerformed: (data) => {
        if (data.type === 'incoming_call') {
          void callManager.recoverPendingCalls(profile);
          return;
        }
        if (data.type === 'dm_message' && data.conversationId) {
          setActiveTab('home');
          void handleSelectConversation(String(data.conversationId));
          return;
        }
        if (data.type === 'group_invite') {
          if (data.inviteToken) {
            savePendingInviteToken(String(data.inviteToken));
            setInviteRouteToken(String(data.inviteToken));
          } else {
            setActiveTab('notification');
          }
        }
      },
    }).then((fn) => {
      stopPushActions = fn;
    });

    return () => {
      unsubSession();
      stopInbox();
      stopResume();
      stopPushActions();
    };
  }, [profile, handleSelectConversation]);

  const profileStatusRef = useRef(profile?.status);
  useEffect(() => {
    profileStatusRef.current = profile?.status;
  }, [profile?.status]);

  // Keep real presence status accurate across active usage, tab switching, and exit
  useEffect(() => {
    if (!sessionUserId || !supabase) return;

    const syncPresence = (nextStatus: 'online' | 'away' | 'offline') => {
      const currentStatus = profileStatusRef.current;
      if (nextStatus !== 'offline' && (currentStatus === 'dnd' || currentStatus === 'offline')) {
        return;
      }
      void api.updatePresenceStatus(sessionUserId, nextStatus).catch(() => {});
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncPresence('online');
        void refreshShopGifts();
        void api.fetchNotifications(sessionUserId).then((list) => setNotifications(dedupeById(list)));
      } else {
        syncPresence('away');
      }
    };

    const handlePageHide = () => {
      syncPresence('offline');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncPresence('online');
      }
    }, 120_000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.clearInterval(heartbeat);
    };
  }, [sessionUserId, refreshShopGifts]);

  useEffect(() => {
    if (!supabase || !sessionUserId || !activeConversationId) return;

    const convId = activeConversationId;
    const refetchCurrentChannelMessages = () => {
      const channelId = resolveActiveChannelId(convId);
      void api.fetchMessages(convId, 40, undefined, channelId).then((msgs) => {
        setMessagesByConv((prev) => ({ ...prev, [convId]: dedupeById(msgs) }));
      });
    };

    const channel = supabase
      .channel(`conv:${convId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          refetchCurrentChannelMessages();
          const targetConv = conversationsRef.current.find((c) => c.id === convId);
          if (targetConv?.type === 'dm' && firebaseAuth?.currentUser) {
            void api
              .fetchChatStreak(convId)
              .then((streakState) => {
                setStreaksByConv((prev) => ({ ...prev, [convId]: streakState }));
              })
              .catch(() => {});
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chat_streaks',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          if (firebaseAuth?.currentUser) {
            void api
              .fetchChatStreak(convId)
              .then((streakState) => {
                setStreaksByConv((prev) => ({ ...prev, [convId]: streakState }));
              })
              .catch(() => {});
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chat_streak_daily_activity',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          if (firebaseAuth?.currentUser) {
            void api
              .fetchChatStreak(convId)
              .then((streakState) => {
                setStreaksByConv((prev) => ({ ...prev, [convId]: streakState }));
              })
              .catch(() => {});
          }
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, refetchCurrentChannelMessages)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reads' }, (payload) => {
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          const row = payload.new as { message_id?: string; user_id?: string; read_at?: string } | null;
          if (row?.message_id && row?.user_id) {
            const receipt = {
              message_id: row.message_id,
              user_id: row.user_id,
              read_at: row.read_at || new Date().toISOString(),
            };
            setMessagesByConv((prev) => {
              const current = prev[convId];
              if (!current) return prev;
              const next = mergeMessageReadReceipt(current, receipt);
              if (next === current) return prev;
              return { ...prev, [convId]: next };
            });
            return;
          }
        }
        refetchCurrentChannelMessages();
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_members',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api.fetchConversations(sessionUserId).then((res) => {
            const unique = dedupeById(res.memberConversations);
            conversationsRef.current = unique;
            setConversations(unique);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'group_channels',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api.fetchConversations(sessionUserId).then((res) => {
            const unique = dedupeById(res.memberConversations);
            conversationsRef.current = unique;
            setConversations(unique);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'group_categories',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api
            .fetchGroupWorkspace(convId)
            .then((ws) => {
              if (Array.isArray(ws.categories)) {
                setGroupCategoriesByConv((prev) => ({
                  ...prev,
                  [convId]: dedupeById(ws.categories ?? []),
                }));
              }
            })
            .catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'channel_permission_overrides',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api
            .fetchGroupWorkspace(convId)
            .then((ws) => {
              if (Array.isArray(ws.permissionOverrides)) {
                setGroupOverridesByConv((prev) => ({
                  ...prev,
                  [convId]: dedupeById(ws.permissionOverrides ?? []),
                }));
              }
              if (ws.myPermissions) {
                setGroupPermissionsByConv((prev) => ({ ...prev, [convId]: ws.myPermissions }));
              }
              if (Array.isArray(ws.channels)) {
                setConversations((prev) => {
                  const uniqueChannels = dedupeById(ws.channels ?? []);
                  const updated = prev.map((c) =>
                    c.id === convId ? { ...c, channels: uniqueChannels } : c
                  );
                  conversationsRef.current = updated;
                  return updated;
                });
              }
            })
            .catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'group_roles',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api
            .fetchGroupWorkspace(convId)
            .then((ws) => {
              if (Array.isArray(ws.roles)) {
                setGroupRolesByConv((prev) => ({
                  ...prev,
                  [convId]: dedupeById(ws.roles ?? []),
                }));
              }
              if (ws.myPermissions) {
                setGroupPermissionsByConv((prev) => ({ ...prev, [convId]: ws.myPermissions }));
              }
            })
            .catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'community_boosts',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api.fetchConversations(sessionUserId).then((res) => {
            const unique = dedupeById(res.memberConversations);
            conversationsRef.current = unique;
            setConversations(unique);
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'voice_room_participants',
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          void api.fetchVoiceParticipants(convId).then((list) => {
            setVoiceByConv((prev) => ({
              ...prev,
              [convId]: dedupeByKey(list, (vp) => vp.user_id),
            }));
          });
        }
      )
      .on('broadcast', { event: 'read_receipt' }, ({ payload }) => {
        if (!payload || payload.conversationId !== convId) return;
        const rawIds = Array.isArray(payload.messageIds) ? payload.messageIds : [];
        const readerId = typeof payload.userId === 'string' ? payload.userId : '';
        const readAt = typeof payload.readAt === 'string' ? payload.readAt : new Date().toISOString();
        if (!readerId || rawIds.length === 0) return;
        setMessagesByConv((prev) => {
          const current = prev[convId];
          if (!current) return prev;
          let next = current;
          for (const msgId of rawIds) {
            if (typeof msgId === 'string' && msgId) {
              next = mergeMessageReadReceipt(next, {
                message_id: msgId,
                user_id: readerId,
                read_at: readAt,
              });
            }
          }
          if (next === current) return prev;
          return { ...prev, [convId]: next };
        });
      })
      .on('broadcast', { event: 'reaction_update' }, ({ payload }) => {
        if (!payload || payload.conversationId !== convId) return;
        const targetMsgId = typeof payload.messageId === 'string' ? payload.messageId : '';
        if (!targetMsgId) return;
        if (Array.isArray(payload.reactions)) {
          setMessagesByConv((prev) => {
            const current = prev[convId];
            if (!current) return prev;
            const idx = current.findIndex((m) => m.id === targetMsgId);
            if (idx === -1) return prev;
            const next = current.slice();
            next[idx] = { ...current[idx]!, reactions: payload.reactions };
            return { ...prev, [convId]: next };
          });
        } else {
          refetchCurrentChannelMessages();
        }
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!payload || payload.userId === sessionUserId) return;
        const name = String(payload.displayName || 'Player');
        const key = `${convId}:${payload.userId}`;
        setTypingUsersByConv((prev) => {
          const cur = prev[convId] ?? [];
          if (cur.includes(name)) return prev;
          return { ...prev, [convId]: [...cur, name] };
        });
        window.clearTimeout(typingTimeoutsRef.current[key]);
        typingTimeoutsRef.current[key] = window.setTimeout(() => {
          setTypingUsersByConv((prev) => ({
            ...prev,
            [convId]: (prev[convId] ?? []).filter((n) => n !== name),
          }));
        }, 2400);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          refetchCurrentChannelMessages();
        }
      });

    activeChannelRef.current = channel;
    void api.fetchVoiceParticipants(convId).then((list) => {
      setVoiceByConv((prev) => ({
        ...prev,
        [convId]: dedupeByKey(list, (vp) => vp.user_id),
      }));
    });

    const handleResumeSync = () => {
      if (document.visibilityState !== 'visible') return;
      refetchCurrentChannelMessages();
      void api.fetchConversations(sessionUserId).then((res) => {
        const unique = dedupeById(res.memberConversations);
        conversationsRef.current = unique;
        setConversations(unique);
      });
    };
    document.addEventListener('visibilitychange', handleResumeSync);
    window.addEventListener('focus', handleResumeSync);

    return () => {
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.removeEventListener('focus', handleResumeSync);
      activeChannelRef.current = null;
      void channel.unsubscribe();
    };
  }, [sessionUserId, activeConversationId, resolveActiveChannelId]);

  const markedReadIdsRef = useRef<Set<string>>(new Set());

  const handleMessagesViewed = useCallback(
    (convId: string, messageIds: string[]) => {
      if (!sessionUserId || activeConversationId !== convId || activeTab !== 'home') return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

      const freshIds = Array.from(new Set(messageIds)).filter((id) => {
        if (!id) return false;
        const key = `${sessionUserId}:${id}`;
        if (markedReadIdsRef.current.has(key)) return false;
        return true;
      });
      if (freshIds.length === 0) return;

      for (const id of freshIds) {
        markedReadIdsRef.current.add(`${sessionUserId}:${id}`);
      }

      void api
        .markMessagesRead(convId, freshIds, sessionUserId)
        .then(({ markedIds, readAt }) => {
          if (markedIds.length === 0) return;
          setMessagesByConv((prev) => {
            const current = prev[convId];
            if (!current) return prev;
            let next = current;
            for (const msgId of markedIds) {
              next = mergeMessageReadReceipt(next, {
                message_id: msgId,
                user_id: sessionUserId,
                read_at: readAt,
              });
            }
            if (next === current) return prev;
            return { ...prev, [convId]: next };
          });
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== convId) return c;
              return { ...c, unread_count: 0 };
            })
          );
          if (activeChannelRef.current) {
            void activeChannelRef.current.send({
              type: 'broadcast',
              event: 'read_receipt',
              payload: {
                conversationId: convId,
                messageIds: markedIds,
                userId: sessionUserId,
                readAt,
              },
            });
          }
        })
        .catch(() => {
          // Allow retry on next visibility/intersection pass if the DB write failed.
          for (const id of freshIds) {
            markedReadIdsRef.current.delete(`${sessionUserId}:${id}`);
          }
        });
    },
    [sessionUserId, activeConversationId, activeTab]
  );

  const handleTypingSignal = useCallback(
    (convId: string) => {
      if (!profile || !activeChannelRef.current) return;
      void activeChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: {
          conversationId: convId,
          userId: profile.id,
          displayName: profile.display_name,
        },
      });
    },
    [profile]
  );

  const handleSendMessage = async (
    convId: string,
    params: {
      content: string;
      messageType?: 'text' | 'announcement' | 'gif' | 'sticker';
      mediaUrl?: string | null;
      mediaTitle?: string | null;
      replyToId?: string | null;
      attachmentFile?: File | null;
      onUploadProgress?: (percent: number) => void;
      voiceBlob?: { file: File; durationSeconds: number; waveformPeaks?: number[] } | null;
      channelId?: string | null;
    }
  ) => {
    if (!profile) return;
    const targetChannelId = params.channelId ?? resolveActiveChannelId(convId);
    const created = await api.sendMessage({
      conversationId: convId,
      senderId: profile.id,
      content: params.content,
      messageType: params.messageType,
      mediaUrl: params.mediaUrl,
      mediaTitle: params.mediaTitle,
      replyToId: params.replyToId,
      attachmentFile: params.attachmentFile,
      maxUploadBytes: shardsState?.uploadLimitBytes,
      uploadTierLabel:
        shardsState?.effectiveTier === 'shards'
          ? 'Shards'
          : shardsState?.effectiveTier === 'basic'
          ? 'Shards Basic'
          : 'Free',
      onUploadProgress: params.onUploadProgress,
      voiceBlob: params.voiceBlob,
      channelId: targetChannelId,
    });
    setMessagesByConv((prev) => {
      const list = prev[convId] ?? [];
      if (list.some((m) => m.id === created.id)) return prev;
      return {
        ...prev,
        [convId]: [...list, { ...created, sender: profile, reactions: [], reads: [] }],
      };
    });

    // Refresh DM streak immediately after sending a message
    const sentConv = conversationsRef.current.find((c) => c.id === convId);
    if (sentConv?.type === 'dm' && firebaseAuth?.currentUser) {
      void api
        .fetchChatStreak(convId)
        .then((streakState) => {
          setStreaksByConv((prev) => ({ ...prev, [convId]: streakState }));
        })
        .catch(() => {});
    }

    // Replying in a conversation confirms the sender viewed incoming messages currently loaded.
    const unreadIncomingIds = (messagesByConv[convId] ?? [])
      .filter(
        (m) =>
          m.sender_id !== profile.id &&
          !m.deleted_at &&
          m.message_type !== 'system' &&
          !(m.reads ?? []).some((r) => r.user_id === profile.id)
      )
      .map((m) => m.id);
    if (unreadIncomingIds.length > 0) {
      handleMessagesViewed(convId, unreadIncomingIds);
    }
  };

  const handleLeaveVoice = useCallback(async () => {
    if (voiceSessionRef.current) {
      await voiceSessionRef.current.leave();
      voiceSessionRef.current = null;
    }
    setActiveVoiceConvId(null);
    setActiveVoiceChannelId(null);
    setIsJoiningVoice(false);
    setIsSpeaking(false);
    setIsMuted(false);
    setIsDeafened(false);
    setIsVoiceScreenSharing(false);
    setLocalVoiceScreenStream(null);
    setRemoteVoiceScreenShare(null);
    setVoicePeerStates({});
    setVoiceError(null);
  }, []);

  const handleJoinVoice = async (convId: string, channelId?: string | null) => {
    if (!profile || isJoiningVoice) return;

    const targetConv = conversationsRef.current.find((c) => c.id === convId);
    const voiceCh =
      (channelId ? targetConv?.channels?.find((ch) => ch.id === channelId) : null) ??
      targetConv?.channels?.find((ch) => ch.channel_type === 'voice') ??
      null;

    // Permission check BEFORE requesting microphone permission (Phase 09)
    if (targetConv?.type === 'group') {
      const myMember = targetConv.members?.find((m) => m.user_id === profile.id);
      const isOwner = myMember?.role === 'owner' || targetConv.created_by === profile.id;
      const roles = groupRolesByConv[convId] ?? targetConv.roles ?? [];
      const merged: Record<string, boolean> = {};
      const roleSlugs: string[] = [];
      const everyoneRole = roles.find((r) => isEveryoneRole(r));
      if (everyoneRole) {
        roleSlugs.push(everyoneRole.slug, 'everyone');
        for (const [k, v] of Object.entries(everyoneRole.permissions ?? {})) {
          if (typeof v === 'boolean') merged[k] = v;
        }
      } else {
        roleSlugs.push('everyone');
      }
      const sysSlug = myMember?.role ?? 'member';
      roleSlugs.push(sysSlug);
      for (const r of roles) {
        if (
          r.slug === sysSlug ||
          r.id === myMember?.custom_role_id ||
          myMember?.additional_role_ids?.includes(r.id)
        ) {
          if (r.slug && !roleSlugs.includes(r.slug)) roleSlugs.push(r.slug);
          for (const [k, v] of Object.entries(r.permissions ?? {})) {
            if (v === true) merged[k] = true;
          }
        }
      }
      const cats = groupCategoriesByConv[convId] ?? targetConv.categories ?? [];
      const parentCat = voiceCh?.category_id ? cats.find((c) => c.id === voiceCh.category_id) ?? null : null;
      const resolved = resolveChannelPermissions({
        isOwner,
        userId: profile.id,
        roleSlugs,
        rolePermissions: merged,
        channel: voiceCh,
        category: parentCat,
        overrides: groupOverridesByConv[convId] ?? [],
      }).permissions;

      if (!resolved.connect_voice) {
        const deniedMsg = 'You do not have permission to join this voice channel.';
        setVoiceError(deniedMsg);
        setGlobalNotice(deniedMsg);
        return;
      }
    }

    setVoiceError(null);
    setIsJoiningVoice(true);
    try {
      if (voiceSessionRef.current) {
        await voiceSessionRef.current.leave();
        voiceSessionRef.current = null;
      }
      const session = await joinGroupVoiceRoom({
        conversationId: convId,
        channelId: voiceCh?.id ?? channelId ?? null,
        userId: profile.id,
        onSpeakingChange: (speaking) => {
          setIsSpeaking(speaking);
          setVoiceByConv((prev) => ({
            ...prev,
            [convId]: (prev[convId] ?? []).map((vp) =>
              vp.user_id === profile.id ? { ...vp, is_speaking: speaking } : vp
            ),
          }));
        },
        onRemoteSpeakingChange: (peerId, speaking) => {
          setVoiceByConv((prev) => ({
            ...prev,
            [convId]: (prev[convId] ?? []).map((vp) =>
              vp.user_id === peerId ? { ...vp, is_speaking: speaking } : vp
            ),
          }));
        },
        onPeerStateChange: (peerId, state) => {
          setVoicePeerStates((prev) => ({ ...prev, [peerId]: state }));
        },
        onRemoteScreenStream: (peerId, stream) => {
          const peerProfile = conversationsRef.current
            .find((c) => c.id === convId)
            ?.members?.find((m) => m.user_id === peerId)?.profile;
          setRemoteVoiceScreenShare({
            userId: peerId,
            userName: peerProfile?.display_name || peerProfile?.username || 'Participant',
            stream,
          });
        },
        onRemoteScreenStopped: (peerId) => {
          setRemoteVoiceScreenShare((prev) => (prev && prev.userId === peerId ? null : prev));
        },
        onLocalScreenStopped: (reason) => {
          setIsVoiceScreenSharing(false);
          setLocalVoiceScreenStream(null);
          if (reason) setVoiceError(reason);
        },
        onError: (msg) => {
          setVoiceError(msg);
          setGlobalNotice(msg);
        },
      });
      voiceSessionRef.current = session;
      setActiveVoiceConvId(convId);
      setActiveVoiceChannelId(voiceCh?.id ?? channelId ?? null);
      setIsMuted(false);
      setIsDeafened(false);
      setIsVoiceScreenSharing(false);
      setLocalVoiceScreenStream(null);
      setRemoteVoiceScreenShare(null);
      setVoicePeerStates({});
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Microphone permission required for voice room.';
      setVoiceError(msg);
      setGlobalNotice(msg);
    } finally {
      setIsJoiningVoice(false);
    }
  };

  const handleToggleVoiceScreenShare = useCallback(async () => {
    const session = voiceSessionRef.current;
    if (!session) {
      setVoiceError('Join the Voice Room first before sharing your screen.');
      return;
    }
    setVoiceError(null);
    if (session.isScreenSharing()) {
      await session.stopScreenShare();
      setIsVoiceScreenSharing(false);
      setLocalVoiceScreenStream(null);
      return;
    }
    try {
      const stream = await session.startScreenShare();
      setLocalVoiceScreenStream(stream);
      setIsVoiceScreenSharing(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start screen sharing.';
      setVoiceError(msg);
      setIsVoiceScreenSharing(false);
      setLocalVoiceScreenStream(null);
    }
  }, []);

  const unreadNotificationsCount = useMemo(
    () =>
      notifications.filter((n) => !n.is_read).length +
      dmRequests.filter((r) => r.status === 'pending').length,
    [notifications, dmRequests]
  );

  const settingsGroup = useMemo(
    () => conversations.find((c) => c.id === settingsGroupId) ?? null,
    [conversations, settingsGroupId]
  );

  const communityOverviewGroup = useMemo(
    () => conversations.find((c) => c.id === communityOverviewGroupId) ?? null,
    [conversations, communityOverviewGroupId]
  );

  const inviteGroup = useMemo(
    () => conversations.find((c) => c.id === inviteGroupId) ?? null,
    [conversations, inviteGroupId]
  );

  const communityEventsGroup = useMemo(
    () => conversations.find((c) => c.id === communityEventsGroupId) ?? null,
    [conversations, communityEventsGroupId]
  );

  const handleToggleDeveloperMode = useCallback((next: boolean) => {
    setDeveloperMode(next);
    try {
      localStorage.setItem('flick_dev_mode_v1', next ? 'true' : 'false');
    } catch {
      // Ignore storage error
    }
    setGlobalNotice(next ? 'Developer Mode enabled.' : 'Developer Mode disabled.');
  }, []);

  const handleToggleHideMuted = useCallback((groupId: string, next: boolean) => {
    setHideMutedChannelsByConv((prev) => {
      const updated = { ...prev, [groupId]: next };
      try {
        localStorage.setItem('flick_hide_muted_channels_v1', JSON.stringify(updated));
      } catch {
        // Ignore storage error
      }
      return updated;
    });
    if (sessionUserId) {
      void api
        .patchGroupMember(groupId, sessionUserId, {
          hide_muted_channels: next,
        })
        .catch(() => {});
    }
  }, [sessionUserId]);

  const handleCopyInviteLink = useCallback((grp: Conversation) => {
    const code = grp.invite_code || grp.id;
    const text =
      typeof window !== 'undefined' ? `${window.location.origin}/?invite=${code}` : code;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => setGlobalNotice(`Invite copied (${code}).`),
        () => setGlobalNotice(`Invite code: ${code}`)
      );
    } else {
      setGlobalNotice(`Invite code: ${code}`);
    }
  }, []);

  const handleBoostCommunity = useCallback(
    async (grp: Conversation) => {
      if (!profile) return;
      try {
        const res = await api.boostCommunity(grp.id, 1);
        setConversations((prev) =>
          prev.map((c) =>
            c.id === grp.id
              ? { ...c, boost_count: res.boost_count, boost_level: res.boost_level }
              : c
          )
        );
        setGlobalNotice(`Boosted ${grp.name || 'community'} to Level ${res.boost_level}!`);
      } catch (err) {
        setGlobalNotice(api.extractApiErrorMessage(err, 'Unable to boost community.'));
      }
    },
    [profile]
  );

  const handleExecuteCommand = useCallback(
    async (convId: string, command: string, channelId?: string | null) => {
      const res = await api.executeCommunityCommand(convId, command, channelId);
      if (res.inviteCode && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(res.inviteCode).catch(() => {});
      }
      if (res.clearedIds && res.clearedIds.length > 0) {
        const removed = new Set(res.clearedIds);
        setMessagesByConv((prev) => ({
          ...prev,
          [convId]: (prev[convId] ?? []).filter((m) => !removed.has(m.id)),
        }));
      }
      if (res.postedMessage) {
        const posted = res.postedMessage;
        setMessagesByConv((prev) => {
          const cur = prev[convId] ?? [];
          if (cur.some((m) => m.id === posted.id)) return prev;
          return { ...prev, [convId]: [...cur, posted] };
        });
      }
      return { message: res.message, clearedIds: res.clearedIds };
    },
    []
  );

  const friendsCount = useMemo(
    () => friendships.filter((f) => f.status === 'accepted').length,
    [friendships]
  );

  const communitiesCount = useMemo(
    () => conversations.filter((c) => c.type === 'group').length,
    [conversations]
  );

  const blockedFriendships = useMemo(
    () => friendships.filter((f) => f.status === 'blocked' && f.requester_id === profile?.id),
    [friendships, profile?.id]
  );

  const isPlatformAdmin = Boolean(
    profile &&
      (profile.app_role === 'admin' ||
        profile.email?.toLowerCase() === 'flickblaze7@gmail.com')
  );

  const pendingReceivedGifts = useMemo(() => {
    if (!profile) return [];
    return shopGifts.filter(
      (g) => g.recipient_id === profile.id && g.status === 'pending'
    );
  }, [shopGifts, profile]);

  const activePopupGift = useMemo(() => {
    if (!profile) return null;
    if (manualOpenGift) {
      const latest = shopGifts.find((g) => g.id === manualOpenGift.id) ?? manualOpenGift;
      if (latest.recipient_id === profile.id && latest.status === 'pending') {
        return latest;
      }
    }
    return (
      pendingReceivedGifts.find((g) => !dismissedGiftIds.includes(g.id)) ?? null
    );
  }, [profile, manualOpenGift, shopGifts, pendingReceivedGifts, dismissedGiftIds]);

  const handleReceiveGift = useCallback(async (giftId: string) => {
    const res = await api.receiveShopGift(giftId);
    setOwnedDecorationIds(Array.isArray(res.ownedDecorationIds) ? res.ownedDecorationIds : []);
    setOwnedDecorationRecords(Array.isArray(res.ownedRecords) ? res.ownedRecords : []);
    setOwnedProfileEffectIds(
      Array.isArray(res.ownedProfileEffectIds) ? res.ownedProfileEffectIds : []
    );
    setOwnedProfileEffectRecords(
      Array.isArray(res.ownedProfileEffectRecords) ? res.ownedProfileEffectRecords : []
    );
    setShopGifts((prev) =>
      dedupeById(
        prev.map((g) =>
          g.id === giftId
            ? {
                ...g,
                ...res.gift,
                status: 'received',
                received_at: res.gift?.received_at ?? new Date().toISOString(),
              }
            : g
        )
      )
    );
    setNotifications((prev) =>
      prev.map((n) => (n.entity_id === giftId ? { ...n, is_read: true } : n))
    );
    setManualOpenGift((prev) => (prev?.id === giftId ? null : prev));
    void refreshShardsState();
  }, [refreshShardsState]);

  useEffect(() => {
    if (canHideNativeSplash(authStatus, isNativeGoogleBridgeRoute)) {
      void hideNativeSplashScreen();
    }
  }, [authStatus, isNativeGoogleBridgeRoute]);

  if (isNativeGoogleBridgeRoute) {
    return <NativeGoogleLoginBridge />;
  }

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  // Hide BottomNav completely inside the Group System (Phase 02)
  const isInGroupSystem = activeTab === 'home' && activeConversation?.type === 'group';

  const closeInviteLanding = useCallback(() => {
    setInviteRouteToken(null);
    setInviteAuthPrompt(false);
    savePendingInviteToken(null);
    if (typeof window !== 'undefined' && /^\/invite\//i.test(window.location.pathname)) {
      window.history.replaceState({}, '', profile ? pathForTab(activeTab) : '/');
    }
  }, [profile, activeTab]);

  const authScreenView = deriveAuthScreenView({
    status: authStatus,
    hasProfile: Boolean(profile),
    hasFirebaseUser: Boolean(firebaseAuth?.currentUser),
    pendingAuthSuccess,
    redirectAuthError,
  });

  // Global centered brand logo + circular monochrome loading indicator on #050505 startup (Phase 01.3)
  if (authScreenView === 'splash') {
    return (
      <div className="fixed inset-0 bg-[#050505] text-white flex flex-col items-center justify-center gap-6 p-6">
        <BrandLogo size="lg" layout="stacked" />
        <LoadingSpinner
          size="md"
          label="Loading FLICK CHAT"
          reducedMotion={motionPrefs.reducedMotion}
        />
      </div>
    );
  }

  // Recoverable session-restoration failure: keep existing Firebase session intact and never flash Signup/Login
  if (authScreenView === 'error') {
    return (
      <div className="fixed inset-0 bg-[#050505] text-white flex flex-col items-center justify-center gap-6 p-6">
        <BrandLogo size="lg" layout="stacked" />
        <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0e0e0e] p-6 text-center space-y-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/5">
            <WifiOff className="h-5 w-5 text-white/80" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold tracking-tight text-white">
              Unable to restore your session
            </h1>
            <p className="text-xs leading-relaxed text-white/60">
              {authRestoreError ||
                'A network issue interrupted session verification. Your account is still signed in.'}
            </p>
          </div>
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void retryAuthRestore()}
              disabled={isRetryingAuth}
              className="w-full rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-60"
            >
              {isRetryingAuth ? 'Reconnecting...' : 'Retry'}
            </button>
            <button
              type="button"
              onClick={async () => {
                await api.signOutAccount().catch(() => {});
                setAuthRestoreError(null);
                setProfile(null);
                setSessionUserId(null);
                setAuthStatus('UNAUTHENTICATED');
              }}
              className="w-full rounded-xl border border-white/15 bg-transparent px-4 py-2.5 text-sm font-medium text-white/75 transition hover:bg-white/5 hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile && inviteRouteToken && !inviteAuthPrompt) {
    return (
      <InviteLandingPage
        inviteToken={inviteRouteToken}
        isAuthenticated={false}
        onRequireAuth={() => setInviteAuthPrompt(true)}
        onJoinedServer={async () => {}}
        onClose={closeInviteLanding}
      />
    );
  }

  if (authScreenView === 'auth' || !profile || pendingAuthSuccess) {
    return (
      <AuthGate
        reducedMotion={motionPrefs.reducedMotion}
        initialSuccessKind={redirectSuccessKind}
        initialAuthError={redirectAuthError}
        initialPendingLink={redirectPendingLink}
        onPendingAuthSuccess={(pending) => {
          pendingAuthSuccessRef.current = pending;
          setPendingAuthSuccess(pending);
        }}
        onAuthConfirmed={async (confirmedProfile) => {
          pendingAuthSuccessRef.current = false;
          setPendingAuthSuccess(false);
          setRedirectSuccessKind(null);
          setRedirectAuthError(null);
          setRedirectPendingLink(null);
          setAuthRestoreError(null);
          setInviteAuthPrompt(false);

          if (confirmedProfile) {
            if (firebaseAuth?.currentUser) {
              api.saveCachedProfile(firebaseAuth.currentUser.uid, confirmedProfile);
            }
            setProfile(confirmedProfile);
            setSessionUserId(confirmedProfile.id);
            setAuthStatus('AUTHENTICATED');
            try {
              await loadWorkspaceData(confirmedProfile.id);
            } catch (err) {
              setGlobalNotice(api.formatWorkspaceAuthError(err));
            }
            return;
          }

          if (firebaseAuth?.currentUser) {
            const supaOk = isSupabaseConfigured || (await initializeSupabaseFromRuntime());
            if (supaOk) {
              let claimErrorNotice: string | null = null;
              try {
                const synced = await api.syncFirebaseSessionWithBackend(firebaseAuth.currentUser);
                setProfile(synced.profile);
                setSessionUserId(synced.profile.id);
                setAuthStatus('AUTHENTICATED');
                if (!synced.hasAuthenticatedRoleClaim && synced.claimError) {
                  claimErrorNotice = synced.claimError;
                  setGlobalNotice(synced.claimError);
                }
                await loadWorkspaceData(synced.profile.id);
              } catch (err) {
                const formatted = api.formatWorkspaceAuthError(err, claimErrorNotice);
                setGlobalNotice(formatted);
                setAuthRestoreError(formatted);
                setAuthStatus('ERROR');
              }
            }
          }
        }}
      />
    );
  }

  if (inviteRouteToken) {
    return (
      <InviteLandingPage
        inviteToken={inviteRouteToken}
        isAuthenticated={true}
        onRequireAuth={() => setInviteAuthPrompt(true)}
        onJoinedServer={async (conversationId) => {
          closeInviteLanding();
          await loadWorkspaceData(profile.id);
          setActiveTab('home');
          await handleSelectConversation(conversationId, { isGroup: true });
        }}
        onClose={closeInviteLanding}
      />
    );
  }

  return (
    <div className="h-dvh w-screen overflow-hidden bg-[#050505] light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] flex flex-col pt-safe transition-colors duration-200">
      {!isOnline && (
        <div
          role="status"
          className="bg-[#18181B] light:bg-[#0A0A0A] text-white px-4 py-1.5 text-xs font-semibold flex items-center justify-center gap-2 shrink-0 border-b border-white/15"
        >
          <WifiOff className="w-3.5 h-3.5" />
          <span>{t('common.offline')}</span>
        </div>
      )}

      {globalNotice && (
        <div
          role="status"
          className="bg-[#111111] light:bg-white border-b border-[#292929] light:border-black/10 px-4 py-2 text-xs text-white light:text-[#0A0A0A] flex items-center justify-between shrink-0"
        >
          <span>{globalNotice}</span>
          <button
            type="button"
            onClick={() => setGlobalNotice(null)}
            className="text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!isInGroupSystem && (
          <BottomNav
            activeTab={activeTab}
            unreadNotifications={unreadNotificationsCount}
            onSelectTab={navigateToTab}
            reducedMotion={motionPrefs.reducedMotion}
          />
        )}

        {/* Strictly 3 Primary Destinations: HOME, NOTIFICATION, PROFILE */}
        <div className="flex-1 min-w-0 h-full overflow-hidden relative bg-[#050505]">
          {activeTab === 'home' && (
            <motion.div
              key="tab-home"
              initial={
                motionPrefs.reducedMotion ? false : { opacity: 0.94, x: tabDirection * 12 }
              }
              animate={{ opacity: 1, x: 0 }}
              transition={{
                duration: motionPrefs.reducedMotion ? 0 : 0.14,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="h-full w-full"
            >
                <HomeWorkspace
                  currentUser={profile}
                  friendships={friendships}
                  conversations={conversations}
                  publicGroups={publicGroups}
                  recommendedPlayers={recommendedPlayers}
                  gamingEvents={gamingEvents}
                  teamRecruitments={teamRecruitments}
                  communityAnnouncements={communityAnnouncements}
                  unreadNotifications={unreadNotificationsCount}
                  activeConversationId={activeConversationId}
                  activeChannelByConv={activeChannelByConv}
                  messagesByConv={messagesByConv}
                  loadingMessages={loadingMessages}
                  hasMoreByConv={hasMoreByConv}
                  typingUsersByConv={typingUsersByConv}
                  voiceByConv={voiceByConv}
                  activeVoiceConvId={activeVoiceConvId}
                  isMuted={isMuted}
                  isDeafened={isDeafened}
                  isSpeaking={isSpeaking}
                  reducedMotion={motionPrefs.reducedMotion}
                  redGlowBorders={motionPrefs.redGlowBorders}
                  shardsState={shardsState}
                  streaksByConv={streaksByConv}
                  onOpenShards={() => setShardsOpen(true)}
                  onOpenCoinCenter={() => setCoinCenterOpen(true)}
                  onSelectConversation={(id) => void handleSelectConversation(id)}
                  onSelectChannel={(convId, chId) => void handleSelectChannel(convId, chId)}
                  onJumpToNotifications={() => navigateToTab('notification')}
                  onJumpToProfile={() => navigateToTab('profile')}
                  onOpenAddFriend={() => setAddFriendOpen(true)}
                  onOpenCreateGroup={() => setCreateGroupOpen(true)}
                  onOpenJoinGroup={() => setJoinGroupOpen(true)}
                  onOpenDiscoverCreate={(kind) => setDiscoverCreateKind(kind)}
                  onOpenFriendProfile={(p) => setInspectedProfile(p)}
                  onStartDm={handleStartDm}
                  onSendFriendRequest={async (targetUserId) => {
                    await api.sendFriendRequest(profile.id, targetUserId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onRespondFriendRequest={async (id, action) => {
                    await api.respondFriendRequest(id, action);
                    await loadWorkspaceData(profile.id);
                  }}
                  onLoadOlderMessages={async (convId) => {
                    const current = messagesByConv[convId] ?? [];
                    const oldest = current[0]?.created_at;
                    if (!oldest) return;
                    const channelId = resolveActiveChannelId(convId);
                    const older = await api.fetchMessages(convId, 40, oldest, channelId);
                    setMessagesByConv((prev) => ({
                      ...prev,
                      [convId]: dedupeById([...older, ...(prev[convId] ?? [])]),
                    }));
                    setHasMoreByConv((prev) => ({ ...prev, [convId]: older.length === 40 }));
                  }}
                  onSendMessage={handleSendMessage}
                  onEditMessage={async (convId, msgId, newContent) => {
                    await api.editMessage(msgId, newContent);
                    const channelId = resolveActiveChannelId(convId);
                    const refreshed = await api.fetchMessages(convId, 40, undefined, channelId);
                    setMessagesByConv((prev) => ({ ...prev, [convId]: dedupeById(refreshed) }));
                  }}
                  onDeleteMessage={async (convId, msgId) => {
                    await api.deleteMessage(msgId);
                    const channelId = resolveActiveChannelId(convId);
                    const refreshed = await api.fetchMessages(convId, 40, undefined, channelId);
                    setMessagesByConv((prev) => ({ ...prev, [convId]: dedupeById(refreshed) }));
                  }}
                  onToggleReaction={async (convId, msgId, emoji) => {
                    try {
                      const result = await api.toggleReaction(msgId, profile.id, emoji);
                      if (Array.isArray(result.reactions)) {
                        setMessagesByConv((prev) => {
                          const current = prev[convId];
                          if (!current) return prev;
                          const idx = current.findIndex((m) => m.id === msgId);
                          if (idx === -1) return prev;
                          const next = current.slice();
                          next[idx] = { ...current[idx]!, reactions: result.reactions };
                          return { ...prev, [convId]: next };
                        });
                        if (activeChannelRef.current) {
                          void activeChannelRef.current.send({
                            type: 'broadcast',
                            event: 'reaction_update',
                            payload: {
                              conversationId: convId,
                              messageId: msgId,
                              reactions: result.reactions,
                            },
                          });
                        }
                      } else {
                        const channelId = resolveActiveChannelId(convId);
                        const refreshed = dedupeById(
                          await api.fetchMessages(convId, 40, undefined, channelId)
                        );
                        setMessagesByConv((prev) => ({ ...prev, [convId]: refreshed }));
                      }
                    } catch (err) {
                      setGlobalNotice(
                        api.extractApiErrorMessage(err, 'Unable to update reaction right now.')
                      );
                    }
                  }}
                  onTogglePinMessage={async (convId, msgId) => {
                    await api.togglePinMessage(convId, msgId);
                    const channelId = resolveActiveChannelId(convId);
                    const refreshed = dedupeById(
                      await api.fetchMessages(convId, 40, undefined, channelId)
                    );
                    setMessagesByConv((prev) => ({ ...prev, [convId]: refreshed }));
                  }}
                  onForwardMessage={(msg) => setForwardingMessage(msg)}
                  onReportMessage={async (convId, msg, reason) => {
                    await api.submitReport({
                      reporterId: profile.id,
                      targetUserId: msg.sender_id,
                      targetMessageId: msg.id,
                      conversationId: convId,
                      reason,
                    });
                    setGlobalNotice('Message reported to community moderation queue.');
                  }}
                  onTypingSignal={handleTypingSignal}
                  onOpenGroupSettings={(grp, section) => {
                    setGroupSettingsInitialSection(section || 'menu');
                    setSettingsGroupId(grp.id);
                  }}
                  categoriesByConv={groupCategoriesByConv}
                  groupRolesByConv={groupRolesByConv}
                  groupOverridesByConv={groupOverridesByConv}
                  hideMutedChannelsByConv={hideMutedChannelsByConv}
                  canManageSettingsByConv={canManageSettingsByConv}
                  onToggleCategoryCollapsed={(convId, categoryId, nextCollapsed) => {
                    if (canManageSettingsByConv[convId]) {
                      void api
                        .updateGroupCategory(convId, categoryId, {
                          is_collapsed_default: nextCollapsed,
                        })
                        .catch(() => {});
                    }
                  }}
                  onManageChannelPermissions={(convId, channel) =>
                    setPermModalTarget({
                      groupId: convId,
                      targetType: 'channel',
                      targetId: channel.id,
                    })
                  }
                  onManageCategoryPermissions={(convId, category) =>
                    setPermModalTarget({
                      groupId: convId,
                      targetType: 'category',
                      targetId: category.id,
                    })
                  }
                  onDuplicateChannel={async (convId, channel) => {
                    try {
                      const copy = await api.duplicateGroupChannel(convId, channel.id);
                      await loadWorkspaceData(profile.id);
                      setGlobalNotice(`Duplicated as #${copy.name}.`);
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onDeleteChannel={async (convId, channel) => {
                    try {
                      await api.deleteGroupChannel(convId, channel.id);
                      await loadWorkspaceData(profile.id);
                      setGlobalNotice(`Deleted #${channel.name}.`);
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onSyncCategoryPermissions={async (convId, category) => {
                    try {
                      const res = await api.syncCategoryPermissions(convId, category.id);
                      const ws = await api.fetchGroupWorkspace(convId);
                      setGroupCategoriesByConv((prev) => ({
                        ...prev,
                        [convId]: dedupeById(ws.categories ?? []),
                      }));
                      setGroupOverridesByConv((prev) => ({
                        ...prev,
                        [convId]: dedupeById(ws.permissionOverrides ?? []),
                      }));
                      setGlobalNotice(
                        `Synced ${category.name} permissions to ${res.syncedChannels} channel(s).`
                      );
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onDeleteCategory={async (convId, category) => {
                    try {
                      await api.deleteGroupCategory(convId, category.id);
                      const ws = await api.fetchGroupWorkspace(convId);
                      setGroupCategoriesByConv((prev) => ({
                        ...prev,
                        [convId]: dedupeById(ws.categories ?? []),
                      }));
                      await loadWorkspaceData(profile.id);
                      setGlobalNotice(`Deleted category ${category.name}.`);
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onMoveCategory={async (convId, categoryId, direction) => {
                    const list = groupCategoriesByConv[convId] ?? [];
                    const idx = list.findIndex((c) => c.id === categoryId);
                    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
                    if (idx === -1 || swapIdx < 0 || swapIdx >= list.length) return;
                    const ids = list.map((c) => c.id);
                    [ids[idx], ids[swapIdx]] = [ids[swapIdx], ids[idx]];
                    try {
                      await api.reorderGroupCategories(convId, ids);
                      const ws = await api.fetchGroupWorkspace(convId);
                      setGroupCategoriesByConv((prev) => ({
                        ...prev,
                        [convId]: dedupeById(ws.categories ?? []),
                      }));
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onMoveChannel={async (convId, channelId, direction) => {
                    const conv = conversationsRef.current.find((c) => c.id === convId);
                    const list = conv?.channels ?? [];
                    const idx = list.findIndex((c) => c.id === channelId);
                    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
                    if (idx === -1 || swapIdx < 0 || swapIdx >= list.length) return;
                    const ids = list.map((c) => c.id);
                    [ids[idx], ids[swapIdx]] = [ids[swapIdx], ids[idx]];
                    try {
                      await api.reorderGroupChannels(convId, ids);
                      await loadWorkspaceData(profile.id);
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onOpenCommunityOverview={(grp) => setCommunityOverviewGroupId(grp.id)}
                  onOpenCommunityEvents={(grp) => {
                    setCommunityEventsInitialCreate(false);
                    setCommunityEventsGroupId(grp.id);
                  }}
                  onBoostCommunity={handleBoostCommunity}
                  onCopyInviteLink={handleCopyInviteLink}
                  onCreateChannel={(grp) => {
                    setGroupSettingsInitialSection('channels');
                    setSettingsGroupId(grp.id);
                  }}
                  onCreateCategory={(grp) => {
                    setGroupSettingsInitialSection('channels');
                    setSettingsGroupId(grp.id);
                  }}
                  onRefreshChannels={async (convId) => {
                    try {
                      const ws = await api.fetchGroupWorkspace(convId);
                      setGroupCategoriesByConv((prev) => ({
                        ...prev,
                        [convId]: dedupeById(ws.categories ?? []),
                      }));
                      setGroupRolesByConv((prev) => ({
                        ...prev,
                        [convId]: dedupeById(ws.roles ?? []),
                      }));
                      setGroupOverridesByConv((prev) => ({
                        ...prev,
                        [convId]: dedupeById(ws.permissionOverrides ?? []),
                      }));
                      if (ws.myPermissions) {
                        setGroupPermissionsByConv((prev) => ({ ...prev, [convId]: ws.myPermissions }));
                      }
                      if (Array.isArray(ws.channels)) {
                        const uniqueChannels = dedupeById(ws.channels);
                        const uniqueCategories = ws.categories ? dedupeById(ws.categories) : undefined;
                        setConversations((prev) => {
                          const updated = prev.map((c) =>
                            c.id === convId
                              ? {
                                  ...c,
                                  categories: uniqueCategories ?? c.categories,
                                  channels: uniqueChannels,
                                }
                              : c
                          );
                          conversationsRef.current = updated;
                          return updated;
                        });
                        if (!activeChannelByConvRef.current[convId] && ws.channels.length > 0) {
                          const firstText =
                            ws.channels.find((ch) => ch.channel_type !== 'voice')?.id ?? ws.channels[0].id;
                          if (firstText) {
                            setActiveChannelByConv((prev) => ({ ...prev, [convId]: firstText }));
                            activeChannelByConvRef.current = {
                              ...activeChannelByConvRef.current,
                              [convId]: firstText,
                            };
                          }
                        }
                      }
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err, 'Unable to load channels.'));
                    }
                  }}
                  onExecuteCommand={handleExecuteCommand}
                  activeVoiceChannelId={activeVoiceChannelId}
                  isJoiningVoice={isJoiningVoice}
                  isVoiceScreenSharing={isVoiceScreenSharing}
                  localVoiceScreenStream={localVoiceScreenStream}
                  remoteVoiceScreenShare={remoteVoiceScreenShare}
                  voicePeerStates={voicePeerStates}
                  voiceError={voiceError}
                  onJoinVoice={handleJoinVoice}
                  onLeaveVoice={handleLeaveVoice}
                  onToggleMute={() => {
                    const next = !isMuted;
                    setIsMuted(next);
                    voiceSessionRef.current?.setMuted(next);
                  }}
                  onToggleDeafen={() => {
                    const next = !isDeafened;
                    setIsDeafened(next);
                    voiceSessionRef.current?.setDeafened(next);
                  }}
                  onToggleVoiceScreenShare={handleToggleVoiceScreenShare}
                  onDismissVoiceError={() => setVoiceError(null)}
                  registerGroupBackHandler={(fn) => {
                    groupBackHandlerRef.current = fn;
                  }}
                  workspaceLoading={workspaceLoading}
                  workspaceError={workspaceError}
                  onRetryWorkspace={() => {
                    if (profile) void loadWorkspaceData(profile.id).catch(() => {});
                  }}
                  onPreviewMedia={(url, alt) => setLightboxMedia({ url, alt })}
                  onOpenFullscreenVideo={(payload) => setVideoPlayerSession(payload)}
                  onJoinPublicGroup={async (codeOrId) => {
                    const res = await api.joinGroupCommunity(codeOrId);
                    await loadWorkspaceData(profile.id);
                    if (res.status === 'pending_approval') {
                      return { pending: true, message: res.message };
                    }
                    await handleSelectConversation(res.conversationId);
                  }}
                  isVisible={activeTab === 'home'}
                  onMessagesViewed={handleMessagesViewed}
                />
              </motion.div>
            )}

            {activeTab === 'notification' && (
              <motion.div
                key="tab-notification"
                initial={
                  motionPrefs.reducedMotion ? false : { opacity: 0.94, x: tabDirection * 12 }
                }
                animate={{ opacity: 1, x: 0 }}
                transition={{
                  duration: motionPrefs.reducedMotion ? 0 : 0.14,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="h-full w-full"
              >
                <NotificationsView
                  notifications={notifications}
                  dmRequests={dmRequests}
                  reducedMotion={motionPrefs.reducedMotion}
                  loading={workspaceLoading && notifications.length === 0 && dmRequests.length === 0}
                  onMarkRead={async (id) => {
                    setNotifications((prev) =>
                      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
                    );
                    await api.markNotificationRead(id);
                  }}
                  onMarkAllRead={async () => {
                    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
                    await api.markAllNotificationsRead(profile.id);
                  }}
                  onClearAll={async () => {
                    setNotifications([]);
                    await api.clearAllNotifications(profile.id);
                  }}
                  onOpenEntity={(notif) => {
                    if (notif.type === 'group_invite') {
                      const token =
                        notif.metadata?.invite_token ||
                        (notif.body?.match(/\[code:([A-Za-z0-9_-]{4,64})\]/i)?.[1] ?? null);
                      if (token) {
                        savePendingInviteToken(token);
                        setInviteRouteToken(token);
                        return;
                      }
                      if (notif.entity_id) {
                        navigateToTab('home');
                        void handleSelectConversation(notif.entity_id, { isGroup: true });
                        return;
                      }
                    }
                    if (
                      notif.type === 'gift_received' ||
                      (notif.type === 'system' && notif.title.toLowerCase().includes('gift'))
                    ) {
                      const matched =
                        (notif.entity_id
                          ? shopGifts.find((g) => g.id === notif.entity_id)
                          : undefined) ??
                        pendingReceivedGifts[0] ??
                        null;
                      if (matched && matched.status === 'pending') {
                        setDismissedGiftIds((prev) => prev.filter((id) => id !== matched.id));
                        setManualOpenGift(matched);
                      } else {
                        setShopOpen(false);
                        navigateToTab('profile');
                      }
                      return;
                    }
                    if (notif.type === 'friend_accepted' && notif.actor_id) {
                      void (async () => {
                        try {
                          const convId = await api.createOrGetDm(notif.actor_id!);
                          await loadWorkspaceData(profile.id);
                          navigateToTab('home');
                          await handleSelectConversation(convId);
                        } catch (err) {
                          setGlobalNotice(
                            api.extractApiErrorMessage(err, 'Unable to open direct message.')
                          );
                        }
                      })();
                      return;
                    }
                    if (notif.entity_id) {
                      navigateToTab('home');
                      void handleSelectConversation(notif.entity_id);
                    }
                  }}
                  onOpenPreferences={() => {
                    setRequestedSettingsSection({
                      section: 'notifications',
                      nonce: Date.now(),
                    });
                    navigateToTab('profile');
                  }}
                  onAcceptFriendFromNotif={async (friendshipId, notifId) => {
                    await api.respondFriendRequest(friendshipId, 'accepted');
                    await api.markNotificationRead(notifId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onDeclineFriendFromNotif={async (friendshipId, notifId) => {
                    await api.respondFriendRequest(friendshipId, 'declined');
                    await api.markNotificationRead(notifId);
                    await loadWorkspaceData(profile.id);
                  }}
                  onAcceptGroupInvite={async (token, notifId, groupId) => {
                    try {
                      const res = await api.acceptGroupInvite(token, notifId);
                      await loadWorkspaceData(profile.id);
                      const targetConvId = res.conversationId || groupId;
                      if (targetConvId) {
                        navigateToTab('home');
                        await handleSelectConversation(targetConvId, { isGroup: true });
                      }
                    } catch (err) {
                      setGlobalNotice(
                        api.extractApiErrorMessage(err, 'Unable to join server from invite.')
                      );
                    }
                  }}
                  onDeclineGroupInvite={async (token, notifId, groupId) => {
                    try {
                      await api.declineGroupInvite(token, { notificationId: notifId, groupId });
                      setNotifications((prev) =>
                        prev.map((n) => (n.id === notifId ? { ...n, is_read: true } : n))
                      );
                    } catch (err) {
                      setGlobalNotice(
                        api.extractApiErrorMessage(err, 'Unable to decline invite.')
                      );
                    }
                  }}
                  onRespondDmRequest={async (requestId, action) => {
                    const res = await api.respondDmMessageRequest(requestId, action);
                    setDmRequests((prev) => prev.filter((r) => r.id !== requestId));
                    await loadWorkspaceData(profile.id);
                    if (action === 'accept' && res.conversationId) {
                      navigateToTab('home');
                      await handleSelectConversation(res.conversationId);
                    } else if (action === 'block') {
                      setGlobalNotice('User blocked and message request removed.');
                    }
                  }}
                />
              </motion.div>
            )}

            {activeTab === 'profile' && (
              <motion.div
                key="tab-profile"
                initial={
                  motionPrefs.reducedMotion ? false : { opacity: 0.94, x: tabDirection * 12 }
                }
                animate={{ opacity: 1, x: 0 }}
                transition={{
                  duration: motionPrefs.reducedMotion ? 0 : 0.14,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="h-full w-full"
              >
                {shopOpen ? (
                  <Suspense fallback={<FullViewSkeleton />}>
                  <ShopView
                    profile={profile}
                    catalog={shopCatalog}
                    profileEffectsCatalog={profileEffectsCatalog}
                    coins={profile.coins ?? 0}
                    ownedDecorationIds={ownedDecorationIds}
                    ownedProfileEffectIds={ownedProfileEffectIds}
                    equippedDecorationId={profile.equipped_decoration_id ?? null}
                    equippedProfileEffectId={profile.equipped_profile_effect_id ?? null}
                    lastCoinClaimAt={lastCoinClaimAt ?? profile.last_coin_claim_at ?? null}
                    reducedMotion={motionPrefs.reducedMotion}
                    initialView={shopInitialView}
                    initialDecorationId={shopInitialDecorationId}
                    onClose={() => setShopOpen(false)}
                    onOpenCoinCenter={() => {
                      setShopOpen(false);
                      setCoinCenterOpen(true);
                    }}
                    onPurchase={async (decorationId) => {
                      const res = await api.purchaseDecoration(decorationId);
                      setOwnedDecorationIds(res.ownedDecorationIds);
                      setOwnedDecorationRecords(Array.isArray(res.inventory) ? res.inventory : []);
                      setProfile((prev) =>
                        prev
                          ? {
                              ...prev,
                              coins: res.coins,
                              equipped_decoration_id: res.equippedDecorationId,
                            }
                          : prev
                      );
                    }}
                    onEquip={async (decorationId) => {
                      const res = await api.equipDecoration(decorationId);
                      setProfile((prev) =>
                        prev
                          ? { ...prev, equipped_decoration_id: res.equippedDecorationId }
                          : prev
                      );
                    }}
                    onPurchaseProfileEffect={async (effectId) => {
                      const res = await api.purchaseProfileEffect(effectId);
                      setOwnedProfileEffectIds(res.ownedProfileEffectIds);
                      setOwnedProfileEffectRecords(
                        Array.isArray(res.inventory) ? res.inventory : []
                      );
                      setProfile((prev) =>
                        prev
                          ? {
                              ...prev,
                              coins: res.coins,
                              equipped_profile_effect_id: res.equippedProfileEffectId,
                            }
                          : prev
                      );
                    }}
                    onEquipProfileEffect={async (effectId) => {
                      const res = await api.equipProfileEffect(effectId);
                      setProfile((prev) =>
                        prev
                          ? { ...prev, equipped_profile_effect_id: res.equippedProfileEffectId }
                          : prev
                      );
                    }}
                    onGiftDecoration={async ({
                      decorationId,
                      recipientUserId,
                      message,
                      idempotencyKey,
                    }) => {
                      const res = await api.giftShopItem({
                        itemType: 'decoration',
                        itemId: decorationId,
                        recipientUserId,
                        message,
                        idempotencyKey,
                      });
                      setProfile((prev) => (prev ? { ...prev, coins: res.coins } : prev));
                      setShopGifts((prev) => dedupeById([res.gift, ...prev]));
                      setGlobalNotice(
                        `Gift sent to ${res.gift.recipient?.display_name || 'your friend'}!`
                      );
                      void refreshShardsState();
                    }}
                    gifts={shopGifts}
                    onReceiveGift={handleReceiveGift}
                    onOpenGiftPopup={(giftItem) => {
                      setDismissedGiftIds((prev) => prev.filter((id) => id !== giftItem.id));
                      setManualOpenGift(giftItem);
                    }}
                    onClaimCoins={async () => {
                      const res = await api.claimDailyCoins();
                      setLastCoinClaimAt(res.lastCoinClaimAt);
                      setProfile((prev) =>
                        prev
                          ? {
                              ...prev,
                              coins: res.coins,
                              last_coin_claim_at: res.lastCoinClaimAt,
                            }
                          : prev
                      );
                      return {
                        awarded: res.awarded,
                        coins: res.coins,
                        nextClaimAt: res.nextClaimAt,
                      };
                    }}
                  />
                  </Suspense>
                ) : (
                  <ProfileView
                    profile={profile}
                    friendsCount={friendsCount}
                    communitiesCount={communitiesCount}
                    friendships={friendships}
                    recommendedPlayers={recommendedPlayers}
                    blockedFriendships={blockedFriendships}
                    motionPrefs={motionPrefs}
                    shopCatalog={shopCatalog}
                    profileEffectsCatalog={profileEffectsCatalog}
                    coins={profile.coins ?? 0}
                    ownedDecorationIds={ownedDecorationIds}
                    ownedDecorationRecords={ownedDecorationRecords}
                    equippedDecorationId={profile.equipped_decoration_id ?? null}
                    ownedProfileEffectIds={ownedProfileEffectIds}
                    ownedProfileEffectRecords={ownedProfileEffectRecords}
                    equippedProfileEffectId={profile.equipped_profile_effect_id ?? null}
                    shardsState={shardsState}
                    gifts={shopGifts}
                    onReceiveGift={handleReceiveGift}
                    onOpenGiftPopup={(giftItem) => {
                      setDismissedGiftIds((prev) => prev.filter((id) => id !== giftItem.id));
                      setManualOpenGift(giftItem);
                    }}
                    requestedSettingsSection={requestedSettingsSection}
                    requestedSubView={requestedProfileSubView}
                    developerMode={developerMode}
                    onToggleDeveloperMode={handleToggleDeveloperMode}
                    onUpdateMotionPrefs={setMotionPrefs}
                    onOpenShop={(initialView = 'home', decorationId = null) => {
                      setShopInitialView(initialView);
                      setShopInitialDecorationId(decorationId);
                      setShopOpen(true);
                    }}
                    onOpenCoinCenter={() => setCoinCenterOpen(true)}
                    onOpenShards={() => setShardsOpen(true)}
                    onProfileUpdated={(updated) => setProfile(updated)}
                    onSaveCountry={async (country, country_code) => {
                      const updated = await api.updateMyProfile(profile.id, { country, country_code });
                      setProfile(updated);
                    }}
                    onOpenGroups={() => setActiveTab('home')}
                    onSelectAvatarPreset={async (avatarUrl) => {
                      const updated = await api.updateMyProfile(profile.id, { avatar_url: avatarUrl });
                      setProfile(updated);
                    }}
                    onEquipDecoration={async (decorationId) => {
                      const res = await api.equipDecoration(decorationId);
                      setProfile((prev) =>
                        prev
                          ? { ...prev, equipped_decoration_id: res.equippedDecorationId }
                          : prev
                      );
                    }}
                    onEquipProfileEffect={async (effectId) => {
                      const res = await api.equipProfileEffect(effectId);
                      setProfile((prev) =>
                        prev
                          ? { ...prev, equipped_profile_effect_id: res.equippedProfileEffectId }
                          : prev
                      );
                    }}
                    onSaveProfile={async (updates) => {
                      const updated = await api.updateMyProfile(profile.id, updates);
                      setProfile(updated);
                    }}
                    onUploadAvatar={async (file) => {
                      const url = await api.uploadPublicAsset('avatars', profile.id, file);
                      const updated = await api.updateMyProfile(profile.id, { avatar_url: url });
                      setProfile(updated);
                    }}
                    onUploadBanner={async (file) => {
                      const url = await api.uploadPublicAsset('banners', profile.id, file);
                      const updated = await api.updateMyProfile(profile.id, { banner_url: url });
                      setProfile(updated);
                    }}
                    onUnblockUser={async (friendshipId) => {
                      await api.removeFriendship(friendshipId);
                      await loadWorkspaceData(profile.id);
                    }}
                    onSavePushToken={async (token) => {
                      await api.updateMyProfile(profile.id, { push_token: token });
                    }}
                    onChangePassword={async (pw) => {
                      await api.updatePassword(pw);
                    }}
                    onLogout={async () => {
                      callManager.cleanup();
                      callManager.stopListeningForIncomingCalls();
                      await handleLeaveVoice();
                      await api.signOutAccount();
                      setShopOpen(false);
                      setShopGifts([]);
                      setDismissedGiftIds([]);
                      setManualOpenGift(null);
                      setOwnedDecorationIds([]);
                      setOwnedDecorationRecords([]);
                      setOwnedProfileEffectIds([]);
                      setOwnedProfileEffectRecords([]);
                      setProfile(null);
                      setSessionUserId(null);
                      setAuthRestoreError(null);
                      setAuthStatus('UNAUTHENTICATED');
                    }}
                    onDeleteAccount={async () => {
                      callManager.cleanup();
                      callManager.stopListeningForIncomingCalls();
                      await handleLeaveVoice();
                      await api.deleteMyAccount();
                      setShopOpen(false);
                      setShopGifts([]);
                      setDismissedGiftIds([]);
                      setManualOpenGift(null);
                      setOwnedDecorationIds([]);
                      setOwnedDecorationRecords([]);
                      setOwnedProfileEffectIds([]);
                      setOwnedProfileEffectRecords([]);
                      setProfile(null);
                      setSessionUserId(null);
                      setAuthRestoreError(null);
                      setAuthStatus('UNAUTHENTICATED');
                    }}
                    onSearchUsers={api.searchUsersByUsername}
                    onSendFriendRequest={async (targetUserId) => {
                      await api.sendFriendRequest(profile.id, targetUserId);
                      await loadWorkspaceData(profile.id);
                    }}
                    onRespondFriendRequest={async (friendshipId, action) => {
                      await api.respondFriendRequest(friendshipId, action);
                      await loadWorkspaceData(profile.id);
                    }}
                    onCancelFriendRequest={async (friendshipId) => {
                      await api.removeFriendship(friendshipId);
                      await loadWorkspaceData(profile.id);
                    }}
                    onStartDm={async (targetUserId) => {
                      const convId = await api.createOrGetDm(targetUserId);
                      await loadWorkspaceData(profile.id);
                      navigateToTab('home');
                      await handleSelectConversation(convId);
                    }}
                    onOpenFriendProfile={(p) => setInspectedProfile(p)}
                  />
                )}
              </motion.div>
            )}
        </div>
      </div>

      {/* Modals */}
      <AddFriendModal
        open={addFriendOpen}
        onClose={() => setAddFriendOpen(false)}
        reducedMotion={motionPrefs.reducedMotion}
        currentUserId={profile.id}
        friendships={friendships}
        onSearchUsername={api.searchUsersByUsername}
        onFetchRecommended={(uid) => api.fetchRecommendedPlayers(uid)}
        onSendRequest={async (targetUserId) => {
          await api.sendFriendRequest(profile.id, targetUserId);
          await loadWorkspaceData(profile.id);
        }}
        onRespondRequest={async (friendshipId, action) => {
          await api.respondFriendRequest(friendshipId, action);
          await loadWorkspaceData(profile.id);
        }}
        onOpenFriendProfile={(p) => setInspectedProfile(p)}
        onOpenAllFriends={() => {
          setAddFriendOpen(false);
          setRequestedProfileSubView({ view: 'friends', nonce: Date.now() });
          navigateToTab('profile');
        }}
        onOpenAllRequests={() => {
          setAddFriendOpen(false);
          setRequestedProfileSubView({ view: 'requests', nonce: Date.now() });
          navigateToTab('profile');
        }}
        onStartDm={async (targetUserId) => {
          setAddFriendOpen(false);
          await handleStartDm(targetUserId);
        }}
      />

      <FriendProfileModal
        profile={inspectedProfile}
        currentUserId={profile.id}
        friendship={friendships.find(
          (f) => f.requester_id === inspectedProfile?.id || f.addressee_id === inspectedProfile?.id
        )}
        onClose={() => setInspectedProfile(null)}
        reducedMotion={motionPrefs.reducedMotion}
        onStartDm={async (targetUserId) => {
          setInspectedProfile(null);
          await handleStartDm(targetUserId);
        }}
        onSendFriendRequest={async (targetUserId) => {
          await api.sendFriendRequest(profile.id, targetUserId);
          await loadWorkspaceData(profile.id);
        }}
        onRespondFriendRequest={async (friendshipId, action) => {
          await api.respondFriendRequest(friendshipId, action);
          await loadWorkspaceData(profile.id);
        }}
        onRemoveFriend={async (friendshipId) => {
          await api.removeFriendship(friendshipId);
          await loadWorkspaceData(profile.id);
        }}
        onBlockUser={async (targetUserId) => {
          await api.blockUser(profile.id, targetUserId);
          await loadWorkspaceData(profile.id);
        }}
        onReportUser={async (targetUserId, reason) => {
          await api.submitReport({ reporterId: profile.id, targetUserId, reason });
          setGlobalNotice('Report submitted to moderation queue.');
        }}
      />

      <CreateGroupModal
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
        onOpenJoinGroup={() => {
          setCreateGroupOpen(false);
          setJoinGroupOpen(true);
        }}
        reducedMotion={motionPrefs.reducedMotion}
        friends={friendships}
        onInviteFriend={async (convId, friendUserId) => {
          await api.inviteFriendToGroup(convId, friendUserId);
        }}
        onFinishCreated={async (convId) => {
          await loadWorkspaceData(profile.id);
          await handleSelectConversation(convId, { isGroup: true });
        }}
        onCreateGroup={async ({
          name,
          description,
          isPublic,
          iconFile,
          bannerFile,
          presetBanner,
          iconEmoji,
          category,
          communityType,
          memberVisibility,
          defaultNotifications,
          requireApproval,
          accentColor,
        }) => {
          let iconUrl: string | null = null;
          let bannerUrl: string | null = presetBanner ?? null;
          if (iconFile) iconUrl = await api.uploadPublicAsset('group-assets', profile.id, iconFile);
          if (bannerFile)
            bannerUrl = await api.uploadPublicAsset('group-assets', profile.id, bannerFile);

          const created = await api.createGroupChatWithMeta({
            name,
            description,
            isPublic,
            iconUrl,
            bannerUrl,
            iconEmoji,
            category,
            communityType,
            memberVisibility,
            defaultNotifications,
            requireApproval,
            accentColor,
          });
          await loadWorkspaceData(profile.id);
          return created;
        }}
      />

      <JoinGroupModal
        open={joinGroupOpen}
        onClose={() => setJoinGroupOpen(false)}
        reducedMotion={motionPrefs.reducedMotion}
        publicGroups={publicGroups}
        onJoinByCode={async (codeOrId) => {
          const res = await api.joinGroupCommunity(codeOrId);
          await loadWorkspaceData(profile.id);
          if (res.status === 'pending_approval') {
            return { pending: true, message: res.message };
          }
          await handleSelectConversation(res.conversationId);
        }}
      />

      <GroupSettingsModal
        open={Boolean(settingsGroup)}
        onClose={() => setSettingsGroupId(null)}
        reducedMotion={motionPrefs.reducedMotion}
        group={settingsGroup}
        currentUserId={profile.id}
        friends={friendships}
        isPlatformAdmin={isPlatformAdmin}
        developerMode={developerMode}
        initialSection={groupSettingsInitialSection}
        onWorkspaceUpdated={async () => {
          await loadWorkspaceData(profile.id);
          if (settingsGroupId) {
            void api
              .fetchGroupWorkspace(settingsGroupId)
              .then((ws) => {
                if (Array.isArray(ws.categories)) {
                  setGroupCategoriesByConv((prev) => ({
                    ...prev,
                    [settingsGroupId]: dedupeById(ws.categories ?? []),
                  }));
                }
                if (ws.myPermissions) {
                  setGroupPermissionsByConv((prev) => ({
                    ...prev,
                    [settingsGroupId]: ws.myPermissions,
                  }));
                }
              })
              .catch(() => {});
          }
        }}
        onInviteFriend={async (groupId, friendUserId) => {
          await api.inviteFriendToGroup(groupId, friendUserId);
          await loadWorkspaceData(profile.id);
        }}
        onUpdateGroup={async (groupId, updates) => {
          await api.updateGroupSettings(groupId, updates);
          await loadWorkspaceData(profile.id);
        }}
        onChangeRole={async (groupId, userId, role: GroupRole) => {
          await api.updateMemberRole(groupId, userId, role);
          await loadWorkspaceData(profile.id);
        }}
        onKickMember={async (groupId, userId) => {
          await api.removeGroupMember(groupId, userId);
          await loadWorkspaceData(profile.id);
        }}
        onLeaveGroup={async (groupId) => {
          try {
            await api.leaveGroupCommunity(groupId);
          } catch {
            await api.removeGroupMember(groupId, profile.id);
          }
          if (activeConversationId === groupId) setActiveConversationId(null);
          await loadWorkspaceData(profile.id);
        }}
        onDeleteGroup={async (groupId) => {
          if (activeConversationId === groupId) setActiveConversationId(null);
          setSettingsGroupId(null);
          await loadWorkspaceData(profile.id);
        }}
        onOpenPermissions={(targetType, targetId) => {
          if (!settingsGroupId) return;
          setPermModalTarget({ groupId: settingsGroupId, targetType, targetId });
        }}
      />

      {permModalTarget && (() => {
        const permConv = conversations.find((c) => c.id === permModalTarget.groupId);
        if (!permConv) return null;
        const cats = groupCategoriesByConv[permConv.id] ?? permConv.categories ?? [];
        const chs = permConv.channels ?? [];
        const target =
          permModalTarget.targetType === 'category'
            ? cats.find((c) => c.id === permModalTarget.targetId) ?? null
            : chs.find((c) => c.id === permModalTarget.targetId) ?? null;
        const parentCat =
          permModalTarget.targetType === 'channel' && target && 'category_id' in target
            ? cats.find((c) => c.id === target.category_id) ?? null
            : null;
        const ownerMatch =
          permConv.created_by === profile.id ||
          permConv.members?.find((m) => m.user_id === profile.id)?.role === 'owner';
        return (
          <Suspense fallback={null}>
          <ChannelPermissionsModal
            open={Boolean(target)}
            onClose={() => setPermModalTarget(null)}
            groupId={permConv.id}
            targetType={permModalTarget.targetType}
            target={target}
            parentCategory={parentCat}
            roles={groupRolesByConv[permConv.id] ?? []}
            members={permConv.members ?? []}
            overrides={groupOverridesByConv[permConv.id] ?? []}
            isOwner={ownerMatch}
            currentUserId={profile.id}
            migration028Applied={groupMigration028ByConv[permConv.id] ?? true}
            onUpdated={async () => {
              const ws = await api.fetchGroupWorkspace(permConv.id);
              setGroupCategoriesByConv((prev) => ({
                ...prev,
                [permConv.id]: dedupeById(ws.categories ?? []),
              }));
              setGroupRolesByConv((prev) => ({
                ...prev,
                [permConv.id]: dedupeById(ws.roles ?? []),
              }));
              setGroupOverridesByConv((prev) => ({
                ...prev,
                [permConv.id]: dedupeById(ws.permissionOverrides ?? []),
              }));
              if (ws.myPermissions) {
                setGroupPermissionsByConv((prev) => ({
                  ...prev,
                  [permConv.id]: ws.myPermissions,
                }));
              }
              if (Array.isArray(ws.channels)) {
                const uniqueChannels = dedupeById(ws.channels);
                setConversations((prev) => {
                  const updated = prev.map((c) =>
                    c.id === permConv.id ? { ...c, channels: uniqueChannels } : c
                  );
                  conversationsRef.current = updated;
                  return updated;
                });
              }
            }}
          />
          </Suspense>
        );
      })()}

      {communityOverviewGroup && (
        <Suspense fallback={null}>
        <CommunityOverviewModal
          group={communityOverviewGroup}
          myPermissions={groupPermissionsByConv[communityOverviewGroup.id] ?? null}
          isOwner={
            communityOverviewGroup.created_by === profile.id ||
            communityOverviewGroup.members?.find((m) => m.user_id === profile.id)?.role ===
              'owner'
          }
          totalMembers={communityOverviewGroup.members?.length ?? 1}
          onlineCount={
            communityOverviewGroup.members?.filter(
              (m) => m.profile?.status === 'online' || m.user_id === profile.id
            ).length ?? 1
          }
          developerMode={developerMode}
          hideMutedChannels={Boolean(hideMutedChannelsByConv[communityOverviewGroup.id])}
          onClose={() => setCommunityOverviewGroupId(null)}
          onBoost={() => handleBoostCommunity(communityOverviewGroup)}
          onInvite={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setInviteGroupId(targetId);
          }}
          onNotifications={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setGroupSettingsInitialSection('notifications');
            setSettingsGroupId(targetId);
          }}
          onOpenSettings={(section) => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setGroupSettingsInitialSection((section as GroupSettingsSectionId) || 'menu');
            setSettingsGroupId(targetId);
          }}
          onOpenEvents={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setCommunityEventsInitialCreate(false);
            setCommunityEventsGroupId(targetId);
          }}
          onMarkAsRead={() => {
            const chId = resolveActiveChannelId(communityOverviewGroup.id);
            if (chId) {
              void api.markChannelRead(chId, profile.id).catch(() => {});
            }
            setGlobalNotice('Marked community channels as read.');
          }}
          onCreateChannel={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setGroupSettingsInitialSection('channels');
            setSettingsGroupId(targetId);
          }}
          onCreateCategory={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setGroupSettingsInitialSection('channels');
            setSettingsGroupId(targetId);
          }}
          onCreateEvent={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setCommunityEventsInitialCreate(true);
            setCommunityEventsGroupId(targetId);
          }}
          onEditProfile={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setGroupSettingsInitialSection('personalization');
            setSettingsGroupId(targetId);
          }}
          onToggleHideMuted={(next) => handleToggleHideMuted(communityOverviewGroup.id, next)}
          onUpdatePrivacyToggle={async (key, next) => {
            try {
              await api.patchGroupSettings(communityOverviewGroup.id, { [key]: next });
              await loadWorkspaceData(profile.id);
            } catch (err) {
              setGlobalNotice(api.extractApiErrorMessage(err, 'Unable to update privacy setting.'));
            }
          }}
          onReportCommunity={() => {
            const targetId = communityOverviewGroup.id;
            const targetName = communityOverviewGroup.name || 'Server';
            setCommunityOverviewGroupId(null);
            setOverviewReportTarget({ groupId: targetId, targetLabel: targetName });
          }}
          onOpenSecurity={() => {
            const targetId = communityOverviewGroup.id;
            setCommunityOverviewGroupId(null);
            setGroupSettingsInitialSection('security');
            setSettingsGroupId(targetId);
          }}
        />
        </Suspense>
      )}

      {inviteGroup && (
        <div className="fixed inset-0 z-[92] bg-[#050505] light:bg-[#F5F5F7]">
          <Suspense fallback={<FullViewSkeleton />}>
            <ServerInviteView
              group={inviteGroup}
              friendships={friendships}
              currentUserId={profile.id}
              canCreateInvites={
                inviteGroup.created_by === profile.id ||
                inviteGroup.members?.find((m) => m.user_id === profile.id)?.role === 'owner' ||
                groupPermissionsByConv[inviteGroup.id]?.invite_members !== false ||
                Boolean(groupPermissionsByConv[inviteGroup.id]?.manage_invites)
              }
              onBack={() => setInviteGroupId(null)}
            />
          </Suspense>
        </div>
      )}

      {overviewReportTarget && (
        <Suspense fallback={null}>
          <ReportModal
            open={Boolean(overviewReportTarget)}
            onClose={() => setOverviewReportTarget(null)}
            groupId={overviewReportTarget.groupId}
            currentUserId={profile.id}
            targetType="group"
            targetLabel={overviewReportTarget.targetLabel}
            reducedMotion={motionPrefs.reducedMotion}
          />
        </Suspense>
      )}

      {communityEventsGroup && (
        <Suspense fallback={null}>
        <CommunityEventsModal
          groupId={communityEventsGroup.id}
          groupName={communityEventsGroup.name || 'Community'}
          canManageEvents={
            communityEventsGroup.created_by === profile.id ||
            ['owner', 'admin'].includes(
              communityEventsGroup.members?.find((m) => m.user_id === profile.id)?.role || ''
            ) ||
            Boolean(groupPermissionsByConv[communityEventsGroup.id]?.manage_events)
          }
          initialShowCreate={communityEventsInitialCreate}
          onClose={() => {
            setCommunityEventsGroupId(null);
            setCommunityEventsInitialCreate(false);
          }}
        />
        </Suspense>
      )}

      <ForwardMessageModal
        open={Boolean(forwardingMessage)}
        message={forwardingMessage}
        conversations={conversations}
        onClose={() => setForwardingMessage(null)}
        reducedMotion={motionPrefs.reducedMotion}
        onForward={async (targetConvId, targetChannelId) => {
          if (!forwardingMessage) return;
          const forwarded = await api.forwardMessageToTarget(
            forwardingMessage.id,
            targetConvId,
            targetChannelId
          );
          setGlobalNotice('Message forwarded.');
          if (targetConvId === activeConversationId) {
            setMessagesByConv((prev) => {
              const current = prev[targetConvId] ?? [];
              if (current.some((m) => m.id === forwarded.id)) return prev;
              return {
                ...prev,
                [targetConvId]: [
                  ...current,
                  {
                    ...forwarded,
                    sender: profile,
                    reactions: [],
                    reads: [],
                  },
                ],
              };
            });
          } else {
            const refreshed = dedupeById(
              await api.fetchMessages(
                targetConvId,
                40,
                undefined,
                targetChannelId ?? resolveActiveChannelId(targetConvId)
              )
            );
            setMessagesByConv((prev) => ({ ...prev, [targetConvId]: refreshed }));
          }
        }}
      />

      <DiscoverCreateModal
        open={Boolean(discoverCreateKind)}
        kind={discoverCreateKind}
        onClose={() => setDiscoverCreateKind(null)}
        reducedMotion={motionPrefs.reducedMotion}
        onCreateEvent={async (p) => {
          await api.createGamingEvent({ organizerId: profile.id, ...p });
          await loadWorkspaceData(profile.id);
        }}
        onCreateRecruitment={async (p) => {
          await api.createTeamRecruitment({ authorId: profile.id, ...p });
          await loadWorkspaceData(profile.id);
        }}
        onCreateAnnouncement={async (p) => {
          await api.createCommunityAnnouncement({ authorId: profile.id, ...p });
          await loadWorkspaceData(profile.id);
        }}
      />

      <MediaLightboxModal media={lightboxMedia} onClose={() => setLightboxMedia(null)} />

      <FullscreenVideoPlayer
        session={videoPlayerSession}
        reducedMotion={motionPrefs.reducedMotion}
        onClose={() => setVideoPlayerSession(null)}
        onForward={(msg) => setForwardingMessage(msg)}
        onNotice={(msg) => setGlobalNotice(msg)}
        registerBackHandler={(fn) => {
          videoBackHandlerRef.current = fn;
        }}
      />

      <Suspense fallback={null}>
        <CallOverlay session={callSession} currentUser={profile} />
      </Suspense>

      <AnimatePresence>
        {coinCenterOpen && (
          <motion.div
            key="coin-center-overlay"
            initial={motionPrefs.reducedMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={motionPrefs.reducedMotion ? undefined : { opacity: 0, y: 18 }}
            transition={{ duration: motionPrefs.reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-[65] bg-[#000000] light:bg-[#F5F5F7]"
          >
            <Suspense fallback={<FullViewSkeleton />}>
            <CoinCenterView
              currentBalance={profile.coins ?? 0}
              lastCoinClaimAt={lastCoinClaimAt ?? profile.last_coin_claim_at ?? null}
              reducedMotion={motionPrefs.reducedMotion}
              onBalanceUpdated={(nextBalance) => {
                setProfile((prev) => (prev ? { ...prev, coins: nextBalance } : prev));
              }}
              onDailyClaimed={({ coins: nextBalance, lastCoinClaimAt: claimedAt }) => {
                setLastCoinClaimAt(claimedAt);
                setProfile((prev) =>
                  prev ? { ...prev, coins: nextBalance, last_coin_claim_at: claimedAt } : prev
                );
              }}
              onClose={() => setCoinCenterOpen(false)}
              onOpenShop={() => {
                setCoinCenterOpen(false);
                setShopInitialView('home');
                navigateToTab('profile');
                setShopOpen(true);
              }}
            />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {shardsOpen && (
          <motion.div
            key="shards-overlay"
            initial={motionPrefs.reducedMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={motionPrefs.reducedMotion ? undefined : { opacity: 0, y: 18 }}
            transition={{ duration: motionPrefs.reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-[60] bg-[#050608] light:bg-[#F5F5F7]"
          >
            <Suspense fallback={<FullViewSkeleton />}>
            <ShardsView
              profile={profile}
              shardsState={shardsState}
              reducedMotion={motionPrefs.reducedMotion}
              onClose={() => setShardsOpen(false)}
              onRefreshState={refreshShardsState}
            />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>

      <GiftReceivePopup
        gift={activePopupGift}
        pendingCount={pendingReceivedGifts.length}
        recipientAvatarUrl={profile.avatar_url}
        recipientDisplayName={profile.display_name}
        catalog={shopCatalog}
        reducedMotion={motionPrefs.reducedMotion}
        onReceiveGift={handleReceiveGift}
        onClose={() => {
          if (activePopupGift) {
            const dismissedId = activePopupGift.id;
            setDismissedGiftIds((prev) =>
              prev.includes(dismissedId) ? prev : [...prev, dismissedId]
            );
          }
          setManualOpenGift(null);
        }}
        onOpenInventory={() => {
          setShopOpen(false);
          setShardsOpen(false);
          setCoinCenterOpen(false);
          navigateToTab('profile');
        }}
      />
    </div>
  );
}
