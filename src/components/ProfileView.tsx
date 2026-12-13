import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Ban,
  Bell,
  BellRing,
  Camera,
  Check,
  Copy,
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

export type ProfileSubView =
  | 'overview'
  | 'edit'
  | 'settings'
  | 'friends'
  | 'requests'
  | 'add_friends'
  | 'find_friends';
export type SettingsSectionId = 'account' | 'privacy' | 'notifications' | 'appearance' | 'security';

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
  onRespondFriendRequest?: (friendshipId: string, action: 'accepted' | 'declined' | 'blocked') => Promise<void>;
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
    subtitle: 'Username, FLICK ID, status, gender and games',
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
  const [flickId, setFlickId] = useState(profile.flick_id);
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
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Keep local form states synchronized when profile reloads or updates
  useEffect(() => {
    setDisplayName(profile.display_name);
    setFlickId(profile.flick_id);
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

  const copyFlickId = () => {
    void navigator.clipboard?.writeText(profile.flick_id);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const openFriendsDestination = (nextView: 'friends' | 'requests' | 'add_friends' | 'find_friends') => {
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
        flick_id: flickId.trim().toUpperCase(),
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

  const renderBannerBackground = () =>
    !bannerLoadFailed && isSafeMediaUrl(profile.banner_url) ? (
      <img
        src={profile.banner_url!}
        alt="Profile banner"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setBannerLoadFailed(true)}
        className="w-full h-full object-cover object-center"
      />
    ) : (
      <div
        className="w-full h-full"
        style={{
          background:
            'linear-gradient(180deg, #181818 0%, #0A0A0A 60%, #000000 100%)',
        }}
      />
    );

  const renderSettingsDetail = (tab: SettingsSectionId) => {
    if (tab === 'account') {
      return (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void persistProfile();
          }}
          className="rounded-[22px] bg-[#111111] border border-[#292929] p-5 sm:p-6 space-y-4"
        >
          <div className="border-b border-[#292929] pb-3.5">
            <h2 className="font-display text-lg font-bold text-white">Account Settings</h2>
            <p className="text-xs text-[#777777] mt-0.5">
              Manage your public identity, unique FLICK ID, and gaming profile.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">Username</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">FLICK ID</label>
              <input
                type="text"
                required
                value={flickId}
                onChange={(e) => setFlickId(e.target.value.toUpperCase())}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm font-mono-tabular text-white focus:outline-none focus:border-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">Online Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
              >
                <option value="online">Online</option>
                <option value="away">Away</option>
                <option value="dnd">Do Not Disturb</option>
                <option value="offline">Offline</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">Gender</label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderOption)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">Favorite Games</label>
              <input
                type="text"
                value={gamesText}
                onChange={(e) => setGamesText(e.target.value)}
                placeholder="Valorant, CS2, Apex"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1.5">Bio</label>
            <textarea
              rows={3}
              maxLength={240}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full p-3 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl fc-btn-primary text-sm font-semibold flex items-center gap-2 cursor-pointer"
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
          <div className="rounded-[22px] bg-[#111111] border border-[#292929] p-5 sm:p-6 space-y-4">
            <div className="border-b border-[#292929] pb-3.5">
              <h2 className="font-display text-lg font-bold text-white">Privacy Settings</h2>
              <p className="text-xs text-[#777777] mt-0.5">
                Control who can inspect your profile details and online activity.
              </p>
            </div>

            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">Profile Visibility</label>
              <select
                value={privacyProfile}
                onChange={(e) => setPrivacyProfile(e.target.value as PrivacyVisibility)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
              >
                <option value="public">Public (Anyone on FLICK CHAT)</option>
                <option value="friends">Friends Only</option>
                <option value="private">Private (Hidden bio & games)</option>
              </select>
            </div>

            <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-white">Show Online Presence</p>
                <p className="text-xs text-[#777777]">
                  Allow friends to see when you are online or recently active
                </p>
              </div>
              <input
                type="checkbox"
                checked={showOnlineStatus}
                onChange={(e) => setShowOnlineStatus(e.target.checked)}
                className="w-5 h-5 accent-white"
              />
            </label>

            <button
              type="button"
              disabled={saving}
              onClick={() => void persistProfile()}
              className="min-h-[44px] px-5 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Privacy Settings'}
            </button>
          </div>

          <div className="rounded-[22px] bg-[#111111] border border-[#292929] p-5 sm:p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Ban className="w-4 h-4 text-[#FF3333]" />
              Blocked Users ({blockedFriendships.length})
            </h2>
            {blockedFriendships.length === 0 ? (
              <p className="text-xs text-[#777777]">You have not blocked any users.</p>
            ) : (
              blockedFriendships.map((bf) => (
                <div
                  key={bf.id}
                  className="p-3 rounded-xl bg-[#181818] border border-[#292929] flex items-center justify-between"
                >
                  <span className="text-sm text-white">
                    {bf.peer?.display_name} ({bf.peer?.flick_id})
                  </span>
                  <button
                    type="button"
                    onClick={() => void onUnblockUser(bf.id)}
                    className="min-h-[36px] px-3 rounded-lg bg-black border border-[#292929] hover:border-white text-xs text-white cursor-pointer"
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
        <div className="rounded-[22px] bg-[#111111] border border-[#292929] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#292929] pb-4">
            <div className="flex items-start gap-3">
              <BellRing className="w-5 h-5 text-white shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-base font-bold text-white">Push Notifications</h2>
                <p className="text-xs text-[#777777]">
                  Enable Android FCM or browser push alerts
                </p>
                {pushStatus && <p className="text-xs text-[#B3B3B3] mt-1">{pushStatus}</p>}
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
              className="min-h-[40px] px-4 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer"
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
                className="w-5 h-5 accent-white"
              />
            </label>
          ))}

          <button
            type="button"
            disabled={saving}
            onClick={() => void persistProfile()}
            className="min-h-[44px] px-5 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Notification Preferences'}
          </button>
        </div>
      );
    }

    if (tab === 'appearance') {
      return (
        <div className="rounded-[22px] bg-[#111111] border border-[#292929] p-5 sm:p-6 space-y-4">
          <div className="border-b border-[#292929] pb-3.5">
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-white" />
              Appearance &amp; Motion Settings
            </h2>
            <p className="text-xs text-[#777777] mt-0.5">
              Tune visual effects and battery optimization.
            </p>
          </div>

          <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Reduced Motion Mode</p>
              <p className="text-xs text-[#777777]">
                Simplifies page transitions and pauses border sweeps for battery savings
              </p>
            </div>
            <input
              type="checkbox"
              checked={motionPrefs.reducedMotion}
              onChange={(e) =>
                onUpdateMotionPrefs({ ...motionPrefs, reducedMotion: e.target.checked })
              }
              className="w-5 h-5 accent-white"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-2 border-t border-[#292929] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">High-Contrast Active Borders</p>
              <p className="text-xs text-[#777777]">
                Subtle monochrome border highlight on active focus cards
              </p>
            </div>
            <input
              type="checkbox"
              checked={motionPrefs.redGlowBorders}
              onChange={(e) =>
                onUpdateMotionPrefs({ ...motionPrefs, redGlowBorders: e.target.checked })
              }
              className="w-5 h-5 accent-white"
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
          className="rounded-[22px] bg-[#111111] border border-[#292929] p-5 sm:p-6 space-y-3"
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
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
            <button
              type="submit"
              disabled={newPassword.length < 8}
              className="min-h-[44px] px-5 rounded-xl fc-btn-primary text-xs font-semibold disabled:opacity-45 cursor-pointer"
            >
              Change Password
            </button>
          </div>
        </form>

        <div className="rounded-[22px] bg-[#111111] border border-[#FF3333]/40 p-5 sm:p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-[#FF3333] flex items-center gap-2">
            <Trash2 className="w-4 h-4" />
            Delete Account
          </h2>
          <p className="text-xs text-[#B3B3B3]">
            Permanently deletes your account, profile, friendships, and messages. Type{' '}
            <code className="font-mono-tabular text-white">DELETE</code> to confirm.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-[#FF3333]"
            />
            <button
              type="button"
              disabled={deleteConfirm !== 'DELETE'}
              onClick={() => void onDeleteAccount()}
              className="min-h-[44px] px-5 rounded-xl bg-[#FF3333] hover:bg-[#DC2626] text-white text-xs font-bold disabled:opacity-35 cursor-pointer"
            >
              Permanently Delete
            </button>
          </div>
        </div>

        <div className="rounded-[22px] bg-[#111111] border border-[#292929] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#B3B3B3]">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-white" />
            Firebase Auth &amp; Supabase RLS Active
          </span>
          <span className="flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-white" />
            {isNativeAndroid() ? 'Capacitor Android Runtime' : 'Responsive Web Runtime'}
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
        className="p-3.5 rounded-[20px] bg-[#111111] border border-[#292929] flex items-center justify-between gap-3"
      >
        <button
          type="button"
          onClick={() => onOpenFriendProfile?.(player)}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
        >
          <Avatar
            src={player.avatar_url}
            name={player.display_name}
            status={player.status}
            showStatus
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{player.display_name}</p>
            <p className="text-xs font-mono-tabular text-[#B3B3B3] truncate">
              @{player.flick_id}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {isFriend && (
            <button
              type="button"
              disabled={friendBusyId === player.id}
              onClick={() => void onStartDm?.(player.id)}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#181818] hover:bg-[#222222] border border-[#292929] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer press-scale"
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
              className="min-h-[38px] px-3.5 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer"
            >
              Accept
            </button>
          )}
          {isOutgoing && existing && (
            <button
              type="button"
              disabled={friendBusyId === existing.id}
              onClick={() => void handleRequestAction(existing.id, 'cancel')}
              className="min-h-[38px] px-3 rounded-xl bg-[#181818] border border-[#292929] hover:border-white/50 text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              Pending
            </button>
          )}
          {isBlocked && <span className="text-xs text-[#777777] px-2">Blocked</span>}
          {!existing && (
            <button
              type="button"
              disabled={friendBusyId === player.id || !onSendFriendRequest}
              onClick={() => void handleSendFriendInvite(player)}
              className="min-h-[38px] px-3.5 rounded-xl fc-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
    <div className="h-full smooth-scroll-y bg-black pb-28 lg:pb-10 relative">
      <AnimatePresence mode="wait">
        {/* ================================================================
            VIEW 1: MINIMAL PREMIUM PROFILE OVERVIEW + FRIENDS NAVIGATION BOX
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
            {/* Top Profile Banner */}
            <div className="relative w-full h-40 sm:h-48 bg-[#0A0A0A] overflow-hidden">
              {renderBannerBackground()}
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-black/50" />

              {/* Subtle Top-Right Settings Gear Icon */}
              <div className="absolute top-3.5 right-3.5 sm:top-5 sm:right-6 z-20">
                <button
                  type="button"
                  onClick={() =>
                    openSettings(
                      typeof window !== 'undefined' && window.innerWidth < 1024 ? null : 'account'
                    )
                  }
                  aria-label="Settings"
                  title="Settings"
                  className="min-w-[44px] min-h-[44px] rounded-full bg-black/75 backdrop-blur-md border border-white/20 hover:border-white text-white flex items-center justify-center cursor-pointer press-scale"
                >
                  <Settings className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>

            {/* Centered Profile Header: Avatar + FLICK CHAT Logo + Display Name + Username + Edit Profile */}
            <div className="max-w-xl mx-auto px-4 sm:px-6 pb-8">
              <div className="flex flex-col items-center text-center -mt-[56px] sm:-mt-[64px] relative z-10">
                <div className="rounded-full p-1 bg-black ring-2 ring-white/80">
                  <Avatar
                    src={profile.avatar_url}
                    name={profile.display_name}
                    size="2xl"
                    shape="circle"
                  />
                </div>

                {/* Centered FLICK CHAT Logo in Profile Header */}
                <div className="mt-4 flex justify-center">
                  <BrandLogo size="sm" />
                </div>

                {/* Centered Display Name */}
                <h1 className="mt-3 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white max-w-md break-words">
                  {profile.display_name}
                </h1>

                {/* Username below Display Name */}
                <button
                  type="button"
                  onClick={copyFlickId}
                  aria-label="Copy username handle"
                  className="mt-1 inline-flex items-center justify-center gap-1.5 font-mono-tabular text-sm font-medium text-[#B3B3B3] hover:text-white transition-colors cursor-pointer py-1 px-2.5 rounded-lg"
                >
                  <span>@{profile.flick_id}</span>
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-white" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 opacity-70" />
                  )}
                </button>

                {/* Clean Edit Profile Button */}
                <button
                  type="button"
                  onClick={() => openEditProfile('overview')}
                  aria-label="Edit Profile"
                  className="mt-4 min-h-[44px] px-5 rounded-2xl bg-[#111111] hover:bg-[#181818] border border-[#292929] hover:border-white/50 text-sm font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors"
                >
                  <Pencil className="w-4 h-4 text-white" />
                  <span>Edit Profile</span>
                </button>

                {/* Conditional Bio — Completely Hidden When Empty */}
                {trimmedBio.length > 0 && (
                  <div className="mt-4 w-full rounded-[20px] bg-[#111111] border border-[#292929] px-5 py-3.5 text-center">
                    <p className="text-sm text-[#B3B3B3] leading-relaxed whitespace-pre-wrap break-words">
                      {trimmedBio}
                    </p>
                  </div>
                )}
              </div>

              {/* PROFILE NAVIGATION BOX: Friends | Friend Requests | Add Friends | Find Friends */}
              <section
                aria-label="Friends Navigation"
                className="mt-6 rounded-[26px] bg-[#0A0A0A] border border-[#292929] p-2.5 space-y-2"
              >
                <NavBoxCard
                  icon={<Users className="w-5 h-5" />}
                  title="Friends"
                  subtitle={
                    acceptedCount === 1 ? '1 connected friend' : `${acceptedCount} connected friends`
                  }
                  onClick={() => openFriendsDestination('friends')}
                />

                <NavBoxCard
                  icon={<Inbox className="w-5 h-5" />}
                  title="Friend Requests"
                  subtitle={
                    totalRequestsCount === 0
                      ? 'No pending incoming or outgoing requests'
                      : `${incomingRequests.length} incoming · ${outgoingRequests.length} outgoing`
                  }
                  rightSlot={
                    incomingRequests.length > 0 ? (
                      <span className="min-w-[24px] h-6 px-2 rounded-full bg-white text-black font-mono-tabular text-[11px] font-bold flex items-center justify-center">
                        {incomingRequests.length}
                      </span>
                    ) : undefined
                  }
                  onClick={() => openFriendsDestination('requests')}
                />

                <NavBoxCard
                  icon={<UserPlus className="w-5 h-5" />}
                  title="Add Friends"
                  subtitle="Send friend requests by username or FLICK ID"
                  onClick={() => openFriendsDestination('add_friends')}
                />

                <NavBoxCard
                  icon={<Search className="w-5 h-5" />}
                  title="Find Friends"
                  subtitle="Search players across FLICK CHAT by username"
                  onClick={() => openFriendsDestination('find_friends')}
                />
              </section>

              {feedback && (
                <div className="mt-5 p-3.5 rounded-2xl bg-[#181818] border border-white/25 text-xs text-white text-center">
                  {feedback}
                </div>
              )}
              {error && (
                <div className="mt-5 p-3.5 rounded-2xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333] text-center">
                  {error}
                </div>
              )}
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
            className="max-w-xl mx-auto px-4 sm:px-6 py-5 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/50 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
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
              <div className="p-3.5 rounded-2xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333]">
                {friendError}
              </div>
            )}

            {acceptedFriends.length === 0 ? (
              <div className="rounded-[24px] bg-[#111111] border border-[#292929] p-7 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#181818] border border-[#292929] text-white flex items-center justify-center mx-auto">
                  <Users className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-display text-base font-bold text-white">No friends yet</p>
                  <p className="text-xs text-[#777777] mt-1">
                    Add teammates by username or FLICK ID to start chatting.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openFriendsDestination('add_friends')}
                  className="min-h-[42px] px-5 rounded-xl fc-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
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
                      className="p-3.5 rounded-[20px] bg-[#111111] border border-[#292929] flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenFriendProfile?.(friend)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <Avatar
                          src={friend.avatar_url}
                          name={friend.display_name}
                          status={friend.status}
                          showStatus
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {friend.display_name}
                          </p>
                          <p className="text-xs font-mono-tabular text-[#B3B3B3] truncate">
                            @{friend.flick_id}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => void onStartDm?.(friend.id)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#181818] hover:bg-[#222222] border border-[#292929] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer press-scale shrink-0"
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
            SUB-VIEW: FRIEND REQUESTS (Incoming & Outgoing)
            ================================================================ */}
        {view === 'requests' && (
          <motion.div
            key="profile-requests"
            initial={reduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: -18 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-xl mx-auto px-4 sm:px-6 py-5 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/50 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
              >
                <ArrowLeft className="w-4 h-4 text-white" />
                <span>Profile</span>
              </button>

              <h1 className="font-display text-lg font-bold text-white">Friend Requests</h1>

              <BrandLogo size="sm" showWordmark={false} />
            </div>

            {friendFeedback && (
              <div className="p-3.5 rounded-2xl bg-[#181818] border border-white/25 text-xs text-white">
                {friendFeedback}
              </div>
            )}
            {friendError && (
              <div className="p-3.5 rounded-2xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333]">
                {friendError}
              </div>
            )}

            <div className="space-y-4">
              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#777777]">
                  Incoming ({incomingRequests.length})
                </h2>
                {incomingRequests.length === 0 ? (
                  <p className="text-xs text-[#777777] p-4 rounded-2xl bg-[#111111] border border-[#292929]">
                    No incoming friend requests.
                  </p>
                ) : (
                  incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3.5 rounded-[20px] bg-[#111111] border border-[#292929] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar src={req.peer?.avatar_url} name={req.peer?.display_name || 'Player'} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {req.peer?.display_name}
                          </p>
                          <p className="text-xs font-mono-tabular text-[#B3B3B3] truncate">
                            @{req.peer?.flick_id}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={friendBusyId === req.id}
                          onClick={() => void handleRequestAction(req.id, 'accepted')}
                          className="min-h-[38px] px-3.5 rounded-xl fc-btn-primary text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Accept</span>
                        </button>
                        <button
                          type="button"
                          disabled={friendBusyId === req.id}
                          onClick={() => void handleRequestAction(req.id, 'declined')}
                          aria-label="Decline request"
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-[#181818] border border-[#292929] hover:border-white/50 text-[#B3B3B3] hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#777777]">
                  Outgoing ({outgoingRequests.length})
                </h2>
                {outgoingRequests.length === 0 ? (
                  <p className="text-xs text-[#777777] p-4 rounded-2xl bg-[#111111] border border-[#292929]">
                    No pending outgoing friend requests.
                  </p>
                ) : (
                  outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3.5 rounded-[20px] bg-[#111111] border border-[#292929] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar src={req.peer?.avatar_url} name={req.peer?.display_name || 'Player'} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {req.peer?.display_name}
                          </p>
                          <p className="text-xs font-mono-tabular text-[#B3B3B3] truncate">
                            @{req.peer?.flick_id}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={friendBusyId === req.id}
                        onClick={() => void handleRequestAction(req.id, 'cancel')}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#181818] border border-[#292929] hover:border-white/50 text-xs font-semibold text-[#B3B3B3] hover:text-white cursor-pointer shrink-0"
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
            className="max-w-xl mx-auto px-4 sm:px-6 py-5 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/50 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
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
                <Search className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={friendSearchQuery}
                  onChange={(e) => setFriendSearchQuery(e.target.value)}
                  placeholder={
                    view === 'find_friends'
                      ? 'Search by username...'
                      : 'Enter username or FLICK-XXXX...'
                  }
                  className="w-full min-h-[46px] pl-10 pr-3.5 rounded-2xl bg-[#111111] border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                />
              </div>
              <button
                type="submit"
                disabled={friendSearching || !friendSearchQuery.trim()}
                className="min-h-[46px] px-5 rounded-2xl fc-btn-primary text-xs font-semibold disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                {friendSearching ? 'Searching...' : 'Search'}
              </button>
            </form>

            {friendFeedback && (
              <div className="p-3.5 rounded-2xl bg-[#181818] border border-white/25 text-xs text-white">
                {friendFeedback}
              </div>
            )}
            {friendError && (
              <div className="p-3.5 rounded-2xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333]">
                {friendError}
              </div>
            )}

            {friendSearchResults.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#777777]">
                  Search Results ({friendSearchResults.length})
                </h2>
                {friendSearchResults.map(renderPlayerSearchRow)}
              </div>
            )}

            {view === 'add_friends' && discoverablePlayers.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#777777]">
                  Players on FLICK CHAT
                </h2>
                {discoverablePlayers.slice(0, 8).map(renderPlayerSearchRow)}
              </div>
            )}
          </motion.div>
        )}

        {/* ================================================================
            VIEW 2: EDIT PROFILE SCREEN (Opened via Header Pencil or Settings)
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
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/50 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
              >
                <ArrowLeft className="w-4 h-4 text-white" />
                {editReturnTo === 'settings' ? 'Back to Settings' : 'Back to Profile'}
              </button>

              <h1 className="font-display text-lg font-bold text-white">Edit Profile</h1>

              <BrandLogo size="sm" showWordmark={false} />
            </div>

            {feedback && (
              <div className="p-3.5 rounded-2xl bg-[#181818] border border-white/25 text-xs text-white">
                {feedback}
              </div>
            )}
            {error && (
              <div className="p-3.5 rounded-2xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333]">
                {error}
              </div>
            )}

            {/* Banner & Centered Avatar Upload Preview */}
            <div className="rounded-[24px] bg-[#111111] border border-[#292929] overflow-hidden pb-6">
              <div className="relative h-36 sm:h-44 bg-[#0A0A0A] overflow-hidden">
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

              <div className="flex flex-col items-center -mt-[60px] sm:-mt-[68px] relative z-10 px-4">
                <div className="relative inline-flex">
                  <div className="rounded-full p-1 bg-[#111111] ring-2 ring-white/80">
                    <Avatar
                      src={profile.avatar_url}
                      name={displayName || profile.display_name}
                      size="2xl"
                      shape="circle"
                    />
                  </div>
                  <label
                    aria-label="Change Avatar"
                    className="absolute bottom-1 right-1 w-11 h-11 rounded-full bg-white hover:bg-[#E5E5E5] text-black border-[3px] border-[#111111] flex items-center justify-center cursor-pointer shadow-lg press-scale"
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

            {/* Profile Info Edit Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void persistProfile({ returnTo: editReturnTo });
              }}
              className="rounded-[24px] bg-[#111111] border border-[#292929] p-5 sm:p-6 space-y-4"
            >
              <div>
                <span className="block text-xs text-[#B3B3B3] mb-1.5">Username Handle</span>
                <div className="min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-semibold text-white">
                    @{profile.flick_id}
                  </span>
                  <button
                    type="button"
                    onClick={copyFlickId}
                    className="text-xs text-[#B3B3B3] hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="edit-username" className="block text-xs text-[#B3B3B3] mb-1.5">
                  Display Name
                </label>
                <input
                  id="edit-username"
                  type="text"
                  required
                  minLength={2}
                  maxLength={32}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your display name"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="edit-bio" className="text-xs text-[#B3B3B3]">
                    Bio
                  </label>
                  <span className="font-mono-tabular text-[11px] text-[#777777]">
                    {bio.length}/240
                  </span>
                </div>
                <textarea
                  id="edit-bio"
                  rows={4}
                  maxLength={240}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell players what games you play or your squad goals..."
                  className="w-full p-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setView(editReturnTo)}
                  className="min-h-[44px] px-5 rounded-xl bg-[#181818] border border-[#292929] text-xs font-semibold text-[#B3B3B3] hover:text-white cursor-pointer press-scale"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || displayName.trim().length < 2}
                  className="min-h-[44px] px-6 rounded-xl fc-btn-primary text-sm font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </motion.div>
        )}

        {/* ================================================================
            VIEW 3: SETTINGS SCREEN (All 7 Upgraded Navigation Cards + Panels)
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
            {/* Top Navigation Bar with BrandLogo */}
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
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111111] border border-[#292929] hover:border-white/50 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer press-scale"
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
                className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-[#B3B3B3] hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>

            {feedback && (
              <div className="p-3.5 rounded-2xl bg-[#181818] border border-white/25 text-xs text-white">
                {feedback}
              </div>
            )}
            {error && (
              <div className="p-3.5 rounded-2xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333]">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[350px_1fr] gap-6 items-start">
              {/* All 7 Upgraded Navigation Cards */}
              <div className={`space-y-2.5 ${settingsTab ? 'hidden lg:block' : 'block'}`}>
                <NavBoxCard
                  icon={<Pencil className="w-5 h-5" />}
                  title="Edit Profile"
                  subtitle="Change avatar, banner, username and bio"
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

              {/* Active Settings Detail Panel */}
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
              className="w-full max-w-sm rounded-[24px] bg-[#111111] border border-[#292929] p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-[#FF3333]/10 border border-[#FF3333]/40 text-[#FF3333] flex items-center justify-center shrink-0">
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
                  className="min-h-[44px] px-5 rounded-xl bg-[#181818] border border-[#292929] hover:border-white/50 text-sm font-semibold text-white cursor-pointer press-scale disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => void handleConfirmLogout()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#FF3333] hover:bg-[#DC2626] text-sm font-semibold text-white flex items-center gap-2 cursor-pointer press-scale disabled:opacity-55"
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
