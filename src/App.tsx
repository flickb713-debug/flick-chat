import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { WifiOff } from 'lucide-react';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { BanLockOverlay } from './components/BanLockOverlay';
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
import { ShardsPlanGiftPopup, type ShardsPlanGiftPopupData } from './components/ShardsPlanGiftPopup';
import { TagCongratulationsPopup } from './components/TagCongratulationsPopup';
import { authApiFetch } from './lib/authFetch';
import { lazyWithRetry } from './lib/lazyWithRetry';
import type { TagAssignmentEvent } from './types/flick';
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
import { perfDiagnostics } from './lib/perfDiagnostics';
import { createDebouncedTask } from './lib/perfUtils';
import { isEveryoneRole } from './lib/rolePermissions';
import {
  getEffectiveServerUploadLimitBytes,
  getServerBoostEntitlements,
} from './lib/serverBoostConfig';
import {
  clearCachedCoinSnapshot,
  dedupeCoinBalanceRefresh,
  readCachedCoinSnapshot,
  recordConfirmedCoinBalance,
  recordConfirmedShardBalance,
  subscribeCoinSnapshot,
} from './lib/coinCache';
import {
  clearWorkspaceSnapshot,
  prefetchLazyChunk,
  readCachedMessages,
  readWorkspaceSnapshot,
  scheduleIdleTask,
  writeCachedMessages,
  writeWorkspaceSnapshot,
} from './lib/fastCache';
import {
  getAllDecorationIds,
  preloadDecorationAssets,
  warmAvatarUrls,
} from './components/AnimatedAvatarDecoration';
import {
  normalizeOfficialBoardConfig,
  type OfficialBoardConfig,
} from './lib/officialBoard';
import { fetchPublicOfficialBoard } from './services/ownerApi';

const loadShayariView = () => import('./components/ShayariView').then((m) => ({ default: m.ShayariView }));
const loadShortsView = () => import('./components/ShortsView').then((m) => ({ default: m.ShortsView }));
const loadChannelPermissionsModal = () =>
  import('./components/ChannelPermissionsModal').then((m) => ({ default: m.ChannelPermissionsModal }));
const loadCoinCenterView = () =>
  import('./components/CoinCenterView').then((m) => ({ default: m.CoinCenterView }));
const loadCommunityEventsModal = () =>
  import('./components/CommunityEventsModal').then((m) => ({ default: m.CommunityEventsModal }));
const loadCommunityOverviewModal = () =>
  import('./components/CommunityOverviewModal').then((m) => ({ default: m.CommunityOverviewModal }));
const loadGroupSettingsModal = () =>
  import('./components/GroupSettingsModal').then((m) => ({ default: m.GroupSettingsModal }));
const loadServerBoostsScreen = () =>
  import('./components/ServerBoostsScreen').then((m) => ({ default: m.ServerBoostsScreen }));
const loadShardsView = () => import('./components/ShardsView').then((m) => ({ default: m.ShardsView }));
const loadShopView = () => import('./components/ShopView').then((m) => ({ default: m.ShopView }));
const loadCallOverlay = () => import('./components/CallOverlay').then((m) => ({ default: m.CallOverlay }));
const loadReportModal = () => import('./components/ReportModal').then((m) => ({ default: m.ReportModal }));
const loadServerInviteView = () =>
  import('./components/ServerInviteView').then((m) => ({ default: m.ServerInviteView }));

const ShayariView = lazyWithRetry(loadShayariView);
const ShortsView = lazyWithRetry(loadShortsView);
const ChannelPermissionsModal = lazyWithRetry(loadChannelPermissionsModal);
const CoinCenterView = lazyWithRetry(loadCoinCenterView);
const CommunityEventsModal = lazyWithRetry(loadCommunityEventsModal);
const CommunityOverviewModal = lazyWithRetry(loadCommunityOverviewModal);
const GroupSettingsModal = lazyWithRetry(loadGroupSettingsModal);
const ServerBoostsScreen = lazyWithRetry(loadServerBoostsScreen);
const ShardsView = lazyWithRetry(loadShardsView);
const ShopView = lazyWithRetry(loadShopView);
const CallOverlay = lazyWithRetry(loadCallOverlay);
const ReportModal = lazyWithRetry(loadReportModal);
const ServerInviteView = lazyWithRetry(loadServerInviteView);
const PollVoteModal = lazyWithRetry(() =>
  import('./components/polls/PollVoteModal').then((m) => ({ default: m.PollVoteModal }))
);
import {
  ALL_AVATAR_DECORATIONS,
  ALL_PROFILE_EFFECTS,
} from './data/shopCatalog';
import { NewYearLaunchPopup } from './components/NewYearLaunchPopup';
import type { NewYearFestivalState } from './types/flick';
import { onAuthStateChanged, onIdTokenChanged } from 'firebase/auth';
import {
  hideNativeSplashScreen,
  initializeCapacitorRuntime,
  isNativeAndroid,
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
import { AnnouncementDisplayBox } from './components/AnnouncementDisplayBox';
import type { AnnouncementRecord } from './lib/announcementUrl';
import {
  capturePendingNotification,
  consumePendingNotification,
  resolveNotificationTarget,
  type PendingNotificationPayload,
} from './lib/notificationDeepLink';
import { firebaseAuth, waitForFirebaseAuthReady } from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  allocateSecondaryAccountAppName,
  DEFAULT_ACCOUNT_APP_NAME,
  getActiveFirebaseAuth,
  readActiveAccountAppName,
  setActiveAccountAppName,
  setActiveAccountUid,
  waitForAccountAuthReady,
} from './lib/multiAccountAuth';
import {
  saveAccountToStorage,
  setSwitchAccountHint,
  type SavedAccount,
} from './components/SwitchAccountModal';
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
import {
  buildOptimisticMessage,
  generateClientNonce,
  mergeMessageRealtime,
  mergeMessagesGapRecovery,
  OfflineSendQueue,
} from './lib/realtimeMessaging';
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
  PlatformBanNotice,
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
  const messagesByConvRef = useRef<Record<string, Message[]>>({});
  const offlineSendQueueRef = useRef<OfflineSendQueue | null>(null);
  if (!offlineSendQueueRef.current) {
    offlineSendQueueRef.current = new OfflineSendQueue();
  }
  const [bannedNotice, setBannedNotice] = useState<PlatformBanNotice | null>(null);
  const sessionSwitchGenRef = useRef(0);
  const selectConvGenRef = useRef(0);
  const activeAuthSlotRef = useRef<string>(readActiveAccountAppName());
  const rebindAuthSlotRef = useRef<(() => void) | null>(null);
  const [hasMoreByConv, setHasMoreByConv] = useState<Record<string, boolean>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [typingUsersByConv, setTypingUsersByConv] = useState<Record<string, string[]>>({});
  const [voiceByConv, setVoiceByConv] = useState<Record<string, VoiceParticipant[]>>({});
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dmRequests, setDmRequests] = useState<DmMessageRequest[]>([]);
  const [activeAnnouncementModal, setActiveAnnouncementModal] = useState<AnnouncementRecord | null>(null);
  const [pendingTagEvent, setPendingTagEvent] = useState<TagAssignmentEvent | null>(null);
  const [addAccountMode, setAddAccountMode] = useState(false);
  const previousAccountSlotRef = useRef<string | null>(null);
  const [shayariOpen, setShayariOpen] = useState(false);
  const [shortsOpen, setShortsOpen] = useState(false);
  const [foregroundToast, setForegroundToast] = useState<{
    id: string;
    title: string;
    body: string;
    payload: PendingNotificationPayload | null;
  } | null>(null);
  const fgToastTimerRef = useRef<number | null>(null);
  const [shardsPlanGiftPopup, setShardsPlanGiftPopup] = useState<ShardsPlanGiftPopupData | null>(null);
  const shownShardsGiftPopupIdsRef = useRef<Set<string>>(new Set());
  const seenEconomyNotifIdsRef = useRef<Set<string>>(new Set());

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
  const [boostScreenGroupId, setBoostScreenGroupId] = useState<string | null>(null);
  const [activePollId, setActivePollId] = useState<string | null>(null);
  const lastBoostNavAtRef = useRef<number>(0);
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
  const [shopCatalog, setShopCatalog] = useState<AvatarDecoration[]>(ALL_AVATAR_DECORATIONS);
  const [profileEffectsCatalog, setProfileEffectsCatalog] =
    useState<ProfileEffect[]>(ALL_PROFILE_EFFECTS);
  const [festivalState, setFestivalState] = useState<NewYearFestivalState | null>(null);
  const [officialBoardConfig, setOfficialBoardConfig] = useState<OfficialBoardConfig | null>(null);
  const [nyPopupDismissedLocal, setNyPopupDismissedLocal] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined'
        ? window.localStorage.getItem('flick_ny2027_popup_dismissed') === '1'
        : false;
    } catch {
      return false;
    }
  });
  const [ownedDecorationIds, setOwnedDecorationIds] = useState<string[]>([]);
  const [ownedDecorationRecords, setOwnedDecorationRecords] = useState<UserDecoration[]>([]);
  const [ownedProfileEffectIds, setOwnedProfileEffectIds] = useState<string[]>([]);
  const [ownedProfileEffectRecords, setOwnedProfileEffectRecords] = useState<UserProfileEffect[]>([]);
  const [lastCoinClaimAt, setLastCoinClaimAt] = useState<string | null>(null);
  const [coinBalanceConfirmed, setCoinBalanceConfirmed] = useState(false);
  const [coinBalanceSyncing, setCoinBalanceSyncing] = useState(false);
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

  useEffect(() => {
    messagesByConvRef.current = messagesByConv;
  }, [messagesByConv]);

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
    const onPopState = (ev: PopStateEvent) => {
      const nextInvite = parseInviteTokenFromLocation();
      setInviteRouteToken(nextInvite);
      if (nextInvite) savePendingInviteToken(nextInvite);
      const stateGroupBoostId =
        ev.state && typeof (ev.state as { serverBoostsGroupId?: unknown }).serverBoostsGroupId === 'string'
          ? (ev.state as { serverBoostsGroupId: string }).serverBoostsGroupId
          : null;
      setBoostScreenGroupId(stateGroupBoostId);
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
  const hardwareBackRef = useRef<() => boolean>(() => false);
  hardwareBackRef.current = () => {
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
    if (activePollId) {
      setActivePollId(null);
      return true;
    }
    if (boostScreenGroupId) {
      setBoostScreenGroupId(null);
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
    if (shayariOpen) {
      setShayariOpen(false);
      return true;
    }
    if (shortsOpen) {
      setShortsOpen(false);
      return true;
    }
    if (communityOverviewGroupId) {
      setCommunityOverviewGroupId(null);
      return true;
    }
    if (inviteGroupId) {
      setInviteGroupId(null);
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
  };

  useEffect(() => {
    let active = true;
    let cleanup = () => {};
    void initializeCapacitorRuntime(() => hardwareBackRef.current()).then((fn) => {
      if (!active) {
        fn();
      } else {
        cleanup = fn;
      }
    });
    return () => {
      active = false;
      cleanup();
    };
  }, []);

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
    const cachedSnapshot = readWorkspaceSnapshot(uid);
    if (cachedSnapshot && conversationsRef.current.length === 0) {
      const snapFriends = dedupeById(cachedSnapshot.friendships);
      const snapConvs = dedupeById(cachedSnapshot.conversations);
      const snapPublic = dedupeById(cachedSnapshot.publicGroups);
      const snapNotifs = dedupeById(cachedSnapshot.notifications);
      if (snapFriends.length > 0) setFriendships(snapFriends);
      if (snapConvs.length > 0) {
        setConversations(snapConvs);
        conversationsRef.current = snapConvs;
      }
      if (snapPublic.length > 0) setPublicGroups(snapPublic);
      if (snapNotifs.length > 0) setNotifications(snapNotifs);
      if (cachedSnapshot.ownedDecorationIds) {
        setOwnedDecorationIds(cachedSnapshot.ownedDecorationIds);
      }
      if (cachedSnapshot.ownedProfileEffectIds) {
        setOwnedProfileEffectIds(cachedSnapshot.ownedProfileEffectIds);
      }
      if (cachedSnapshot.shopCatalog && cachedSnapshot.shopCatalog.length > 0) {
        setShopCatalog(dedupeById(cachedSnapshot.shopCatalog));
      }
      if (cachedSnapshot.profileEffectsCatalog && cachedSnapshot.profileEffectsCatalog.length > 0) {
        setProfileEffectsCatalog(dedupeById(cachedSnapshot.profileEffectsCatalog));
      }
      setWorkspaceLoading(false);
    } else {
      setWorkspaceLoading(conversationsRef.current.length === 0);
    }
    setWorkspaceError(null);
    // Immediately kick off deduplicated fast coin balance refresh in parallel with Wave 1
    if (firebaseAuth?.currentUser) {
      setCoinBalanceSyncing(true);
      void dedupeCoinBalanceRefresh(uid, () => api.fetchFastCoinBalance()).catch(() => null);
    }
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
      const serverCoins = typeof myProf.coins === 'number' ? myProf.coins : undefined;
      const resolvedSnap =
        serverCoins !== undefined
          ? recordConfirmedCoinBalance(uid, serverCoins, {
              shards: typeof myProf.shards === 'number' ? myProf.shards : undefined,
              updatedAt:
                (myProf as Profile & { updated_at?: string }).updated_at ||
                new Date().toISOString(),
              source: 'fast_balance',
            })
          : readCachedCoinSnapshot(uid);
      if (resolvedSnap?.confirmed) {
        setCoinBalanceConfirmed(true);
        setCoinBalanceSyncing(false);
      }
      setProfile({
        ...myProf,
        ...(resolvedSnap
          ? { coins: resolvedSnap.balance, shards: resolvedSnap.shards }
          : {}),
      });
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
      firebaseAuth?.currentUser
        ? api.fetchFestivalState().catch(() => null)
        : Promise.resolve(null),
    ]).then(([discover, discoverGroups, shopRes, shardsRes, streaksRes, giftsRes, dmReqRes, festRes]) => {
      if (festRes) {
        setFestivalState(festRes);
        if (festRes.popupDismissedAt && !festRes.config.forceShowPopup) {
          setNyPopupDismissedLocal(true);
        }
      }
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
        recordConfirmedCoinBalance(uid, shopRes.coins, {
          shards: shopRes.shards,
          source: 'shop_state',
        });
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
      writeWorkspaceSnapshot(uid, {
        friendships: uniqueFriends,
        conversations: uniqueConvs,
        publicGroups: Array.isArray(discoverGroups)
          ? dedupeById(discoverGroups.filter((g) => !g.is_member))
          : dedupeById(convRes.discoverPublicGroups),
        notifications: uniqueNotifs,
        ownedDecorationIds: shopRes?.ownedDecorationIds,
        ownedProfileEffectIds: shopRes?.ownedProfileEffectIds,
        shopCatalog: shopRes?.catalog,
        profileEffectsCatalog: shopRes?.profileEffectsCatalog,
      });
    });

    // Save immediate Wave 1 snapshot + idle-prefetch heavy routes & decoration assets
    writeWorkspaceSnapshot(uid, {
      friendships: uniqueFriends,
      conversations: uniqueConvs,
      publicGroups: dedupeById(convRes.discoverPublicGroups),
      notifications: uniqueNotifs,
    });
    scheduleIdleTask(() => {
      preloadDecorationAssets(getAllDecorationIds());
      const avatarUrls: Array<string | null | undefined> = [myProf?.avatar_url];
      for (const f of uniqueFriends) {
        avatarUrls.push(f.peer?.avatar_url);
      }
      for (const c of uniqueConvs) {
        avatarUrls.push(c.icon_url, c.peer?.avatar_url);
        if (Array.isArray(c.members)) {
          for (const m of c.members) {
            avatarUrls.push(m.profile?.avatar_url);
          }
        }
      }
      warmAvatarUrls(avatarUrls, 36);
      void prefetchLazyChunk('ShopView', loadShopView);
      void prefetchLazyChunk('CoinCenterView', loadCoinCenterView);
      void prefetchLazyChunk('ShardsView', loadShardsView);
      void prefetchLazyChunk('ShayariView', loadShayariView);
      void prefetchLazyChunk('ShortsView', loadShortsView);
      void prefetchLazyChunk('CommunityOverviewModal', loadCommunityOverviewModal);
      void prefetchLazyChunk('GroupSettingsModal', loadGroupSettingsModal);
      void prefetchLazyChunk('ServerBoostsScreen', loadServerBoostsScreen);
    });
  }, []);

  useEffect(() => {
    loadWorkspaceDataRef.current = loadWorkspaceData;
  }, [loadWorkspaceData]);

  // Retry restoring the active Firebase user session without signing out or creating a new account.
  const retryAuthRestore = useCallback(async () => {
    const activeAuth = getActiveFirebaseAuth() ?? firebaseAuth;
    if (!activeAuth) {
      setAuthRestoreError(null);
      setAuthStatus('UNAUTHENTICATED');
      return;
    }
    setIsRetryingAuth(true);
    setAuthRestoreError(null);
    setAuthStatus('RESTORING_SESSION');
    try {
      await waitForAccountAuthReady(readActiveAccountAppName());
      const fbUser = activeAuth.currentUser;
      if (!fbUser) {
        clearSupabaseBridgeToken();
        api.clearCachedProfile();
        clearWorkspaceSnapshot();
        setSessionUserId(null);
        setProfile(null);
        setAuthStatus('UNAUTHENTICATED');
        return;
      }

      const cachedProfile = api.readCachedProfile(fbUser.uid);
      if (cachedProfile) {
        const cachedCoin = readCachedCoinSnapshot(cachedProfile.id);
        setProfile(
          cachedCoin ? { ...cachedProfile, coins: cachedCoin.balance, shards: cachedCoin.shards } : cachedProfile
        );
        setCoinBalanceConfirmed(Boolean(cachedCoin?.confirmed));
        setCoinBalanceSyncing(true);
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
      setBannedNotice(null);
      const syncedSnap =
        typeof synced.profile.coins === 'number'
          ? recordConfirmedCoinBalance(synced.profile.id, synced.profile.coins, {
              shards: typeof synced.profile.shards === 'number' ? synced.profile.shards : undefined,
              updatedAt:
                (synced.profile as Profile & { updated_at?: string }).updated_at ||
                new Date().toISOString(),
              source: 'fast_balance',
            })
          : readCachedCoinSnapshot(synced.profile.id);
      if (syncedSnap?.confirmed) {
        setCoinBalanceConfirmed(true);
        setCoinBalanceSyncing(false);
      }
      setProfile(
        syncedSnap
          ? { ...synced.profile, coins: syncedSnap.balance, shards: syncedSnap.shards }
          : synced.profile
      );
      setSessionUserId(synced.profile.id);
      setAuthRestoreError(null);
      setAuthStatus('AUTHENTICATED');
      if (!synced.hasAuthenticatedRoleClaim && synced.claimError) {
        setGlobalNotice(synced.claimError);
      }
      await loadWorkspaceDataRef.current(synced.profile.id);
    } catch (err) {
      if (err instanceof api.AccountBannedError) {
        setBannedNotice(err.ban);
        setAuthRestoreError(null);
        return;
      }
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
    let unsubscribeVisibility: (() => void) | undefined;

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

      const attachActiveSlotListeners = () => {
        unsubscribeIdToken?.();
        unsubscribeAuth?.();
        const boundSlot = readActiveAccountAppName();
        activeAuthSlotRef.current = boundSlot;
        const activeAuth = getActiveFirebaseAuth() ?? firebaseAuth;
        if (!activeAuth) {
          if (mounted) setAuthStatus('UNAUTHENTICATED');
          return;
        }
        const authReadyPromise = waitForAccountAuthReady(boundSlot, 5_000);

        unsubscribeIdToken = onIdTokenChanged(activeAuth, async (fbUser) => {
          if (!mounted || readActiveAccountAppName() !== boundSlot) return;
          if (!fbUser) {
            await authReadyPromise;
            if (!mounted || readActiveAccountAppName() !== boundSlot || activeAuth.currentUser) return;
            clearSupabaseBridgeToken();
            return;
          }
          try {
            const idToken = await fbUser.getIdToken(false);
            if (mounted && readActiveAccountAppName() === boundSlot && isFirebaseIdTokenValid(idToken, 5_000)) {
              setSupabaseBridgeToken(idToken);
            }
          } catch {
            // accessToken callback will force-refresh on the next Supabase request
          }
        });

        unsubscribeAuth = onAuthStateChanged(activeAuth, async (fbUser) => {
          // CRITICAL: Ignore callbacks from any non-active FirebaseApp slot so a background
          // token refresh on Account A never overwrites the currently selected Account B!
          if (!mounted || readActiveAccountAppName() !== boundSlot) return;

          if (!fbUser) {
            await authReadyPromise;
            if (!mounted || readActiveAccountAppName() !== boundSlot || activeAuth.currentUser) return;
            clearSupabaseBridgeToken();
            api.clearCachedProfile();
            clearCachedCoinSnapshot();
            clearWorkspaceSnapshot();
            setCoinBalanceConfirmed(false);
            setCoinBalanceSyncing(false);
            setSessionUserId(null);
            setProfile(null);
            setAuthRestoreError(null);
            setAuthStatus('UNAUTHENTICATED');
            return;
          }
          setActiveAccountUid(fbUser.uid);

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
            const cachedCoin = readCachedCoinSnapshot(cachedProfile.id);
            setProfile(
              cachedCoin ? { ...cachedProfile, coins: cachedCoin.balance, shards: cachedCoin.shards } : cachedProfile
            );
            setCoinBalanceConfirmed(Boolean(cachedCoin?.confirmed));
            setCoinBalanceSyncing(true);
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
            setBannedNotice(null);
            const syncedSnap =
              typeof synced.profile.coins === 'number'
                ? recordConfirmedCoinBalance(synced.profile.id, synced.profile.coins, {
                    shards:
                      typeof synced.profile.shards === 'number' ? synced.profile.shards : undefined,
                    updatedAt:
                      (synced.profile as Profile & { updated_at?: string }).updated_at ||
                      new Date().toISOString(),
                    source: 'fast_balance',
                  })
                : readCachedCoinSnapshot(synced.profile.id);
            if (syncedSnap?.confirmed) {
              setCoinBalanceConfirmed(true);
              setCoinBalanceSyncing(false);
            }
            setProfile(
              syncedSnap
                ? { ...synced.profile, coins: syncedSnap.balance, shards: syncedSnap.shards }
                : synced.profile
            );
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
            if (err instanceof api.AccountBannedError) {
              setBannedNotice(err.ban);
              setAuthRestoreError(null);
              return;
            }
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
      };

      rebindAuthSlotRef.current = attachActiveSlotListeners;
      attachActiveSlotListeners();

      // Re-verify ONLY the last selected active account slot when the app resumes from background
      const handleVisibilityResume = () => {
        if (document.visibilityState !== 'visible' || !mounted) return;
        const currentSlot = readActiveAccountAppName();
        if (activeAuthSlotRef.current !== currentSlot) {
          attachActiveSlotListeners();
          return;
        }
        const activeAuth = getActiveFirebaseAuth();
        const currentFbUser = activeAuth?.currentUser;
        if (currentFbUser) {
          void currentFbUser
            .getIdToken(false)
            .then((tok) => {
              if (
                mounted &&
                readActiveAccountAppName() === currentSlot &&
                isFirebaseIdTokenValid(tok, 5_000)
              ) {
                setSupabaseBridgeToken(tok);
              }
            })
            .catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', handleVisibilityResume);
      unsubscribeVisibility = () => {
        document.removeEventListener('visibilitychange', handleVisibilityResume);
      };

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
        const resumeActiveAuth = getActiveFirebaseAuth();
        if (resumeActiveAuth?.currentUser && !pendingAuthSuccessRef.current && isSupabaseConfigured) {
          try {
            const synced = await api.syncFirebaseSessionWithBackend(resumeActiveAuth.currentUser);
            if (!mounted) return;
            setBannedNotice(null);
            setProfile(synced.profile);
            setSessionUserId(synced.profile.id);
            setAuthRestoreError(null);
            setAuthStatus('AUTHENTICATED');
            await loadWorkspaceDataRef.current(synced.profile.id);
          } catch (err) {
            if (!mounted) return;
            if (err instanceof api.AccountBannedError) {
              setBannedNotice(err.ban);
              setAuthRestoreError(null);
              return;
            }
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
      rebindAuthSlotRef.current = null;
      unsubscribeAuth?.();
      unsubscribeIdToken?.();
      unsubscribeDeepLink?.();
      unsubscribeVisibility?.();
    };
  }, [isNativeGoogleBridgeRoute]);

  // Select Conversation & Load Paginated Messages (race-safe, parallel, non-blocking)
  const handleSelectConversation = useCallback(
    async (convId: string | null, opts?: { isGroup?: boolean }) => {
      const clickGen = ++selectConvGenRef.current;
      // Immediately update active server/conversation indicator so clicks always respond instantly
      setActiveConversationId(convId);
      const effectiveUid = sessionUserId ?? profileRef.current?.id ?? null;
      if (!convId || !effectiveUid) return;

      const channelId = resolveActiveChannelId(convId);
      if (channelId) {
        setActiveChannelByConv((prev) => ({ ...prev, [convId]: channelId }));
      }

      const existingMsgs = messagesByConvRef.current[convId];
      const cachedMsgs =
        existingMsgs && existingMsgs.length > 0
          ? existingMsgs
          : readCachedMessages(convId, channelId);
      if (cachedMsgs && cachedMsgs.length > 0) {
        if (!existingMsgs || existingMsgs.length === 0) {
          setMessagesByConv((prev) => ({ ...prev, [convId]: cachedMsgs }));
        }
        setLoadingMessages(false);
      } else {
        setLoadingMessages(true);
      }

      let targetConv = conversationsRef.current.find((c) => c.id === convId);
      const shouldLoadGroup = Boolean(opts?.isGroup || targetConv?.type === 'group');

      // Kick off group workspace fetch IN PARALLEL with messages fetch for faster server switching
      const groupWorkspacePromise = shouldLoadGroup
        ? api
            .fetchGroupWorkspace(convId, { lite: true })
            .then((ws) => {
              if (clickGen !== selectConvGenRef.current) return;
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
                            members: Array.isArray(ws.group?.members)
                              ? ws.group.members
                              : c.members,
                          }
                        : c
                    )
                  );
                  conversationsRef.current = updated;
                  return updated;
                });
                if (
                  !activeChannelByConvRef.current[convId] &&
                  Array.isArray(ws.channels) &&
                  ws.channels.length > 0
                ) {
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
            .catch((err) => {
              if (clickGen !== selectConvGenRef.current) return;
              setGlobalNotice(
                api.extractApiErrorMessage(err, 'Failed to load server details. Tap again to retry.')
              );
            })
        : Promise.resolve();

      try {
        const msgs = dedupeById(await api.fetchMessages(convId, 40, undefined, channelId));
        if (clickGen !== selectConvGenRef.current) return;
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
        setHasMoreByConv((prev) => ({ ...prev, [convId]: msgs.length === 40 }));
        writeCachedMessages(convId, msgs, channelId);
        if (channelId) {
          void api.markChannelRead(channelId, effectiveUid);
        }
        targetConv = conversationsRef.current.find((c) => c.id === convId);
        if (!targetConv) {
          await loadWorkspaceData(effectiveUid);
          if (clickGen !== selectConvGenRef.current) return;
          targetConv = conversationsRef.current.find((c) => c.id === convId);
        }
        const activeAuthUser = getActiveFirebaseAuth()?.currentUser ?? firebaseAuth?.currentUser;
        if (targetConv?.type === 'dm' && activeAuthUser) {
          void api
            .fetchChatStreak(convId)
            .then((streakState) => {
              if (clickGen === selectConvGenRef.current) {
                setStreaksByConv((prev) => ({ ...prev, [convId]: streakState }));
              }
            })
            .catch(() => {});
        }
        await groupWorkspacePromise;
      } catch (err) {
        if (clickGen !== selectConvGenRef.current) return;
        setGlobalNotice(api.extractApiErrorMessage(err, 'Failed to load messages.'));
      } finally {
        if (clickGen === selectConvGenRef.current) {
          setLoadingMessages(false);
        }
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
      const cached = readCachedMessages(convId, channelId);
      if (cached && cached.length > 0) {
        setMessagesByConv((prev) => ({ ...prev, [convId]: cached }));
        setLoadingMessages(false);
      } else {
        setLoadingMessages(true);
      }
      try {
        const msgs = dedupeById(await api.fetchMessages(convId, 40, undefined, channelId));
        setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
        setHasMoreByConv((prev) => ({ ...prev, [convId]: msgs.length === 40 }));
        writeCachedMessages(convId, msgs, channelId);
        void api.markChannelRead(channelId, sessionUserId);
      } catch (err) {
        if (!cached || cached.length === 0) {
          setGlobalNotice(api.extractApiErrorMessage(err, 'Failed to load channel messages.'));
        }
      } finally {
        setLoadingMessages(false);
      }
    },
    [sessionUserId]
  );

  useEffect(() => {
    const unreadGift = notifications.find(
      (n) => !n.is_read && n.metadata?.gift_kind === 'shards_plan_gifted'
    );
    if (!unreadGift || !sessionUserId) return;
    const md = (unreadGift.metadata ?? {}) as Record<string, any>;
    const giftKey = String(md.gift_id || unreadGift.entity_id || unreadGift.id);
    if (!giftKey || shownShardsGiftPopupIdsRef.current.has(giftKey)) return;
    shownShardsGiftPopupIdsRef.current.add(giftKey);
    void refreshShardsState();
    setShardsPlanGiftPopup({
      giftId: giftKey,
      planName: String(md.plan_name || 'Shards Plan'),
      shardsQuantity: Number(md.shards_quantity ?? 0),
      giftedBy: String(md.gifted_by || 'Owner'),
      durationDays: typeof md.duration_days === 'number' ? md.duration_days : null,
      expiresAt: typeof md.expires_at === 'string' ? md.expires_at : null,
      giftMessage: typeof md.gift_message === 'string' ? md.gift_message : '',
      benefits: Array.isArray(md.benefits) ? md.benefits : [],
    });
    void api.markNotificationRead(unreadGift.id).catch(() => null);
  }, [notifications, sessionUserId, refreshShardsState]);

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

    let globalNeedsResync = false;
    const globalChannel = supabase
      .channel(`flick-user:${sessionUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'friendships',
          filter: `requester_id=eq.${sessionUserId}`,
        },
        () => {
          api.invalidatePublicProfileCache();
          debouncedProfiles.schedule();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'friendships',
          filter: `addressee_id=eq.${sessionUserId}`,
        },
        () => {
          api.invalidatePublicProfileCache();
          debouncedProfiles.schedule();
        }
      )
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
          const row = payload.new as {
            id?: string;
            type?: string;
            title?: string;
            body?: string;
            metadata?: Record<string, any> | null;
          } | null;
          if (row?.metadata?.gift_kind === 'shards_plan_gifted') {
            void refreshShardsState();
            void loadWorkspaceData(sessionUserId);
            const giftKey = String(row.metadata.gift_id || row.id || '');
            if (payload.eventType === 'INSERT' && giftKey && !shownShardsGiftPopupIdsRef.current.has(giftKey)) {
              shownShardsGiftPopupIdsRef.current.add(giftKey);
              setShardsPlanGiftPopup({
                giftId: giftKey,
                planName: String(row.metadata.plan_name || 'Shards Plan'),
                shardsQuantity: Number(row.metadata.shards_quantity ?? 0),
                giftedBy: String(row.metadata.gifted_by || 'Owner'),
                durationDays:
                  typeof row.metadata.duration_days === 'number'
                    ? row.metadata.duration_days
                    : null,
                expiresAt:
                  typeof row.metadata.expires_at === 'string' ? row.metadata.expires_at : null,
                giftMessage:
                  typeof row.metadata.gift_message === 'string' ? row.metadata.gift_message : '',
                benefits: Array.isArray(row.metadata.benefits) ? row.metadata.benefits : [],
              });
            }
            return;
          }
          const notifCurrency =
            row?.metadata && typeof row.metadata.currency === 'string'
              ? row.metadata.currency
              : null;
          const balanceAfter =
            row?.metadata && typeof row.metadata.balance_after === 'number'
              ? row.metadata.balance_after
              : null;
          if (notifCurrency === 'coins') {
            if (balanceAfter !== null && Number.isFinite(balanceAfter)) {
              recordConfirmedCoinBalance(sessionUserId, balanceAfter, { source: 'realtime' });
            } else {
              void loadWorkspaceData(sessionUserId);
            }
          } else if (notifCurrency === 'shards') {
            if (balanceAfter !== null && Number.isFinite(balanceAfter)) {
              recordConfirmedShardBalance(sessionUserId, balanceAfter, { source: 'realtime' });
            }
            void refreshShardsState();
          }
          if (
            payload.eventType === 'INSERT' &&
            row?.id &&
            !seenEconomyNotifIdsRef.current.has(row.id) &&
            (notifCurrency === 'coins' ||
              notifCurrency === 'shards' ||
              row.type === 'gift_received' ||
              (typeof row.title === 'string' &&
                /coin|shard|gift|reward/i.test(row.title)))
          ) {
            seenEconomyNotifIdsRef.current.add(row.id);
            if (seenEconomyNotifIdsRef.current.size > 120) {
              const first = seenEconomyNotifIdsRef.current.values().next().value;
              if (first) seenEconomyNotifIdsRef.current.delete(first);
            }
            setForegroundToast({
              id: row.id,
              title: String(row.title || 'Balance Updated'),
              body: String(row.body || 'Your account balance or gifts have been updated.'),
              payload: null,
            });
            if (fgToastTimerRef.current !== null) {
              window.clearTimeout(fgToastTimerRef.current);
            }
            fgToastTimerRef.current = window.setTimeout(() => {
              setForegroundToast((cur) => (cur?.id === row.id ? null : cur));
              fgToastTimerRef.current = null;
            }, 5200);
          }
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
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_members',
          filter: `user_id=eq.${sessionUserId}`,
        },
        () => {
          debouncedConvs.schedule();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${sessionUserId}`,
        },
        (payload) => {
          api.invalidatePublicProfileCache(sessionUserId);
          const nextRow = payload.new as Partial<Profile> | null;
          if (nextRow && nextRow.id === sessionUserId) {
            const hasCoins = typeof nextRow.coins === 'number';
            const hasShards = typeof nextRow.shards === 'number';
            if (hasCoins) {
              recordConfirmedCoinBalance(sessionUserId, nextRow.coins as number, {
                shards: hasShards ? (nextRow.shards as number) : undefined,
                source: 'realtime',
              });
            } else if (hasShards) {
              recordConfirmedShardBalance(sessionUserId, nextRow.shards as number, {
                source: 'realtime',
              });
            }
            setProfile((prev) => (prev ? { ...prev, ...nextRow } : prev));
          }
        }
      )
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
            recordConfirmedCoinBalance(sessionUserId, nextRow.balance, { source: 'realtime' });
            setProfile((prev) => (prev ? { ...prev, coins: nextRow.balance } : prev));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_streaks' },
        (payload) => {
          const streakConvId =
            (payload.new as { conversation_id?: string } | null)?.conversation_id ||
            (payload.old as { conversation_id?: string } | null)?.conversation_id ||
            '';
          const isMyDm =
            streakConvId &&
            conversationsRef.current.some(
              (c) => c.id === streakConvId && c.type === 'dm'
            );
          if (!isMyDm) return;
          if (!perfDiagnostics.recordRealtimeEvent('chat_streaks', streakConvId)) {
            return;
          }
          debouncedStreaks.schedule();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_config',
          filter: 'id=eq.global',
        },
        (payload) => {
          const row = payload.new as { feature_flags?: Record<string, unknown> } | null;
          const rawBoard = row?.feature_flags?.officialBoard as
            | { config?: unknown }
            | Record<string, unknown>
            | undefined;
          if (rawBoard && typeof rawBoard === 'object') {
            const candidate = 'config' in rawBoard && rawBoard.config ? rawBoard.config : rawBoard;
            const normalized = normalizeOfficialBoardConfig(candidate);
            if (normalized.status === 'published' && normalized.visibility !== 'hidden') {
              setOfficialBoardConfig(normalized);
            } else {
              setOfficialBoardConfig(null);
            }
          } else {
            void fetchPublicOfficialBoard()
              .then((res) => setOfficialBoardConfig(res.config ?? null))
              .catch(() => {});
          }
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          globalNeedsResync = true;
          return;
        }
        if (status === 'SUBSCRIBED' && globalNeedsResync) {
          globalNeedsResync = false;
          debouncedNotifs.schedule();
          debouncedConvs.schedule();
          void refreshShopGifts();
          void refreshShardsState();
          void fetchPublicOfficialBoard()
            .then((res) => setOfficialBoardConfig(res.config ?? null))
            .catch(() => {});
          void loadWorkspaceData(sessionUserId);
        }
      });

    const unsubCoinSnap = subscribeCoinSnapshot(sessionUserId, (snap) => {
      setCoinBalanceConfirmed(snap.confirmed);
      setCoinBalanceSyncing(snap.syncing);
      setProfile((prev) =>
        prev && prev.id === snap.userId
          ? { ...prev, coins: snap.balance, shards: snap.shards ?? prev.shards }
          : prev
      );
    });

    return () => {
      debouncedNotifs.cancel();
      debouncedConvs.cancel();
      debouncedProfiles.cancel();
      debouncedStreaks.cancel();
      for (const timerId of Object.values(typingTimeoutsRef.current)) {
        window.clearTimeout(timerId);
      }
      typingTimeoutsRef.current = {};
      unsubCoinSnap();
      void globalChannel.unsubscribe();
    };
  }, [sessionUserId, refreshShopGifts, refreshShardsState]);

  useEffect(() => {
    let active = true;
    void fetchPublicOfficialBoard()
      .then((res) => {
        if (active) setOfficialBoardConfig(res.config ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sessionUserId]);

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

  const showForegroundNotificationToast = useCallback(
    (raw: Record<string, unknown>, title?: string, body?: string) => {
      const normalized = capturePendingNotification(raw);
      // Clear from pending queue since user hasn't tapped yet — toast holds payload locally
      if (normalized) {
        consumePendingNotification();
      }
      const nextTitle = title || (typeof raw.senderName === 'string' ? raw.senderName : 'FLICK CHAT');
      const nextBody =
        body ||
        (raw.type === 'incoming_call'
          ? 'Incoming call'
          : raw.type === 'announcement'
          ? 'New update available'
          : 'New notification');
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setForegroundToast({ id, title: nextTitle, body: nextBody, payload: normalized });
      if (fgToastTimerRef.current) window.clearTimeout(fgToastTimerRef.current);
      fgToastTimerRef.current = window.setTimeout(() => {
        setForegroundToast((prev) => (prev?.id === id ? null : prev));
      }, 2200);
    },
    []
  );

  const executeNotificationTarget = useCallback(
    (payload: PendingNotificationPayload | null, currentProfile: Profile) => {
      if (!payload) return;
      const target = resolveNotificationTarget(payload);
      if (target.kind === 'incoming_call') {
        void callManager.recoverPendingCalls(currentProfile);
        return;
      }
      if (target.kind === 'conversation') {
        setActiveTab('home');
        void handleSelectConversation(target.conversationId).catch(() => {
          setActiveTab('home');
        });
        return;
      }
      if (target.kind === 'friend_requests') {
        setActiveTab('notification');
        return;
      }
      if (target.kind === 'invite') {
        savePendingInviteToken(target.inviteToken);
        setInviteRouteToken(target.inviteToken);
        return;
      }
      if (target.kind === 'poll') {
        setActivePollId(target.pollId);
        return;
      }
      if (target.kind === 'announcement') {
        const loader = target.announcementId
          ? api.fetchPublishedAnnouncementById(target.announcementId)
          : api.fetchActiveAnnouncements().then((list) => list[0] ?? null);
        void loader
          .then((ann) => {
            if (ann) setActiveAnnouncementModal(ann);
          })
          .catch(() => undefined);
        return;
      }
      if (target.kind === 'tag_assigned') {
        void authApiFetch('/api/me/pending-tag-celebration')
          .then((res) => (res.ok ? res.json() : null))
          .then((json: { event?: TagAssignmentEvent | null } | null) => {
            if (json?.event) setPendingTagEvent(json.event);
          })
          .catch(() => undefined);
        setActiveTab('profile');
        return;
      }
      setActiveTab('home');
    },
    [handleSelectConversation]
  );

  // Fetch one-time tag congratulations popup ONLY after verified auth & profile load
  useEffect(() => {
    if (authStatus !== 'AUTHENTICATED' || !profile?.id) return;
    let active = true;
    void authApiFetch('/api/me/pending-tag-celebration')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { event?: TagAssignmentEvent | null } | null) => {
        if (active && json?.event) {
          setPendingTagEvent(json.event);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authStatus, profile?.id]);

  // Capture notification taps unconditionally on mount (survives cold start & auth race)
  useEffect(() => {
    let stopPushEarly = () => {};
    void subscribePushNotificationActions({
      onForegroundReceived: (data) => {
        const activeProfile = profileRef.current;
        if (data.type === 'incoming_call' && activeProfile) {
          void callManager.recoverPendingCalls(activeProfile);
        }
        showForegroundNotificationToast(
          data as unknown as Record<string, unknown>,
          data.title,
          data.body
        );
        if (activeProfile) {
          void api
            .fetchNotifications(activeProfile.id)
            .then((list) => setNotifications(dedupeById(list)))
            .catch(() => {});
        }
      },
      onActionPerformed: (data) => {
        const captured = capturePendingNotification(data as unknown as Record<string, unknown>);
        const activeProfile = profileRef.current;
        if (activeProfile && captured) {
          const consumed = consumePendingNotification();
          executeNotificationTarget(consumed, activeProfile);
        }
      },
    }).then((fn) => {
      stopPushEarly = fn;
    });
    return () => {
      stopPushEarly();
    };
  }, [executeNotificationTarget, showForegroundNotificationToast]);

  // Safely consume any buffered cold-start notification payload once auth & profile are ready
  useEffect(() => {
    if (authStatus !== 'AUTHENTICATED' || !profile) return;
    const pending = consumePendingNotification();
    if (pending) {
      executeNotificationTarget(pending, profile);
    }
  }, [authStatus, profile, executeNotificationTarget]);

  // Global 1:1 Voice & Video Call session + incoming call inbox + pending call recovery + app resume sync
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
    void subscribeAppResume(() => {
      void callManager.recoverPendingCalls(profile);
      void dedupeCoinBalanceRefresh(profile.id, () => api.fetchFastCoinBalance()).catch(() => null);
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

    return () => {
      unsubSession();
      stopInbox();
      stopResume();
    };
  }, [profile]);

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
        setMessagesByConv((prev) => ({
          ...prev,
          [convId]: mergeMessagesGapRecovery(
            (prev[convId] ?? []).filter((m) => m.id.startsWith('optimistic:')),
            dedupeById(msgs),
            sessionUserId
          ),
        }));
      });
    };

    const recoverGapAndFlushQueue = () => {
      const channelId = resolveActiveChannelId(convId);
      const current = messagesByConvRef.current[convId] ?? [];
      const confirmed = current.filter((m) => !m.id.startsWith('optimistic:'));
      const lastConfirmed = confirmed[confirmed.length - 1];
      if (lastConfirmed?.created_at) {
        void api
          .fetchMessagesSince(convId, lastConfirmed.created_at, channelId)
          .then((missed) => {
            if (missed.length === 0) return;
            setMessagesByConv((prev) => ({
              ...prev,
              [convId]: mergeMessagesGapRecovery(prev[convId] ?? [], missed, sessionUserId),
            }));
          })
          .catch(() => {
            refetchCurrentChannelMessages();
          });
      } else {
        refetchCurrentChannelMessages();
      }

      if (offlineSendQueueRef.current && offlineSendQueueRef.current.size > 0) {
        void offlineSendQueueRef.current.flush(async (task) => {
          try {
            const created = await api.sendMessage({
              conversationId: task.conversationId,
              senderId: sessionUserId,
              content: task.content,
              messageType:
                task.messageType === 'announcement' ||
                task.messageType === 'gif' ||
                task.messageType === 'sticker'
                  ? task.messageType
                  : 'text',
              replyToId: task.replyToId ?? null,
              channelId: task.channelId ?? null,
              clientNonce: task.nonce,
            });
            setMessagesByConv((prev) => ({
              ...prev,
              [task.conversationId]: mergeMessageRealtime(
                prev[task.conversationId] ?? [],
                {
                  ...created,
                  clientNonce: task.nonce,
                  deliveryStatus: 'sent',
                  sender: profileRef.current ?? undefined,
                  reactions: [],
                  reads: [],
                },
                sessionUserId
              ),
            }));
            return true;
          } catch {
            return false;
          }
        });
      }
    };

    const debouncedChannelRefetch = createDebouncedTask(() => {
      refetchCurrentChannelMessages();
    }, 200);
    const debouncedConvRefresh = createDebouncedTask(() => {
      api.invalidateConversationsCache(sessionUserId);
      void api.fetchConversations(sessionUserId, { force: true }).then((res) => {
        const unique = dedupeById(res.memberConversations);
        conversationsRef.current = unique;
        setConversations(unique);
      });
    }, 250);
    const debouncedWorkspaceLiteRefresh = createDebouncedTask(() => {
      api.invalidateGroupWorkspaceCache(convId);
      void api
        .fetchGroupWorkspace(convId, { lite: true, force: true })
        .then((ws) => {
          if (Array.isArray(ws.categories)) {
            setGroupCategoriesByConv((prev) => ({
              ...prev,
              [convId]: dedupeById(ws.categories ?? []),
            }));
          }
          if (Array.isArray(ws.roles)) {
            setGroupRolesByConv((prev) => ({
              ...prev,
              [convId]: dedupeById(ws.roles ?? []),
            }));
          }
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
            const uniqueChannels = dedupeById(ws.channels);
            setConversations((prev) => {
              const updated = prev.map((c) =>
                c.id === convId ? { ...c, channels: uniqueChannels } : c
              );
              conversationsRef.current = updated;
              return updated;
            });
          }
        })
        .catch(() => {});
    }, 250);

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
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as { id?: string } | null)?.id;
            if (deletedId) {
              setMessagesByConv((prev) => {
                const current = prev[convId];
                if (!current) return prev;
                return { ...prev, [convId]: current.filter((m) => m.id !== deletedId) };
              });
            }
            return;
          }

          const rawRow = payload.new as Record<string, any> | null;
          if (!rawRow?.id) {
            debouncedChannelRefetch.schedule();
            return;
          }

          const activeChId = resolveActiveChannelId(convId);
          if (activeChId && rawRow.channel_id && rawRow.channel_id !== activeChId) {
            return;
          }

          if (!perfDiagnostics.recordRealtimeEvent('messages', `${payload.eventType}:${rawRow.id}`)) {
            return;
          }

          void api
            .hydrateRealtimeMessage(rawRow)
            .then((hydrated) => {
              setMessagesByConv((prev) => ({
                ...prev,
                [convId]: mergeMessageRealtime(prev[convId] ?? [], hydrated, sessionUserId),
              }));
            })
            .catch(() => {
              debouncedChannelRefetch.schedule();
            });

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
          if (!perfDiagnostics.recordRealtimeEvent('chat_streaks', convId)) return;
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
          if (!perfDiagnostics.recordRealtimeEvent('chat_streak_daily_activity', convId)) return;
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (payload) => {
        const msgId =
          (payload.new as { message_id?: string } | null)?.message_id ||
          (payload.old as { message_id?: string } | null)?.message_id;
        const current = messagesByConvRef.current[convId] ?? [];
        if (msgId && !current.some((m) => m.id === msgId)) return;
        if (!perfDiagnostics.recordRealtimeEvent('message_reactions', `${convId}:${msgId ?? 'any'}`)) {
          return;
        }
        debouncedChannelRefetch.schedule();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reads' }, (payload) => {
        const msgId =
          (payload.new as { message_id?: string } | null)?.message_id ||
          (payload.old as { message_id?: string } | null)?.message_id;
        const currentMsgs = messagesByConvRef.current[convId] ?? [];
        if (msgId && !currentMsgs.some((m) => m.id === msgId)) return;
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
        if (!perfDiagnostics.recordRealtimeEvent('message_reads', `${convId}:${msgId ?? 'any'}`)) {
          return;
        }
        debouncedChannelRefetch.schedule();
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
          if (!perfDiagnostics.recordRealtimeEvent('conversation_members', convId)) return;
          debouncedConvRefresh.schedule();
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
          if (!perfDiagnostics.recordRealtimeEvent('group_channels', convId)) return;
          debouncedWorkspaceLiteRefresh.schedule();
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
          if (!perfDiagnostics.recordRealtimeEvent('group_categories', convId)) return;
          debouncedWorkspaceLiteRefresh.schedule();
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
          if (!perfDiagnostics.recordRealtimeEvent('channel_permission_overrides', convId)) return;
          debouncedWorkspaceLiteRefresh.schedule();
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
          if (!perfDiagnostics.recordRealtimeEvent('group_roles', convId)) return;
          debouncedWorkspaceLiteRefresh.schedule();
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
          if (!perfDiagnostics.recordRealtimeEvent('community_boosts', convId)) return;
          api.invalidateServerBoostCache(convId);
          debouncedConvRefresh.schedule();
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
          debouncedChannelRefetch.schedule();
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
          recoverGapAndFlushQueue();
        }
      });

    activeChannelRef.current = channel;
    void api.fetchVoiceParticipants(convId).then((list) => {
      setVoiceByConv((prev) => ({
        ...prev,
        [convId]: dedupeByKey(list, (vp) => vp.user_id),
      }));
    });

    let lastResumeSyncAt = 0;
    const handleResumeSync = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastResumeSyncAt < 2500) return;
      lastResumeSyncAt = now;
      recoverGapAndFlushQueue();
      void api.fetchConversations(sessionUserId).then((res) => {
        const unique = dedupeById(res.memberConversations);
        conversationsRef.current = unique;
        setConversations(unique);
      });
    };
    const handleOnlineReconnect = () => {
      recoverGapAndFlushQueue();
    };
    document.addEventListener('visibilitychange', handleResumeSync);
    window.addEventListener('focus', handleResumeSync);
    window.addEventListener('online', handleOnlineReconnect);

    return () => {
      debouncedChannelRefetch.cancel();
      debouncedConvRefresh.cancel();
      debouncedWorkspaceLiteRefresh.cancel();
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.removeEventListener('focus', handleResumeSync);
      window.removeEventListener('online', handleOnlineReconnect);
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
    const clientNonce = generateClientNonce();
    const existingList = messagesByConvRef.current[convId] ?? [];
    const replyTarget = params.replyToId
      ? existingList.find((m) => m.id === params.replyToId) ?? null
      : null;

    const optimisticMsg = buildOptimisticMessage({
      conversationId: convId,
      channelId: targetChannelId,
      senderId: profile.id,
      senderProfile: profile,
      content: params.content,
      messageType: params.voiceBlob
        ? 'voice'
        : params.attachmentFile
        ? params.attachmentFile.type.startsWith('image/')
          ? 'image'
          : params.attachmentFile.type.startsWith('video/')
          ? 'video'
          : 'file'
        : params.messageType ?? 'text',
      replyTo: replyTarget,
      attachmentName: params.attachmentFile?.name ?? params.mediaTitle ?? null,
      attachmentMime: params.attachmentFile?.type ?? null,
      attachmentSize: params.attachmentFile?.size ?? null,
      attachmentPreviewUrl: params.mediaUrl ?? null,
      clientNonce,
    });

    setMessagesByConv((prev) => ({
      ...prev,
      [convId]: mergeMessageRealtime(prev[convId] ?? [], optimisticMsg, profile.id),
    }));

    try {
      const targetGroupConv = conversationsRef.current.find((c) => c.id === convId);
      const effectiveMaxUploadBytes =
        targetGroupConv?.type === 'group'
          ? getEffectiveServerUploadLimitBytes(
              targetGroupConv.activated_boost_level,
              shardsState?.effectiveTier ?? 'free'
            )
          : shardsState?.uploadLimitBytes;

      const created = await api.sendMessage({
        conversationId: convId,
        senderId: profile.id,
        content: params.content,
        messageType: params.messageType,
        mediaUrl: params.mediaUrl,
        mediaTitle: params.mediaTitle,
        replyToId: params.replyToId,
        attachmentFile: params.attachmentFile,
        maxUploadBytes: effectiveMaxUploadBytes,
        uploadTierLabel:
          shardsState?.effectiveTier === 'shards'
            ? 'Shards'
            : shardsState?.effectiveTier === 'basic'
            ? 'Shards Basic'
            : targetGroupConv?.type === 'group' && (targetGroupConv.activated_boost_level ?? 0) >= 2
            ? `Boost Lv.${targetGroupConv.activated_boost_level}`
            : 'Free',
        onUploadProgress: params.onUploadProgress,
        voiceBlob: params.voiceBlob,
        channelId: targetChannelId,
        clientNonce,
      });
      setMessagesByConv((prev) => ({
        ...prev,
        [convId]: mergeMessageRealtime(
          prev[convId] ?? [],
          {
            ...created,
            clientNonce,
            deliveryStatus: 'sent',
            sender: profile,
            reactions: [],
            reads: [],
          },
          profile.id
        ),
      }));

      // Refresh DM streak asynchronously without blocking message confirmation
      const sentConv = conversationsRef.current.find((c) => c.id === convId);
      if (sentConv?.type === 'dm' && firebaseAuth?.currentUser) {
        void api
          .fetchChatStreak(convId)
          .then((streakState) => {
            setStreaksByConv((prev) => ({ ...prev, [convId]: streakState }));
          })
          .catch(() => {});
      }

      const unreadIncomingIds = (messagesByConvRef.current[convId] ?? [])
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
    } catch (err) {
      const errorText = api.extractApiErrorMessage(err, 'Failed to send message.');
      setMessagesByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] ?? []).map((m) =>
          m.id === optimisticMsg.id || m.clientNonce === clientNonce
            ? { ...m, deliveryStatus: 'failed', errorMessage: errorText }
            : m
        ),
      }));

      if (
        !params.attachmentFile &&
        !params.voiceBlob &&
        typeof navigator !== 'undefined' &&
        !navigator.onLine &&
        offlineSendQueueRef.current
      ) {
        offlineSendQueueRef.current.enqueue({
          nonce: clientNonce,
          conversationId: convId,
          channelId: targetChannelId,
          content: params.content,
          messageType: params.messageType ?? 'text',
          replyToId: params.replyToId ?? null,
          createdAt: Date.now(),
        });
      }
      throw err;
    }
  };

  const handleRetryMessage = useCallback(
    async (convId: string, failedMsg: Message) => {
      if (!profile) return;
      const clientNonce = failedMsg.clientNonce || failedMsg.client_nonce || generateClientNonce();
      setMessagesByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] ?? []).map((m) =>
          m.id === failedMsg.id
            ? { ...m, deliveryStatus: 'sending', errorMessage: null, clientNonce }
            : m
        ),
      }));

      try {
        const created = await api.sendMessage({
          conversationId: convId,
          senderId: profile.id,
          content: failedMsg.content,
          messageType:
            failedMsg.message_type === 'announcement' ||
            failedMsg.message_type === 'gif' ||
            failedMsg.message_type === 'sticker'
              ? failedMsg.message_type
              : 'text',
          mediaUrl: failedMsg.attachment_url,
          mediaTitle: failedMsg.attachment_name,
          replyToId: failedMsg.reply_to_id,
          channelId: failedMsg.channel_id ?? resolveActiveChannelId(convId),
          clientNonce,
        });
        offlineSendQueueRef.current?.remove(clientNonce);
        setMessagesByConv((prev) => ({
          ...prev,
          [convId]: mergeMessageRealtime(
            prev[convId] ?? [],
            {
              ...created,
              clientNonce,
              deliveryStatus: 'sent',
              sender: profile,
              reactions: [],
              reads: [],
            },
            profile.id
          ),
        }));
      } catch (err) {
        const errorText = api.extractApiErrorMessage(err, 'Retry failed.');
        setMessagesByConv((prev) => ({
          ...prev,
          [convId]: (prev[convId] ?? []).map((m) =>
            m.id === failedMsg.id || m.clientNonce === clientNonce
              ? { ...m, deliveryStatus: 'failed', errorMessage: errorText }
              : m
          ),
        }));
      }
    },
    [profile, resolveActiveChannelId]
  );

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
      const boostCaps = getServerBoostEntitlements(targetConv?.activated_boost_level);
      const session = await joinGroupVoiceRoom({
        conversationId: convId,
        channelId: voiceCh?.id ?? channelId ?? null,
        userId: profile.id,
        audioBitrateKbps: Math.min(
          boostCaps.voiceAudioBitrateKbps,
          targetConv?.voice_bitrate_kbps ?? boostCaps.voiceAudioBitrateKbps
        ),
        hdScreenShare: boostCaps.hdStreaming || Boolean(targetConv?.hd_streaming_enabled),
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

  const boostScreenGroup = useMemo(
    () => conversations.find((c) => c.id === boostScreenGroupId) ?? null,
    [conversations, boostScreenGroupId]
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

  const refreshGroupWorkspaceLocal = useCallback(
    async (convId: string, opts?: { force?: boolean; lite?: boolean }) => {
      if (!convId) return;
      if (opts?.force) {
        api.invalidateGroupWorkspaceCache(convId);
      }
      const ws = await api.fetchGroupWorkspace(convId, {
        lite: opts?.lite ?? true,
        force: opts?.force,
      });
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
                    channels: Array.isArray(ws.channels) ? dedupeById(ws.channels) : c.channels,
                    members: Array.isArray(ws.group?.members) ? ws.group.members : c.members,
                  }
                : c
            )
          );
          conversationsRef.current = updated;
          return updated;
        });
      }
    },
    []
  );

  const handleOpenServerBoosts = useCallback((grp: Conversation) => {
    if (!grp?.id) {
      perfDiagnostics.recordNavigationFailure('openServerBoosts', 'Missing target server ID');
      return;
    }
    const now = Date.now();
    if (now - lastBoostNavAtRef.current < 220) {
      return;
    }
    lastBoostNavAtRef.current = now;
    void loadServerBoostsScreen();
    setCommunityOverviewGroupId(null);
    setSettingsGroupId(null);
    setInviteGroupId(null);
    setCommunityEventsGroupId(null);
    setInspectedProfile(null);
    setShopOpen(false);
    setCoinCenterOpen(false);
    setShardsOpen(false);
    setActiveTab('home');
    setActiveConversationId(grp.id);
    setBoostScreenGroupId(grp.id);
    if (typeof window !== 'undefined' && window.history?.pushState) {
      try {
        window.history.pushState(
          { tab: 'home', serverBoostsGroupId: grp.id },
          '',
          window.location.pathname
        );
      } catch {
        // Ignore history restrictions in constrained WebViews
      }
    }
  }, []);

  const handleBoostOverviewUpdated = useCallback(
    (ov: import('./types/flick').ServerBoostOverviewPayload) => {
      setConversations((prev) => {
        const updated = prev.map((c) =>
          c.id === ov.groupId
            ? {
                ...c,
                boost_count: ov.boostCount,
                boost_level: ov.eligibleLevel,
                activated_boost_level: ov.activatedLevel,
              }
            : c
        );
        conversationsRef.current = updated;
        return updated;
      });
    },
    []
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

  // Always hide native splash cleanly when auth resolves OR after a hard 6s cold-start failsafe
  useEffect(() => {
    if (canHideNativeSplash(authStatus, isNativeGoogleBridgeRoute)) {
      void hideNativeSplashScreen();
      return;
    }
    const splashFailsafe = window.setTimeout(() => {
      void hideNativeSplashScreen();
      setAuthStatus((prev) => {
        if (prev !== 'INITIALIZING' && prev !== 'RESTORING_SESSION') return prev;
        if (profileRef.current) return 'AUTHENTICATED';
        if (firebaseAuth?.currentUser) return 'ERROR';
        return 'UNAUTHENTICATED';
      });
    }, 6_000);
    return () => window.clearTimeout(splashFailsafe);
  }, [authStatus, isNativeGoogleBridgeRoute]);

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

  if (isNativeGoogleBridgeRoute) {
    return <NativeGoogleLoginBridge />;
  }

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

  if (bannedNotice) {
    return (
      <BanLockOverlay
        ban={bannedNotice}
        onSignOut={async () => {
          callManager.cleanup();
          callManager.stopListeningForIncomingCalls();
          await api.signOutAccount().catch(() => {});
          setBannedNotice(null);
          setProfile(null);
          setSessionUserId(null);
          setAuthRestoreError(null);
          setAuthStatus('UNAUTHENTICATED');
        }}
      />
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

  if (authScreenView === 'auth' || !profile || pendingAuthSuccess || addAccountMode) {
    return (
      <AuthGate
        reducedMotion={motionPrefs.reducedMotion}
        initialSuccessKind={redirectSuccessKind}
        initialAuthError={redirectAuthError}
        initialPendingLink={redirectPendingLink}
        addAccountMode={addAccountMode && Boolean(profile)}
        onCancelAddAccount={() => {
          if (previousAccountSlotRef.current) {
            setActiveAccountAppName(previousAccountSlotRef.current);
            previousAccountSlotRef.current = null;
          }
          setActiveAccountUid(getActiveFirebaseAuth()?.currentUser?.uid ?? null);
          rebindAuthSlotRef.current?.();
          setAddAccountMode(false);
          setRedirectAuthError(null);
          setPendingAuthSuccess(false);
        }}
        onPendingAuthSuccess={(pending) => {
          pendingAuthSuccessRef.current = pending;
          setPendingAuthSuccess(pending);
        }}
        onAuthConfirmed={async (confirmedProfile) => {
          previousAccountSlotRef.current = null;
          pendingAuthSuccessRef.current = false;
          setPendingAuthSuccess(false);
          setAddAccountMode(false);
          setRedirectSuccessKind(null);
          setRedirectAuthError(null);
          setRedirectPendingLink(null);
          setAuthRestoreError(null);
          setInviteAuthPrompt(false);

          const activeAuth = getActiveFirebaseAuth() ?? firebaseAuth;
          const activeSlot = readActiveAccountAppName();
          setActiveAccountUid(activeAuth?.currentUser?.uid ?? null);
          rebindAuthSlotRef.current?.();

          if (confirmedProfile) {
            if (activeAuth?.currentUser) {
              api.saveCachedProfile(activeAuth.currentUser.uid, confirmedProfile);
            }
            saveAccountToStorage({
              id: confirmedProfile.id,
              email: confirmedProfile.email || activeAuth?.currentUser?.email || '',
              displayName: confirmedProfile.display_name,
              username: confirmedProfile.username || '',
              avatarUrl: confirmedProfile.avatar_url,
              firebaseUid: activeAuth?.currentUser?.uid ?? null,
              appName: activeSlot,
            });
            setBannedNotice(null);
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

          if (activeAuth?.currentUser) {
            const supaOk = isSupabaseConfigured || (await initializeSupabaseFromRuntime());
            if (supaOk) {
              let claimErrorNotice: string | null = null;
              try {
                const synced = await api.syncFirebaseSessionWithBackend(activeAuth.currentUser);
                setBannedNotice(null);
                saveAccountToStorage({
                  id: synced.profile.id,
                  email: synced.profile.email || activeAuth.currentUser.email || '',
                  displayName: synced.profile.display_name,
                  username: synced.profile.username || '',
                  avatarUrl: synced.profile.avatar_url,
                  firebaseUid: activeAuth.currentUser.uid,
                  appName: activeSlot,
                });
                setProfile(synced.profile);
                setSessionUserId(synced.profile.id);
                setAuthStatus('AUTHENTICATED');
                if (!synced.hasAuthenticatedRoleClaim && synced.claimError) {
                  claimErrorNotice = synced.claimError;
                  setGlobalNotice(synced.claimError);
                }
                await loadWorkspaceData(synced.profile.id);
              } catch (err) {
                if (err instanceof api.AccountBannedError) {
                  setBannedNotice(err.ban);
                  setAuthRestoreError(null);
                  return;
                }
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
          await loadWorkspaceData(profile.id);
          setActiveTab('home');
          await handleSelectConversation(conversationId, { isGroup: true });
          closeInviteLanding();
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
                <ErrorBoundary label="Workspace">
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
                  coinSyncing={coinBalanceSyncing}
                  coinConfirmed={coinBalanceConfirmed}
                  profileOpeningFireworksEnabled={
                    festivalState?.config?.profileOpeningFireworksEnabled ?? true
                  }
                  officialBoardConfig={officialBoardConfig}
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
                  onRetryMessage={handleRetryMessage}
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
                      await refreshGroupWorkspaceLocal(convId, { force: true, lite: true });
                      setGlobalNotice(`Duplicated as #${copy.name}.`);
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onDeleteChannel={async (convId, channel) => {
                    try {
                      await api.deleteGroupChannel(convId, channel.id);
                      await refreshGroupWorkspaceLocal(convId, { force: true, lite: true });
                      setGlobalNotice(`Deleted #${channel.name}.`);
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onSyncCategoryPermissions={async (convId, category) => {
                    try {
                      const res = await api.syncCategoryPermissions(convId, category.id);
                      await refreshGroupWorkspaceLocal(convId, { force: true, lite: true });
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
                      await refreshGroupWorkspaceLocal(convId, { force: true, lite: true });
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
                      await refreshGroupWorkspaceLocal(convId, { force: true, lite: true });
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
                      await refreshGroupWorkspaceLocal(convId, { force: true, lite: true });
                    } catch (err) {
                      setGlobalNotice(api.extractApiErrorMessage(err));
                    }
                  }}
                  onOpenCommunityOverview={(grp) => setCommunityOverviewGroupId(grp.id)}
                  onOpenCommunityEvents={(grp) => {
                    setCommunityEventsInitialCreate(false);
                    setCommunityEventsGroupId(grp.id);
                  }}
                  onBoostCommunity={handleOpenServerBoosts}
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
                      await refreshGroupWorkspaceLocal(convId, { lite: true });
                      const updated = conversationsRef.current.find((c) => c.id === convId);
                      const chs = updated?.channels ?? [];
                      if (!activeChannelByConvRef.current[convId] && chs.length > 0) {
                        const firstText =
                          chs.find((ch) => ch.channel_type !== 'voice')?.id ?? chs[0].id;
                        if (firstText) {
                          setActiveChannelByConv((prev) => ({ ...prev, [convId]: firstText }));
                          activeChannelByConvRef.current = {
                            ...activeChannelByConvRef.current,
                            [convId]: firstText,
                          };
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
                </ErrorBoundary>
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
                    if (notif.type === 'poll' || notif.type === 'poll_announcement') {
                      const pid = String(notif.metadata?.poll_id || notif.entity_id || '').trim();
                      if (pid) {
                        setActivePollId(pid);
                        return;
                      }
                    }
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
                    if (notif.metadata?.gift_kind === 'shards_plan_gifted') {
                      const md = notif.metadata as Record<string, any>;
                      void refreshShardsState();
                      setShardsPlanGiftPopup({
                        giftId: String(md.gift_id || notif.entity_id || notif.id),
                        planName: String(md.plan_name || 'Shards Plan'),
                        shardsQuantity: Number(md.shards_quantity ?? 0),
                        giftedBy: String(md.gifted_by || 'Owner'),
                        durationDays:
                          typeof md.duration_days === 'number' ? md.duration_days : null,
                        expiresAt: typeof md.expires_at === 'string' ? md.expires_at : null,
                        giftMessage: typeof md.gift_message === 'string' ? md.gift_message : '',
                        benefits: Array.isArray(md.benefits) ? md.benefits : [],
                      });
                      return;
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
                  <AppErrorBoundary
                    fallbackTitle="Unable to open Shop"
                    onReset={() => setShopOpen(false)}
                  >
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
                    coinSyncing={coinBalanceSyncing}
                    coinConfirmed={coinBalanceConfirmed}
                    reducedMotion={motionPrefs.reducedMotion}
                    initialView={shopInitialView}
                    initialDecorationId={shopInitialDecorationId}
                    festivalConfig={festivalState?.config ?? null}
                    onOpenFestival={() => {
                      setShopOpen(false);
                      setCoinCenterOpen(true);
                    }}
                    onClose={() => setShopOpen(false)}
                    onOpenCoinCenter={() => {
                      setShopOpen(false);
                      setCoinCenterOpen(true);
                    }}
                    onPurchase={async (decorationId) => {
                      const res = await api.purchaseDecoration(decorationId);
                      setOwnedDecorationIds(res.ownedDecorationIds);
                      setOwnedDecorationRecords(Array.isArray(res.inventory) ? res.inventory : []);
                      recordConfirmedCoinBalance(profile.id, res.coins, { source: 'transaction' });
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
                      recordConfirmedCoinBalance(profile.id, res.coins, { source: 'transaction' });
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
                      recordConfirmedCoinBalance(profile.id, res.coins, { source: 'transaction' });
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
                      recordConfirmedCoinBalance(profile.id, res.coins, { source: 'transaction' });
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
                  </AppErrorBoundary>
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
                    onOpenAddAccount={() => {
                      previousAccountSlotRef.current = readActiveAccountAppName();
                      const nextSlot = allocateSecondaryAccountAppName();
                      setActiveAccountAppName(nextSlot);
                      setAddAccountMode(true);
                    }}
                    onSwitchAccount={async (account: SavedAccount) => {
                      const switchGen = ++sessionSwitchGenRef.current;
                      callManager.cleanup();
                      callManager.stopListeningForIncomingCalls();
                      await handleLeaveVoice();

                      // Reset previous account UI/ban state immediately so NOTHING bleeds across accounts
                      setBannedNotice(null);
                      setShopOpen(false);
                      setShopGifts([]);
                      setDismissedGiftIds([]);
                      setManualOpenGift(null);
                      setOwnedDecorationIds([]);
                      setOwnedDecorationRecords([]);
                      setOwnedProfileEffectIds([]);
                      setOwnedProfileEffectRecords([]);
                      setConversations([]);
                      setMessagesByConv({});
                      setNotifications([]);
                      setDmRequests([]);
                      setActiveConversationId(null);

                      const targetSlot = account.appName || DEFAULT_ACCOUNT_APP_NAME;
                      setActiveAccountAppName(targetSlot);
                      setActiveAccountUid(account.firebaseUid ?? null);
                      rebindAuthSlotRef.current?.();
                      setAuthStatus('RESTORING_SESSION');
                      try {
                        const targetAuth = await waitForAccountAuthReady(targetSlot, 5_000);
                        if (switchGen !== sessionSwitchGenRef.current) return;
                        const fbUser = targetAuth?.currentUser ?? null;
                        if (!fbUser) {
                          // No live Firebase session in this slot — prompt sign-in cleanly for THIS account only
                          setSwitchAccountHint(account.email || '');
                          setProfile(null);
                          setSessionUserId(null);
                          setAuthRestoreError(null);
                          setAuthStatus('UNAUTHENTICATED');
                          return;
                        }

                        setActiveAccountUid(fbUser.uid);
                        const synced = await api.syncFirebaseSessionWithBackend(fbUser);
                        if (switchGen !== sessionSwitchGenRef.current) return;
                        setBannedNotice(null);
                        saveAccountToStorage({
                          id: synced.profile.id,
                          email: synced.profile.email || fbUser.email || '',
                          displayName: synced.profile.display_name,
                          username: synced.profile.username || '',
                          avatarUrl: synced.profile.avatar_url,
                          firebaseUid: fbUser.uid,
                          appName: readActiveAccountAppName(),
                        });
                        setProfile(synced.profile);
                        setSessionUserId(synced.profile.id);
                        setAuthRestoreError(null);
                        setAuthStatus('AUTHENTICATED');
                        rebindAuthSlotRef.current?.();
                        await loadWorkspaceData(synced.profile.id);
                      } catch (err) {
                        if (switchGen !== sessionSwitchGenRef.current) return;
                        if (err instanceof api.AccountBannedError) {
                          setBannedNotice(err.ban);
                          setAuthRestoreError(null);
                          return;
                        }
                        setSwitchAccountHint(account.email || '');
                        setGlobalNotice(
                          err instanceof Error
                            ? err.message
                            : 'Session expired for that account. Please sign in again.'
                        );
                        setProfile(null);
                        setSessionUserId(null);
                        setAuthStatus('UNAUTHENTICATED');
                      }
                    }}
                    onOpenShayari={() => setShayariOpen(true)}
                    onOpenShorts={() => setShortsOpen(true)}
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
                      await api.registerDevicePushToken(token, isNativeAndroid() ? 'android' : 'web');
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
                      setBannedNotice(null);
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
                      setBannedNotice(null);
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
        profileOpeningFireworksEnabled={
          festivalState?.config?.profileOpeningFireworksEnabled ?? true
        }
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

      {settingsGroup && (
        <AppErrorBoundary
          fallbackTitle="Unable to open Server Settings"
          onReset={() => setSettingsGroupId(null)}
        >
          <Suspense fallback={<FullViewSkeleton />}>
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
                if (settingsGroupId) {
                  await refreshGroupWorkspaceLocal(settingsGroupId, { force: true, lite: true }).catch(() => {});
                }
              }}
              onInviteFriend={async (groupId, friendUserId) => {
                await api.inviteFriendToGroup(groupId, friendUserId);
                await refreshGroupWorkspaceLocal(groupId, { force: true, lite: true });
              }}
              onUpdateGroup={async (groupId, updates) => {
                await api.updateGroupSettings(groupId, updates);
                await refreshGroupWorkspaceLocal(groupId, { force: true, lite: true });
              }}
              onChangeRole={async (groupId, userId, role: GroupRole) => {
                await api.updateMemberRole(groupId, userId, role);
                await refreshGroupWorkspaceLocal(groupId, { force: true, lite: true });
              }}
              onKickMember={async (groupId, userId) => {
                await api.removeGroupMember(groupId, userId);
                await refreshGroupWorkspaceLocal(groupId, { force: true, lite: true });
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
          </Suspense>
        </AppErrorBoundary>
      )}

      {boostScreenGroup && (
        <AppErrorBoundary
          fallbackTitle="Unable to open Server Boosts"
          onReset={() => setBoostScreenGroupId(null)}
        >
          <Suspense fallback={<FullViewSkeleton />}>
            <ServerBoostsScreen
              group={boostScreenGroup}
              onBack={() => setBoostScreenGroupId(null)}
              onClose={() => setBoostScreenGroupId(null)}
              onOpenServerTagSettings={() => {
                const targetId = boostScreenGroup.id;
                setBoostScreenGroupId(null);
                setGroupSettingsInitialSection('server_tag');
                setSettingsGroupId(targetId);
              }}
              onOpenSoundboardSettings={() => {
                const targetId = boostScreenGroup.id;
                setBoostScreenGroupId(null);
                setGroupSettingsInitialSection('soundboard');
                setSettingsGroupId(targetId);
              }}
              onOverviewUpdated={handleBoostOverviewUpdated}
            />
          </Suspense>
        </AppErrorBoundary>
      )}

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
          <AppErrorBoundary
            fallbackTitle="Unable to open Channel Permissions"
            onReset={() => setPermModalTarget(null)}
          >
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
                await refreshGroupWorkspaceLocal(permConv.id, { force: true, lite: true });
              }}
            />
            </Suspense>
          </AppErrorBoundary>
        );
      })()}

      {communityOverviewGroup && (
        <AppErrorBoundary
          fallbackTitle="Unable to open Community Overview"
          onReset={() => setCommunityOverviewGroupId(null)}
        >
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
          onBoost={() => handleOpenServerBoosts(communityOverviewGroup)}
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
              await refreshGroupWorkspaceLocal(communityOverviewGroup.id, { force: true, lite: true });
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
        </AppErrorBoundary>
      )}

      {inviteGroup && (
        <div className="fixed inset-0 z-[92] bg-[#050505] light:bg-[#F5F5F7]">
          <AppErrorBoundary
            fallbackTitle="Unable to open Server Invites"
            onReset={() => setInviteGroupId(null)}
          >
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
          </AppErrorBoundary>
        </div>
      )}

      {overviewReportTarget && (
        <AppErrorBoundary
          fallbackTitle="Unable to open Report"
          onReset={() => setOverviewReportTarget(null)}
        >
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
        </AppErrorBoundary>
      )}

      {communityEventsGroup && (
        <AppErrorBoundary
          fallbackTitle="Unable to open Community Events"
          onReset={() => {
            setCommunityEventsGroupId(null);
            setCommunityEventsInitialCreate(false);
          }}
        >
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
        </AppErrorBoundary>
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

      <AppErrorBoundary fallbackTitle="Call overlay paused">
        <Suspense fallback={null}>
          <CallOverlay session={callSession} currentUser={profile} />
        </Suspense>
      </AppErrorBoundary>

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
            <AppErrorBoundary
              fallbackTitle="Unable to open Coin Center"
              onReset={() => setCoinCenterOpen(false)}
            >
              <Suspense fallback={<FullViewSkeleton />}>
              <CoinCenterView
                currentBalance={profile.coins ?? 0}
                lastCoinClaimAt={lastCoinClaimAt ?? profile.last_coin_claim_at ?? null}
                coinSyncing={coinBalanceSyncing}
                coinConfirmed={coinBalanceConfirmed}
                reducedMotion={motionPrefs.reducedMotion}
                festivalState={festivalState}
                avatarUrl={profile.avatar_url}
                displayName={profile.display_name}
                onFestivalStateChange={(nextFest) => {
                  setFestivalState(nextFest);
                  setOwnedDecorationIds((prev) =>
                    Array.from(new Set([...prev, ...nextFest.unlockedItemIds]))
                  );
                }}
                onBalanceUpdated={(nextBalance) => {
                  recordConfirmedCoinBalance(profile.id, nextBalance, { source: 'transaction' });
                  setProfile((prev) => (prev ? { ...prev, coins: nextBalance } : prev));
                }}
                onDailyClaimed={({ coins: nextBalance, lastCoinClaimAt: claimedAt }) => {
                  setLastCoinClaimAt(claimedAt);
                  recordConfirmedCoinBalance(profile.id, nextBalance, { source: 'transaction' });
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
            </AppErrorBoundary>
          </motion.div>
        )}
      </AnimatePresence>

      {/* New Year 2027 App Opening Celebration Popup (frequency capped via DB + localStorage) */}
      <NewYearLaunchPopup
        open={Boolean(
          festivalState?.shouldShowPopup &&
            (festivalState.config.forceShowPopup || !nyPopupDismissedLocal)
        )}
        userName={profile.display_name}
        username={profile.username}
        reducedMotion={motionPrefs.reducedMotion}
        onDismiss={async () => {
          setNyPopupDismissedLocal(true);
          try {
            window.localStorage.setItem('flick_ny2027_popup_dismissed', '1');
          } catch {
            // ignore storage errors
          }
          setFestivalState((prev) =>
            prev
              ? {
                  ...prev,
                  shouldShowPopup: false,
                  popupDismissedAt: new Date().toISOString(),
                }
              : prev
          );
          await api.dismissNewYearPopup().catch(() => null);
        }}
        onOpenFestival={() => {
          setNyPopupDismissedLocal(true);
          try {
            window.localStorage.setItem('flick_ny2027_popup_dismissed', '1');
          } catch {
            // ignore storage errors
          }
          setFestivalState((prev) =>
            prev
              ? {
                  ...prev,
                  shouldShowPopup: false,
                  popupDismissedAt: new Date().toISOString(),
                }
              : prev
          );
          void api.dismissNewYearPopup().catch(() => null);
          setCoinCenterOpen(true);
        }}
      />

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
            <AppErrorBoundary
              fallbackTitle="Unable to open Shards"
              onReset={() => setShardsOpen(false)}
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
            </AppErrorBoundary>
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

      <ShardsPlanGiftPopup
        gift={shardsPlanGiftPopup}
        reducedMotion={motionPrefs.reducedMotion}
        onClose={() => setShardsPlanGiftPopup(null)}
        onOpenShards={() => {
          setShardsPlanGiftPopup(null);
          setShardsOpen(true);
        }}
      />

      {/* Non-blocking Foreground Push Notification Toast (~2s) */}
      <AnimatePresence>
        {foregroundToast && (
          <motion.button
            key={foregroundToast.id}
            type="button"
            initial={motionPrefs.reducedMotion ? false : { opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={motionPrefs.reducedMotion ? undefined : { opacity: 0, y: -16 }}
            transition={{ duration: 0.18 }}
            onClick={() => {
              const target = foregroundToast.payload;
              setForegroundToast(null);
              if (target && profile) {
                executeNotificationTarget(target, profile);
              }
            }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[240] w-[calc(100%-24px)] max-w-sm rounded-[18px] bg-[#0B0B0B]/95 backdrop-blur-md border-[1.5px] border-white px-4 py-3 text-left shadow-[0_18px_50px_rgba(0,0,0,0.85)] cursor-pointer"
          >
            <p className="font-display text-xs font-bold text-white truncate">
              {foregroundToast.title}
            </p>
            <p className="text-[11px] text-[#D4D4D8] truncate mt-0.5">
              {foregroundToast.body}
            </p>
            {(foregroundToast.payload?.type === 'poll' ||
              foregroundToast.payload?.type === 'poll_announcement' ||
              Boolean(foregroundToast.payload?.pollId)) && (
              <span className="mt-2 inline-flex rounded-lg bg-white px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-black">
                VOTE NOW
              </span>
            )}
          </motion.button>
        )}
      </AnimatePresence>

      {/* Poll Voting Modal (deep-linked from notifications, foreground toast & push taps) */}
      {activePollId && (
        <AppErrorBoundary
          fallbackTitle="Unable to load poll"
          onReset={() => setActivePollId(null)}
        >
          <Suspense fallback={null}>
            <PollVoteModal
              pollId={activePollId}
              onClose={() => setActivePollId(null)}
              onVoted={(updatedPoll) => {
                setNotifications((prev) =>
                  prev.map((n) =>
                    (n.type === 'poll' || n.type === 'poll_announcement') &&
                    (n.entity_id === updatedPoll.id || n.metadata?.poll_id === updatedPoll.id)
                      ? {
                          ...n,
                          is_read: true,
                          metadata: {
                            ...(n.metadata || {}),
                            poll_completed: true,
                            poll_total_votes: updatedPoll.total_votes,
                          },
                        }
                      : n
                  )
                );
              }}
              onOpenConversation={(convId, chId) => {
                setActiveTab('home');
                void (async () => {
                  const exists = conversationsRef.current.some((c) => c.id === convId);
                  if (!exists && profile?.id) {
                    await loadWorkspaceData(profile.id).catch(() => undefined);
                  }
                  await handleSelectConversation(convId, chId ? { isGroup: true } : { isGroup: !exists }).catch(() => undefined);
                })();
              }}
            />
          </Suspense>
        </AppErrorBoundary>
      )}

      {/* Published Announcement Display Modal */}
      {activeAnnouncementModal && (
        <AnnouncementDisplayBox
          announcement={activeAnnouncementModal}
          mode="modal"
          reducedMotion={motionPrefs.reducedMotion}
          onDismiss={() => setActiveAnnouncementModal(null)}
        />
      )}

      {/* One-Time VIP Tag Assignment Congratulations Popup */}
      <TagCongratulationsPopup
        event={pendingTagEvent}
        reducedMotion={motionPrefs.reducedMotion}
        onDismiss={async (eventId) => {
          setPendingTagEvent(null);
          try {
            await authApiFetch(`/api/me/tag-celebrations/${encodeURIComponent(eventId)}/dismiss`, {
              method: 'POST',
            });
          } catch {
            // Non-fatal; will not spam during this session
          }
        }}
      />

      {/* Dedicated Shayari View (strictly separate from Chat & Shorts) */}
      {shayariOpen && (
        <div className="fixed inset-0 z-[180] bg-black overflow-y-auto pt-safe pb-safe">
          <AppErrorBoundary
            fallbackTitle="Unable to load Shayari"
            onReset={() => setShayariOpen(false)}
          >
            <Suspense fallback={<FullViewSkeleton />}>
              <ShayariView profile={profile} onBack={() => setShayariOpen(false)} />
            </Suspense>
          </AppErrorBoundary>
        </div>
      )}

      {/* Dedicated Shorts View (strictly separate from Chat & Shayari) */}
      {shortsOpen && (
        <div className="fixed inset-0 z-[180] bg-black overflow-y-auto pt-safe pb-safe">
          <AppErrorBoundary
            fallbackTitle="Unable to load Shorts"
            onReset={() => setShortsOpen(false)}
          >
            <Suspense fallback={<FullViewSkeleton />}>
              <ShortsView
                profile={profile}
                shardsTier={shardsState?.effectiveTier ?? 'free'}
                onBack={() => setShortsOpen(false)}
              />
            </Suspense>
          </AppErrorBoundary>
        </div>
      )}
    </div>
  );
}
