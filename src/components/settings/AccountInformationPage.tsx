import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { ALL_COUNTRIES } from '../../data/countries';
import { firebaseAuth } from '../../lib/firebase';
import { useI18n } from '../../lib/i18n';
import { fetchAccountInfo, type AccountInfoPayload } from '../../services/flickApi';
import type { Profile } from '../../types/flick';
import { SETTINGS_TAP_TRANSITION, SettingsBanner, SettingsPageFrame } from './SettingsShell';

interface AccountInformationPageProps {
  profile: Profile;
  reducedMotion?: boolean;
  onBack: () => void;
  onOpenChangeName: () => void;
  onOpenChangeUsername: () => void;
  onOpenChangeEmail: () => void;
  onOpenChangePhone: () => void;
  onOpenChangePassword: () => void;
  onSaveCountry: (country: string, countryCode: string) => Promise<void>;
}

function formatCreationDate(raw: string | null | undefined): string {
  if (!raw) return 'Not available';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Not available';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export const AccountInformationPage: React.FC<AccountInformationPageProps> = ({
  profile,
  reducedMotion = false,
  onBack,
  onOpenChangeName,
  onOpenChangeUsername,
  onOpenChangeEmail,
  onOpenChangePhone,
  onOpenChangePassword,
  onSaveCountry,
}) => {
  const { t, formatDate } = useI18n();
  const [info, setInfo] = useState<AccountInfoPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [showPasswordNote, setShowPasswordNote] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [editingCountry, setEditingCountry] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [savingCountry, setSavingCountry] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchAccountInfo()
      .then((res) => {
        if (active) setInfo(res);
      })
      .catch(() => {
        // Fallback to live client profile + Firebase currentUser without blocking UI
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile.id, profile.display_name, profile.username, profile.country_code, profile.phone_number]);

  const fbUser = firebaseAuth?.currentUser ?? null;
  const resolvedName = info?.profile.display_name || profile.display_name || 'Not set';
  const resolvedUsername = info?.profile.username || profile.username || '';
  const resolvedCountryCode = info?.profile.country_code || profile.country_code || '';
  const matchedCountry = ALL_COUNTRIES.find((c) => c.code === resolvedCountryCode.toUpperCase());
  const resolvedCountryLabel = matchedCountry
    ? `${matchedCountry.flag} ${matchedCountry.name}`
    : profile.country || 'Not set';
  const resolvedEmail = info?.firebase.email || fbUser?.email || profile.email || 'Not set';
  const resolvedPhone =
    info?.firebase.phoneNumber || fbUser?.phoneNumber || profile.phone_number || 'Not linked';
  const resolvedCreatedRaw =
    info?.firebase.creationTime || fbUser?.metadata?.creationTime || profile.created_at;
  const resolvedCreated = resolvedCreatedRaw
    ? formatDate(resolvedCreatedRaw, { year: 'numeric', month: 'long', day: 'numeric' }) ||
      formatCreationDate(resolvedCreatedRaw)
    : t('common.notAvailable');
  const resolvedUid = info?.firebase.uid || fbUser?.uid || profile.firebase_uid || t('common.notAvailable');

  const filteredCountries = countrySearch.trim()
    ? ALL_COUNTRIES.filter(
        (c) =>
          c.name.toLowerCase().includes(countrySearch.trim().toLowerCase()) ||
          c.code.toLowerCase().includes(countrySearch.trim().toLowerCase())
      )
    : ALL_COUNTRIES;

  const handleCopyUid = async () => {
    if (!resolvedUid || resolvedUid === 'Not available') return;
    try {
      await navigator.clipboard.writeText(resolvedUid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      setError('Unable to copy UID to clipboard.');
    }
  };

  const handleSelectCountry = async (code: string, name: string) => {
    setSavingCountry(true);
    setError(null);
    setNotice(null);
    try {
      await onSaveCountry(name, code);
      setEditingCountry(false);
      setCountrySearch('');
      setNotice(`Country updated to ${name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update country.');
    } finally {
      setSavingCountry(false);
    }
  };

  return (
    <SettingsPageFrame
      title={t('settings.accountInfo.title')}
      subtitle="Your verified account details"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      {loading && (
        <div className="flex items-center gap-2 text-xs font-medium text-[#DADADA] light:text-[#52525B] px-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      )}

      <div className="space-y-3">
        {/* 1. Account Name */}
        <motion.button
          type="button"
          onClick={onOpenChangeName}
          whileTap={{ scale: 0.975 }}
          transition={SETTINGS_TAP_TRANSITION}
          className="w-full rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white hover:bg-[#111111] light:hover:bg-[#F1F1F4] hover:border-white/35 px-4 py-4 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
              {t('account.name')}
            </p>
            <p className="text-sm font-semibold text-white light:text-[#0A0A0B] truncate mt-1">
              {resolvedName}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-white/75 light:text-black/55 shrink-0 rtl-flip" />
        </motion.button>

        {/* 2. Username */}
        <motion.button
          type="button"
          onClick={onOpenChangeUsername}
          whileTap={{ scale: 0.975 }}
          transition={SETTINGS_TAP_TRANSITION}
          className="w-full rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white hover:bg-[#111111] light:hover:bg-[#F1F1F4] hover:border-white/35 px-4 py-4 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
              {t('account.username')}
            </p>
            <p className="text-sm font-semibold text-white light:text-[#0A0A0B] truncate mt-1">
              {resolvedUsername ? `@${resolvedUsername.replace(/^@+/, '')}` : t('common.notSet')}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-white/75 light:text-black/55 shrink-0 rtl-flip" />
        </motion.button>

        {/* 3. Country */}
        <div className="rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white overflow-hidden">
          <motion.button
            type="button"
            onClick={() => setEditingCountry((prev) => !prev)}
            whileTap={{ scale: 0.98 }}
            transition={SETTINGS_TAP_TRANSITION}
            className="w-full hover:bg-[#111111] light:hover:bg-[#F1F1F4] px-4 py-4 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
                {t('account.country')}
              </p>
              <p className="text-sm font-semibold text-white light:text-[#0A0A0B] truncate mt-1">
                {resolvedCountryLabel}
              </p>
            </div>
            <ChevronRight
              className={`w-4 h-4 text-white/75 light:text-black/55 shrink-0 transition-transform rtl-flip ${
                editingCountry ? 'rotate-90' : ''
              }`}
            />
          </motion.button>

          <AnimatePresence>
            {editingCountry && (
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="border-t border-white/10 light:border-black/10 bg-[#111111] light:bg-[#F5F5F7] p-3.5 space-y-2.5 overflow-hidden"
              >
                <input
                  type="text"
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder="Search country…"
                  className="w-full min-h-[46px] rounded-[20px] bg-[#0B0B0B] light:bg-white border border-white/25 light:border-black/15 focus:border-white/55 light:focus:border-[#0A0A0B] px-4 text-sm text-white light:text-[#0A0A0B] placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
                />
                <div className="max-h-56 overflow-y-auto space-y-1.5">
                  {filteredCountries.slice(0, 60).map((c) => {
                    const isCurrent = c.code === resolvedCountryCode.toUpperCase();
                    return (
                      <motion.button
                        key={c.code}
                        type="button"
                        disabled={savingCountry}
                        whileTap={{ scale: 0.98 }}
                        transition={SETTINGS_TAP_TRANSITION}
                        onClick={() => void handleSelectCountry(c.code, c.name)}
                        className={`w-full min-h-[44px] px-3.5 rounded-[18px] border flex items-center justify-between text-sm text-start cursor-pointer transition-colors disabled:opacity-40 ${
                          isCurrent
                            ? 'bg-white light:bg-[#0A0A0B] text-black light:text-white font-semibold border-white/80 light:border-[#0A0A0B]'
                            : 'bg-[#0B0B0B] light:bg-white text-white light:text-[#0A0A0B] border-white/15 light:border-black/10 hover:bg-white/[0.10] light:hover:bg-black/[0.06]'
                        }`}
                      >
                        <span className="truncate">
                          {c.flag} {c.name}
                        </span>
                        {isCurrent && <Check className="w-4 h-4 shrink-0" />}
                      </motion.button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 4. Password (masked with eye visibility icon — never stores plaintext passwords) */}
        <div className="rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white px-4 py-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
                {t('account.password')}
              </p>
              <p className="text-sm font-semibold text-white light:text-[#0A0A0B] mt-1 tracking-wider font-mono">
                {showPasswordNote ? 'Protected by Firebase Auth' : '••••••••••••'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <motion.button
                type="button"
                aria-label={showPasswordNote ? 'Hide password info' : 'Show password info'}
                whileTap={{ scale: 0.93 }}
                transition={SETTINGS_TAP_TRANSITION}
                onClick={() => setShowPasswordNote((prev) => !prev)}
                className="min-h-[40px] min-w-[40px] rounded-[18px] border border-white/20 bg-[#111111] hover:bg-white/[0.10] hover:border-white/35 flex items-center justify-center text-white transition-colors cursor-pointer"
              >
                {showPasswordNote ? (
                  <EyeOff className="w-4 h-4 text-white" />
                ) : (
                  <Eye className="w-4 h-4 text-white" />
                )}
              </motion.button>
              <motion.button
                type="button"
                aria-label="Change password"
                whileTap={{ scale: 0.95 }}
                transition={SETTINGS_TAP_TRANSITION}
                onClick={onOpenChangePassword}
                className="min-h-[40px] px-3.5 rounded-[18px] border border-white/20 bg-[#111111] hover:bg-white/[0.10] hover:border-white/35 flex items-center gap-1 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <span>Change</span>
                <ChevronRight className="w-3.5 h-3.5 text-white" />
              </motion.button>
            </div>
          </div>
          <AnimatePresence>
            {showPasswordNote && (
              <motion.p
                initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={SETTINGS_TAP_TRANSITION}
                className="rounded-[18px] border border-white/15 bg-[#111111] px-3.5 py-2.5 text-xs text-[#DADADA] leading-relaxed"
              >
                FLICK CHAT never stores plaintext passwords. Your password is encrypted and managed securely by Firebase Authentication.
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        {/* 5. Email */}
        <motion.button
          type="button"
          onClick={onOpenChangeEmail}
          whileTap={{ scale: 0.975 }}
          transition={SETTINGS_TAP_TRANSITION}
          className="w-full rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white hover:bg-[#111111] light:hover:bg-[#F1F1F4] hover:border-white/35 px-4 py-4 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
              {t('account.email')}
            </p>
            <p className="text-sm font-semibold text-white light:text-[#0A0A0B] truncate mt-1">
              {resolvedEmail}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-white/75 light:text-black/55 shrink-0 rtl-flip" />
        </motion.button>

        {/* 6. Mobile Number */}
        <motion.button
          type="button"
          onClick={onOpenChangePhone}
          whileTap={{ scale: 0.975 }}
          transition={SETTINGS_TAP_TRANSITION}
          className="w-full rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white hover:bg-[#111111] light:hover:bg-[#F1F1F4] hover:border-white/35 px-4 py-4 flex items-center justify-between gap-3 text-start transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
              {t('account.phone')}
            </p>
            <p className="text-sm font-semibold text-white light:text-[#0A0A0B] truncate mt-1 tabular-nums">
              {resolvedPhone}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-white/75 light:text-black/55 shrink-0 rtl-flip" />
        </motion.button>

        {/* 7. Account Creation Date */}
        <div className="rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white px-4 py-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
            {t('account.created')}
          </p>
          <p className="text-sm font-semibold text-white light:text-[#0A0A0B] mt-1 tabular-nums">
            {resolvedCreated}
          </p>
        </div>

        {/* 8. Firebase UID */}
        <div className="rounded-[24px] border border-white/20 light:border-black/10 bg-[#0B0B0B] light:bg-white px-4 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA] light:text-[#52525B]">
              {t('account.uid')}
            </p>
            <p className="text-xs sm:text-sm font-semibold font-mono text-white light:text-[#0A0A0B] break-all mt-1">
              {resolvedUid}
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleCopyUid()}
            aria-label={t('common.copy')}
            className="min-h-[40px] min-w-[40px] rounded-[18px] border border-white/20 light:border-black/15 bg-[#111111] light:bg-[#F1F1F4] hover:bg-white/[0.10] light:hover:bg-black/[0.08] flex items-center justify-center text-white light:text-[#0A0A0B] shrink-0 transition-colors cursor-pointer"
          >
            {copiedUid ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </motion.button>
        </div>
      </div>
    </SettingsPageFrame>
  );
};
