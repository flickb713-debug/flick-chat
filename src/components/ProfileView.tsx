import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Bell,
  BellRing,
  Camera,
  Coins,
  Gamepad2,
  Gem,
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
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { NavBoxCard } from './NavBoxCard';
import {
  isNativeAndroid,
  pickNativeImageAsFile,
  registerPushNotifications,
} from '../lib/capacitorBridge';
import { isSafeMediaUrl } from '../lib/validation';
import { extractApiErrorMessage } from '../services/flickApi';
import type {
  Friendship,
  GenderOption,
  MotionPreferences,
  NotificationPrefs,
  PrivacyVisibility,
  Profile,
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
  requestedSettingsSection?: { section: SettingsSectionId; nonce: number } | null;
  onUpdateMotionPrefs: (next: MotionPreferences) => void;
  onSaveProfile: (updates: {
    display_name: string;
    flick_id: string;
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
  requestedSettingsSection,
  onUpdateMotionPrefs,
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
}) => {
  const [view, setView] = useState<ProfileSubView>('overview');
  const [editReturnTo, setEditReturnTo] = useState<'overview' | 'settings'>('overview');
  const [settingsTab, setSettingsTab] = useState<SettingsSectionId | null>('account');

  const [friendSearchQuery, setFriendSearchQuery] = useState('');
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
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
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

  const acceptedFriends = friendships.filter((f) => f.status === 'accepted' && f.peer);
  const incomingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.addressee_id === profile.id && f.peer
  );
  const outgoingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.requester_id === profile.id && f.peer
  );
  const totalRequestsCount = incomingRequests.length + outgoingRequests.length;
  const acceptedCount = acceptedFriends.length > 0 ? acceptedFriends.length : friendsCount;

  const connectedPeerIds = new Set(
    friendships.map((f) => (f.requester_id === profile.id ? f.addressee_id : f.requester_id))
  );
  const discoverablePlayers = recommendedPlayers.filter(
    (p) => p.id !== profile.id && !connectedPeerIds.has(p.id)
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
      const others = found.filter((p) => p.id !== profile.id);
      setFriendSearchResults(others);
      if (others.length === 0) {
        setFriendFeedback('No matching player found.');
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
        flick_id: profile.flick_id,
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

  const renderBannerBackground = () => {
    if (!bannerLoadFailed && isSafeMediaUrl(profile.banner_url)) {
      return (
        <img
          src={profile.banner_url!}
          alt="Profile banner"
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
              blockedFriendships.map((bf) => (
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
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{player.display_name}</p>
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
    <div className="h-full smooth-scroll-y bg-[#060607] pb-28 lg:pb-10 relative">
      <AnimatePresence mode="wait">
        {/* ================================================================
            VIEW 1: REBUILT DISCORD-INSPIRED PROFILE OVERVIEW
            ================================================================ */}
        {view === 'overview' && (
          <motion.div
            key="profile-overview"
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -10 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full"
          >
            <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-8 space-y-5">
              {/* Profile Header: Wide Banner + Overlapping Circular Avatar + Centered FLICK CHAT Logo + Name + Smaller Username */}
              <section
                aria-label="Profile header"
                className="rounded-3xl bg-[#111113] border border-[#242429] overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
              >
                <div className="relative w-full h-44 sm:h-56 lg:h-64 bg-[#0A0A0C] overflow-hidden">
                  {renderBannerBackground()}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#111113] via-black/30 to-transparent" />

                  <button
                    type="button"
                    onClick={() => openEditProfile('overview')}
                    aria-label="Edit banner and avatar"
                    className="absolute top-3.5 right-3.5 min-h-[40px] px-3.5 rounded-xl bg-black/75 backdrop-blur-md border border-white/20 hover:border-white text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="px-5 sm:px-8 pb-6 flex flex-col items-center text-center">
                  {/* Circular Avatar Overlapping Bottom of Banner */}
                  <div className="-mt-14 sm:-mt-16 relative z-10 inline-flex">
                    <div className="rounded-full p-1.5 bg-[#111113] shadow-2xl">
                      <Avatar
                        src={profile.avatar_url}
                        name={profile.display_name}
                        size="2xl"
                        shape="circle"
                        status={profile.status}
                        showStatus
                      />
                    </div>
                  </div>

                  {/* Prominent Display Name Directly Below Logo */}
                  <h1 className="mt-2.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white break-words max-w-full">
                    {profile.display_name}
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
                          <div className="flex items-center -space-x-2 overflow-hidden">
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
                                    shape="circle"
                                    status={friend.status}
                                    showStatus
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
                className="pointer-events-auto rounded-2xl bg-[#111113]/95 backdrop-blur-xl border border-[#292932] shadow-[0_16px_40px_rgba(0,0,0,0.8)] p-1.5"
              >
                <div className="grid grid-cols-4 gap-1 items-center">
                  <button
                    type="button"
                    onClick={() => setComingSoonFeature('Coins')}
                    className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-150 press-scale cursor-pointer ${
                      comingSoonFeature === 'Coins'
                        ? 'bg-[#DC2626]/15 border border-[#DC2626]/50 text-white'
                        : 'text-[#B3B3B3] hover:text-white hover:bg-[#1A1A20]'
                    }`}
                  >
                    <Coins className="w-[18px] h-[18px] text-amber-400" />
                    <span>Coins</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setComingSoonFeature('Shop')}
                    className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-150 press-scale cursor-pointer ${
                      comingSoonFeature === 'Shop'
                        ? 'bg-[#DC2626]/15 border border-[#DC2626]/50 text-white'
                        : 'text-[#B3B3B3] hover:text-white hover:bg-[#1A1A20]'
                    }`}
                  >
                    <ShoppingBag className="w-[18px] h-[18px] text-white" />
                    <span>Shop</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setComingSoonFeature('Shards')}
                    className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-150 press-scale cursor-pointer ${
                      comingSoonFeature === 'Shards'
                        ? 'bg-[#DC2626]/15 border border-[#DC2626]/50 text-white'
                        : 'text-[#B3B3B3] hover:text-white hover:bg-[#1A1A20]'
                    }`}
                  >
                    <Gem className="w-[18px] h-[18px] text-[#EF4444]" />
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
                    className="min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-1 px-1.5 text-[11px] font-medium text-[#B3B3B3] hover:text-white hover:bg-[#1A1A20] whitespace-nowrap transition-colors duration-150 press-scale cursor-pointer"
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
              <div className="space-y-2.5">
                {acceptedFriends.map((f) => {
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
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {friend.display_name}
                          </p>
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
              </div>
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
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {req.peer?.display_name}
                          </p>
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
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {req.peer?.display_name}
                          </p>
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
                  placeholder="Search by name or username..."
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

            {/* Banner & Overlapping Circular Avatar Upload */}
            <div className="rounded-3xl bg-[#111113] border border-[#242429] overflow-hidden pb-6">
              <div className="relative h-36 sm:h-44 bg-[#0A0A0C] overflow-hidden">
                {renderBannerBackground()}
                <div className="absolute inset-0 bg-black/30" />

                <label className="absolute top-3 right-3 min-h-[40px] px-3.5 rounded-xl bg-black/80 backdrop-blur-md border border-white/25 hover:border-white text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale">
                  {uploadingBanner ? (
                    <Loader2 className="w-4 h-4 text-white animate-spin" />
                  ) : (
                    <ImagePlus className="w-4 h-4 text-white" />
                  )}
                  <span>{uploadingBanner ? 'Uploading...' : 'Change Banner'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingBanner}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleBannerFile(f);
                    }}
                  />
                </label>
              </div>

              <div className="flex flex-col items-center -mt-[56px] sm:-mt-[64px] relative z-10 px-4">
                <div className="relative inline-flex">
                  <div className="rounded-full p-1 bg-[#111113]">
                    <Avatar
                      src={profile.avatar_url}
                      name={displayName || profile.display_name}
                      size="2xl"
                      shape="circle"
                    />
                  </div>
                  <label
                    aria-label="Change Avatar"
                    className="absolute bottom-1 right-1 w-11 h-11 rounded-full bg-white hover:bg-[#E5E5E5] text-black border-[3px] border-[#111113] flex items-center justify-center cursor-pointer shadow-lg press-scale"
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Camera className="w-4 h-4" />
                    )}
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

                {isNativeAndroid() && (
                  <button
                    type="button"
                    onClick={async () => {
                      const file = await pickNativeImageAsFile();
                      if (file) await handleAvatarFile(file);
                    }}
                    className="mt-3 text-xs font-medium text-white hover:underline cursor-pointer"
                  >
                    Pick Avatar from Android Camera / Gallery
                  </button>
                )}
              </div>
            </div>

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
          </motion.div>
        )}

        {/* ================================================================
            VIEW 3: SETTINGS SCREEN
            ================================================================ */}
        {view === 'settings' && (
          <motion.div
            key="profile-settings"
            initial={reduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  if (settingsTab && typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setSettingsTab(null);
                  } else {
                    setView('overview');
                  }
                }}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111113] border border-[#242429] hover:border-white/40 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
              >
                <ArrowLeft className="w-4 h-4 text-white" />
                {settingsTab ? (
                  <>
                    <span className="lg:hidden">Settings Menu</span>
                    <span className="hidden lg:inline">Back to Profile</span>
                  </>
                ) : (
                  <span>Back to Profile</span>
                )}
              </button>

              <div className="flex items-center gap-2.5">
                <BrandLogo size="xs" showWordmark={false} />
                <h1 className="font-display text-lg font-bold text-white">Settings</h1>
              </div>

              <button
                type="button"
                onClick={() => setView('overview')}
                className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-[#C4C4CC] hover:text-white cursor-pointer"
              >
                Done
              </button>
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

            <div className="grid grid-cols-1 lg:grid-cols-[350px_1fr] gap-6 items-start">
              <div className={`space-y-2.5 ${settingsTab ? 'hidden lg:block' : 'block'}`}>
                <NavBoxCard
                  icon={<Pencil className="w-5 h-5" />}
                  title="Edit Profile"
                  subtitle="Change avatar, banner, display name and bio"
                  onClick={() => openEditProfile('settings')}
                />

                {SETTINGS_SECTIONS.map((item) => {
                  const Icon = item.Icon;
                  return (
                    <NavBoxCard
                      key={item.id}
                      icon={<Icon className="w-5 h-5" />}
                      title={item.title}
                      subtitle={item.subtitle}
                      active={settingsTab === item.id}
                      onClick={() => setSettingsTab(item.id)}
                    />
                  );
                })}

                <div className="pt-1">
                  <NavBoxCard
                    icon={<LogOut className="w-5 h-5" />}
                    title="Log Out"
                    subtitle="Sign out of the current device"
                    danger
                    onClick={() => setLogoutConfirmOpen(true)}
                  />
                </div>
              </div>

              <div className={settingsTab ? 'block' : 'hidden lg:block'}>
                {renderSettingsDetail(settingsTab ?? 'account')}
              </div>
            </div>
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
    </div>
  );
};
