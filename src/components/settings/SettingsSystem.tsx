import React, { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import {
  Bell,
  Clock,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Info,
  LogOut,
  MessageSquare,
  Monitor,
  Palette,
  Radio,
  Shield,
  Smartphone,
  Sparkles,
  User,
  Users,
  Video,
} from 'lucide-react';
import type {
  Friendship,
  MotionPreferences,
  NotificationPrefs,
  PrivacyVisibility,
  Profile,
  ShardsStatePayload,
} from '../../types/flick';
import { AccountInformationPage } from './AccountInformationPage';
import {
  ChangeAccountNamePage,
  ChangeEmailPage,
  ChangeMobileNumberPage,
  ChangeUsernamePage,
} from './AccountFlowPages';
import {
  AboutFlickPage,
  ActiveSessionsPage,
  ChangePasswordPage,
  ChatSettingsPage,
  NotificationsSettingsPage,
  SecurityPrivacyPage,
} from './ExtraSettingsPages';
import { HelpCenterPage } from './HelpCenterPage';
import {
  AppLogoPage,
  AppearancePage,
  ChatBackgroundPage,
  LanguagePage,
} from './PersonalizationPages';
import {
  CallHistoryPage,
  StreamingQualityPage,
  VideoCallQualityPage,
} from './QualityAndCallPages';
import {
  SettingsCard,
  SettingsNavRow,
  SettingsPageFrame,
  SettingsSectionLabel,
} from './SettingsShell';
import { fetchOwnerAccess } from '../../services/ownerApi';

export type SettingsPageId =
  | 'main'
  | 'account-info'
  | 'change-name'
  | 'change-username'
  | 'change-email'
  | 'change-phone'
  | 'change-password'
  | 'security-privacy'
  | 'active-sessions'
  | 'app-logo'
  | 'chat-background'
  | 'appearance'
  | 'language'
  | 'chat-settings'
  | 'notifications'
  | 'video-quality'
  | 'streaming-quality'
  | 'call-history'
  | 'help-center'
  | 'about';

interface SettingsSystemProps {
  profile: Profile;
  blockedFriendships: Friendship[];
  motionPrefs: MotionPreferences;
  shardsState?: ShardsStatePayload | null;
  initialPage?: SettingsPageId;
  onClose: () => void;
  onProfileUpdated: (profile: Profile) => void;
  onUpdateMotionPrefs: (next: MotionPreferences) => void;
  onSaveCountry: (country: string, countryCode: string) => Promise<void>;
  onSavePrivacy: (privacy: PrivacyVisibility, showOnline: boolean) => Promise<void>;
  onSaveNotificationPrefs: (prefs: NotificationPrefs) => Promise<void>;
  onSavePushToken: (token: string) => Promise<void>;
  onChangePassword: (newPassword: string) => Promise<void>;
  onUnblockUser: (friendshipId: string) => Promise<void>;
  onOpenShards?: () => void;
  onOpenFriends?: () => void;
  onOpenGroups?: () => void;
  onRequestLogout: () => void;
  onDeleteAccount: () => Promise<void>;
  onOpenOwnerPanel?: () => void;
  onOpenSwitchAccount?: () => void;
  canOpenOwnerPanel?: boolean;
}

export const SettingsSystem: React.FC<SettingsSystemProps> = ({
  profile,
  blockedFriendships,
  motionPrefs,
  shardsState,
  initialPage = 'main',
  onClose,
  onProfileUpdated,
  onUpdateMotionPrefs,
  onSaveCountry,
  onSavePrivacy,
  onSaveNotificationPrefs,
  onSavePushToken,
  onChangePassword,
  onUnblockUser,
  onOpenShards,
  onOpenFriends,
  onOpenGroups,
  onRequestLogout,
  onDeleteAccount,
  onOpenOwnerPanel,
  onOpenSwitchAccount,
  canOpenOwnerPanel,
}) => {
  const [page, setPage] = useState<SettingsPageId>(initialPage);
  const [serverOwnerVerified, setServerOwnerVerified] = useState(false);
  const reduced = motionPrefs.reducedMotion;

  useEffect(() => {
    if (!onOpenOwnerPanel || canOpenOwnerPanel !== undefined) return;
    let cancelled = false;
    fetchOwnerAccess()
      .then((res) => {
        if (!cancelled) setServerOwnerVerified(Boolean(res?.isOwner || res?.isPanelAdmin));
      })
      .catch(() => {
        if (!cancelled) setServerOwnerVerified(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onOpenOwnerPanel, canOpenOwnerPanel, profile.id]);

  const showOwnerPanelRow = Boolean(
    onOpenOwnerPanel && (canOpenOwnerPanel === true || (canOpenOwnerPanel === undefined && serverOwnerVerified))
  );

  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <div className="min-h-full bg-[#000000] text-white">
        <AnimatePresence mode="wait">
          {page === 'main' && (
            <SettingsPageFrame
              key="settings-main"
              title="Settings"
              subtitle="FLICK CHAT"
              onBack={onClose}
              reducedMotion={reduced}
            >
              <SettingsCard className="p-2.5 sm:p-3 space-y-1">
                {/* ACCOUNT */}
                <SettingsSectionLabel className="pt-1.5">Account</SettingsSectionLabel>
                <SettingsNavRow
                  icon={<User className="w-5 h-5" />}
                  title="Account Information"
                  subtitle="Name, username, country, email, mobile and UID"
                  onClick={() => setPage('account-info')}
                />
                <SettingsNavRow
                  icon={<Shield className="w-5 h-5" />}
                  title="Security & Privacy"
                  subtitle="Visibility, password, blocked users and deletion"
                  onClick={() => setPage('security-privacy')}
                />
                <SettingsNavRow
                  icon={<Smartphone className="w-5 h-5" />}
                  title="Active Sessions"
                  subtitle="Current device and session controls"
                  onClick={() => setPage('active-sessions')}
                />

                {/* PERSONALIZATION */}
                <SettingsSectionLabel>Personalization</SettingsSectionLabel>
                <SettingsNavRow
                  icon={<Sparkles className="w-5 h-5" />}
                  title="App Logo"
                  subtitle="Choose between 4 FLICK CHAT emblems"
                  onClick={() => setPage('app-logo')}
                />
                <SettingsNavRow
                  icon={<ImageIcon className="w-5 h-5" />}
                  title="Chat Background"
                  subtitle="Customize conversation wallpaper"
                  onClick={() => setPage('chat-background')}
                />
                <SettingsNavRow
                  icon={<Palette className="w-5 h-5" />}
                  title="Appearance"
                  subtitle="Motion and interface feedback"
                  onClick={() => setPage('appearance')}
                />
                <SettingsNavRow
                  icon={<Globe className="w-5 h-5" />}
                  title="Language"
                  subtitle="Preferred interface language"
                  onClick={() => setPage('language')}
                />

                {/* MESSAGING */}
                <SettingsSectionLabel>Messaging</SettingsSectionLabel>
                <SettingsNavRow
                  icon={<MessageSquare className="w-5 h-5" />}
                  title="Chat Settings"
                  subtitle="Enter to send, spacing and media previews"
                  onClick={() => setPage('chat-settings')}
                />
                <SettingsNavRow
                  icon={<Bell className="w-5 h-5" />}
                  title="Notifications"
                  subtitle="Push alerts, DMs, mentions and invites"
                  onClick={() => setPage('notifications')}
                />
                <SettingsNavRow
                  icon={<Users className="w-5 h-5" />}
                  title="Friends & Requests"
                  subtitle="Manage friends and pending requests"
                  onClick={() => {
                    if (onOpenFriends) onOpenFriends();
                    else onClose();
                  }}
                />
                <SettingsNavRow
                  icon={<Monitor className="w-5 h-5" />}
                  title="Groups"
                  subtitle="Open communities and group settings"
                  onClick={() => {
                    if (onOpenGroups) onOpenGroups();
                    else onClose();
                  }}
                />

                {/* CALLING & STREAMING */}
                <SettingsSectionLabel>Calling &amp; Streaming</SettingsSectionLabel>
                <SettingsNavRow
                  icon={<Video className="w-5 h-5" />}
                  title="Video Call Quality"
                  subtitle="2K Free · 4K Basic · 6K Shards"
                  onClick={() => setPage('video-quality')}
                />
                <SettingsNavRow
                  icon={<Radio className="w-5 h-5" />}
                  title="Streaming Quality"
                  subtitle="Screen-sharing resolution presets"
                  onClick={() => setPage('streaming-quality')}
                />
                <SettingsNavRow
                  icon={<Clock className="w-5 h-5" />}
                  title="Call History"
                  subtitle="Incoming, outgoing and missed calls"
                  onClick={() => setPage('call-history')}
                />

                {/* SUPPORT */}
                <SettingsSectionLabel>Support</SettingsSectionLabel>
                <SettingsNavRow
                  icon={<HelpCircle className="w-5 h-5" />}
                  title="Help Center"
                  subtitle="FAQs, report a problem and contact support"
                  onClick={() => setPage('help-center')}
                />
                <SettingsNavRow
                  icon={<Info className="w-5 h-5" />}
                  title="About FLICK CHAT"
                  subtitle="App details and platform information"
                  onClick={() => setPage('about')}
                />

                {/* SESSION / OWNER / SWITCH ACCOUNT */}
                <SettingsSectionLabel>Session</SettingsSectionLabel>
                {showOwnerPanelRow && onOpenOwnerPanel && (
                  <SettingsNavRow
                    icon={<Shield className="w-5 h-5 text-white" />}
                    title="Owner Panel"
                    subtitle="Application administration and telemetry"
                    onClick={onOpenOwnerPanel}
                  />
                )}
                {onOpenSwitchAccount && (
                  <SettingsNavRow
                    icon={<Users className="w-5 h-5" />}
                    title="Switch Account"
                    subtitle="Switch between saved accounts securely"
                    onClick={onOpenSwitchAccount}
                  />
                )}
                <SettingsNavRow
                  icon={<LogOut className="w-5 h-5" />}
                  title="Log Out"
                  subtitle="Sign out of this device"
                  onClick={onRequestLogout}
                />
              </SettingsCard>
            </SettingsPageFrame>
          )}

        {page === 'account-info' && (
          <AccountInformationPage
            key="settings-account-info"
            profile={profile}
            reducedMotion={reduced}
            onBack={() => setPage('main')}
            onOpenChangeName={() => setPage('change-name')}
            onOpenChangeUsername={() => setPage('change-username')}
            onOpenChangeEmail={() => setPage('change-email')}
            onOpenChangePhone={() => setPage('change-phone')}
            onOpenChangePassword={() => setPage('change-password')}
            onSaveCountry={onSaveCountry}
          />
        )}

        {page === 'change-name' && (
          <ChangeAccountNamePage
            key="settings-change-name"
            profile={profile}
            reducedMotion={reduced}
            onBack={() => setPage('account-info')}
            onUpdated={onProfileUpdated}
          />
        )}

        {page === 'change-username' && (
          <ChangeUsernamePage
            key="settings-change-username"
            profile={profile}
            reducedMotion={reduced}
            onBack={() => setPage('account-info')}
            onUpdated={onProfileUpdated}
          />
        )}

        {page === 'change-email' && (
          <ChangeEmailPage
            key="settings-change-email"
            reducedMotion={reduced}
            onBack={() => setPage('account-info')}
          />
        )}

        {page === 'change-phone' && (
          <ChangeMobileNumberPage
            key="settings-change-phone"
            profile={profile}
            reducedMotion={reduced}
            onBack={() => setPage('account-info')}
            onUpdated={(phone) => onProfileUpdated({ ...profile, phone_number: phone })}
          />
        )}

        {page === 'change-password' && (
          <ChangePasswordPage
            key="settings-change-password"
            reducedMotion={reduced}
            onBack={() => setPage('account-info')}
            onChangePassword={onChangePassword}
          />
        )}

        {page === 'security-privacy' && (
          <SecurityPrivacyPage
            key="settings-security-privacy"
            profile={profile}
            blockedFriendships={blockedFriendships}
            reducedMotion={reduced}
            onBack={() => setPage('main')}
            onOpenChangePassword={() => setPage('change-password')}
            onSavePrivacy={onSavePrivacy}
            onUnblockUser={onUnblockUser}
            onDeleteAccount={onDeleteAccount}
          />
        )}

        {page === 'active-sessions' && (
          <ActiveSessionsPage
            key="settings-active-sessions"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'app-logo' && (
          <AppLogoPage
            key="settings-app-logo"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'chat-background' && (
          <ChatBackgroundPage
            key="settings-chat-background"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'appearance' && (
          <AppearancePage
            key="settings-appearance"
            motionPrefs={motionPrefs}
            onUpdateMotionPrefs={onUpdateMotionPrefs}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'language' && (
          <LanguagePage
            key="settings-language"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'chat-settings' && (
          <ChatSettingsPage
            key="settings-chat-settings"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'notifications' && (
          <NotificationsSettingsPage
            key="settings-notifications"
            profile={profile}
            reducedMotion={reduced}
            onBack={() => setPage('main')}
            onSavePrefs={onSaveNotificationPrefs}
            onSavePushToken={onSavePushToken}
          />
        )}

        {page === 'video-quality' && (
          <VideoCallQualityPage
            key="settings-video-quality"
            shardsState={shardsState}
            reducedMotion={reduced}
            onBack={() => setPage('main')}
            onOpenShards={onOpenShards}
          />
        )}

        {page === 'streaming-quality' && (
          <StreamingQualityPage
            key="settings-streaming-quality"
            shardsState={shardsState}
            reducedMotion={reduced}
            onBack={() => setPage('main')}
            onOpenShards={onOpenShards}
          />
        )}

        {page === 'call-history' && (
          <CallHistoryPage
            key="settings-call-history"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'help-center' && (
          <HelpCenterPage
            key="settings-help-center"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}

        {page === 'about' && (
          <AboutFlickPage
            key="settings-about"
            reducedMotion={reduced}
            onBack={() => setPage('main')}
          />
        )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
};

