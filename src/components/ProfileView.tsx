import React, { Suspense, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Bell,
  BellRing,
  Camera,
  ChevronRight,
  Clapperboard,
  Coins,
  Feather,
  Gamepad2,
  Gem,
  Gift,
  ImagePlus,
  Inbox,
  KeyRound,
  Loader2,
  LogOut,
  MessageSquare,
  Pencil,
  Save,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AnimatedAvatarDecoration } from './AnimatedAvatarDecoration';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { ChangeAvatarDecorationSheet } from './ChangeAvatarDecorationSheet';
import { ChangeProfileEffectSheet } from './ChangeProfileEffectSheet';
import { GiftHistoryModal, GiftHistoryPanel } from './GiftHistoryModal';
import { NavBoxCard } from './NavBoxCard';
import { ProfileEffectOverlay } from './ProfileEffectOverlay';
import {
  loadProfileEffectDurationSec,
  saveProfileEffectDurationSec,
  type ProfileEffectDurationSec,
} from '../lib/profileEffectPrefs';
import type { SettingsPageId } from './settings/SettingsSystem';
import {
  SwitchAccountModal,
  saveAccountToStorage,
  setSwitchAccountHint,
  type SavedAccount,
} from './SwitchAccountModal';
import { readActiveAccountAppName } from '../lib/multiAccountAuth';
import type { ShopSubView } from './ShopView';
import { FullViewSkeleton } from './Skeletons';
import { lazyWithRetry } from '../lib/lazyWithRetry';

const SettingsSystem = lazyWithRetry(() =>
  import('./settings/SettingsSystem').then((m) => ({ default: m.SettingsSystem }))
);
const OwnerPanelDashboard = lazyWithRetry(() =>
  import('./OwnerPanel/OwnerPanelDashboard').then((m) => ({ default: m.OwnerPanelDashboard }))
);
import {
  DEFAULT_AVATAR_DECORATIONS,
  formatCoins,
  DEFAULT_PROFILE_EFFECTS,
  FLICK_AVATAR_PRESETS,
  getDecorationMeta,
  getProfileEffectMeta,
} from '../data/shopCatalog';
import {
  NEW_YEAR_2027_DECORATIONS,
  NEW_YEAR_2027_EFFECTS,
} from '../data/newYear2027Catalog';
import {
  isNativeAndroid,
  pickNativeImageAsFile,
  registerPushNotifications,
} from '../lib/capacitorBridge';
import { dedupeById, dedupeByKey } from '../lib/dedupe';
import { isSafeMediaUrl } from '../lib/validation';
import { extractApiErrorMessage, saveUserPreferencesFast } from '../services/flickApi';
import { authApiFetch } from '../lib/authFetch';
import { BadgeSelectorSheet } from './BadgeSelectorSheet';
import { ProfileTagBadge, TagIconGlyph } from './ProfileTagBadge';
import { ServerIcon } from './ServerIcon';
import { ServerTagBadge } from './ServerTagBadge';
import type { OfficialBadge, ServerBadge } from '../types/flick';
import { StaffTeamBadge } from './RoleBadge';
import type {
  AvatarDecoration,
  Friendship,
  GenderOption,
  MotionPreferences,
  NotificationPrefs,
  PrivacyVisibility,
  Profile,
  ProfileEffect,
  ShopGiftRecord,
  UserDecoration,
  UserProfileEffect,
  UserStatus,
} from '../types/flick';

const DEFAULT_PROFILE_BANNER =
  '/src/assets/images/profile_default_banner_1797166912790.jpg';

export type ProfileSubView =
  | 'overview'
  | 'edit'
  | 'settings'
  | 'friends'
  | 'requests'
  | 'add_friends'
  | 'find_friends';
export type SettingsSectionId =
  | 'account'
  | 'privacy'
  | 'notifications'
  | 'appearance'
  | 'security';

interface ProfileViewProps {
  profile: Profile;
  friendsCount: number;
  communitiesCount: number;
  friendships?: Friendship[];
  recommendedPlayers?: Profile[];
  blockedFriendships: Friendship[];
  motionPrefs: MotionPreferences;
  shopCatalog?: AvatarDecoration[];
  profileEffectsCatalog?: ProfileEffect[];
  coins?: number;
  ownedDecorationIds?: string[];
  ownedDecorationRecords?: UserDecoration[];
  equippedDecorationId?: string | null;
  ownedProfileEffectIds?: string[];
  ownedProfileEffectRecords?: UserProfileEffect[];
  equippedProfileEffectId?: string | null;
  shardsState?: import('../types/flick').ShardsStatePayload | null;
  gifts?: ShopGiftRecord[];
  onReceiveGift?: (giftId: string) => Promise<void>;
  onOpenGiftPopup?: (gift: ShopGiftRecord) => void;
  initialSubView?: ProfileSubView;
  requestedSettingsSection?: { section: SettingsSectionId; nonce: number } | null;
  requestedSubView?: { view: ProfileSubView; nonce: number } | null;
  developerMode?: boolean;
  onToggleDeveloperMode?: (next: boolean) => void;
  onUpdateMotionPrefs: (next: MotionPreferences) => void;
  onOpenShop?: (initialView?: ShopSubView, decorationId?: string | null) => void;
  onOpenCoinCenter?: () => void;
  onOpenShards?: () => void;
  onOpenAddAccount?: () => void;
  onSwitchAccount?: (account: SavedAccount) => Promise<void> | void;
  onOpenShayari?: () => void;
  onOpenShorts?: () => void;
  onSelectAvatarPreset?: (avatarUrl: string) => Promise<void>;
  onEquipDecoration?: (decorationId: string | null) => Promise<void>;
  onEquipProfileEffect?: (effectId: string | null) => Promise<void>;
  onSaveProfile: (updates: {
    display_name: string;
    bio: string;
    gender: GenderOption;
    status: UserStatus;
    favorite_games: string[];
    privacy_profile: PrivacyVisibility;
    show_online_status: boolean;
    notification_prefs: NotificationPrefs;
  }) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<void>;
  onUploadBanner: (file: File) => Promise<void>;
  onUnblockUser: (friendshipId: string) => Promise<void>;
  onSavePushToken: (token: string) => Promise<void>;
  onChangePassword: (newPassword: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onSearchUsers?: (query: string) => Promise<Profile[]>;
  onSendFriendRequest?: (targetUserId: string) => Promise<void>;
  onRespondFriendRequest?: (
    friendshipId: string,
    action: 'accepted' | 'declined' | 'blocked'
  ) => Promise<void>;
  onCancelFriendRequest?: (friendshipId: string) => Promise<void>;
  onStartDm?: (targetUserId: string) => Promise<void>;
  onOpenFriendProfile?: (profile: Profile) => void;
  onProfileUpdated?: (profile: Profile) => void;
  onSaveCountry?: (country: string, countryCode: string) => Promise<void>;
  onOpenGroups?: () => void;
}

const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'account',
    title: 'Account Settings',
    subtitle: 'Display name, status, gender and games',
    Icon: UserCog,
  },
  {
    id: 'privacy',
    title: 'Privacy & Blocked',
    subtitle: 'Profile visibility, presence and blocked players',
    Icon: Shield,
  },
  {
    id: 'notifications',
    title: 'Notifications',
    subtitle: 'Push alerts, DMs, mentions and group invites',
    Icon: Bell,
  },
  {
    id: 'appearance',
    title: 'Appearance & Motion',
    subtitle: 'Reduced motion and visual preferences',
    Icon: Sparkles,
  },
  {
    id: 'security',
    title: 'Security & Account',
    subtitle: 'Password, security status and account deletion',
    Icon: KeyRound,
  },
];

const STATUS_LABEL: Record<UserStatus, string> = {
  online: 'Online',
  away: 'Away',
  dnd: 'Do Not Disturb',
  offline: 'Offline',
};

const STATUS_DOT_COLOR: Record<UserStatus, string> = {
  online: 'bg-emerald-400',
  away: 'bg-amber-400',
  dnd: 'bg-[#EF4444]',
  offline: 'bg-[#71717A]',
};

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  friendsCount,
  communitiesCount: _communitiesCount,
  friendships = [],
  recommendedPlayers = [],
  blockedFriendships,
  motionPrefs,
  shopCatalog = DEFAULT_AVATAR_DECORATIONS,
  profileEffectsCatalog = DEFAULT_PROFILE_EFFECTS,
  coins,
  ownedDecorationIds = [],
  ownedDecorationRecords = [],
  equippedDecorationId,
  ownedProfileEffectIds = [],
  ownedProfileEffectRecords = [],
  equippedProfileEffectId,
  shardsState,
  gifts = [],
  onReceiveGift,
  onOpenGiftPopup,
  initialSubView = 'overview',
  requestedSettingsSection,
  requestedSubView,
  developerMode = false,
  onToggleDeveloperMode,
  onUpdateMotionPrefs,
  onOpenShop,
  onOpenCoinCenter,
  onOpenShards,
  onOpenAddAccount,
  onSwitchAccount,
  onOpenShayari,
  onOpenShorts,
  onSelectAvatarPreset,
  onEquipDecoration,
  onEquipProfileEffect,
  onSaveProfile,
  onUploadAvatar,
  onUploadBanner,
  onUnblockUser,
  onSavePushToken,
  onChangePassword,
  onLogout,
  onDeleteAccount,
  onSearchUsers,
  onSendFriendRequest,
  onRespondFriendRequest,
  onCancelFriendRequest,
  onStartDm,
  onOpenFriendProfile,
  onProfileUpdated,
  onSaveCountry,
  onOpenGroups,
}) => {
  const [view, setView] = useState<ProfileSubView>(initialSubView);
  const [editReturnTo, setEditReturnTo] = useState<'overview' | 'settings'>('overview');
  const [settingsTab, setSettingsTab] = useState<SettingsSectionId | null>('account');

  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [friendsListFilter, setFriendsListFilter] = useState('');
  const [visibleFriendsCount, setVisibleFriendsCount] = useState(40);
  const [friendSearchResults, setFriendSearchResults] = useState<Profile[]>([]);
  const [friendSearching, setFriendSearching] = useState(false);
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);
  const [friendFeedback, setFriendFeedback] = useState<string | null>(null);
  const [friendError, setFriendError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [gender, setGender] = useState<GenderOption>(profile.gender ?? 'prefer_not_to_say');
  const [status, setStatus] = useState<UserStatus>(profile.status);
  const [gamesText, setGamesText] = useState((profile.favorite_games ?? []).join(', '));
  const [privacyProfile, setPrivacyProfile] = useState<PrivacyVisibility>(
    profile.privacy_profile ?? 'public'
  );
  const [showOnlineStatus, setShowOnlineStatus] = useState(profile.show_online_status ?? true);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(
    profile.notification_prefs ?? {
      messages: true,
      friend_requests: true,
      group_invites: true,
      mentions: true,
      system: true,
    }
  );

  const [saving, setSaving] = useState(false);
  const [showOwnerPanel, setShowOwnerPanel] = useState(false);
  const [showSwitchAccount, setShowSwitchAccount] = useState(false);

  useEffect(() => {
    if (profile?.id) {
      saveAccountToStorage({
        id: profile.id,
        email: profile.email || '',
        displayName: profile.display_name,
        username: profile.username || '',
        avatarUrl: profile.avatar_url,
        appName: readActiveAccountAppName(),
      });
    }
  }, [profile]);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [stagedBannerFile, setStagedBannerFile] = useState<File | null>(null);
  const [stagedBannerPreviewUrl, setStagedBannerPreviewUrl] = useState<string | null>(null);
  const [selectAvatarOpen, setSelectAvatarOpen] = useState(false);
  const [changeDecorationSheetOpen, setChangeDecorationSheetOpen] = useState(false);
  const [changeEffectSheetOpen, setChangeEffectSheetOpen] = useState(false);
  const [effectDurationSec, setEffectDurationSec] = useState<ProfileEffectDurationSec>(() =>
    loadProfileEffectDurationSec(profile.id)
  );
  const [effectReplayKey, setEffectReplayKey] = useState<number>(1);
  useEffect(() => {
    setEffectDurationSec(loadProfileEffectDurationSec(profile.id));
  }, [profile.id]);
  const [badgeSheetMode, setBadgeSheetMode] = useState<'official' | 'server' | null>(null);
  const [officialBadges, setOfficialBadges] = useState<OfficialBadge[]>([]);
  const [serverBadges, setServerBadges] = useState<ServerBadge[]>([]);
  const [equippedOfficialBadgeId, setEquippedOfficialBadgeId] = useState<string | null>(
    profile.equipped_official_badge_id ?? null
  );
  const [equippedServerBadgeId, setEquippedServerBadgeId] = useState<string | null>(
    profile.equipped_server_badge_id ?? null
  );
  const [showAssignedOfficialTag, setShowAssignedOfficialTag] = useState<boolean>(true);
  const [badgesLoading, setBadgesLoading] = useState(false);
  const [badgesSaving, setBadgesSaving] = useState(false);
  const [badgesError, setBadgesError] = useState<string | null>(null);
  const [editComingSoonRow, setEditComingSoonRow] = useState<
    'Profile Effect' | 'Profile Frame' | 'Nameplate' | null
  >(null);
  const [draftAvatarUrl, setDraftAvatarUrl] = useState<string>(profile.avatar_url ?? '');
  const [draftDecorationId, setDraftDecorationId] = useState<string | null>(
    equippedDecorationId ?? profile.equipped_decoration_id ?? null
  );
  const [savingAvatarSelection, setSavingAvatarSelection] = useState(false);
  const [bannerLoadFailed, setBannerLoadFailed] = useState(false);
  const [defaultBannerFailed, setDefaultBannerFailed] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [comingSoonFeature, setComingSoonFeature] = useState<'Coins' | 'Shop' | 'Shards' | null>(null);
  const [giftHistoryOpen, setGiftHistoryOpen] = useState(false);
  const [isScrolledDown, setIsScrolledDown] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 15) {
        setIsScrolledDown(true);
      } else {
        setIsScrolledDown(false);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const [badgeLoadState, setBadgeLoadState] = useState<'loading' | 'loaded' | 'empty' | 'error'>(
    'loading'
  );
  const badgeCacheRef = React.useRef<{
    profileId: string;
    fetchedAt: number;
    officialBadges: OfficialBadge[];
    serverBadges: ServerBadge[];
    equippedOfficialBadgeId: string | null;
    equippedServerBadgeId: string | null;
    showAssignedOfficialTag: boolean;
  } | null>(null);
  const badgeInFlightRef = React.useRef<Promise<void> | null>(null);

  const loadUserBadges = React.useCallback(
    async (forceRefresh = false) => {
      const now = Date.now();
      const cached = badgeCacheRef.current;
      if (
        !forceRefresh &&
        cached &&
        cached.profileId === profile.id &&
        now - cached.fetchedAt < 60_000
      ) {
        setOfficialBadges(cached.officialBadges);
        setServerBadges(cached.serverBadges);
        setEquippedOfficialBadgeId(cached.equippedOfficialBadgeId);
        setEquippedServerBadgeId(cached.equippedServerBadgeId);
        setShowAssignedOfficialTag(cached.showAssignedOfficialTag);
        setBadgeLoadState(
          cached.officialBadges.length > 0 || cached.serverBadges.length > 0 ? 'loaded' : 'empty'
        );
        setBadgesLoading(false);
        return;
      }

      if (badgeInFlightRef.current) {
        return badgeInFlightRef.current;
      }

      setBadgesLoading(true);
      setBadgeLoadState((prev) => (prev === 'loaded' ? 'loaded' : 'loading'));
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

      const reqPromise = (async () => {
        try {
          const res = await authApiFetch('/api/me/badges', { signal: controller.signal });
          const json = (await res.json().catch(() => ({}))) as {
            officialBadges?: OfficialBadge[];
            serverBadges?: ServerBadge[];
            equippedOfficialBadgeId?: string | null;
            equippedServerBadgeId?: string | null;
            showAssignedOfficialTag?: boolean;
            error?: string;
            warning?: string;
          };
          if (!res.ok) {
            setBadgesError(json.error || 'Unable to load badges.');
            setBadgeLoadState('error');
            return;
          }
          const nextOfficial = Array.isArray(json.officialBadges) ? json.officialBadges : [];
          const nextServer = Array.isArray(json.serverBadges) ? json.serverBadges : [];
          const nextEqOfficial = json.equippedOfficialBadgeId ?? null;
          const nextEqServer = json.equippedServerBadgeId ?? null;
          const nextShowAssigned =
            typeof json.showAssignedOfficialTag === 'boolean'
              ? json.showAssignedOfficialTag
              : true;

          setOfficialBadges(nextOfficial);
          setServerBadges(nextServer);
          setEquippedOfficialBadgeId(nextEqOfficial);
          setEquippedServerBadgeId(nextEqServer);
          setShowAssignedOfficialTag(nextShowAssigned);
          setBadgesError(json.warning || null);
          setBadgeLoadState(nextOfficial.length > 0 || nextServer.length > 0 ? 'loaded' : 'empty');

          badgeCacheRef.current = {
            profileId: profile.id,
            fetchedAt: Date.now(),
            officialBadges: nextOfficial,
            serverBadges: nextServer,
            equippedOfficialBadgeId: nextEqOfficial,
            equippedServerBadgeId: nextEqServer,
            showAssignedOfficialTag: nextShowAssigned,
          };
        } catch (err) {
          const msg =
            err instanceof Error && err.name === 'AbortError'
              ? 'Badge request timed out. Tap Retry to try again.'
              : err instanceof Error
              ? err.message
              : 'Unable to load badges.';
          setBadgesError(msg);
          setBadgeLoadState('error');
        } finally {
          window.clearTimeout(timeoutId);
          setBadgesLoading(false);
          badgeInFlightRef.current = null;
        }
      })();

      badgeInFlightRef.current = reqPromise;
      return reqPromise;
    },
    [profile.id]
  );

  useEffect(() => {
    void loadUserBadges(false);
  }, [profile.id, loadUserBadges]);

  useEffect(() => {
    if (badgeSheetMode && !badgeInFlightRef.current) {
      void loadUserBadges(false);
    }
  }, [badgeSheetMode, loadUserBadges]);

  const handleEquipBadge = async (kind: 'official' | 'server', badgeId: string | null) => {
    setBadgesSaving(true);
    setBadgesError(null);
    try {
      const res = await authApiFetch('/api/me/badges/equip', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, badgeId }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Unable to update badge selection.');
      }
      if (kind === 'official') {
        setEquippedOfficialBadgeId(badgeId);
        setShowAssignedOfficialTag(
          Boolean(badgeId && badgeId.startsWith('profile_display_tag:'))
        );
      } else {
        setEquippedServerBadgeId(badgeId);
      }
      setBadgeSheetMode(null);
    } catch (err) {
      setBadgesError(err instanceof Error ? err.message : 'Unable to equip badge.');
    } finally {
      setBadgesSaving(false);
    }
  };

  const activeOfficialBadge = officialBadges.find((b) => b.id === equippedOfficialBadgeId) ?? null;
  const activeServerBadge = serverBadges.find((b) => b.id === equippedServerBadgeId) ?? null;

  useEffect(() => {
    setDisplayName(profile.display_name);
    setBio(profile.bio ?? '');
    setGender(profile.gender ?? 'prefer_not_to_say');
    setStatus(profile.status);
    setGamesText((profile.favorite_games ?? []).join(', '));
    setPrivacyProfile(profile.privacy_profile ?? 'public');
    setShowOnlineStatus(profile.show_online_status ?? true);
    setNotifPrefs(
      profile.notification_prefs ?? {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
      }
    );
    setBannerLoadFailed(false);
  }, [profile]);

  useEffect(() => {
    if (!requestedSettingsSection) return;
    setError(null);
    setFeedback(null);
    setSettingsTab(requestedSettingsSection.section);
    setView('settings');
  }, [requestedSettingsSection?.nonce]);

  useEffect(() => {
    if (!requestedSubView) return;
    setFriendError(null);
    setFriendFeedback(null);
    setError(null);
    setFeedback(null);
    setView(requestedSubView.view);
  }, [requestedSubView?.nonce]);

  useEffect(() => {
    if (!logoutConfirmOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loggingOut) {
        setLogoutConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [logoutConfirmOpen, loggingOut]);

  useEffect(() => {
    if (!comingSoonFeature) return;
    const timer = window.setTimeout(() => setComingSoonFeature(null), 2600);
    return () => window.clearTimeout(timer);
  }, [comingSoonFeature]);

  const reduced = motionPrefs.reducedMotion;
  const trimmedBio = (profile.bio ?? '').trim();
  const effectiveCoins = coins ?? profile.coins ?? 0;
  const activeDecorationId =
    equippedDecorationId !== undefined
      ? equippedDecorationId
      : profile.equipped_decoration_id ?? null;
  const activeDecoration =
    shopCatalog.find((d) => d.id === activeDecorationId) ??
    getDecorationMeta(activeDecorationId);
  const activeProfileEffectId =
    equippedProfileEffectId !== undefined
      ? equippedProfileEffectId
      : profile.equipped_profile_effect_id ?? null;
  const activeProfileEffect =
    profileEffectsCatalog.find((e) => e.id === activeProfileEffectId) ??
    getProfileEffectMeta(activeProfileEffectId);
  useEffect(() => {
    if (view === 'overview' && !changeEffectSheetOpen) {
      setEffectReplayKey((k) => k + 1);
    }
  }, [view, activeProfileEffectId, changeEffectSheetOpen]);
  const ownedCatalogItems = dedupeById(
    shopCatalog.filter((item) => ownedDecorationIds.includes(item.id))
  );

  useEffect(() => {
    return () => {
      if (stagedBannerPreviewUrl) {
        URL.revokeObjectURL(stagedBannerPreviewUrl);
      }
    };
  }, [stagedBannerPreviewUrl]);

  const acceptedFriends = dedupeByKey(
    friendships.filter((f) => f.status === 'accepted' && f.peer),
    (f) => f.peer!.id
  );
  const incomingRequests = dedupeById(
    friendships.filter((f) => f.status === 'pending' && f.addressee_id === profile.id && f.peer)
  );
  const outgoingRequests = dedupeById(
    friendships.filter((f) => f.status === 'pending' && f.requester_id === profile.id && f.peer)
  );
  const totalRequestsCount = incomingRequests.length + outgoingRequests.length;
  const acceptedCount = acceptedFriends.length > 0 ? acceptedFriends.length : friendsCount;

  const connectedPeerIds = new Set(
    friendships.map((f) => (f.requester_id === profile.id ? f.addressee_id : f.requester_id))
  );
  const discoverablePlayers = dedupeById(
    recommendedPlayers.filter((p) => p.id !== profile.id && !connectedPeerIds.has(p.id))
  );

  const openFriendsDestination = (
    nextView: 'friends' | 'requests' | 'add_friends' | 'find_friends'
  ) => {
    setFriendError(null);
    setFriendFeedback(null);
    setFriendSearchQuery('');
    setFriendSearchResults([]);
    setView(nextView);
  };

  const handleSearchPlayers = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = friendSearchQuery.trim();
    if (!cleaned || !onSearchUsers) return;
    setFriendSearching(true);
    setFriendError(null);
    setFriendFeedback(null);
    try {
      const found = await onSearchUsers(cleaned);
      const others = dedupeById(found.filter((p) => p.id !== profile.id));
      setFriendSearchResults(others);
      if (others.length === 0) {
        setFriendFeedback('No player found with that username.');
      }
    } catch (err) {
      setFriendError(extractApiErrorMessage(err, 'Unable to search players.'));
    } finally {
      setFriendSearching(false);
    }
  };

  const handleSendFriendInvite = async (target: Profile) => {
    if (!onSendFriendRequest) return;
    setFriendBusyId(target.id);
    setFriendError(null);
    setFriendFeedback(null);
    try {
      await onSendFriendRequest(target.id);
      setFriendFeedback(`Friend request sent to ${target.display_name}.`);
    } catch (err) {
      setFriendError(extractApiErrorMessage(err, 'Unable to send friend request.'));
    } finally {
      setFriendBusyId(null);
    }
  };

  const handleRequestAction = async (
    friendshipId: string,
    action: 'accepted' | 'declined' | 'cancel'
  ) => {
    setFriendBusyId(friendshipId);
    setFriendError(null);
    setFriendFeedback(null);
    try {
      if (action === 'cancel') {
        await onCancelFriendRequest?.(friendshipId);
        setFriendFeedback('Friend request cancelled.');
      } else {
        await onRespondFriendRequest?.(friendshipId, action);
        setFriendFeedback(
          action === 'accepted' ? 'Friend request accepted.' : 'Friend request declined.'
        );
      }
    } catch (err) {
      setFriendError(extractApiErrorMessage(err, 'Unable to update request.'));
    } finally {
      setFriendBusyId(null);
    }
  };

  const handleAvatarFile = async (file: File) => {
    setUploadingAvatar(true);
    setError(null);
    setFeedback(null);
    try {
      await onUploadAvatar(file);
      setFeedback('Profile avatar updated.');
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to upload avatar.'));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleBannerFile = async (file: File) => {
    setUploadingBanner(true);
    setError(null);
    setFeedback(null);
    try {
      await onUploadBanner(file);
      setBannerLoadFailed(false);
      setFeedback('Profile banner updated.');
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to upload banner.'));
    } finally {
      setUploadingBanner(false);
    }
  };

  const persistProfile = async (options?: { returnTo?: 'overview' | 'settings' }) => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const favorite_games = gamesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await onSaveProfile({
        display_name: displayName.trim(),
        bio: bio.trim(),
        gender,
        status,
        favorite_games,
        privacy_profile: privacyProfile,
        show_online_status: showOnlineStatus,
        notification_prefs: notifPrefs,
      });
      setFeedback('Profile changes saved.');
      if (options?.returnTo) {
        setView(options.returnTo);
      }
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to save profile.'));
    } finally {
      setSaving(false);
    }
  };

  const openSettings = (section: SettingsSectionId | null) => {
    setError(null);
    setFeedback(null);
    setSettingsTab(section);
    setView('settings');
  };

  const openEditProfile = (origin: 'overview' | 'settings') => {
    setError(null);
    setFeedback(null);
    setEditReturnTo(origin);
    setView('edit');
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    setError(null);
    try {
      await onLogout();
      setLogoutConfirmOpen(false);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to log out.'));
      setLogoutConfirmOpen(false);
    } finally {
      setLoggingOut(false);
    }
  };

  const stageBannerFile = (file: File) => {
    if (stagedBannerPreviewUrl) {
      URL.revokeObjectURL(stagedBannerPreviewUrl);
    }
    setStagedBannerFile(file);
    setStagedBannerPreviewUrl(URL.createObjectURL(file));
    setBannerLoadFailed(false);
    setError(null);
    setFeedback('Banner ready for preview — click Save Banner to apply.');
  };

  const handleSaveStagedBanner = async () => {
    if (!stagedBannerFile) return;
    setUploadingBanner(true);
    setError(null);
    setFeedback(null);
    try {
      await onUploadBanner(stagedBannerFile);
      if (stagedBannerPreviewUrl) {
        URL.revokeObjectURL(stagedBannerPreviewUrl);
      }
      setStagedBannerFile(null);
      setStagedBannerPreviewUrl(null);
      setBannerLoadFailed(false);
      setFeedback('Profile banner saved.');
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to upload banner.'));
    } finally {
      setUploadingBanner(false);
    }
  };

  const openSelectAvatarModal = () => {
    setDraftAvatarUrl(profile.avatar_url ?? '');
    setDraftDecorationId(activeDecorationId ?? null);
    setSelectAvatarOpen(true);
  };

  const handleSaveAvatarAndDecoration = async () => {
    setSavingAvatarSelection(true);
    setError(null);
    setFeedback(null);
    try {
      const normalizedDraftUrl = draftAvatarUrl.trim();
      if (normalizedDraftUrl && normalizedDraftUrl !== (profile.avatar_url ?? '')) {
        if (onSelectAvatarPreset) {
          await onSelectAvatarPreset(normalizedDraftUrl);
        }
      }
      if ((draftDecorationId ?? null) !== (activeDecorationId ?? null)) {
        if (onEquipDecoration) {
          await onEquipDecoration(draftDecorationId ?? null);
        }
      }
      setSelectAvatarOpen(false);
      setFeedback('Avatar and decoration updated.');
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to save avatar selection.'));
    } finally {
      setSavingAvatarSelection(false);
    }
  };

  const handleSaveDecorationFromSheet = async (decorationId: string | null) => {
    if (!onEquipDecoration) return;
    setError(null);
    setFeedback(null);
    await onEquipDecoration(decorationId);
    setFeedback(
      decorationId ? 'Avatar decoration updated.' : 'Avatar decoration removed.'
    );
  };

  const renderBannerBackground = (allowStagedPreview = false) => {
    if (allowStagedPreview && stagedBannerPreviewUrl) {
      return (
        <img
          src={stagedBannerPreviewUrl}
          alt="Staged profile banner preview"
          className="w-full h-full object-cover object-center"
        />
      );
    }

    if (!bannerLoadFailed && isSafeMediaUrl(profile.banner_url)) {
      return (
        <img
          src={profile.banner_url!}
          alt="Profile banner"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBannerLoadFailed(true)}
          className="w-full h-full object-cover object-center"
        />
      );
    }

    if (!defaultBannerFailed) {
      return (
        <img
          src={DEFAULT_PROFILE_BANNER}
          alt="Profile banner"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setDefaultBannerFailed(true)}
          className="w-full h-full object-cover object-center"
        />
      );
    }

    return (
      <div
        className="w-full h-full"
        style={{
          background:
            'radial-gradient(circle at 80% 20%, rgba(220, 38, 38, 0.25), transparent 55%), linear-gradient(135deg, #18181B 0%, #09090B 65%, #000000 100%)',
        }}
      />
    );
  };

  const renderSettingsDetail = (tab: SettingsSectionId) => {
    if (tab === 'account') {
      return (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void persistProfile();
          }}
          className="rounded-2xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-4"
        >
          <div className="border-b border-[#242429] pb-3.5">
            <h2 className="font-display text-lg font-bold text-white">Account Settings</h2>
            <p className="text-xs text-[#9E9EA8] mt-0.5">
              Update your display name, presence status, and gaming profile.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#C4C4CC] mb-1.5">Display Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white focus:outline-none focus:border-[#DC2626]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#C4C4CC] mb-1.5">Online Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white focus:outline-none focus:border-[#DC2626]"
              >
                <option value="online">Online</option>
                <option value="away">Away</option>
                <option value="dnd">Do Not Disturb</option>
                <option value="offline">Offline</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#C4C4CC] mb-1.5">Gender</label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderOption)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white focus:outline-none focus:border-[#DC2626]"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#C4C4CC] mb-1.5">Favorite Games</label>
              <input
                type="text"
                value={gamesText}
                onChange={(e) => setGamesText(e.target.value)}
                placeholder="Valorant, CS2, Apex"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#C4C4CC] mb-1.5">Bio</label>
            <textarea
              rows={3}
              maxLength={240}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full p-3 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white focus:outline-none focus:border-[#DC2626]"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer press-scale"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Account Settings'}
          </button>
        </form>
      );
    }

    if (tab === 'privacy') {
      return (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-4">
            <div className="border-b border-[#242429] pb-3.5">
              <h2 className="font-display text-lg font-bold text-white">Privacy Settings</h2>
              <p className="text-xs text-[#9E9EA8] mt-0.5">
                Control who can view your profile details and online activity.
              </p>
            </div>

            <div>
              <label className="block text-xs text-[#C4C4CC] mb-1.5">Profile Visibility</label>
              <select
                value={privacyProfile}
                onChange={(e) => setPrivacyProfile(e.target.value as PrivacyVisibility)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white focus:outline-none focus:border-[#DC2626]"
              >
                <option value="public">Public (Anyone on FLICK CHAT)</option>
                <option value="friends">Friends Only</option>
                <option value="private">Private (Hidden bio &amp; games)</option>
              </select>
            </div>

            <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-white">Show Online Presence</p>
                <p className="text-xs text-[#9E9EA8]">
                  Allow friends to see when you are online or recently active
                </p>
              </div>
              <input
                type="checkbox"
                checked={showOnlineStatus}
                onChange={(e) => setShowOnlineStatus(e.target.checked)}
                className="w-5 h-5 accent-[#DC2626]"
              />
            </label>

            <button
              type="button"
              disabled={saving}
              onClick={() => void persistProfile()}
              className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer press-scale"
            >
              {saving ? 'Saving...' : 'Save Privacy Settings'}
            </button>
          </div>

          <div className="rounded-2xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Ban className="w-4 h-4 text-[#EF4444]" />
              Blocked Users ({blockedFriendships.length})
            </h2>
            {blockedFriendships.length === 0 ? (
              <p className="text-xs text-[#9E9EA8]">You have not blocked any users.</p>
            ) : (
              dedupeById(blockedFriendships).map((bf) => (
                <div
                  key={bf.id}
                  className="p-3 rounded-xl bg-[#18181C] border border-[#242429] flex items-center justify-between"
                >
                  <span className="text-sm text-white">{bf.peer?.display_name}</span>
                  <button
                    type="button"
                    onClick={() => void onUnblockUser(bf.id)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#09090B] border border-[#27272D] hover:border-white text-xs text-white cursor-pointer"
                  >
                    Unblock
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      );
    }

    if (tab === 'notifications') {
      return (
        <div className="rounded-2xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#242429] pb-4">
            <div className="flex items-start gap-3">
              <BellRing className="w-5 h-5 text-white shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-base font-bold text-white">Push Notifications</h2>
                <p className="text-xs text-[#9E9EA8]">
                  Enable Android or browser push alerts
                </p>
                {pushStatus && <p className="text-xs text-[#C4C4CC] mt-1">{pushStatus}</p>}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await registerPushNotifications(onSavePushToken);
                setPushStatus(
                  res.status === 'granted'
                    ? 'Push alerts enabled.'
                    : 'Permission denied or unsupported.'
                );
              }}
              className="min-h-[40px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer"
            >
              Enable Push
            </button>
          </div>

          {(
            [
              { key: 'messages', label: 'Direct Messages' },
              { key: 'friend_requests', label: 'Friend Requests' },
              { key: 'group_invites', label: 'Group Invitations' },
              { key: 'mentions', label: '@Mentions' },
              { key: 'system', label: 'System Alerts' },
            ] as const
          ).map((item) => (
            <label key={item.key} className="flex items-center justify-between py-2 cursor-pointer">
              <span className="text-sm text-white">{item.label}</span>
              <input
                type="checkbox"
                checked={notifPrefs[item.key]}
                onChange={(e) => {
                  const next = { ...notifPrefs, [item.key]: e.target.checked };
                  setNotifPrefs(next);
                }}
                className="w-5 h-5 accent-[#DC2626]"
              />
            </label>
          ))}

          <button
            type="button"
            disabled={saving}
            onClick={() => void persistProfile()}
            className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Notification Preferences'}
          </button>
        </div>
      );
    }

    if (tab === 'appearance') {
      return (
        <div className="rounded-2xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-4">
          <div className="border-b border-[#242429] pb-3.5">
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-white" />
              Appearance &amp; Motion Settings
            </h2>
            <p className="text-xs text-[#9E9EA8] mt-0.5">
              Tune visual effects and battery optimization.
            </p>
          </div>

          <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Reduced Motion Mode</p>
              <p className="text-xs text-[#9E9EA8]">
                Simplifies page transitions and pauses border sweeps for battery savings
              </p>
            </div>
            <input
              type="checkbox"
              checked={motionPrefs.reducedMotion}
              onChange={(e) =>
                onUpdateMotionPrefs({ ...motionPrefs, reducedMotion: e.target.checked })
              }
              className="w-5 h-5 accent-[#DC2626]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-2 border-t border-[#242429] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">High-Contrast Active Borders</p>
              <p className="text-xs text-[#9E9EA8]">
                Subtle border highlight on active focus cards
              </p>
            </div>
            <input
              type="checkbox"
              checked={motionPrefs.redGlowBorders}
              onChange={(e) =>
                onUpdateMotionPrefs({ ...motionPrefs, redGlowBorders: e.target.checked })
              }
              className="w-5 h-5 accent-[#DC2626]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-2 border-t border-[#242429] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Developer Mode</p>
              <p className="text-xs text-[#9E9EA8]">
                Show Server IDs and quick copy controls inside community screens
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={developerMode}
              aria-label="Toggle Developer Mode"
              onClick={() => onToggleDeveloperMode?.(!developerMode)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                developerMode
                  ? 'bg-white border-white'
                  : 'bg-[#18181B] border-[#3F3F46]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full transition-transform ${
                  developerMode ? 'translate-x-6 bg-black' : 'translate-x-1 bg-[#A1A1AA]'
                }`}
              />
            </button>
          </label>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            setFeedback(null);
            try {
              await onChangePassword(newPassword);
              setNewPassword('');
              setFeedback('Password updated.');
            } catch (err) {
              setError(extractApiErrorMessage(err, 'Password update failed.'));
            }
          }}
          className="rounded-2xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-3"
        >
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-white" />
            Update Password
          </h2>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8+ chars, letter & number)"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
            />
            <button
              type="submit"
              disabled={newPassword.length < 8}
              className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
            >
              Change Password
            </button>
          </div>
        </form>

        <div className="rounded-2xl bg-[#111113] border border-[#EF4444]/40 p-5 sm:p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-[#EF4444] flex items-center gap-2">
            <Trash2 className="w-4 h-4" />
            Delete Account
          </h2>
          <p className="text-xs text-[#C4C4CC]">
            Permanently deletes your account, profile, friendships, and messages. Type{' '}
            <code className="font-mono-tabular text-white">DELETE</code> to confirm.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#EF4444]"
            />
            <button
              type="button"
              disabled={deleteConfirm !== 'DELETE'}
              onClick={() => void onDeleteAccount()}
              className="min-h-[44px] px-5 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold disabled:opacity-35 cursor-pointer"
            >
              Permanently Delete
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-[#111113] border border-[#242429] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#C4C4CC]">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-white" />
            Account protection active
          </span>
          <span className="flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-white" />
            {isNativeAndroid() ? 'Android App' : 'Responsive Web'}
          </span>
        </div>
      </div>
    );
  };

  const renderPlayerSearchRow = (player: Profile) => {
    const existing = friendships.find(
      (f) => f.requester_id === player.id || f.addressee_id === player.id
    );
    const isIncoming = existing?.status === 'pending' && existing.addressee_id === profile.id;
    const isOutgoing = existing?.status === 'pending' && existing.requester_id === profile.id;
    const isFriend = existing?.status === 'accepted';
    const isBlocked = existing?.status === 'blocked';

    return (
      <div
        key={player.id}
        className="p-3.5 rounded-2xl bg-[#111113] border border-[#242429] flex items-center justify-between gap-3"
      >
        <button
          type="button"
          onClick={() => onOpenFriendProfile?.(player)}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
        >
          <Avatar
            src={player.avatar_url}
            name={player.display_name}
            shape="circle"
            status={player.status}
            showStatus
            decorationId={player.equipped_decoration_id}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-sm font-semibold text-white truncate">{player.display_name}</p>
              <StaffTeamBadge isStaff={player.is_staff} label={player.staff_badge_label} compact />
              <ProfileTagBadge profile={player} compact />
            </div>
            <p className="text-xs text-[#9E9EA8] truncate">
              {player.username ? `@${player.username}` : STATUS_LABEL[player.status]}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {isFriend && (
            <button
              type="button"
              disabled={friendBusyId === player.id}
              onClick={() => void onStartDm?.(player.id)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#18181C] hover:bg-[#222229] border border-[#2C2C35] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer press-scale"
            >
              <MessageSquare className="w-3.5 h-3.5 text-white" />
              <span>Message</span>
            </button>
          )}
          {isIncoming && existing && (
            <button
              type="button"
              disabled={friendBusyId === existing.id}
              onClick={() => void handleRequestAction(existing.id, 'accepted')}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer"
            >
              Accept
            </button>
          )}
          {isOutgoing && existing && (
            <button
              type="button"
              disabled={friendBusyId === existing.id}
              onClick={() => void handleRequestAction(existing.id, 'cancel')}
              className="min-h-[40px] px-3 rounded-xl bg-[#18181C] border border-[#2C2C35] hover:border-white/40 text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              Pending
            </button>
          )}
          {isBlocked && <span className="text-xs text-[#71717A] px-2">Blocked</span>}
          {!existing && (
            <button
              type="button"
              disabled={friendBusyId === player.id || !onSendFriendRequest}
              onClick={() => void handleSendFriendInvite(player)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {friendBusyId === player.id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              <span>Add Friend</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="h-full smooth-scroll-y bg-[#060607] light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] pb-28 lg:pb-10 relative transition-colors duration-200">
      <AnimatePresence initial={false}>
        {/* ================================================================
            VIEW 1: REBUILT DISCORD-INSPIRED PROFILE OVERVIEW
            ================================================================ */}
        {view === 'overview' && (
          <motion.div
            key="profile-overview"
            initial={reduced ? false : { opacity: 0.94, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="w-full"
          >
            <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-8 space-y-5">
              {/* Profile Header: Wide Banner + Overlapping Circular Avatar + Centered FLICK CHAT Logo + Name + Smaller Username */}
              <section
                aria-label="Profile header"
                className="relative rounded-3xl bg-[#111113] light:bg-white border border-[#242429] light:border-black/10 overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.65)] light:shadow-[0_12px_32px_rgba(0,0,0,0.06)]"
              >
                <ProfileEffectOverlay
                  effectId={activeProfileEffectId}
                  animated={!reduced}
                  active={view === 'overview' && !changeEffectSheetOpen}
                  playOnce={true}
                  durationSec={effectDurationSec}
                  replayKey={effectReplayKey}
                  className="z-[5]"
                />
                <div className="relative w-full h-44 sm:h-56 lg:h-64 bg-[#0A0A0C] light:bg-[#E7E7EC] overflow-hidden">
                  {renderBannerBackground()}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#111113] light:from-white via-black/30 light:via-white/10 to-transparent" />

                  <button
                    type="button"
                    onClick={() => openEditProfile('overview')}
                    aria-label="Edit banner and avatar"
                    title="Edit profile"
                    className="absolute top-3.5 end-3.5 z-30 min-h-[42px] px-3.5 rounded-xl bg-black/80 light:bg-white/90 backdrop-blur-md border border-white/25 light:border-black/15 hover:border-white light:hover:border-black text-xs font-semibold text-white light:text-[#0A0A0A] inline-flex items-center gap-1.5 cursor-pointer press-scale shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="relative z-10 px-5 sm:px-8 pb-6 flex flex-col items-center text-center">
                  {/* Circular Avatar Overlapping Bottom of Banner */}
                  <div className="-mt-14 sm:-mt-16 relative z-10 inline-flex">
                    <div className="rounded-full p-1.5 bg-[#111113] light:bg-white shadow-2xl">
                      <Avatar
                        src={profile.avatar_url}
                        name={profile.display_name}
                        size="2xl"
                        fitWithinPx={188}
                        shape="circle"
                        status={profile.status}
                        showStatus
                        decorationId={activeDecorationId}
                      />
                    </div>
                  </div>

                  {/* Prominent Display Name Directly Below Logo */}
                  <h1
                    className={`${
                      activeDecorationId ? 'mt-9 sm:mt-10' : 'mt-2.5'
                    } font-display text-2xl sm:text-3xl font-bold tracking-tight text-white break-words max-w-full inline-flex flex-wrap items-center justify-center gap-2`}
                  >
                    <span>{profile.display_name}</span>
                    <StaffTeamBadge isStaff={profile.is_staff} label={profile.staff_badge_label} />
                    {showAssignedOfficialTag && <ProfileTagBadge profile={profile} />}
                    {activeOfficialBadge && activeOfficialBadge.source !== 'display_tag' && (
                      <span
                        title={activeOfficialBadge.name}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-white/20 text-[10px] font-bold tracking-wide shrink-0"
                        style={{
                          backgroundColor: activeOfficialBadge.bg_color || '#FFFFFF',
                          color: activeOfficialBadge.text_color || '#0B0B0B',
                        }}
                      >
                        <TagIconGlyph iconKey={activeOfficialBadge.icon_key || 'badge-check'} className="w-3 h-3" />
                        <span>{activeOfficialBadge.name}</span>
                      </span>
                    )}
                    {activeServerBadge && (
                      activeServerBadge.source === 'server_tag' ? (
                        <ServerTagBadge
                          serverId={activeServerBadge.conversation_id ?? activeServerBadge.id}
                          serverName={activeServerBadge.server_name || activeServerBadge.name}
                          label={activeServerBadge.server_tag || activeServerBadge.name}
                          iconKey={activeServerBadge.server_tag_icon_key}
                          iconUrl={activeServerBadge.server_tag_icon_url}
                          bgColor={activeServerBadge.server_tag_bg_color ?? activeServerBadge.bg_color}
                          textColor={activeServerBadge.server_tag_text_color ?? activeServerBadge.text_color}
                          size="lg"
                          sizeConfig={activeServerBadge.server_tag_size_config}
                        />
                      ) : (
                        <span
                          title={activeServerBadge.name}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-white/20 text-[10px] font-bold tracking-wide shrink-0"
                          style={{
                            backgroundColor: activeServerBadge.bg_color || '#16161A',
                            color: activeServerBadge.text_color || '#FFFFFF',
                          }}
                        >
                          <TagIconGlyph iconKey={activeServerBadge.icon_key || 'star'} className="w-3 h-3" />
                          <span>{activeServerBadge.name}</span>
                        </span>
                      )
                    )}
                    {shardsState && shardsState.effectiveTier !== 'free' && (
                      <span
                        title={
                          shardsState.effectiveTier === 'shards'
                            ? 'Shards Subscriber'
                            : 'Shards Basic Subscriber'
                        }
                        className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-300 shrink-0"
                      >
                        <Gem className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </h1>

                  {/* Smaller Subtle Username Directly Underneath Name */}
                  {profile.username && (
                    <p className="mt-0.5 text-xs sm:text-[13px] font-mono-tabular text-[#9E9EA8] tracking-tight">
                      @{profile.username}
                    </p>
                  )}

                  {/* Clean Unboxed Status & Joined Date Metadata (No FLICK-ID, No Pills) */}
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-[#9E9EA8]">
                    <span className="inline-flex items-center gap-1.5 text-[#E4E4E7] font-medium">
                      <span
                        aria-hidden="true"
                        className={`w-2 h-2 rounded-full ${STATUS_DOT_COLOR[profile.status]}`}
                      />
                      <span>{STATUS_LABEL[profile.status]}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Joined{' '}
                      {new Date(profile.created_at || Date.now()).toLocaleDateString(undefined, {
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                </div>
              </section>

              {/* Main Content Grid: Compact Bio (+ Favorite Games) | Friends + Navigation */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Column: Compact Bio & Favorite Games */}
                <div className="lg:col-span-5 space-y-4">
                  <section
                    aria-label="Bio"
                    className="rounded-2xl bg-[#111113] border border-[#242429] p-4 sm:p-5 space-y-1.5"
                  >
                    <h2 className="font-display text-sm font-bold text-white tracking-tight">
                      Bio
                    </h2>
                    {trimmedBio.length > 0 ? (
                      <p className="text-sm text-[#E4E4E7] leading-relaxed whitespace-pre-wrap break-words">
                        {trimmedBio}
                      </p>
                    ) : (
                      <p className="text-xs text-[#71717A]">No bio added</p>
                    )}
                  </section>

                  {profile.favorite_games && profile.favorite_games.length > 0 && (
                    <section
                      aria-label="Favorite Games"
                      className="rounded-2xl bg-[#111113] border border-[#242429] p-4 sm:p-5 space-y-2"
                    >
                      <h2 className="font-display text-sm font-bold text-white tracking-tight flex items-center gap-2">
                        <Gamepad2 className="w-4 h-4 text-[#EF4444]" />
                        <span>Favorite Games</span>
                      </h2>
                      <p className="text-sm text-[#D4D4D8] leading-relaxed">
                        {profile.favorite_games.join(' · ')}
                      </p>
                    </section>
                  )}
                </div>

                {/* Right Column: Dedicated Friends Section + Friend Navigation Boxes */}
                <div className="lg:col-span-7 space-y-3">
                  {/* Dedicated Friends Section (Circular Avatars + Right Arrow -> Opens Friends Page) */}
                  <button
                    type="button"
                    aria-label="Friends section"
                    onClick={() => openFriendsDestination('friends')}
                    className="group w-full text-left rounded-2xl bg-[#111113] hover:bg-[#16161A] border border-[#242429] hover:border-[#DC2626]/60 p-4 sm:p-5 transition-colors duration-150 cursor-pointer press-scale"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-[#DC2626]/15 border border-[#DC2626]/35 text-white flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4" />
                        </div>
                        <div>
                          <h2 className="font-display text-base font-bold text-white leading-tight">
                            Friends
                          </h2>
                          <p className="text-xs text-[#9E9EA8] font-mono-tabular">
                            {acceptedCount === 1
                              ? '1 friend connected'
                              : `${acceptedCount} friends connected`}
                          </p>
                        </div>
                      </div>

                      <span
                        aria-hidden="true"
                        className="w-9 h-9 rounded-xl bg-[#18181C] border border-[#292930] group-hover:border-[#DC2626]/70 text-[#B3B3B3] group-hover:text-white flex items-center justify-center transition-colors shrink-0"
                      >
                        <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </span>
                    </div>

                    <div className="mt-3.5 pt-3.5 border-t border-[#1F1F25]">
                      {acceptedFriends.length > 0 ? (
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center -space-x-2 overflow-visible py-1 px-1">
                            {acceptedFriends.slice(0, 7).map((f) => {
                              const friend = f.peer!;
                              return (
                                <div
                                  key={f.id}
                                  className="rounded-full ring-2 ring-[#111113] shrink-0"
                                  title={friend.display_name}
                                >
                                  <Avatar
                                    src={friend.avatar_url}
                                    name={friend.display_name}
                                    size="sm"
                                    fitWithinPx={54}
                                    shape="circle"
                                    status={friend.status}
                                    showStatus
                                    decorationId={friend.equipped_decoration_id}
                                  />
                                </div>
                              );
                            })}
                          </div>
                          <span className="text-xs text-[#B3B3B3] truncate">
                            {acceptedFriends.length === 1
                              ? acceptedFriends[0].peer!.display_name
                              : `${acceptedFriends[0].peer!.display_name} + ${acceptedFriends.length - 1} more`}
                          </span>
                        </div>
                      ) : acceptedCount > 0 ? (
                        <p className="text-xs text-[#B3B3B3]">
                          Tap to view connected friends
                        </p>
                      ) : (
                        <p className="text-xs text-[#71717A]">
                          No friends yet — tap to view or add friends
                        </p>
                      )}
                    </div>
                  </button>

                  {/* Rounded Navigation Boxes */}
                  <div aria-label="Friends and Navigation" className="space-y-3">
                    <NavBoxCard
                      icon={<UserPlus className="w-5 h-5" />}
                      title="Add Friends"
                      subtitle="Connect with teammates by username"
                      onClick={() => openFriendsDestination('add_friends')}
                    />
                  </div>
                </div>
              </div>

              {/* Dedicated Profile Avatar & Avatar Decoration Section */}
              <section
                aria-label="Your Avatar and Avatar Decoration"
                className="rounded-3xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F1F25] pb-4">
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-white">
                      Your Avatar &amp; Avatar Decoration
                    </h2>
                    <p className="text-xs text-[#9E9EA8]">
                      Customize how your avatar appears across chats, voice rooms, and friends lists.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenShop?.('home', 'inferno_eternal_fire')}
                      className="min-h-[40px] px-4 rounded-full bg-[#18181D] hover:bg-[#222229] border border-[#2D2D36] text-xs font-semibold text-white cursor-pointer press-scale"
                    >
                      Open Fire Aura Shop
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  {/* Your Avatar */}
                  <div className="md:col-span-4 rounded-2xl bg-[#0A0A0C] border border-[#22222A] p-4 flex items-center gap-4">
                    <AnimatedAvatarDecoration
                      avatarUrl={profile.avatar_url}
                      decorationId={activeDecorationId}
                      name={profile.display_name}
                      size={74}
                      fitWithinPx={116}
                      animated={!reduced}
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-wider text-[#8E8E98]">
                        Your Avatar
                      </p>
                      <p className="font-display text-sm font-bold text-white truncate">
                        {profile.display_name}
                      </p>
                      <button
                        type="button"
                        onClick={() => openEditProfile('overview')}
                        className="mt-1.5 text-xs font-semibold text-[#EF4444] hover:text-white cursor-pointer"
                      >
                        Customize Profile →
                      </button>
                    </div>
                  </div>

                  {/* Avatar Decoration */}
                  <div className="md:col-span-5 rounded-2xl bg-[#0A0A0C] border border-[#22222A] p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <AnimatedAvatarDecoration
                        avatarUrl={profile.avatar_url}
                        decorationId={activeDecorationId ?? 'inferno_eternal_fire'}
                        name={profile.display_name}
                        size={60}
                        fitWithinPx={96}
                        animated={!reduced}
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] uppercase tracking-wider text-[#8E8E98]">
                          Avatar Decoration
                        </p>
                        <p className="font-display text-sm font-bold text-white truncate">
                          {activeDecoration ? activeDecoration.name : 'No Decoration Equipped'}
                        </p>
                        <p className="text-xs font-semibold mt-0.5 text-[#EF4444]">
                          {activeDecoration ? 'Equipped' : 'Not Equipped'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setChangeDecorationSheetOpen(true)}
                      className="min-h-[40px] px-4 rounded-full bg-[#18181D] hover:bg-[#DC2626] border border-[#2E2E36] hover:border-[#DC2626] text-xs font-bold text-white cursor-pointer press-scale transition-colors shrink-0"
                    >
                      Change decoration
                    </button>
                  </div>

                  {/* Get More Decorations CTA */}
                  <div className="md:col-span-3 rounded-2xl bg-gradient-to-br from-[#19070A] to-[#0B0B0E] border border-[#DC2626]/45 p-4 flex flex-col justify-between gap-3 h-full">
                    <div className="space-y-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#EF4444]">
                        FIRE AURA
                      </p>
                      <p className="text-xs text-[#C4C4CC]">
                        Equip or unlock the animated Fire Aura ring in the Shop.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenShop?.('home', 'inferno_eternal_fire')}
                      className="w-full min-h-[42px] px-4 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer press-scale shadow-[0_8px_22px_-8px_rgba(220,38,38,0.75)]"
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>Open Shop</span>
                    </button>
                  </div>
                </div>

                {/* New Year 2027 Profile Decoration & Effect Inventory Quick Bar */}
                <div className="pt-4 border-t border-[#1F1F25] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative w-12 h-12 rounded-2xl bg-[#0A0A0C] border border-amber-400/35 flex items-center justify-center shrink-0 overflow-hidden">
                      {activeProfileEffectId ? (
                        <ProfileEffectOverlay
                          effectId={activeProfileEffectId}
                          variant="compact"
                          animated={!reduced}
                        />
                      ) : null}
                      <Sparkles className="relative z-10 w-5 h-5 text-amber-300" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-white truncate">
                        New Year 2027 Inventory
                      </p>
                      <p className="text-xs text-[#9E9EA8] truncate">
                        {NEW_YEAR_2027_DECORATIONS.filter((d) => ownedDecorationIds.includes(d.id)).length}/{NEW_YEAR_2027_DECORATIONS.length} Decorations ·{' '}
                        {NEW_YEAR_2027_EFFECTS.filter((e) => ownedProfileEffectIds.includes(e.id)).length}/{NEW_YEAR_2027_EFFECTS.length} Effects
                        {activeProfileEffect ? ` · Active: ${activeProfileEffect.name}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setChangeEffectSheetOpen(true)}
                      className="min-h-[40px] px-4 rounded-full bg-[#18181D] hover:bg-[#222229] border border-amber-300/35 text-xs font-semibold text-amber-200 cursor-pointer press-scale"
                    >
                      Change Effect
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenShop?.('effects')}
                      className="min-h-[40px] px-4 rounded-full bg-amber-300 hover:bg-amber-200 text-black text-xs font-bold cursor-pointer press-scale"
                    >
                      2027 Collection
                    </button>
                  </div>
                </div>
              </section>

              {/* Shards Subscription & Gift History */}
              <section
                aria-label="Shards membership and gifts"
                className="rounded-2xl bg-[#111113] border border-[#242429] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center text-sky-400 shrink-0">
                      <Gem className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-display text-sm font-bold text-white">
                        {shardsState?.effectiveTier === 'shards'
                          ? 'Shards Active'
                          : shardsState?.effectiveTier === 'basic'
                          ? 'Shards Basic Active'
                          : 'Shards Membership'}
                      </h2>
                      <p className="text-xs text-[#9E9EA8]">
                        {shardsState?.effectiveTier && shardsState.effectiveTier !== 'free'
                          ? `Upload limit: ${shardsState.uploadLimitLabel}${
                              shardsState.subscription.expires_at
                                ? ` · Valid until ${new Date(
                                    shardsState.subscription.expires_at
                                  ).toLocaleDateString()}`
                                : ''
                            }`
                          : 'Free plan · 100 MB upload limit'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenShards?.()}
                    className="min-h-[40px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/45 text-sky-200 text-xs font-bold cursor-pointer press-scale"
                  >
                    {shardsState?.effectiveTier && shardsState.effectiveTier !== 'free'
                      ? 'Manage Shards'
                      : 'Explore Shards'}
                  </button>
                </div>

              </section>

              {/* Gift History (Sent & Received Tabs) */}
              {(() => {
                const combinedGifts = dedupeById([
                  ...gifts,
                  ...(shardsState?.gifts ?? []),
                ]);
                const pendingCount = combinedGifts.filter(
                  (g) => g.recipient_id === profile.id && g.status === 'pending'
                ).length;

                return (
                  <section
                    aria-label="Gift History"
                    className="rounded-2xl bg-[#111113] border border-white/25 p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-[14px] bg-black border border-white/60 flex items-center justify-center text-white shrink-0">
                          <Gift className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                            <span>Gift History</span>
                            {pendingCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-white text-black font-mono-tabular text-[10px] font-bold">
                                {pendingCount} pending
                              </span>
                            )}
                          </h2>
                          <p className="text-xs text-[#9E9EA8]">
                            View Received &amp; Sent gifts or claim new surprises
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setGiftHistoryOpen(true)}
                        className="min-h-[38px] px-3.5 rounded-[14px] bg-black hover:bg-[#1C1C1C] border border-white/35 text-xs font-semibold text-white cursor-pointer press-scale"
                      >
                        Open Full History
                      </button>
                    </div>

                    <GiftHistoryPanel
                      currentUserId={profile.id}
                      gifts={combinedGifts}
                      catalog={shopCatalog}
                      reducedMotion={reduced}
                      onReceiveGift={onReceiveGift}
                      onOpenPopupForGift={onOpenGiftPopup}
                    />
                  </section>
                );
              })()}

              {feedback && (
                <div className="p-3.5 rounded-2xl bg-[#18181C] border border-white/20 text-xs text-white text-center">
                  {feedback}
                </div>
              )}
              {error && (
                <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/50 text-xs text-[#EF4444] text-center">
                  {error}
                </div>
              )}
            </div>

            {/* Compact Discord-Inspired Floating Navigation Bar (Coins, Shop, Shards, Settings) */}
            <div className={`fixed bottom-[calc(4.85rem+env(safe-area-inset-bottom))] lg:bottom-6 left-0 right-0 z-30 max-w-md mx-auto px-4 pointer-events-none transition-all duration-300 ${
              isScrolledDown ? 'opacity-0 translate-y-6 pointer-events-none' : 'opacity-100 translate-y-0'
            }`}>
              <AnimatePresence>
                {comingSoonFeature && (
                  <motion.div
                    key={comingSoonFeature}
                    role="status"
                    initial={reduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: 4 }}
                    transition={{ duration: reduced ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-auto mb-2 px-3.5 py-2 rounded-xl bg-[#141418]/95 backdrop-blur-xl border border-[#DC2626]/50 text-xs text-white flex items-center justify-between gap-2 shadow-xl"
                  >
                    <span className="font-medium">
                      {comingSoonFeature} — Coming Soon
                    </span>
                    <button
                      type="button"
                      onClick={() => setComingSoonFeature(null)}
                      aria-label="Close Coming Soon notice"
                      className="text-[#9E9EA8] hover:text-white cursor-pointer p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <nav
                aria-label="Profile floating navigation"
                className="pointer-events-auto rounded-full bg-[#101014]/95 backdrop-blur-xl border border-[#2A2A34] shadow-[0_16px_40px_rgba(0,0,0,0.85)] p-1.5"
              >
                <div className="grid grid-cols-4 gap-1 items-center">
                  <button
                    type="button"
                    onClick={() => (onOpenCoinCenter ? onOpenCoinCenter() : onOpenShop?.('home'))}
                    aria-label="Open Coin Center"
                    className="min-h-[48px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-medium whitespace-nowrap transition-all duration-150 press-scale cursor-pointer text-white/90 hover:text-white hover:bg-[#1B1B22]"
                  >
                    <Coins className="w-[18px] h-[18px] text-amber-400" />
                    <span className="font-mono-tabular">{formatCoins(effectiveCoins)} Coins</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenShop?.('home')}
                    className="min-h-[48px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-semibold whitespace-nowrap transition-all duration-150 press-scale cursor-pointer bg-[#DC2626] hover:bg-[#EF4444] text-white shadow-[0_6px_18px_-6px_rgba(220,38,38,0.85)]"
                  >
                    <ShoppingBag className="w-[18px] h-[18px] text-white" />
                    <span>Shop</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenShards) {
                        onOpenShards();
                      } else {
                        setComingSoonFeature('Shards');
                      }
                    }}
                    className="min-h-[48px] rounded-full flex flex-col items-center justify-center gap-1 px-2 text-[11px] font-medium whitespace-nowrap transition-all duration-150 press-scale cursor-pointer text-white/90 hover:text-white hover:bg-sky-500/15"
                  >
                    <Gem className="w-[18px] h-[18px] text-sky-400" />
                    <span>Shards</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openSettings(
                        typeof window !== 'undefined' && window.innerWidth < 1024
                          ? null
                          : 'account'
                      )
                    }
                    className="min-h-[48px] rounded-full flex flex-col items-center justify-center gap-1 px-2 text-[11px] font-medium text-white/90 hover:text-white hover:bg-[#1B1B22] whitespace-nowrap transition-all duration-150 press-scale cursor-pointer"
                  >
                    <Settings className="w-[18px] h-[18px]" />
                    <span>Settings</span>
                  </button>
                </div>
              </nav>
            </div>
          </motion.div>
        )}

        {/* ================================================================
            SUB-VIEW: FRIENDS LIST
            ================================================================ */}
        {view === 'friends' && (
          <motion.div
            key="profile-friends"
            initial={reduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-2xl mx-auto px-4 sm:px-6 py-5 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111113] border border-[#242429] hover:border-white/40 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
              >
                <ArrowLeft className="w-4 h-4 text-white" />
                <span>Profile</span>
              </button>

              <h1 className="font-display text-lg font-bold text-white">
                Friends ({acceptedFriends.length})
              </h1>

              <BrandLogo size="sm" showWordmark={false} />
            </div>

            {friendError && (
              <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/50 text-xs text-[#EF4444]">
                {friendError}
              </div>
            )}

            {acceptedFriends.length === 0 ? (
              <div className="rounded-2xl bg-[#111113] border border-[#242429] p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#18181C] border border-[#2A2A32] text-white flex items-center justify-center mx-auto">
                  <Users className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-display text-base font-bold text-white">No friends yet</p>
                  <p className="text-xs text-[#9E9EA8] mt-1">
                    Find players by username or display name to start chatting.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openFriendsDestination('add_friends')}
                  className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer press-scale"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Add Friends</span>
                </button>
              </div>
            ) : (
              (() => {
                const q = friendsListFilter.trim().toLowerCase();
                const visibleList = q
                  ? acceptedFriends.filter((f) => {
                      const p = f.peer;
                      return Boolean(
                        p?.display_name.toLowerCase().includes(q) ||
                          p?.username?.toLowerCase().includes(q)
                      );
                    })
                  : acceptedFriends;
                return (
                  <div className="space-y-3">
                    {acceptedFriends.length > 6 && (
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#71717A] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={friendsListFilter}
                          onChange={(e) => {
                            setFriendsListFilter(e.target.value);
                            setVisibleFriendsCount(40);
                          }}
                          placeholder="Filter friends by name or @username..."
                          className="w-full min-h-[42px] ps-10 pe-3 rounded-xl bg-[#111113] border border-[#242429] text-xs text-white placeholder:text-[#71717A] focus:outline-none focus:border-white/40"
                        />
                      </div>
                    )}
                    <div className="space-y-2.5">
                      {visibleList.slice(0, visibleFriendsCount).map((f) => {
                        const friend = f.peer!;
                        return (
                          <div
                            key={f.id}
                            className="p-3.5 rounded-2xl bg-[#111113] border border-[#242429] flex items-center justify-between gap-3"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenFriendProfile?.(friend)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <Avatar
                                src={friend.avatar_url}
                                name={friend.display_name}
                                shape="circle"
                                status={friend.status}
                                showStatus
                                decorationId={friend.equipped_decoration_id}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <p className="text-sm font-semibold text-white truncate">
                                    {friend.display_name}
                                  </p>
                                  <StaffTeamBadge
                                    isStaff={friend.is_staff}
                                    label={friend.staff_badge_label}
                                    compact
                                  />
                                  <ProfileTagBadge profile={friend} compact />
                                </div>
                                <p className="text-xs text-[#9E9EA8] truncate">
                                  {friend.username ? `@${friend.username}` : STATUS_LABEL[friend.status]}
                                </p>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => void onStartDm?.(friend.id)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-[#18181C] hover:bg-[#222229] border border-[#2C2C35] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer press-scale shrink-0"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-white" />
                              <span>Message</span>
                            </button>
                          </div>
                        );
                      })}
                      {visibleList.length > visibleFriendsCount && (
                        <button
                          type="button"
                          onClick={() => setVisibleFriendsCount((n) => n + 40)}
                          className="w-full min-h-[42px] rounded-xl bg-[#16161B] border border-[#2A2A32] hover:border-white/35 text-xs font-semibold text-white cursor-pointer"
                        >
                          Show more ({visibleList.length - visibleFriendsCount} remaining)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()
            )}
          </motion.div>
        )}

        {/* ================================================================
            SUB-VIEW: FRIEND REQUESTS
            ================================================================ */}
        {view === 'requests' && (
          <motion.div
            key="profile-requests"
            initial={reduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-2xl mx-auto px-4 sm:px-6 py-5 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111113] border border-[#242429] hover:border-white/40 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
              >
                <ArrowLeft className="w-4 h-4 text-white" />
                <span>Profile</span>
              </button>

              <h1 className="font-display text-lg font-bold text-white">Friend Requests</h1>

              <BrandLogo size="sm" showWordmark={false} />
            </div>

            {friendFeedback && (
              <div className="p-3.5 rounded-2xl bg-[#18181C] border border-white/20 text-xs text-white">
                {friendFeedback}
              </div>
            )}
            {friendError && (
              <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/50 text-xs text-[#EF4444]">
                {friendError}
              </div>
            )}

            <div className="space-y-4">
              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold text-[#9E9EA8]">
                  Incoming ({incomingRequests.length})
                </h2>
                {incomingRequests.length === 0 ? (
                  <p className="text-xs text-[#71717A] p-4 rounded-2xl bg-[#111113] border border-[#242429]">
                    No incoming friend requests.
                  </p>
                ) : (
                  incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3.5 rounded-2xl bg-[#111113] border border-[#242429] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          src={req.peer?.avatar_url}
                          name={req.peer?.display_name || 'Player'}
                          shape="circle"
                          decorationId={req.peer?.equipped_decoration_id}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {req.peer?.display_name}
                            </p>
                            <StaffTeamBadge
                              isStaff={req.peer?.is_staff}
                              label={req.peer?.staff_badge_label}
                              compact
                            />
                            <ProfileTagBadge profile={req.peer} compact />
                          </div>
                          {req.peer?.username && (
                            <p className="text-xs font-mono-tabular text-[#9E9EA8] truncate">
                              @{req.peer.username}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={friendBusyId === req.id}
                          onClick={() => void handleRequestAction(req.id, 'accepted')}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Accept</span>
                        </button>
                        <button
                          type="button"
                          disabled={friendBusyId === req.id}
                          onClick={() => void handleRequestAction(req.id, 'declined')}
                          aria-label="Decline request"
                          className="min-h-[40px] min-w-[40px] rounded-xl bg-[#18181C] border border-[#2C2C35] hover:border-white/40 text-[#B3B3B3] hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold text-[#9E9EA8]">
                  Outgoing ({outgoingRequests.length})
                </h2>
                {outgoingRequests.length === 0 ? (
                  <p className="text-xs text-[#71717A] p-4 rounded-2xl bg-[#111113] border border-[#242429]">
                    No pending outgoing friend requests.
                  </p>
                ) : (
                  outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3.5 rounded-2xl bg-[#111113] border border-[#242429] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          src={req.peer?.avatar_url}
                          name={req.peer?.display_name || 'Player'}
                          shape="circle"
                          decorationId={req.peer?.equipped_decoration_id}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {req.peer?.display_name}
                            </p>
                            <StaffTeamBadge
                              isStaff={req.peer?.is_staff}
                              label={req.peer?.staff_badge_label}
                              compact
                            />
                            <ProfileTagBadge profile={req.peer} compact />
                          </div>
                          {req.peer?.username && (
                            <p className="text-xs font-mono-tabular text-[#9E9EA8] truncate">
                              @{req.peer.username}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={friendBusyId === req.id}
                        onClick={() => void handleRequestAction(req.id, 'cancel')}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#18181C] border border-[#2C2C35] hover:border-white/40 text-xs font-semibold text-[#B3B3B3] hover:text-white cursor-pointer shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* ================================================================
            SUB-VIEW: ADD FRIENDS / FIND FRIENDS
            ================================================================ */}
        {(view === 'add_friends' || view === 'find_friends') && (
          <motion.div
            key={`profile-${view}`}
            initial={reduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-2xl mx-auto px-4 sm:px-6 py-5 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111113] border border-[#242429] hover:border-white/40 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
              >
                <ArrowLeft className="w-4 h-4 text-white" />
                <span>Profile</span>
              </button>

              <h1 className="font-display text-lg font-bold text-white">
                {view === 'add_friends' ? 'Add Friends' : 'Find Friends'}
              </h1>

              <BrandLogo size="sm" showWordmark={false} />
            </div>

            <form onSubmit={handleSearchPlayers} className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={friendSearchQuery}
                  onChange={(e) => setFriendSearchQuery(e.target.value)}
                  placeholder="Search by username..."
                  className="w-full min-h-[46px] pl-10 pr-3.5 rounded-2xl bg-[#111113] border border-[#242429] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
                />
              </div>
              <button
                type="submit"
                disabled={friendSearching || !friendSearchQuery.trim()}
                className="min-h-[46px] px-5 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                {friendSearching ? 'Searching...' : 'Search'}
              </button>
            </form>

            {friendFeedback && (
              <div className="p-3.5 rounded-2xl bg-[#18181C] border border-white/20 text-xs text-white">
                {friendFeedback}
              </div>
            )}
            {friendError && (
              <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/50 text-xs text-[#EF4444]">
                {friendError}
              </div>
            )}

            {friendSearchResults.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold text-[#9E9EA8]">
                  Search Results ({friendSearchResults.length})
                </h2>
                {friendSearchResults.map(renderPlayerSearchRow)}
              </div>
            )}

            {view === 'add_friends' && discoverablePlayers.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h2 className="text-xs font-semibold text-[#9E9EA8]">
                  Players on FLICK CHAT
                </h2>
                {discoverablePlayers.slice(0, 8).map(renderPlayerSearchRow)}
              </div>
            )}
          </motion.div>
        )}

        {/* ================================================================
            VIEW 2: EDIT PROFILE (NO username field, NO FLICK-ID)
            ================================================================ */}
        {view === 'edit' && (
          <motion.div
            key="profile-edit"
            initial={reduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-2xl mx-auto px-4 sm:px-6 py-5 space-y-6"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setFeedback(null);
                  setView(editReturnTo);
                }}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111113] border border-[#242429] hover:border-white/40 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
              >
                <ArrowLeft className="w-4 h-4 text-white" />
                {editReturnTo === 'settings' ? 'Back to Settings' : 'Back to Profile'}
              </button>

              <h1 className="font-display text-lg font-bold text-white">Edit Profile</h1>

              <BrandLogo size="sm" showWordmark={false} />
            </div>

            {feedback && (
              <div className="p-3.5 rounded-2xl bg-[#18181C] border border-white/20 text-xs text-white">
                {feedback}
              </div>
            )}
            {error && (
              <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/50 text-xs text-[#EF4444]">
                {error}
              </div>
            )}

            {/* Section 1: User Banner (Upload, Live Preview, Save Changes) */}
            <section
              aria-label="User Banner"
              className="rounded-3xl bg-[#111113] border border-[#242429] overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-[#1F1F25] flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">User Banner</h2>
                  <p className="text-[11px] text-[#8E8E98]">
                    Upload and preview your profile banner before saving.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="min-h-[38px] px-3.5 rounded-xl bg-[#18181D] hover:bg-[#222229] border border-[#2D2D36] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer press-scale">
                    <ImagePlus className="w-3.5 h-3.5 text-[#EF4444]" />
                    <span>Upload Banner</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingBanner}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) stageBannerFile(f);
                      }}
                    />
                  </label>
                  {stagedBannerFile && (
                    <button
                      type="button"
                      disabled={uploadingBanner}
                      onClick={() => void handleSaveStagedBanner()}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer press-scale disabled:opacity-50"
                    >
                      {uploadingBanner ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>Save Changes</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="relative h-36 sm:h-44 bg-[#0A0A0C] overflow-hidden">
                {renderBannerBackground(true)}
                <div className="absolute inset-0 bg-black/25" />
                {stagedBannerFile && (
                  <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/80 border border-[#DC2626]/60 text-[11px] font-semibold text-white">
                    Previewing new banner
                  </span>
                )}
              </div>
            </section>

            {/* Section 2: Logo / Avatar + Equipped Decoration + Select Profile Avatar */}
            <section
              aria-label="Logo and Avatar"
              className="rounded-3xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">Logo / Avatar</h2>
                  <p className="text-[11px] text-[#8E8E98]">
                    Your current avatar and equipped decoration across FLICK CHAT.
                  </p>
                </div>
                {activeDecoration && (
                  <span className="text-xs font-semibold text-[#EF4444]">
                    {activeDecoration.name}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-5 pt-1">
                <div className="flex items-center gap-4">
                  <AnimatedAvatarDecoration
                    avatarUrl={profile.avatar_url}
                    decorationId={activeDecorationId}
                    name={displayName || profile.display_name}
                    size={96}
                    fitWithinPx={148}
                    animated={!reduced}
                  />
                  <div className="space-y-1">
                    <p className="font-display text-base font-bold text-white">
                      {displayName || profile.display_name}
                    </p>
                    <p className="text-xs text-[#9E9EA8]">
                      {activeDecoration
                        ? `Equipped: ${activeDecoration.name}`
                        : 'No avatar decoration equipped'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={openSelectAvatarModal}
                    className="flex-1 sm:flex-initial min-h-[42px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer press-scale"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Select Profile Avatar</span>
                  </button>

                  <label className="flex-1 sm:flex-initial min-h-[42px] px-4 rounded-xl bg-[#18181D] hover:bg-[#222229] border border-[#2D2D36] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer press-scale">
                    {uploadingAvatar ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>Edit Avatar</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingAvatar}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleAvatarFile(f);
                      }}
                    />
                  </label>
                </div>
              </div>

              {isNativeAndroid() && (
                <button
                  type="button"
                  onClick={async () => {
                    const file = await pickNativeImageAsFile();
                    if (file) await handleAvatarFile(file);
                  }}
                  className="text-xs font-medium text-white hover:underline cursor-pointer"
                >
                  Pick Avatar from Android Camera / Gallery
                </button>
              )}
            </section>

            {/* Edit Profile Form (strictly NO username field & NO FLICK-ID) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void persistProfile({ returnTo: editReturnTo });
              }}
              className="rounded-3xl bg-[#111113] border border-[#242429] p-5 sm:p-6 space-y-4"
            >
              <div>
                <label htmlFor="edit-display-name" className="block text-xs text-[#C4C4CC] mb-1.5">
                  Display Name
                </label>
                <input
                  id="edit-display-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={32}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your display name"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="edit-status" className="block text-xs text-[#C4C4CC] mb-1.5">
                    Online Status
                  </label>
                  <select
                    id="edit-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as UserStatus)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white focus:outline-none focus:border-[#DC2626]"
                  >
                    <option value="online">Online</option>
                    <option value="away">Away</option>
                    <option value="dnd">Do Not Disturb</option>
                    <option value="offline">Offline</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="edit-games" className="block text-xs text-[#C4C4CC] mb-1.5">
                    Favorite Games
                  </label>
                  <input
                    id="edit-games"
                    type="text"
                    value={gamesText}
                    onChange={(e) => setGamesText(e.target.value)}
                    placeholder="Valorant, CS2, Apex"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="edit-bio" className="text-xs text-[#C4C4CC]">
                    Bio
                  </label>
                  <span className="font-mono-tabular text-[11px] text-[#71717A]">
                    {bio.length}/240
                  </span>
                </div>
                <textarea
                  id="edit-bio"
                  rows={4}
                  maxLength={240}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Write a short bio..."
                  className="w-full p-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setView(editReturnTo)}
                  className="min-h-[44px] px-5 rounded-xl bg-[#18181C] border border-[#2C2C35] text-xs font-semibold text-[#C4C4CC] hover:text-white cursor-pointer press-scale"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || displayName.trim().length < 2}
                  className="min-h-[44px] px-6 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer press-scale"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>

            {/* Customization Section at the BOTTOM of Edit Profile (4 Full-Width Navigation Cards) */}
            <section
              aria-label="Profile Customization Settings"
              className="space-y-4 pt-1 pb-4"
            >
              {/* 1. Avatar Decoration (opens Change Avatar Decoration picker sheet) */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#A1A1AA] px-1">
                  Avatar Decoration
                </p>
                <button
                  type="button"
                  onClick={() => setChangeDecorationSheetOpen(true)}
                  className="group w-full min-h-[64px] px-4 py-3 rounded-2xl bg-[#111114] hover:bg-[#17171C] border border-[#26262E] hover:border-[#DC2626]/60 flex items-center justify-between gap-3.5 transition-colors cursor-pointer press-scale text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#0A0A0D] border border-[#24242C] flex items-center justify-center shrink-0 overflow-visible">
                      {activeDecorationId ? (
                        <AnimatedAvatarDecoration
                          avatarUrl={profile.avatar_url}
                          centerMode="transparent"
                          decorationId={activeDecorationId}
                          name={activeDecoration?.name ?? 'Avatar Decoration'}
                          size={28}
                          fitWithinPx={36}
                          animated={!reduced}
                        />
                      ) : (
                        <Ban className="w-5 h-5 text-[#8E8E98]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-white truncate">
                        {activeDecoration ? activeDecoration.name : 'None'}
                      </span>
                      <span className="block text-[11px] text-[#8E8E98]">
                        {activeDecoration
                          ? 'Tap to change or remove'
                          : 'Tap to equip or browse Shop'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#8E8E98] group-hover:text-white transition-colors shrink-0" />
                </button>
              </div>

              {/* 2. Profile Effect */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#A1A1AA] px-1">
                  Profile Effect
                </p>
                <button
                  type="button"
                  onClick={() => setChangeEffectSheetOpen(true)}
                  className="group w-full min-h-[64px] px-4 py-3 rounded-2xl bg-[#111114] hover:bg-[#17171C] border border-[#26262E] hover:border-[#DC2626]/60 flex items-center justify-between gap-3.5 transition-colors cursor-pointer press-scale text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative w-10 h-10 rounded-xl bg-[#0A0A0D] border border-[#24242C] flex items-center justify-center shrink-0 overflow-hidden">
                      {activeProfileEffect ? (
                        <>
                          <ProfileEffectOverlay
                            effectId={activeProfileEffect.id}
                            variant="compact"
                            animated={!reduced}
                          />
                          <Sparkles
                            className="relative z-10 w-4 h-4"
                            style={{ color: activeProfileEffect.accent_color || '#EF4444' }}
                          />
                        </>
                      ) : (
                        <Ban className="w-5 h-5 text-[#8E8E98]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-white truncate">
                        {activeProfileEffect ? activeProfileEffect.name : 'None'}
                      </span>
                      <span className="block text-[11px] text-[#8E8E98]">
                        {activeProfileEffect
                          ? `${activeProfileEffect.rarity} · Tap to change`
                          : 'Tap to equip or browse Shop'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#8E8E98] group-hover:text-white transition-colors shrink-0" />
                </button>
              </div>

              {/* 3. Profile Frame */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#A1A1AA] px-1">
                  Profile Frame
                </p>
                <button
                  type="button"
                  onClick={() => setEditComingSoonRow('Profile Frame')}
                  className="group w-full min-h-[64px] px-4 py-3 rounded-2xl bg-[#111114] hover:bg-[#16161B] border border-[#26262E] hover:border-[#34343F] flex items-center justify-between gap-3.5 transition-colors cursor-pointer press-scale text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#0A0A0D] border border-[#24242C] flex items-center justify-center text-[#8E8E98] shrink-0">
                      <Ban className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-white">None</span>
                      {editComingSoonRow === 'Profile Frame' && (
                        <span className="block text-[11px] text-[#EF4444]">
                          Profile Frame — Coming Soon
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#8E8E98] group-hover:text-white transition-colors shrink-0" />
                </button>
              </div>

              {/* 4. Nameplate */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#A1A1AA] px-1">
                  Nameplate
                </p>
                <button
                  type="button"
                  onClick={() => setEditComingSoonRow('Nameplate')}
                  className="group w-full min-h-[64px] px-4 py-3 rounded-2xl bg-[#111114] hover:bg-[#16161B] border border-[#26262E] hover:border-[#34343F] flex items-center justify-between gap-3.5 transition-colors cursor-pointer press-scale text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#0A0A0D] border border-[#24242C] flex items-center justify-center text-[#8E8E98] shrink-0">
                      <Ban className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-white">None</span>
                      {editComingSoonRow === 'Nameplate' && (
                        <span className="block text-[11px] text-[#EF4444]">
                          Nameplate — Coming Soon
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#8E8E98] group-hover:text-white transition-colors shrink-0" />
                </button>
              </div>

              {/* 5. Official Badges (Owner-assigned only — directly below Nameplate) */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#A1A1AA] px-1">
                  Official Badges
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setBadgesError(null);
                    setBadgeSheetMode('official');
                  }}
                  className="group w-full min-h-[64px] px-4 py-3 rounded-2xl bg-[#111114] hover:bg-[#16161B] border border-[#26262E] hover:border-[#34343F] flex items-center justify-between gap-3.5 transition-colors cursor-pointer press-scale text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {activeOfficialBadge ? (
                      <div
                        className="w-10 h-10 rounded-xl border border-white/15 flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: activeOfficialBadge.bg_color || '#FFFFFF',
                          color: activeOfficialBadge.text_color || '#0B0B0B',
                        }}
                      >
                        <TagIconGlyph iconKey={activeOfficialBadge.icon_key || 'badge-check'} className="w-5 h-5" />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[#0A0A0D] border border-[#24242C] flex items-center justify-center text-[#8E8E98] shrink-0">
                        <ShieldCheck className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-white truncate">
                        {activeOfficialBadge ? activeOfficialBadge.name : 'None'}
                      </span>
                      <span className="block text-[11px] text-[#8E8E98] truncate">
                        {activeOfficialBadge
                          ? activeOfficialBadge.description || 'Assigned by FLICK CHAT'
                          : officialBadges.length > 0
                          ? `${officialBadges.length} official badge${officialBadges.length === 1 ? '' : 's'} available`
                          : 'Assigned exclusively by the owner'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#8E8E98] group-hover:text-white transition-colors shrink-0" />
                </button>
              </div>

              {/* 6. Server Badges (Server-earned — directly below Official Badges) */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#A1A1AA] px-1">
                  Server Badges
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setBadgesError(null);
                    setBadgeSheetMode('server');
                  }}
                  className="group w-full min-h-[64px] px-4 py-3 rounded-2xl bg-[#111114] hover:bg-[#16161B] border border-[#26262E] hover:border-[#34343F] flex items-center justify-between gap-3.5 transition-colors cursor-pointer press-scale text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {activeServerBadge ? (
                      activeServerBadge.source === 'server_tag' ? (
                        <div className="w-12 h-12 rounded-2xl bg-[#0A0A0D] border border-white/15 flex items-center justify-center shrink-0 overflow-hidden p-1.5">
                          {activeServerBadge.server_tag_icon_url ? (
                            <ServerIcon
                              serverId={activeServerBadge.conversation_id ?? activeServerBadge.id}
                              serverName={activeServerBadge.server_name || activeServerBadge.name}
                              customIconUrl={activeServerBadge.server_tag_icon_url}
                              presetIconKey={activeServerBadge.server_tag_icon_key}
                              className="w-full h-full flex items-center justify-center"
                            />
                          ) : (
                            <ServerTagBadge
                              serverId={activeServerBadge.conversation_id ?? activeServerBadge.id}
                              serverName={activeServerBadge.server_name || activeServerBadge.name}
                              label={activeServerBadge.server_tag || activeServerBadge.name}
                              iconKey={activeServerBadge.server_tag_icon_key}
                              iconUrl={null}
                              bgColor={activeServerBadge.server_tag_bg_color ?? activeServerBadge.bg_color}
                              textColor={activeServerBadge.server_tag_text_color ?? activeServerBadge.text_color}
                              size="md"
                              sizeConfig={activeServerBadge.server_tag_size_config}
                              className="!px-0 !py-0 !border-0 !bg-transparent"
                            />
                          )}
                        </div>
                      ) : (
                        <div
                          className="w-10 h-10 rounded-xl border border-white/15 flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: activeServerBadge.bg_color || '#16161A',
                            color: activeServerBadge.text_color || '#FFFFFF',
                          }}
                        >
                          <TagIconGlyph iconKey={activeServerBadge.icon_key || 'star'} className="w-5 h-5" />
                        </div>
                      )
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[#0A0A0D] border border-[#24242C] flex items-center justify-center text-[#8E8E98] shrink-0">
                        <Sparkles className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-white truncate">
                        {activeServerBadge ? activeServerBadge.name : 'None'}
                      </span>
                      <span className="block text-[11px] text-[#8E8E98] truncate">
                        {activeServerBadge
                          ? `${activeServerBadge.server_name ? `${activeServerBadge.server_name} · ` : ''}${activeServerBadge.description || 'Server badge'}`
                          : serverBadges.length > 0
                          ? `${serverBadges.length} server badge${serverBadges.length === 1 ? '' : 's'} available`
                          : 'Join a server with a configured Server Tag'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#8E8E98] group-hover:text-white transition-colors shrink-0" />
                </button>
              </div>

              {(onOpenShayari || onOpenShorts) && (
                <div className="pt-3 border-t border-white/10 space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#B8B8C2]">
                    Explore Content
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {onOpenShayari && (
                      <button
                        type="button"
                        onClick={onOpenShayari}
                        className="min-h-[54px] px-3.5 rounded-2xl bg-[#111111] border border-white/20 hover:border-white text-white flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                      >
                        <Feather className="w-4 h-4 text-white shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-xs font-bold truncate">Shayari</span>
                          <span className="block text-[10px] text-[#9A9A9A] truncate">Poetry &amp; Quotes</span>
                        </div>
                      </button>
                    )}
                    {onOpenShorts && (
                      <button
                        type="button"
                        onClick={onOpenShorts}
                        className="min-h-[54px] px-3.5 rounded-2xl bg-[#111111] border border-white/20 hover:border-white text-white flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                      >
                        <Clapperboard className="w-4 h-4 text-white shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-xs font-bold truncate">Shorts</span>
                          <span className="block text-[10px] text-[#9A9A9A] truncate">Vertical Videos</span>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <BadgeSelectorSheet
              open={badgeSheetMode !== null}
              mode={badgeSheetMode || 'official'}
              officialBadges={officialBadges}
              serverBadges={serverBadges}
              equippedId={
                badgeSheetMode === 'server' ? equippedServerBadgeId : equippedOfficialBadgeId
              }
              loading={
                badgesLoading &&
                (badgeSheetMode === 'server'
                  ? serverBadges.length === 0
                  : officialBadges.length === 0)
              }
              saving={badgesSaving}
              error={badgesError}
              reducedMotion={reduced}
              onClose={() => setBadgeSheetMode(null)}
              onRetry={() => void loadUserBadges(true)}
              onEquip={(id) =>
                badgeSheetMode ? handleEquipBadge(badgeSheetMode, id) : Promise.resolve()
              }
            />
          </motion.div>
        )}

        {/* ================================================================
            VIEW 3: SETTINGS SCREEN (PREMIUM PURE BLACK MONOCHROME REBUILD)
            ================================================================ */}
        {view === 'settings' && (
          <motion.div
            key="profile-settings"
            initial={reduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="min-h-full bg-black text-white"
          >
            <Suspense fallback={<FullViewSkeleton />}>
              <SettingsSystem
                profile={profile}
                blockedFriendships={blockedFriendships}
                motionPrefs={motionPrefs}
                shardsState={shardsState}
                initialPage={
                  settingsTab === 'account'
                    ? ('account-info' as SettingsPageId)
                    : settingsTab === 'privacy' || settingsTab === 'security'
                    ? ('security-privacy' as SettingsPageId)
                    : settingsTab === 'notifications'
                    ? ('notifications' as SettingsPageId)
                    : settingsTab === 'appearance'
                    ? ('appearance' as SettingsPageId)
                    : 'main'
                }
                onClose={() => setView('overview')}
                onProfileUpdated={(updated) => {
                  onProfileUpdated?.(updated);
                }}
                onUpdateMotionPrefs={onUpdateMotionPrefs}
                onSaveCountry={async (country, countryCode) => {
                  if (onSaveCountry) {
                    await onSaveCountry(country, countryCode);
                  }
              }}
              onSavePrivacy={async (nextPrivacy, nextShowOnline) => {
                setPrivacyProfile(nextPrivacy);
                setShowOnlineStatus(nextShowOnline);
                const updated = await saveUserPreferencesFast(profile.id, {
                  privacy_profile: nextPrivacy,
                  show_online_status: nextShowOnline,
                });
                if (updated) onProfileUpdated?.(updated);
              }}
              onSaveNotificationPrefs={async (nextPrefs) => {
                setNotifPrefs(nextPrefs);
                const updated = await saveUserPreferencesFast(profile.id, {
                  notification_prefs: nextPrefs,
                });
                if (updated) onProfileUpdated?.(updated);
              }}
              onSavePushToken={onSavePushToken}
              onChangePassword={onChangePassword}
              onUnblockUser={onUnblockUser}
              onOpenShards={onOpenShards}
              onOpenFriends={() => setView('friends')}
              onOpenGroups={onOpenGroups}
              onOpenOwnerPanel={() => setShowOwnerPanel(true)}
              onOpenSwitchAccount={() => setShowSwitchAccount(true)}
              onRequestLogout={() => setLogoutConfirmOpen(true)}
                onDeleteAccount={onDeleteAccount}
              />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================================================================
          LOGOUT CONFIRMATION DIALOG
          ================================================================ */}
      <AnimatePresence>
        {logoutConfirmOpen && (
          <motion.div
            key="logout-confirm-backdrop"
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduced ? undefined : { opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.16 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => {
              if (!loggingOut) setLogoutConfirmOpen(false);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="logout-confirm-title"
              aria-describedby="logout-confirm-desc"
              initial={reduced ? false : { opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-[#111113] border border-[#242429] p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#EF4444] flex items-center justify-center shrink-0">
                  <LogOut className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 id="logout-confirm-title" className="font-display text-lg font-bold text-white">
                    Log Out?
                  </h2>
                  <p id="logout-confirm-desc" className="text-sm text-[#B3B3B3] mt-1 leading-relaxed">
                    Are you sure you want to sign out of FLICK CHAT on this device?
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => setLogoutConfirmOpen(false)}
                  className="min-h-[44px] px-5 rounded-xl bg-[#18181C] border border-[#2C2C35] hover:border-white/40 text-sm font-semibold text-white cursor-pointer press-scale disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => void handleConfirmLogout()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-sm font-semibold text-white flex items-center gap-2 cursor-pointer press-scale disabled:opacity-55"
                >
                  {loggingOut && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Log Out</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================================================================
          SELECT PROFILE AVATAR MODAL (INSIDE EDIT PROFILE)
          ================================================================ */}
      {selectAvatarOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Select Profile Avatar"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#0D0D11] border border-[#292932] p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[#22222A] pb-3.5">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Select Profile Avatar
                </h2>
                <p className="text-xs text-[#9E9EA8]">
                  Preview avatars with your owned decorations before saving.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectAvatarOpen(false)}
                aria-label="Close Select Profile Avatar"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#16161B] border border-[#2D2D36] flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live Combined Preview */}
            <div className="rounded-2xl bg-gradient-to-b from-[#160709] to-[#08080A] border border-[#DC2626]/35 p-6 flex flex-col items-center justify-center gap-3">
              <AnimatedAvatarDecoration
                avatarUrl={draftAvatarUrl || profile.avatar_url}
                decorationId={draftDecorationId}
                name={displayName || profile.display_name}
                size={120}
                animated={!reduced}
              />
              <p className="text-xs text-[#B3B3BD]">
                {draftDecorationId
                  ? `Previewing: ${
                      getDecorationMeta(draftDecorationId)?.name ?? draftDecorationId
                    }`
                  : 'Previewing without decoration'}
              </p>
            </div>

            {/* Available Avatars */}
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#9E9EA8]">
                Current &amp; Available Avatars
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                {profile.avatar_url && (
                  <button
                    type="button"
                    onClick={() => setDraftAvatarUrl(profile.avatar_url!)}
                    className={`p-2.5 rounded-2xl border flex flex-col items-center gap-2 cursor-pointer transition-colors ${
                      draftAvatarUrl === profile.avatar_url
                        ? 'bg-[#DC2626]/15 border-[#DC2626]'
                        : 'bg-[#121216] border-[#26262E] hover:border-white/35'
                    }`}
                  >
                    <Avatar src={profile.avatar_url} name={profile.display_name} size="md" shape="circle" />
                    <span className="text-[11px] font-semibold text-white truncate max-w-full">
                      Current
                    </span>
                  </button>
                )}

                {FLICK_AVATAR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setDraftAvatarUrl(preset.url)}
                    className={`p-2.5 rounded-2xl border flex flex-col items-center gap-2 cursor-pointer transition-colors ${
                      draftAvatarUrl === preset.url
                        ? 'bg-[#DC2626]/15 border-[#DC2626]'
                        : 'bg-[#121216] border-[#26262E] hover:border-white/35'
                    }`}
                  >
                    <Avatar src={preset.url} name={preset.label} size="md" shape="circle" />
                    <span className="text-[11px] font-semibold text-white truncate max-w-full">
                      {preset.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Owned Avatar Decorations */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#9E9EA8]">
                  Owned Avatar Decorations ({ownedCatalogItems.length})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectAvatarOpen(false);
                    onOpenShop?.('all_decorations');
                  }}
                  className="text-xs font-semibold text-[#EF4444] hover:text-white cursor-pointer"
                >
                  Get More in Shop →
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setDraftDecorationId(null)}
                  className={`p-3 rounded-2xl border flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors ${
                    draftDecorationId === null
                      ? 'bg-[#DC2626]/15 border-[#DC2626]'
                      : 'bg-[#121216] border-[#26262E] hover:border-white/35'
                  }`}
                >
                  <Avatar
                    src={draftAvatarUrl || profile.avatar_url}
                    name={profile.display_name}
                    size="md"
                    shape="circle"
                  />
                  <span className="text-xs font-semibold text-white">None</span>
                </button>

                {ownedCatalogItems.map((dec) => (
                  <button
                    key={dec.id}
                    type="button"
                    onClick={() => setDraftDecorationId(dec.id)}
                    className={`p-3 rounded-2xl border flex flex-col items-center gap-2 cursor-pointer transition-colors ${
                      draftDecorationId === dec.id
                        ? 'bg-[#DC2626]/15 border-[#DC2626]'
                        : 'bg-[#121216] border-[#26262E] hover:border-white/35'
                    }`}
                  >
                    <AnimatedAvatarDecoration
                      avatarUrl={draftAvatarUrl || profile.avatar_url}
                      decorationId={dec.id}
                      name={profile.display_name}
                      size={48}
                      animated={!reduced}
                    />
                    <span className="text-[11px] font-semibold text-white text-center line-clamp-1">
                      {dec.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#22222A]">
              <button
                type="button"
                onClick={() => setSelectAvatarOpen(false)}
                className="min-h-[44px] px-4 rounded-xl bg-[#18181D] border border-[#2D2D36] text-xs font-semibold text-[#C4C4CC] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingAvatarSelection}
                onClick={() => void handleSaveAvatarAndDecoration()}
                className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-bold flex items-center gap-2 cursor-pointer press-scale disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingAvatarSelection ? 'Saving...' : 'Select & Save'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          CHANGE AVATAR DECORATION BOTTOM SHEET
          ================================================================ */}
      <ChangeAvatarDecorationSheet
        open={changeDecorationSheetOpen}
        profile={profile}
        catalog={shopCatalog}
        ownedDecorationIds={ownedDecorationIds}
        ownedRecords={ownedDecorationRecords}
        equippedDecorationId={activeDecorationId ?? null}
        reducedMotion={reduced}
        onClose={() => setChangeDecorationSheetOpen(false)}
        onSave={handleSaveDecorationFromSheet}
        onOpenShop={() => onOpenShop?.('all_decorations')}
      />

      {/* ================================================================
          CHANGE PROFILE EFFECT BOTTOM SHEET
          ================================================================ */}
      <ChangeProfileEffectSheet
        open={changeEffectSheetOpen}
        profile={profile}
        catalog={profileEffectsCatalog}
        ownedEffectIds={ownedProfileEffectIds}
        ownedRecords={ownedProfileEffectRecords}
        equippedEffectId={activeProfileEffectId ?? null}
        durationSec={effectDurationSec}
        reducedMotion={reduced}
        onClose={() => setChangeEffectSheetOpen(false)}
        onSave={async (effectId, nextDurationSec) => {
          const savedDuration = saveProfileEffectDurationSec(nextDurationSec, profile.id);
          setEffectDurationSec(savedDuration);
          if (onEquipProfileEffect) {
            await onEquipProfileEffect(effectId);
          }
          setEffectReplayKey((k) => k + 1);
        }}
        onOpenShop={() => onOpenShop?.('effects')}
      />

      {/* ================================================================
          SWITCH ACCOUNT FLOATING POPUP
          ================================================================ */}
      <SwitchAccountModal
        open={showSwitchAccount}
        currentUserId={profile.id}
        reducedMotion={reduced}
        onClose={() => setShowSwitchAccount(false)}
        onSwitchAccount={(account) => {
          setShowSwitchAccount(false);
          if (onSwitchAccount) {
            void onSwitchAccount(account);
          } else {
            setSwitchAccountHint(account.email || '');
            void onLogout();
          }
        }}
        onAddAccount={() => {
          setSwitchAccountHint('');
          setShowSwitchAccount(false);
          if (onOpenAddAccount) {
            onOpenAddAccount();
          } else {
            void onLogout();
          }
        }}
      />

      <GiftHistoryModal
        open={giftHistoryOpen}
        currentUserId={profile.id}
        gifts={dedupeById([...gifts, ...(shardsState?.gifts ?? [])])}
        catalog={shopCatalog}
        reducedMotion={reduced}
        onClose={() => setGiftHistoryOpen(false)}
        onReceiveGift={onReceiveGift}
        onOpenPopupForGift={
          onOpenGiftPopup
            ? (g) => {
                setGiftHistoryOpen(false);
                onOpenGiftPopup(g);
              }
            : undefined
        }
      />

      {/* ================================================================
          OWNER CONTROL PANEL (BACKEND VERIFIED)
          ================================================================ */}
      {showOwnerPanel && (
        <Suspense fallback={<FullViewSkeleton />}>
          <OwnerPanelDashboard
            profile={profile}
            reducedMotion={reduced}
            onClose={() => setShowOwnerPanel(false)}
          />
        </Suspense>
      )}
    </div>
  );
};
