import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import {
  getChatSettings,
  setChatSettings,
  type ChatSettingsPrefs,
} from '../../lib/appPreferences';
import { registerPushNotifications } from '../../lib/capacitorBridge';
import { useI18n } from '../../lib/i18n';
import {
  fetchActiveSessionsInfo,
  revokeAllOtherSessions,
} from '../../services/flickApi';
import { dedupeById } from '../../lib/dedupe';
import type {
  Friendship,
  NotificationPrefs,
  PrivacyVisibility,
  Profile,
} from '../../types/flick';
import { BrandLogo } from '../BrandLogo';
import {
  SETTINGS_TAP_TRANSITION,
  SettingsBanner,
  SettingsCard,
  SettingsPageFrame,
  SettingsToggleRow,
} from './SettingsShell';

export const SecurityPrivacyPage: React.FC<{
  profile: Profile;
  blockedFriendships: Friendship[];
  reducedMotion?: boolean;
  onBack: () => void;
  onOpenChangePassword: () => void;
  onSavePrivacy: (privacy: PrivacyVisibility, showOnline: boolean) => Promise<void>;
  onUnblockUser: (friendshipId: string) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}> = ({
  profile,
  blockedFriendships,
  reducedMotion = false,
  onBack,
  onOpenChangePassword,
  onSavePrivacy,
  onUnblockUser,
  onDeleteAccount,
}) => {
  const { t } = useI18n();
  const [privacy, setPrivacy] = useState<PrivacyVisibility>(profile.privacy_profile);
  const [showOnline, setShowOnline] = useState<boolean>(profile.show_online_status);
  const [busy, setBusy] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [showDelete, setShowDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (nextPriv: PrivacyVisibility, nextOnline: boolean) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await onSavePrivacy(nextPriv, nextOnline);
      setPrivacy(nextPriv);
      setShowOnline(nextOnline);
      setNotice('Privacy settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save privacy settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPageFrame
      title={t('settings.securityPrivacy.title')}
      subtitle={t('settings.securityPrivacy.sub')}
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      <SettingsCard className="space-y-3">
        <p className="text-sm font-semibold text-white light:text-[#0A0A0B]">
          {t('security.visibility')}
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {(['public', 'friends', 'private'] as PrivacyVisibility[]).map((opt) => (
            <motion.button
              key={opt}
              type="button"
              disabled={busy}
              whileTap={{ scale: 0.96 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => void handleSave(opt, showOnline)}
              className={`min-h-[44px] rounded-[20px] text-xs font-semibold capitalize transition-colors cursor-pointer disabled:opacity-40 ${
                privacy === opt
                  ? 'bg-white light:bg-[#0A0A0B] text-black light:text-white border border-white/80 light:border-[#0A0A0B]'
                  : 'bg-[#111111] light:bg-[#F1F1F4] text-white light:text-[#0A0A0B] border border-white/20 light:border-black/15 hover:bg-white/[0.10] light:hover:bg-black/[0.08]'
              }`}
            >
              {opt === 'public'
                ? t('security.public')
                : opt === 'friends'
                ? t('security.friendsOnly')
                : t('security.private')}
            </motion.button>
          ))}
        </div>
        <div className="pt-2 border-t border-white/[0.08] light:border-black/[0.08]">
          <SettingsToggleRow
            title={t('security.showOnline')}
            subtitle={t('security.showOnlineSub')}
            checked={showOnline}
            disabled={busy}
            onToggle={(next) => void handleSave(privacy, next)}
          />
        </div>
      </SettingsCard>

      <SettingsCard className="space-y-3">
        <p className="text-sm font-semibold text-white light:text-[#0A0A0B]">
          {t('account.password')}
        </p>
        <p className="text-xs text-[#DADADA] light:text-[#52525B]">
          Update your Firebase Authentication password regularly to protect your account.
        </p>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={onOpenChangePassword}
          className="w-full min-h-[46px] rounded-[22px] border border-white/20 light:border-black/15 bg-[#111111] light:bg-[#F1F1F4] text-sm font-semibold text-white light:text-[#0A0A0B] hover:bg-white/[0.10] light:hover:bg-black/[0.08] transition-colors cursor-pointer"
        >
          {t('security.changePassword')}
        </motion.button>
      </SettingsCard>

      <SettingsCard className="space-y-3">
        <p className="text-sm font-semibold text-white light:text-[#0A0A0B]">
          {t('security.blockedUsers', { count: blockedFriendships.length })}
        </p>
        {blockedFriendships.length === 0 ? (
          <p className="text-xs text-[#DADADA] light:text-[#52525B]">
            {t('security.noBlockedUsers')}
          </p>
        ) : (
          <div className="space-y-2">
            {dedupeById(blockedFriendships).map((f) => (
              <div
                key={f.id}
                className="rounded-[20px] border border-white/15 light:border-black/10 bg-[#111111] light:bg-[#F5F5F7] px-4 py-3 flex items-center justify-between gap-3"
              >
                <span className="text-sm font-medium text-white light:text-[#0A0A0B] truncate">
                  {f.peer?.display_name || 'Blocked User'}
                </span>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={SETTINGS_TAP_TRANSITION}
                  onClick={() => void onUnblockUser(f.id)}
                  className="min-h-[38px] px-3.5 rounded-[18px] border border-white/20 light:border-black/15 bg-[#0B0B0B] light:bg-white text-xs font-semibold text-white light:text-[#0A0A0B] hover:bg-white/[0.10] light:hover:bg-[#EDEDF0] transition-colors cursor-pointer shrink-0"
                >
                  Unblock
                </motion.button>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>

      <SettingsCard className="space-y-3">
        <p className="text-sm font-semibold text-white light:text-[#0A0A0B]">
          {t('security.deleteAccountTitle')}
        </p>
        <p className="text-xs text-[#DADADA] light:text-[#52525B] leading-relaxed">
          {t('security.deleteAccountSub')}
        </p>
        {!showDelete ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => setShowDelete(true)}
            className="w-full min-h-[46px] rounded-[22px] border border-white/20 light:border-black/15 bg-[#111111] light:bg-[#F1F1F4] text-sm font-semibold text-white light:text-[#0A0A0B] hover:bg-white/[0.10] light:hover:bg-black/[0.08] transition-colors cursor-pointer"
          >
            {t('security.deleteAccountTitle')}
          </motion.button>
        ) : (
          <div className="space-y-3">
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE to confirm"
              className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
            />
            <div className="grid grid-cols-2 gap-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SETTINGS_TAP_TRANSITION}
                onClick={() => {
                  setShowDelete(false);
                  setDeleteConfirm('');
                }}
                className="min-h-[46px] rounded-[20px] border border-white/20 bg-[#111111] text-sm font-semibold text-white hover:bg-white/[0.10] hover:border-white/35 transition-colors cursor-pointer"
              >
                Cancel
              </motion.button>
              <motion.button
                type="button"
                disabled={deleteConfirm.trim() !== 'DELETE' || busy}
                whileTap={{ scale: 0.97 }}
                transition={SETTINGS_TAP_TRANSITION}
                onClick={() => {
                  setBusy(true);
                  void onDeleteAccount().finally(() => setBusy(false));
                }}
                className="min-h-[46px] rounded-[20px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 cursor-pointer"
              >
                Confirm Delete
              </motion.button>
            </div>
          </div>
        )}
      </SettingsCard>
    </SettingsPageFrame>
  );
};

export const ChangePasswordPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
  onChangePassword: (newPassword: string) => Promise<void>;
}> = ({ reducedMotion = false, onBack, onChangePassword }) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    setNotice(null);
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await onChangePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Password updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPageFrame title="Change Password" onBack={onBack} reducedMotion={reducedMotion}>
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}
      <SettingsCard className="space-y-4">
        <div className="relative">
          <input
            type={showPw ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 characters)"
            className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] pl-4 pr-12 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
          />
          <motion.button
            type="button"
            aria-label={showPw ? 'Hide password' : 'Show password'}
            whileTap={{ scale: 0.9 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => setShowPw((p) => !p)}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-[14px] flex items-center justify-center text-white cursor-pointer"
          >
            {showPw ? <EyeOff className="w-4 h-4 text-white" /> : <Eye className="w-4 h-4 text-white" />}
          </motion.button>
        </div>
        <input
          type={showPw ? 'text' : 'password'}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Confirm new password"
          className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
        />
        <motion.button
          type="button"
          disabled={busy || !newPassword || !confirmPassword}
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={() => void handleSave()}
          className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>Save Password</span>
        </motion.button>
      </SettingsCard>
    </SettingsPageFrame>
  );
};

export const ActiveSessionsPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const [session, setSession] = useState<{
    uid: string;
    email: string | null;
    userAgent: string | null;
    lastSignInTime: string | null;
    tokensValidAfterTime: string | null;
    providers: string[];
    canRevokeSessions: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchActiveSessionsInfo()
      .then((res) => {
        if (active) setSession(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load session info.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRevoke = async () => {
    setRevoking(true);
    setError(null);
    setNotice(null);
    try {
      await revokeAllOtherSessions();
      setNotice('All active refresh tokens were revoked. Other devices will need to sign in again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke sessions.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Active Sessions"
      subtitle="Current signed-in device"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      {loading ? (
        <div className="flex items-center gap-2 text-xs font-medium text-[#DADADA] px-1">
          <Loader2 className="w-4 h-4 animate-spin text-white" />
          <span>Loading session details…</span>
        </div>
      ) : (
        <>
          <SettingsCard className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA]">
              Current Session
            </p>
            <p className="text-sm font-semibold text-white">
              {session?.email || 'Authenticated User'}
            </p>
            {session?.userAgent && (
              <p className="text-xs text-[#DADADA] leading-relaxed">{session.userAgent}</p>
            )}
            {session?.lastSignInTime && (
              <p className="text-xs text-[#DADADA] tabular-nums">
                Last sign-in: {new Date(session.lastSignInTime).toLocaleString()}
              </p>
            )}
          </SettingsCard>

          <motion.button
            type="button"
            disabled={revoking || !session?.canRevokeSessions}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleRevoke()}
            className="w-full min-h-[48px] rounded-[22px] border border-white/20 bg-[#111111] text-sm font-semibold text-white hover:bg-white/[0.10] hover:border-white/35 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {revoking && <Loader2 className="w-4 h-4 animate-spin text-white" />}
            <span>Sign Out All Other Sessions</span>
          </motion.button>
          {!session?.canRevokeSessions && (
            <p className="text-xs text-[#DADADA] px-1">
              Remote session revocation requires server-side Firebase Admin credentials.
            </p>
          )}
        </>
      )}
    </SettingsPageFrame>
  );
};

export const ChatSettingsPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const { t } = useI18n();
  const [prefs, setPrefs] = useState<ChatSettingsPrefs>(() => getChatSettings());
  const update = (next: Partial<ChatSettingsPrefs>) => {
    const merged = { ...prefs, ...next };
    setPrefs(merged);
    setChatSettings(merged);
  };

  return (
    <SettingsPageFrame
      title={t('settings.chatSettings.title')}
      subtitle={t('settings.chatSettings.sub')}
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      <SettingsCard className="divide-y divide-white/[0.08] light:divide-black/[0.08]">
        <SettingsToggleRow
          title={t('chatSettings.enterToSend')}
          subtitle={t('chatSettings.enterToSendSub')}
          checked={prefs.enterToSend}
          onToggle={(v) => update({ enterToSend: v })}
        />
        <SettingsToggleRow
          title={t('chatSettings.compactMessages')}
          subtitle={t('chatSettings.compactMessagesSub')}
          checked={prefs.compactMessages}
          onToggle={(v) => update({ compactMessages: v })}
        />
        <SettingsToggleRow
          title={t('chatSettings.linkPreviews')}
          subtitle={t('chatSettings.linkPreviewsSub')}
          checked={prefs.linkPreviews}
          onToggle={(v) => update({ linkPreviews: v })}
        />
        <SettingsToggleRow
          title={t('chatSettings.autoPlayMedia')}
          subtitle={t('chatSettings.autoPlayMediaSub')}
          checked={prefs.autoPlayMedia}
          onToggle={(v) => update({ autoPlayMedia: v })}
        />
      </SettingsCard>
    </SettingsPageFrame>
  );
};

export const NotificationsSettingsPage: React.FC<{
  profile: Profile;
  reducedMotion?: boolean;
  onBack: () => void;
  onSavePrefs: (prefs: NotificationPrefs) => Promise<void>;
  onSavePushToken: (token: string) => Promise<void>;
}> = ({ profile, reducedMotion = false, onBack, onSavePrefs, onSavePushToken }) => {
  const [prefs, setPrefs] = useState<NotificationPrefs>(profile.notification_prefs);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (key: keyof NotificationPrefs, next: boolean) => {
    const updated = { ...prefs, [key]: next };
    setPrefs(updated);
    setBusy(true);
    setError(null);
    try {
      await onSavePrefs(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save notification settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnablePush = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await registerPushNotifications(onSavePushToken);
      if (res.status === 'granted') setNotice('Push notifications enabled on this device.');
      else if (res.status === 'denied') setError('Notification permission was denied.');
      else setError('Push notifications are not supported in this browser.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable push notifications.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Notifications"
      subtitle="Alerts and push delivery"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      <SettingsCard className="divide-y divide-white/[0.08]">
        <SettingsToggleRow
          title="Direct Messages"
          checked={prefs.messages}
          disabled={busy}
          onToggle={(v) => void toggle('messages', v)}
        />
        <SettingsToggleRow
          title="Friend Requests"
          checked={prefs.friend_requests}
          disabled={busy}
          onToggle={(v) => void toggle('friend_requests', v)}
        />
        <SettingsToggleRow
          title="Group Invites"
          checked={prefs.group_invites}
          disabled={busy}
          onToggle={(v) => void toggle('group_invites', v)}
        />
        <SettingsToggleRow
          title="Mentions"
          checked={prefs.mentions}
          disabled={busy}
          onToggle={(v) => void toggle('mentions', v)}
        />
        <SettingsToggleRow
          title="System Alerts"
          checked={prefs.system}
          disabled={busy}
          onToggle={(v) => void toggle('system', v)}
        />
      </SettingsCard>

      <motion.button
        type="button"
        disabled={busy}
        whileTap={{ scale: 0.97 }}
        transition={SETTINGS_TAP_TRANSITION}
        onClick={() => void handleEnablePush()}
        className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 cursor-pointer"
      >
        Enable Push Notifications
      </motion.button>
    </SettingsPageFrame>
  );
};

export const AboutFlickPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => (
  <SettingsPageFrame
    title="About FLICK CHAT"
    onBack={onBack}
    reducedMotion={reducedMotion}
  >
    <SettingsCard className="flex flex-col items-center text-center py-8 space-y-3">
      <BrandLogo size="lg" layout="stacked" />
      <p className="text-xs text-[#DADADA] max-w-sm leading-relaxed">
        Fast, private messaging, voice rooms, video calling, and community groups built on Firebase Authentication and Supabase.
      </p>
    </SettingsCard>
    <SettingsCard className="space-y-3 text-sm">
      <div className="flex justify-between gap-2">
        <span className="text-[#DADADA]">Application</span>
        <span className="text-white font-semibold">FLICK CHAT</span>
      </div>
      <div className="flex justify-between gap-2 pt-3 border-t border-white/[0.08]">
        <span className="text-[#DADADA]">Package ID</span>
        <span className="text-white font-semibold font-mono text-xs">com.flickchat.app</span>
      </div>
      <div className="flex justify-between gap-2 pt-3 border-t border-white/[0.08]">
        <span className="text-[#DADADA]">Platform</span>
        <span className="text-white font-semibold">Web &amp; Android (Capacitor)</span>
      </div>
    </SettingsCard>
  </SettingsPageFrame>
);
