import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  Laptop,
  Loader2,
  LogOut,
  Monitor,
  RefreshCw,
  Shield,
  Smartphone,
  Tablet,
} from 'lucide-react';
import {
  getChatSettings,
  setChatSettings,
  type ChatSettingsPrefs,
} from '../../lib/appPreferences';
import {
  calculateAppAge,
  formatBuildTimestamp,
  parseDeviceFromUserAgent,
  resolveFullAppBuildMetadata,
  type AppBuildMetadata,
} from '../../lib/appBuildInfo';
import { authApiFetch } from '../../lib/authFetch';
import { registerPushNotifications } from '../../lib/capacitorBridge';
import { useI18n } from '../../lib/i18n';
import {
  fetchActiveSessionsInfo,
  revokeAllOtherSessions,
  signOutAccount,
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
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [showDelete, setShowDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = React.useRef(false);
  const queuedRef = React.useRef<{ privacy: PrivacyVisibility; showOnline: boolean } | null>(null);
  const lastFailedRef = React.useRef<{ privacy: PrivacyVisibility; showOnline: boolean } | null>(null);

  useEffect(() => {
    setPrivacy(profile.privacy_profile);
    setShowOnline(profile.show_online_status);
  }, [profile.privacy_profile, profile.show_online_status]);

  const handleSave = async (nextPriv: PrivacyVisibility, nextOnline: boolean) => {
    // Immediate optimistic UI update (never blocks rapid toggles)
    setPrivacy(nextPriv);
    setShowOnline(nextOnline);
    setError(null);
    setNotice(null);
    setSaveState('saving');

    if (inFlightRef.current) {
      queuedRef.current = { privacy: nextPriv, showOnline: nextOnline };
      return;
    }

    inFlightRef.current = true;
    let target = { privacy: nextPriv, showOnline: nextOnline };
    try {
      while (true) {
        await onSavePrivacy(target.privacy, target.showOnline);
        if (queuedRef.current) {
          target = queuedRef.current;
          queuedRef.current = null;
          continue;
        }
        break;
      }
      lastFailedRef.current = null;
      setSaveState('saved');
      setNotice('Privacy settings saved.');
    } catch (err) {
      lastFailedRef.current = target;
      setSaveState('error');
      setError(err instanceof Error ? err.message : 'Unable to save privacy settings.');
    } finally {
      inFlightRef.current = false;
    }
  };

  const busy = false;
  const [deletingBusy, setDeletingBusy] = useState(false);

  return (
    <SettingsPageFrame
      title={t('settings.securityPrivacy.title')}
      subtitle={t('settings.securityPrivacy.sub')}
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      <div className="flex items-center justify-between px-1 text-[11px]">
        <span className="text-[#9CA3AF]">
          {saveState === 'saving'
            ? 'Saving changes…'
            : saveState === 'saved'
            ? 'All changes saved'
            : saveState === 'error'
            ? 'Save failed — retry available'
            : 'Synced with your account'}
        </span>
        {saveState === 'error' && lastFailedRef.current && (
          <button
            type="button"
            onClick={() => lastFailedRef.current && void handleSave(lastFailedRef.current.privacy, lastFailedRef.current.showOnline)}
            className="px-2.5 py-1 rounded-md bg-white text-black font-bold text-[10px] uppercase cursor-pointer"
          >
            Retry Save
          </button>
        )}
      </div>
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
                disabled={deleteConfirm.trim() !== 'DELETE' || deletingBusy}
                whileTap={{ scale: 0.97 }}
                transition={SETTINGS_TAP_TRANSITION}
                onClick={() => {
                  setDeletingBusy(true);
                  void onDeleteAccount().finally(() => setDeletingBusy(false));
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
  const [signingOutCurrent, setSigningOutCurrent] = useState(false);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchActiveSessionsInfo();
      setSession(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load active session details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const deviceInfo = parseDeviceFromUserAgent(
    session?.userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : null)
  );

  const DeviceIcon =
    deviceInfo.deviceType === 'Android App' ||
    deviceInfo.deviceType === 'Android Browser' ||
    deviceInfo.deviceType === 'iOS'
      ? Smartphone
      : deviceInfo.deviceType === 'Desktop'
      ? Monitor
      : Laptop;

  const handleRevokeOthers = async () => {
    setRevoking(true);
    setError(null);
    setNotice(null);
    try {
      await revokeAllOtherSessions();
      setConfirmRevokeOthers(false);
      setNotice('Other active sessions were revoked on the backend. Other devices must sign in again.');
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke other sessions.');
    } finally {
      setRevoking(false);
    }
  };

  const handleSignOutCurrent = async () => {
    setSigningOutCurrent(true);
    setError(null);
    try {
      await signOutAccount();
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out of this session.');
      setSigningOutCurrent(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Active Sessions"
      subtitle="Manage devices signed in to your account"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#BDBDBD]">
          Current Device
        </span>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadSessions()}
          className="min-h-[34px] px-3 rounded-xl bg-[#111111] border border-white/20 hover:border-white/50 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Sessions</span>
        </button>
      </div>

      {loading ? (
        <SettingsCard className="flex items-center gap-2.5 text-xs font-medium text-[#DADADA] py-6">
          <Loader2 className="w-4 h-4 animate-spin text-white" />
          <span>Loading active sessions…</span>
        </SettingsCard>
      ) : !session ? (
        <SettingsCard className="text-center py-8 text-xs text-[#DADADA] space-y-2">
          <p className="font-semibold text-white">Session information unavailable</p>
          <p>Tap Refresh Sessions to retry connecting to your account backend.</p>
        </SettingsCard>
      ) : (
        <>
          <SettingsCard className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white text-black flex items-center justify-center shrink-0">
                <DeviceIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-white truncate">
                    {deviceInfo.deviceName}
                  </p>
                  <span className="px-2 py-0.5 rounded-md bg-white text-black text-[10px] font-bold uppercase tracking-wide inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Current Session
                  </span>
                </div>
                <p className="text-xs text-[#DADADA]">
                  {deviceInfo.deviceType} · {deviceInfo.browserOrApp}
                </p>
                <p className="text-xs text-[#A1A1AA] truncate">
                  {session.email || 'Verified account'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3 border-t border-white/10 text-xs">
              <div className="rounded-xl bg-[#141414] border border-white/10 p-3 space-y-0.5">
                <p className="text-[10px] uppercase tracking-wider text-[#9A9A9A]">Last Active / Sign-In</p>
                <p className="text-white font-semibold tabular-nums">
                  {session.lastSignInTime
                    ? new Date(session.lastSignInTime).toLocaleString()
                    : 'Unavailable'}
                </p>
              </div>
              <div className="rounded-xl bg-[#141414] border border-white/10 p-3 space-y-0.5">
                <p className="text-[10px] uppercase tracking-wider text-[#9A9A9A]">Sign-In Methods</p>
                <p className="text-white font-semibold">
                  {session.providers.length > 0 ? session.providers.join(', ') : 'Authenticated'}
                </p>
              </div>
              <div className="rounded-xl bg-[#141414] border border-white/10 p-3 space-y-0.5 sm:col-span-2">
                <p className="text-[10px] uppercase tracking-wider text-[#9A9A9A]">Token Revocation Status</p>
                <p className="text-white font-semibold">
                  {session.tokensValidAfterTime
                    ? `Sessions valid after ${new Date(session.tokensValidAfterTime).toLocaleString()}`
                    : 'No prior remote revocations recorded'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={signingOutCurrent}
              onClick={() => void handleSignOutCurrent()}
              className="w-full min-h-[44px] rounded-[18px] border border-white/25 bg-[#141414] hover:bg-white/10 text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              {signingOutCurrent ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogOut className="w-4 h-4" />
              )}
              <span>Sign Out This Session</span>
            </button>
          </SettingsCard>

          <SettingsCard className="space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-bold text-white">Other Devices</p>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                Revokes refresh tokens across all other logged-in phones, tablets, and browsers.
              </p>
            </div>
            {!confirmRevokeOthers ? (
              <motion.button
                type="button"
                disabled={revoking || !session.canRevokeSessions}
                whileTap={{ scale: 0.97 }}
                transition={SETTINGS_TAP_TRANSITION}
                onClick={() => setConfirmRevokeOthers(true)}
                className="w-full min-h-[46px] rounded-[20px] bg-white text-black text-sm font-bold hover:bg-neutral-200 transition-colors disabled:opacity-40 cursor-pointer"
              >
                Sign Out Other Sessions
              </motion.button>
            ) : (
              <div className="rounded-2xl bg-[#141414] border border-white/25 p-3.5 space-y-3">
                <p className="text-xs text-white font-medium">
                  Are you sure you want to sign out all other active sessions? They will need to log in again.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={() => setConfirmRevokeOthers(false)}
                    className="min-h-[40px] rounded-xl border border-white/25 bg-[#0B0B0B] text-xs font-semibold text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={() => void handleRevokeOthers()}
                    className="min-h-[40px] rounded-xl bg-white text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {revoking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Confirm</span>
                  </button>
                </div>
              </div>
            )}
            {!session.canRevokeSessions && (
              <p className="text-[11px] text-[#A1A1AA]">
                Remote revocation requires server-side Firebase Admin credentials to be configured.
              </p>
            )}
          </SettingsCard>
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
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = React.useRef(false);
  const queuedPrefsRef = React.useRef<NotificationPrefs | null>(null);
  const lastFailedPrefsRef = React.useRef<NotificationPrefs | null>(null);

  useEffect(() => {
    setPrefs(profile.notification_prefs);
  }, [profile.notification_prefs]);

  const persistPrefs = async (updated: NotificationPrefs) => {
    setPrefs(updated);
    setError(null);
    setSaveState('saving');
    if (inFlightRef.current) {
      queuedPrefsRef.current = updated;
      return;
    }
    inFlightRef.current = true;
    let target = updated;
    try {
      while (true) {
        await onSavePrefs(target);
        if (queuedPrefsRef.current) {
          target = queuedPrefsRef.current;
          queuedPrefsRef.current = null;
          continue;
        }
        break;
      }
      lastFailedPrefsRef.current = null;
      setSaveState('saved');
    } catch (err) {
      lastFailedPrefsRef.current = target;
      setSaveState('error');
      setError(err instanceof Error ? err.message : 'Unable to save notification settings.');
    } finally {
      inFlightRef.current = false;
    }
  };

  const toggle = (key: keyof NotificationPrefs, next: boolean) => {
    const updated = { ...prefs, [key]: next };
    void persistPrefs(updated);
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
      <div className="flex items-center justify-between px-1 text-[11px]">
        <span className="text-[#9CA3AF]">
          {saveState === 'saving'
            ? 'Saving changes…'
            : saveState === 'saved'
            ? 'Saved'
            : saveState === 'error'
            ? 'Save failed'
            : 'Synced'}
        </span>
        {saveState === 'error' && lastFailedPrefsRef.current && (
          <button
            type="button"
            onClick={() => lastFailedPrefsRef.current && void persistPrefs(lastFailedPrefsRef.current)}
            className="px-2.5 py-1 rounded-md bg-white text-black font-bold text-[10px] uppercase cursor-pointer"
          >
            Retry
          </button>
        )}
      </div>
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      <SettingsCard className="divide-y divide-white/[0.08]">
        <SettingsToggleRow
          title="Direct Messages"
          checked={prefs.messages}
          onToggle={(v) => toggle('messages', v)}
        />
        <SettingsToggleRow
          title="Friend Requests"
          checked={prefs.friend_requests}
          onToggle={(v) => toggle('friend_requests', v)}
        />
        <SettingsToggleRow
          title="Group Invites"
          checked={prefs.group_invites}
          onToggle={(v) => toggle('group_invites', v)}
        />
        <SettingsToggleRow
          title="Mentions"
          checked={prefs.mentions}
          onToggle={(v) => toggle('mentions', v)}
        />
        <SettingsToggleRow
          title="Polls"
          checked={prefs.polls !== false}
          onToggle={(v) => toggle('polls', v)}
        />
        <SettingsToggleRow
          title="System Alerts"
          checked={prefs.system}
          onToggle={(v) => toggle('system', v)}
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
}> = ({ reducedMotion = false, onBack }) => {
  const [meta, setMeta] = useState<AppBuildMetadata | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      let serverInfo: Partial<AppBuildMetadata> | null = null;
      try {
        const res = await authApiFetch('/api/app/info');
        if (res.ok) serverInfo = (await res.json()) as Partial<AppBuildMetadata>;
      } catch {
        // Offline or unavailable
      }
      const resolved = await resolveFullAppBuildMetadata(serverInfo);
      if (active) setMeta(resolved);
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const age = calculateAppAge(meta?.launchDateIso ?? null);

  return (
    <SettingsPageFrame
      title="About FLICK CHAT"
      subtitle="Verified application, developer, technical, and legal details"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {/* 1. Application Information */}
      <SettingsCard className="space-y-4">
        <div className="flex flex-col items-center text-center py-3 space-y-2.5">
          <BrandLogo size="lg" layout="stacked" />
          <p className="text-xs text-[#DADADA] max-w-sm leading-relaxed">
            Private messaging, voice rooms, video calling, servers, Shayari, and Shorts powered by Firebase Authentication and Supabase.
          </p>
        </div>
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5 text-white" />
          Application Information
        </h2>
        <div className="divide-y divide-white/[0.08] text-xs">
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Application Name</span>
            <span className="text-white font-semibold">{meta?.appName || 'FLICK CHAT'}</span>
          </div>
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Version</span>
            <span className="text-white font-semibold font-mono">
              v{meta?.versionName || '1.0.2'}
            </span>
          </div>
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Version Code</span>
            <span className="text-white font-semibold font-mono">
              {meta?.versionCode ? String(meta.versionCode) : 'Unavailable'}
            </span>
          </div>
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Launch / Release Date</span>
            <span className="text-white font-semibold font-mono">
              {meta?.launchDateIso || 'Not configured'}
            </span>
          </div>
          {age.available && (
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#BDBDBD]">Application Age</span>
              <span className="text-white font-semibold">{age.label}</span>
            </div>
          )}
        </div>
      </SettingsCard>

      {/* 2. Developer Information */}
      <SettingsCard className="space-y-3 text-xs">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#BDBDBD]">
          Developer Information
        </h2>
        <p className="text-[#DADADA] leading-relaxed">
          Official developer and support channels are managed inside the FLICK CHAT project configuration. No unverified third-party company claims are displayed here.
        </p>
        <div className="divide-y divide-white/[0.08]">
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Publisher</span>
            <span className="text-white font-semibold">FLICK CHAT</span>
          </div>
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Official Backend</span>
            <span className="text-white font-mono text-[11px] truncate max-w-[200px]">
              https://flick-chat.ethiodeploy.app
            </span>
          </div>
        </div>
      </SettingsCard>

      {/* 3. Technical Information */}
      <SettingsCard className="space-y-3 text-xs">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-white" />
          Technical Information
        </h2>
        <div className="divide-y divide-white/[0.08]">
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Android Package Name</span>
            <span className="text-white font-semibold font-mono">{meta?.packageName || 'com.flickchat.app'}</span>
          </div>
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Platform</span>
            <span className="text-white font-semibold">
              {meta?.platform === 'android' ? 'Android APK (Capacitor)' : 'Web & Android (Capacitor)'}
            </span>
          </div>
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Build Number</span>
            <span className="text-white font-semibold font-mono">
              {meta?.buildNumber ? `#${meta.buildNumber}` : meta?.buildId || 'Unavailable'}
            </span>
          </div>
          <div className="py-2.5 flex justify-between gap-2">
            <span className="text-[#BDBDBD]">Build Date</span>
            <span className="text-white font-semibold font-mono">
              {formatBuildTimestamp(meta?.buildTimestamp)}
            </span>
          </div>
          {meta?.gitCommitSha && (
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#BDBDBD]">Commit SHA</span>
              <span className="text-white font-mono text-[11px]">
                {meta.gitCommitSha.slice(0, 12)}
              </span>
            </div>
          )}
        </div>
      </SettingsCard>

      {/* 4. Legal Information */}
      <SettingsCard className="space-y-3 text-xs">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-white" />
          Legal Information
        </h2>
        <div className="divide-y divide-white/[0.08]">
          {[
            { label: 'Privacy Policy', desc: 'Data protection and messaging privacy disclosures.' },
            { label: 'Terms of Service', desc: 'Account usage rules and platform terms.' },
            { label: 'Community Guidelines', desc: 'Safety standards for chats, servers, Shayari, and Shorts.' },
            { label: 'Open-Source Licenses', desc: 'Built with React, Capacitor, Tailwind CSS, Lucide, Firebase, and Supabase.' },
          ].map((item) => (
            <div key={item.label} className="py-2.5 space-y-0.5">
              <p className="font-semibold text-white">{item.label}</p>
              <p className="text-[11px] text-[#A1A1AA]">{item.desc}</p>
            </div>
          ))}
        </div>
        <p className="text-[10.5px] text-[#9A9A9A] pt-1">
          Published legal document URLs are not yet configured in environment settings.
        </p>
      </SettingsCard>
    </SettingsPageFrame>
  );
};
