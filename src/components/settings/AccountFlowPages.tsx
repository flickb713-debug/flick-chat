import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  PhoneAuthProvider,
  RecaptchaVerifier,
  linkWithPhoneNumber,
  reauthenticateWithCredential,
  updatePhoneNumber,
  verifyBeforeUpdateEmail,
} from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Eye, EyeOff, Loader2, Search } from 'lucide-react';
import {
  COUNTRY_DIAL_OPTIONS,
  findCountryDialOption,
  formatE164Phone,
  isValidE164Phone,
} from '../../data/countryDialCodes';
import { firebaseAuth } from '../../lib/firebase';
import { validateUsername } from '../../lib/validation';
import {
  checkUsernameAvailability,
  syncVerifiedPhoneNumber,
  updateAccountDisplayName,
  updateAccountUsername,
} from '../../services/flickApi';
import type { Profile } from '../../types/flick';
import {
  SETTINGS_TAP_TRANSITION,
  SettingsBanner,
  SettingsCard,
  SettingsPageFrame,
} from './SettingsShell';

function formatFirebaseAuthError(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/invalid-phone-number') return 'Please enter a valid mobile number.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait a few minutes and try again.';
  if (code === 'auth/code-expired' || code === 'auth/session-expired') {
    return 'The verification code expired. Tap Resend Code to request a new one.';
  }
  if (code === 'auth/invalid-verification-code') return 'Incorrect verification code. Please double-check and retry.';
  if (code === 'auth/network-request-failed') return 'Network error. Check your internet connection and try again.';
  if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
    return 'Incorrect password. Please try again.';
  }
  if (code === 'auth/email-already-in-use') return 'That email address is already registered to another account.';
  if (code === 'auth/invalid-email') return 'Please enter a valid email address.';
  if (code === 'auth/requires-recent-login') return 'For your security, please verify your password before continuing.';
  if (code === 'auth/credential-already-in-use') {
    return 'This phone number is already linked to another FLICK CHAT account.';
  }
  if (code === 'auth/quota-exceeded') return 'SMS verification quota reached. Please try again later.';
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

/* ============================================================================
 * 1. CHANGE MOBILE NUMBER (2-screen verified Firebase SMS OTP flow)
 * ============================================================================ */
export const ChangeMobileNumberPage: React.FC<{
  profile: Profile;
  reducedMotion?: boolean;
  onBack: () => void;
  onUpdated: (phoneNumber: string) => void;
}> = ({ profile, reducedMotion = false, onBack, onUpdated }) => {
  const initialCountry = useMemo(
    () => findCountryDialOption(profile.country_code, profile.country),
    [profile.country_code, profile.country]
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [selectedCountry, setSelectedCountry] = useState(initialCountry);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [rawPhone, setRawPhone] = useState('');
  const [fullPhone, setFullPhone] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const confirmationRef = useRef<{ confirm: (code: string) => Promise<unknown> } | null>(null);

  useEffect(() => {
    setSelectedCountry(findCountryDialOption(profile.country_code, profile.country));
  }, [profile.country_code, profile.country]);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = window.setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [countdown]);

  useEffect(() => {
    return () => {
      try {
        recaptchaRef.current?.clear();
      } catch {
        // Ignore cleanup errors
      }
      recaptchaRef.current = null;
    };
  }, []);

  const filteredCountries = countrySearch.trim()
    ? COUNTRY_DIAL_OPTIONS.filter(
        (c) =>
          c.name.toLowerCase().includes(countrySearch.trim().toLowerCase()) ||
          c.dialCode.includes(countrySearch.trim()) ||
          c.code.toLowerCase().includes(countrySearch.trim().toLowerCase())
      )
    : COUNTRY_DIAL_OPTIONS;

  const ensureRecaptcha = (): RecaptchaVerifier => {
    if (!firebaseAuth || !recaptchaContainerRef.current) {
      throw new Error('Firebase Authentication is unavailable.');
    }
    if (recaptchaRef.current) return recaptchaRef.current;
    const verifier = new RecaptchaVerifier(firebaseAuth, recaptchaContainerRef.current, {
      size: 'invisible',
    });
    recaptchaRef.current = verifier;
    return verifier;
  };

  const handleSendOtp = async () => {
    setError(null);
    setNotice(null);
    const e164 = formatE164Phone(selectedCountry.dialCode, rawPhone);
    if (!isValidE164Phone(e164)) {
      setError('Enter a valid mobile number including area digits.');
      return;
    }
    const user = firebaseAuth?.currentUser;
    if (!user) {
      setError('Please sign in again before updating your mobile number.');
      return;
    }

    setBusy(true);
    try {
      const verifier = ensureRecaptcha();
      const provider = new PhoneAuthProvider(firebaseAuth!);
      try {
        const vid = await provider.verifyPhoneNumber(e164, verifier);
        setVerificationId(vid);
        confirmationRef.current = null;
      } catch (verifyErr) {
        const errCode = (verifyErr as { code?: string })?.code;
        if (errCode === 'auth/operation-not-allowed') {
          throw verifyErr;
        }
        const confirmation = await linkWithPhoneNumber(user, e164, verifier);
        confirmationRef.current = confirmation;
        setVerificationId(null);
      }
      setFullPhone(e164);
      setOtpDigits(['', '', '', '', '', '']);
      setCountdown(60);
      setStep(2);
      setNotice('An SMS verification code has been sent to your mobile number.');
    } catch (err) {
      try {
        recaptchaRef.current?.clear();
      } catch {
        // ignore
      }
      recaptchaRef.current = null;
      setError(
        formatFirebaseAuthError(
          err,
          'Unable to send SMS verification code. Verify phone auth is enabled in Firebase Console.'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    setError(null);
    setNotice(null);
    const code = otpDigits.join('');
    if (code.length < 6) {
      setError('Enter the full 6-digit verification code.');
      return;
    }
    const user = firebaseAuth?.currentUser;
    if (!user) {
      setError('Your session expired. Please sign in again.');
      return;
    }

    setBusy(true);
    try {
      if (verificationId) {
        const credential = PhoneAuthProvider.credential(verificationId, code);
        await updatePhoneNumber(user, credential);
      } else if (confirmationRef.current) {
        await confirmationRef.current.confirm(code);
      } else {
        throw new Error('Verification session expired. Request a new SMS code.');
      }

      try {
        const synced = await syncVerifiedPhoneNumber();
        onUpdated(synced.phoneNumber);
      } catch {
        onUpdated(user.phoneNumber || fullPhone);
      }
      setNotice('Your mobile number has been verified and updated.');
      onBack();
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Unable to verify SMS code.'));
    } finally {
      setBusy(false);
    }
  };

  const handleOtpInput = (idx: number, val: string) => {
    const clean = val.replace(/\D/g, '');
    if (!clean) {
      setOtpDigits((prev) => prev.map((d, i) => (i === idx ? '' : d)));
      return;
    }
    if (clean.length > 1) {
      const next = [...otpDigits];
      clean
        .slice(0, 6 - idx)
        .split('')
        .forEach((ch, offset) => {
          next[idx + offset] = ch;
        });
      setOtpDigits(next);
      const focusIdx = Math.min(5, idx + clean.length - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    setOtpDigits((prev) => prev.map((d, i) => (i === idx ? clean : d)));
    if (idx < 5) otpRefs.current[idx + 1]?.focus();
  };

  return (
    <SettingsPageFrame
      title="Change Mobile Number"
      subtitle={step === 1 ? 'Step 1 of 2' : 'Step 2 of 2'}
      onBack={step === 2 ? () => setStep(1) : onBack}
      reducedMotion={reducedMotion}
    >
      <div ref={recaptchaContainerRef} />
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      {step === 1 ? (
        <SettingsCard className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Enter your new mobile number</h2>
            <p className="text-xs text-[#DADADA] leading-relaxed">
              Your registered number is only updated after successful SMS verification.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA]">
              Country
            </label>
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => setCountryPickerOpen((prev) => !prev)}
              className="w-full min-h-[48px] rounded-[20px] border border-white/25 bg-[#111111] hover:bg-white/[0.08] hover:border-white/40 px-4 flex items-center justify-between text-sm text-white transition-colors cursor-pointer"
            >
              <span className="truncate font-medium">
                {selectedCountry.flag} {selectedCountry.name} ({selectedCountry.dialCode})
              </span>
              <span className="text-xs font-semibold text-[#DADADA]">Change</span>
            </motion.button>

            <AnimatePresence>
              {countryPickerOpen && (
                <motion.div
                  initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="rounded-[20px] border border-white/20 bg-[#111111] p-3 space-y-2.5 overflow-hidden"
                >
                  <div className="relative">
                    <Search className="w-4 h-4 text-white/80 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      placeholder="Search country or code…"
                      className="w-full min-h-[44px] rounded-[18px] bg-[#0B0B0B] border border-white/25 focus:border-white/55 pl-10 pr-3.5 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
                    />
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-1">
                    {filteredCountries.slice(0, 80).map((c) => (
                      <motion.button
                        key={c.code}
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        transition={SETTINGS_TAP_TRANSITION}
                        onClick={() => {
                          setSelectedCountry(c);
                          setCountryPickerOpen(false);
                          setCountrySearch('');
                        }}
                        className={`w-full min-h-[42px] px-3.5 rounded-[18px] border flex items-center justify-between text-sm transition-colors cursor-pointer ${
                          c.code === selectedCountry.code
                            ? 'bg-white text-black font-semibold border-white/80'
                            : 'bg-[#0B0B0B] text-white border-white/15 hover:bg-white/[0.10] hover:border-white/30'
                        }`}
                      >
                        <span className="truncate">
                          {c.flag} {c.name}
                        </span>
                        <span className="tabular-nums shrink-0">{c.dialCode}</span>
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="new-mobile-input"
              className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA]"
            >
              Mobile Number
            </label>
            <div className="flex gap-2">
              <div className="min-h-[48px] px-3.5 rounded-[20px] border border-white/20 bg-[#111111] flex items-center text-sm font-semibold text-white tabular-nums shrink-0">
                {selectedCountry.flag} {selectedCountry.dialCode}
              </div>
              <input
                id="new-mobile-input"
                type="tel"
                inputMode="tel"
                value={rawPhone}
                onChange={(e) => setRawPhone(e.target.value)}
                placeholder="300 1234567"
                className="flex-1 min-w-0 min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 text-sm text-white placeholder:text-[#BDBDBD] tabular-nums focus:outline-none transition-colors"
              />
            </div>
          </div>

          <motion.button
            type="button"
            disabled={busy || !rawPhone.trim()}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleSendOtp()}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Continue</span>
          </motion.button>
        </SettingsCard>
      ) : (
        <SettingsCard className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">
              An SMS verification code has been sent to your mobile number.
            </h2>
            <p className="text-xs text-[#DADADA] tabular-nums">
              Sent to <span className="text-white font-semibold">{fullPhone}</span>. Enter verification code below.
            </p>
          </div>

          <div className="grid grid-cols-6 gap-2 sm:gap-3">
            {otpDigits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  otpRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                maxLength={6}
                aria-label={`Verification digit ${idx + 1}`}
                value={digit}
                onChange={(e) => handleOtpInput(idx, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
                    otpRefs.current[idx - 1]?.focus();
                  }
                }}
                className="h-14 rounded-[18px] border border-white/30 focus:border-white/75 bg-[#111111] text-center text-lg font-bold text-white tabular-nums focus:outline-none transition-colors"
              />
            ))}
          </div>

          <div className="flex items-center justify-between text-xs text-[#DADADA]">
            <span>Didn&apos;t receive the code?</span>
            <motion.button
              type="button"
              disabled={countdown > 0 || busy}
              whileTap={{ scale: 0.94 }}
              transition={SETTINGS_TAP_TRANSITION}
              onClick={() => void handleSendOtp()}
              className="px-3 py-1.5 rounded-[18px] border border-white/25 bg-[#111111] text-white font-semibold hover:border-white/40 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer tabular-nums"
            >
              {countdown > 0 ? `Resend in ${countdown}s` : 'Resend Code'}
            </motion.button>
          </div>

          <motion.button
            type="button"
            disabled={busy || otpDigits.join('').length < 6}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleVerifyOtp()}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Verify &amp; Continue</span>
          </motion.button>
        </SettingsCard>
      )}
    </SettingsPageFrame>
  );
};

/* ============================================================================
 * 2. CHANGE EMAIL (4-screen reauth + verifyBeforeUpdateEmail flow)
 * ============================================================================ */
export const ChangeEmailPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const currentEmail = firebaseAuth?.currentUser?.email || '';
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleContinueEmail = () => {
    setError(null);
    const clean = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('Enter a valid email address.');
      return;
    }
    if (clean === currentEmail.toLowerCase()) {
      setError('New email must be different from your current email address.');
      return;
    }
    setNewEmail(clean);
    setStep(2);
  };

  const handleVerifyPassword = async () => {
    setError(null);
    const user = firebaseAuth?.currentUser;
    if (!user || !user.email) {
      setError('Unable to verify account credentials. Please sign in again.');
      return;
    }
    if (!password) {
      setError('Enter your current account password.');
      return;
    }
    setBusy(true);
    try {
      const cred = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, cred);
      setStep(3);
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Password verification failed.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSendVerification = async () => {
    setError(null);
    const user = firebaseAuth?.currentUser;
    if (!user) {
      setError('Please sign in again before changing your email.');
      return;
    }
    setBusy(true);
    try {
      await verifyBeforeUpdateEmail(user, newEmail);
      setStep(4);
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Unable to send verification email.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Change Email"
      subtitle={`Step ${step} of 4`}
      onBack={step > 1 && step < 4 ? () => setStep((s) => (s - 1) as 1 | 2 | 3) : onBack}
      reducedMotion={reducedMotion}
    >
      {error && <SettingsBanner tone="error" message={error} />}

      {step === 1 && (
        <SettingsCard className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Enter your new email address</h2>
            <p className="text-xs text-[#DADADA]">
              Current email:{' '}
              <span className="text-white font-semibold">{currentEmail || 'Not available'}</span>
            </p>
          </div>
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="name@example.com"
            className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
          />
          <motion.button
            type="button"
            disabled={!newEmail.trim()}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={handleContinueEmail}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 cursor-pointer"
          >
            Continue
          </motion.button>
        </SettingsCard>
      )}

      {step === 2 && (
        <SettingsCard className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Verify your account password</h2>
            <p className="text-xs text-[#DADADA]">
              Confirm your identity before sending a verification email to{' '}
              <span className="text-white font-semibold">{newEmail}</span>.
            </p>
          </div>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Current password"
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
          <motion.button
            type="button"
            disabled={busy || !password}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleVerifyPassword()}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Verify Password</span>
          </motion.button>
        </SettingsCard>
      )}

      {step === 3 && (
        <SettingsCard className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">
              Send verification email to {newEmail}
            </h2>
            <p className="text-xs text-[#DADADA] leading-relaxed">
              Your account email remains unchanged until you click the verification link sent to your new inbox.
            </p>
          </div>
          <motion.button
            type="button"
            disabled={busy}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleSendVerification()}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Send Verification Email</span>
          </motion.button>
        </SettingsCard>
      )}

      {step === 4 && (
        <SettingsCard className="space-y-4 text-center py-8">
          <div className="w-12 h-12 mx-auto rounded-[18px] border border-white/40 bg-[#111111] flex items-center justify-center text-white">
            <Check className="w-6 h-6 text-white" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-white">
              Email Change Pending Verification
            </h2>
            <p className="text-xs text-[#DADADA] leading-relaxed max-w-md mx-auto">
              We sent a verification link to <span className="text-white font-semibold">{newEmail}</span>. Your email updates automatically once verified.
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={onBack}
            className="min-h-[46px] px-6 rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors cursor-pointer"
          >
            Back to Account Information
          </motion.button>
        </SettingsCard>
      )}
    </SettingsPageFrame>
  );
};

/* ============================================================================
 * 3. CHANGE USERNAME (3-screen availability + password + confirm flow)
 * ============================================================================ */
export const ChangeUsernamePage: React.FC<{
  profile: Profile;
  reducedMotion?: boolean;
  onBack: () => void;
  onUpdated: (profile: Profile) => void;
}> = ({ profile, reducedMotion = false, onBack, onUpdated }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rawUsername, setRawUsername] = useState(profile.username?.replace(/^@+/, '') || '');
  const [availability, setAvailability] = useState<{
    checking: boolean;
    available: boolean | null;
    reason?: string;
    normalized?: string;
  }>({ checking: false, available: null });
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasPasswordProvider = Boolean(
    firebaseAuth?.currentUser?.providerData?.some((p) => p.providerId === 'password')
  );

  useEffect(() => {
    const clean = rawUsername.trim().replace(/^@+/, '').toLowerCase();
    const current = (profile.username || '').trim().replace(/^@+/, '').toLowerCase();
    if (!clean) {
      setAvailability({ checking: false, available: null });
      return;
    }
    const formatErr = validateUsername(clean);
    if (formatErr) {
      setAvailability({ checking: false, available: false, reason: formatErr });
      return;
    }
    if (clean === current) {
      setAvailability({ checking: false, available: false, reason: 'This is already your current username.' });
      return;
    }

    let active = true;
    setAvailability({ checking: true, available: null });
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(clean)
        .then((res) => {
          if (!active) return;
          setAvailability({
            checking: false,
            available: res.available,
            reason: res.available ? undefined : res.reason || 'That username is already taken.',
            normalized: res.normalized,
          });
        })
        .catch(() => {
          if (active) {
            setAvailability({
              checking: false,
              available: null,
              reason: 'Unable to check availability right now.',
            });
          }
        });
    }, 320);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [rawUsername, profile.username]);

  const handleStepTwoContinue = async () => {
    setError(null);
    const user = firebaseAuth?.currentUser;
    if (hasPasswordProvider && user?.email) {
      if (!password) {
        setError('Enter your account password.');
        return;
      }
      setBusy(true);
      try {
        const cred = EmailAuthProvider.credential(user.email, password);
        await reauthenticateWithCredential(user, cred);
        setStep(3);
      } catch (err) {
        setError(formatFirebaseAuthError(err, 'Password verification failed.'));
      } finally {
        setBusy(false);
      }
      return;
    }
    setStep(3);
  };

  const handleSaveUsername = async () => {
    setError(null);
    setBusy(true);
    try {
      const target = (availability.normalized || rawUsername).trim().replace(/^@+/, '').toLowerCase();
      const res = await updateAccountUsername(target);
      onUpdated(res.profile);
      onBack();
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Unable to save new username.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Change Username"
      subtitle={`Step ${step} of 3`}
      onBack={step > 1 ? () => setStep((s) => (s - 1) as 1 | 2) : onBack}
      reducedMotion={reducedMotion}
    >
      {error && <SettingsBanner tone="error" message={error} />}

      {step === 1 && (
        <SettingsCard className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Enter your new username</h2>
            <p className="text-xs text-[#DADADA]">
              3–24 characters using lowercase letters, numbers, or underscores.
            </p>
          </div>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-white">
              @
            </span>
            <input
              type="text"
              value={rawUsername}
              onChange={(e) => setRawUsername(e.target.value.replace(/^@+/, '').toLowerCase())}
              placeholder="new_username"
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] pl-9 pr-4 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
            />
          </div>
          <div className="min-h-[20px] text-xs">
            {availability.checking && (
              <span className="text-[#DADADA] flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                Checking availability…
              </span>
            )}
            {!availability.checking && availability.available === true && (
              <span className="text-white font-semibold flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-white" />@{rawUsername.trim()} is available
              </span>
            )}
            {!availability.checking && availability.available === false && availability.reason && (
              <span className="text-[#DADADA] font-medium">{availability.reason}</span>
            )}
          </div>
          <motion.button
            type="button"
            disabled={!availability.available || availability.checking}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => setStep(hasPasswordProvider ? 2 : 3)}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 cursor-pointer"
          >
            Continue
          </motion.button>
        </SettingsCard>
      )}

      {step === 2 && (
        <SettingsCard className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Enter your account password.</h2>
            <p className="text-xs text-[#DADADA]">
              Verify your password before claiming{' '}
              <span className="text-white font-semibold">@{rawUsername.trim()}</span>.
            </p>
          </div>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Account password"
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
          <motion.button
            type="button"
            disabled={busy || !password}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleStepTwoContinue()}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Continue</span>
          </motion.button>
        </SettingsCard>
      )}

      {step === 3 && (
        <SettingsCard className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">Confirm Username Change</h2>
            <p className="text-xs text-[#DADADA] leading-relaxed">
              Your username will be updated across FLICK CHAT and your Supabase profile.
            </p>
          </div>
          <div className="rounded-[20px] border border-white/20 bg-[#111111] p-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-2">
              <span className="text-[#DADADA]">Current</span>
              <span className="text-white font-medium">
                @{profile.username?.replace(/^@+/, '') || 'none'}
              </span>
            </div>
            <div className="flex justify-between gap-2 pt-2.5 border-t border-white/[0.08]">
              <span className="text-[#DADADA]">New Username</span>
              <span className="text-white font-semibold">@{rawUsername.trim()}</span>
            </div>
          </div>
          <motion.button
            type="button"
            disabled={busy}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleSaveUsername()}
            className="w-full min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Save Changes</span>
          </motion.button>
        </SettingsCard>
      )}
    </SettingsPageFrame>
  );
};

/* ============================================================================
 * 4. CHANGE ACCOUNT NAME
 * ============================================================================ */
export const ChangeAccountNamePage: React.FC<{
  profile: Profile;
  reducedMotion?: boolean;
  onBack: () => void;
  onUpdated: (profile: Profile) => void;
}> = ({ profile, reducedMotion = false, onBack, onUpdated }) => {
  const [newName, setNewName] = useState(profile.display_name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    const clean = newName.trim();
    if (clean.length < 2 || clean.length > 32) {
      setError('Account name must be between 2 and 32 characters.');
      return;
    }
    setBusy(true);
    try {
      const updated = await updateAccountDisplayName(clean);
      onUpdated(updated);
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update account name.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Change Account Name"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {error && <SettingsBanner tone="error" message={error} />}
      <SettingsCard className="space-y-4">
        <div className="rounded-[20px] border border-white/20 bg-[#111111] px-4 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA]">
            Current Account Name
          </p>
          <p className="text-sm font-semibold text-white mt-1">{profile.display_name}</p>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="new-account-name-input"
            className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#DADADA]"
          >
            New Account Name
          </label>
          <input
            id="new-account-name-input"
            type="text"
            maxLength={32}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Enter new account name"
            className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <motion.button
            type="button"
            disabled={busy}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={onBack}
            className="min-h-[48px] rounded-[22px] border border-white/20 bg-[#111111] text-white text-sm font-semibold hover:bg-white/[0.10] hover:border-white/35 transition-colors cursor-pointer disabled:opacity-40"
          >
            Cancel
          </motion.button>
          <motion.button
            type="button"
            disabled={busy || newName.trim().length < 2}
            whileTap={{ scale: 0.97 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => void handleSave()}
            className="min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Save Changes</span>
          </motion.button>
        </div>
      </SettingsCard>
    </SettingsPageFrame>
  );
};
