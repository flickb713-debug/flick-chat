import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  User,
  XCircle,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  getStartupConfigDiagnostics,
  logSafeStartupConfigDiagnostics,
} from '../lib/configDiagnostics';
import { isFirebaseConfigured } from '../lib/firebase';
import { initializeSupabaseFromRuntime, isSupabaseConfigured } from '../lib/supabase';
import {
  isValidEmail,
  sanitizeUsernameInput,
  validatePasswordStrength,
  validateUsername,
} from '../lib/validation';
import {
  checkUsernameAvailability,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../services/flickApi';
import type { Profile } from '../types/flick';

interface AuthGateProps {
  reducedMotion: boolean;
  initialSuccessKind?: 'login' | 'signup' | null;
  onPendingAuthSuccess: (pending: boolean) => void;
  onAuthConfirmed: (profile?: Profile) => void;
}

type UsernameCheckState =
  | { status: 'idle'; checkedFor: string; message: string | null; suggestions: string[] }
  | { status: 'checking'; checkedFor: string; message: string | null; suggestions: string[] }
  | { status: 'available'; checkedFor: string; message: string; suggestions: string[] }
  | { status: 'taken'; checkedFor: string; message: string; suggestions: string[] }
  | { status: 'invalid'; checkedFor: string; message: string; suggestions: string[] }
  | { status: 'error'; checkedFor: string; message: string; suggestions: string[] };

const CELEBRATION_PARTICLES = [
  { left: '34%', top: '42%', px: '-28px', delay: '0s' },
  { left: '66%', top: '40%', px: '26px', delay: '0.15s' },
  { left: '42%', top: '34%', px: '-16px', delay: '0.3s' },
  { left: '58%', top: '36%', px: '18px', delay: '0.45s' },
  { left: '50%', top: '30%', px: '4px', delay: '0.2s' },
  { left: '38%', top: '56%', px: '-22px', delay: '0.55s' },
  { left: '62%', top: '54%', px: '22px', delay: '0.4s' },
];

const GoogleIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12Z"
    />
    <path
      fill="#34A853"
      d="M3.5 7.4l3.2 2.3C7.6 7.6 9.6 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 8.3 2.4 5.1 4.5 3.5 7.4Z"
    />
    <path
      fill="#FBBC05"
      d="M12 21.6c2.6 0 4.8-.9 6.4-2.4l-3-2.4c-.8.5-1.9.9-3.4.9-3.8 0-5.1-2.5-5.4-3.7l-3.2 2.5c1.6 3 4.8 5.1 8.6 5.1Z"
    />
    <path
      fill="#4285F4"
      d="M21.6 14.3c0-.5-.1-.9-.1-1.3H12v3.9h5.4c-.3 1.2-1 2.1-2 2.7l3 2.4c1.8-1.6 3.2-4.1 3.2-7.7Z"
    />
  </svg>
);

export const AuthGate: React.FC<AuthGateProps> = ({
  reducedMotion,
  initialSuccessKind = null,
  onPendingAuthSuccess,
  onAuthConfirmed,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');

  // Shared & Login fields
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameInputNotice, setUsernameInputNotice] = useState<string | null>(null);
  const [usernameCheck, setUsernameCheck] = useState<UsernameCheckState>({
    status: 'idle',
    checkedFor: '',
    message: null,
    suggestions: [],
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [successKind, setSuccessKind] = useState<'login' | 'signup' | null>(initialSuccessKind);
  const [syncedProfile, setSyncedProfile] = useState<Profile | undefined>(undefined);

  const [configDiag, setConfigDiag] = useState(() => getStartupConfigDiagnostics());

  const submitLockRef = useRef(false);
  const usernameAbortRef = useRef<AbortController | null>(null);
  const usernameSeqRef = useRef(0);

  useEffect(() => {
    logSafeStartupConfigDiagnostics();
    setConfigDiag(getStartupConfigDiagnostics());

    if (isSupabaseConfigured) {
      return;
    }
    let active = true;
    const hydrate = () => {
      void initializeSupabaseFromRuntime(true).then(() => {
        if (active) {
          setConfigDiag(getStartupConfigDiagnostics());
        }
      });
    };
    hydrate();
    window.addEventListener('online', hydrate);
    return () => {
      active = false;
      window.removeEventListener('online', hydrate);
    };
  }, []);

  const supabaseReady = configDiag.supabaseConfigured || isSupabaseConfigured;
  const firebaseReady = configDiag.firebaseConfigured && isFirebaseConfigured;
  const backendReady = firebaseReady && supabaseReady;
  const missingCoreVars = configDiag.missingPublicEnvVars;
  const missingNativeVars = configDiag.missingNativeEnvVars;

  const verifyUsernameLive = useCallback(async (candidate: string) => {
    usernameAbortRef.current?.abort();
    const seq = ++usernameSeqRef.current;

    if (!candidate) {
      setUsernameCheck({ status: 'idle', checkedFor: '', message: null, suggestions: [] });
      return;
    }

    const localErr = validateUsername(candidate);
    if (localErr) {
      setUsernameCheck({
        status: 'invalid',
        checkedFor: candidate,
        message: localErr,
        suggestions: [],
      });
      return;
    }

    const controller = new AbortController();
    usernameAbortRef.current = controller;
    setUsernameCheck({
      status: 'checking',
      checkedFor: candidate,
      message: 'Checking availability...',
      suggestions: [],
    });

    try {
      const result = await checkUsernameAvailability(candidate, controller.signal);
      if (seq !== usernameSeqRef.current) return;

      if (!result.valid) {
        setUsernameCheck({
          status: 'invalid',
          checkedFor: candidate,
          message: result.reason || 'Invalid username format.',
          suggestions: [],
        });
        return;
      }

      if (result.available) {
        setUsernameCheck({
          status: 'available',
          checkedFor: candidate,
          message: 'Username available',
          suggestions: [],
        });
      } else {
        setUsernameCheck({
          status: 'taken',
          checkedFor: candidate,
          message: result.reason || 'This username is already taken.',
          suggestions: result.suggestions.slice(0, 3),
        });
      }
    } catch (err) {
      if (controller.signal.aborted || seq !== usernameSeqRef.current) return;
      setUsernameCheck({
        status: 'error',
        checkedFor: candidate,
        message: err instanceof Error ? err.message : 'Unable to check username.',
        suggestions: [],
      });
    }
  }, []);

  useEffect(() => {
    if (mode !== 'signup') return;
    if (!username) {
      usernameAbortRef.current?.abort();
      setUsernameCheck({ status: 'idle', checkedFor: '', message: null, suggestions: [] });
      return;
    }
    const localErr = validateUsername(username);
    if (localErr) {
      usernameAbortRef.current?.abort();
      setUsernameCheck({
        status: 'invalid',
        checkedFor: username,
        message: localErr,
        suggestions: [],
      });
      return;
    }
    const timer = window.setTimeout(() => {
      void verifyUsernameLive(username);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [mode, username, verifyUsernameLive]);

  useEffect(() => {
    return () => {
      usernameAbortRef.current?.abort();
    };
  }, []);

  const handleUsernameChange = (raw: string) => {
    const sanitized = sanitizeUsernameInput(raw);
    if (sanitized.hadSpaces) {
      setUsernameInputNotice('Spaces are automatically removed and not allowed.');
    } else if (sanitized.hadInvalidChars) {
      setUsernameInputNotice('Use only English letters, numbers, and underscores.');
    } else {
      setUsernameInputNotice(null);
    }
    setUsername(sanitized.value);
    setError(null);
  };

  const handleSelectSuggestion = (suggestion: string) => {
    setUsernameInputNotice(null);
    setError(null);
    setUsername(suggestion);
    void verifyUsernameLive(suggestion);
  };

  const nameValid = name.trim().length >= 2 && name.trim().length <= 32;
  const emailValid = isValidEmail(email);
  const passwordErr = password ? validatePasswordStrength(password) : null;
  const passwordValid = password.length >= 8 && passwordErr === null;
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const usernameVerifiedAvailable =
    Boolean(username) &&
    validateUsername(username) === null &&
    usernameCheck.status === 'available' &&
    usernameCheck.checkedFor === username;

  const canSubmitSignup =
    backendReady &&
    nameValid &&
    usernameVerifiedAvailable &&
    emailValid &&
    passwordValid &&
    passwordsMatch &&
    !submitting &&
    !googleLoading;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting || googleLoading) return;
    setError(null);
    setInfoMsg(null);

    if (!backendReady) {
      setError('Service configuration incomplete. Verify Firebase and Supabase environment keys.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Please enter a valid account email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    onPendingAuthSuccess(true);
    try {
      const res = await signInWithEmail(email, password);
      setSyncedProfile(res.profile);
      setSuccessKind('login');
    } catch (err) {
      onPendingAuthSuccess(false);
      setError(err instanceof Error ? err.message : 'Unable to log in. Check your credentials.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting || googleLoading) return;
    setError(null);
    setInfoMsg(null);

    if (!backendReady) {
      setError('Service configuration incomplete. Verify Firebase and Supabase environment keys.');
      return;
    }
    if (!nameValid) {
      setError('Enter your name (2-32 characters).');
      return;
    }
    const uErr = validateUsername(username);
    if (uErr) {
      setError(uErr);
      return;
    }
    if (!usernameVerifiedAvailable) {
      setError('Choose an available username before creating your account.');
      return;
    }
    if (!emailValid) {
      setError('Enter a valid email address.');
      return;
    }
    if (passwordErr) {
      setError(passwordErr);
      return;
    }
    if (!passwordsMatch) {
      setError('Passwords do not match.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    onPendingAuthSuccess(true);
    try {
      const res = await signUpWithEmail({
        email,
        password,
        confirmPassword,
        displayName: name,
        username,
      });
      setSyncedProfile(res.profile);
      setSuccessKind('signup');
    } catch (err) {
      onPendingAuthSuccess(false);
      setError(err instanceof Error ? err.message : 'Account creation failed.');
      void verifyUsernameLive(username);
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting) return;
    setError(null);
    setInfoMsg(null);
    if (!isFirebaseConfigured) {
      setError('Firebase Authentication is not configured.');
      return;
    }
    submitLockRef.current = true;
    setSubmitting(true);
    try {
      await sendPasswordReset(email);
      setInfoMsg('Password reset link sent to your email.');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (submitLockRef.current || submitting || googleLoading) return;
    setError(null);
    setInfoMsg(null);
    if (!backendReady) {
      setError('Service configuration incomplete. Verify Firebase and Supabase environment keys.');
      return;
    }
    submitLockRef.current = true;
    setGoogleLoading(true);
    onPendingAuthSuccess(true);
    try {
      const res = await signInWithGoogle();
      if (res.redirecting) {
        return;
      }
      if (res.profile) {
        setSyncedProfile(res.profile);
        setSuccessKind(res.isNewUser ? 'signup' : 'login');
      } else {
        onPendingAuthSuccess(false);
      }
    } catch (err) {
      onPendingAuthSuccess(false);
      setError(err instanceof Error ? err.message : 'Google sign-in failed or was cancelled.');
    } finally {
      submitLockRef.current = false;
      setGoogleLoading(false);
    }
  };

  // Post-Authentication Success Screen
  if (successKind) {
    return (
      <div className="min-h-screen bg-[#060607] text-white flex items-center justify-center p-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute w-96 h-96 rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(220,38,38,0.16) 0%, rgba(255,255,255,0.03) 48%, transparent 72%)',
          }}
        />

        {!reducedMotion &&
          CELEBRATION_PARTICLES.map((p, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="absolute w-1 h-1 rounded-full bg-white/75 fc-particle pointer-events-none"
              style={
                {
                  left: p.left,
                  top: p.top,
                  animationDelay: p.delay,
                  '--px': p.px,
                } as React.CSSProperties
              }
            />
          ))}

        <motion.div
          initial={reducedMotion ? false : { opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-sm rounded-2xl bg-[#111113] border border-[#26262B] p-8 text-center shadow-2xl"
        >
          <div className="w-20 h-20 mx-auto flex items-center justify-center">
            <svg viewBox="0 0 80 80" className="w-20 h-20" aria-hidden="true">
              <circle
                cx="40"
                cy="40"
                r="36"
                fill="none"
                stroke="#DC2626"
                strokeWidth="3"
                strokeLinecap="round"
                className={reducedMotion ? '' : 'fc-check-circle'}
              />
              <path
                d="M25 41L35.5 51.5L56 30"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={reducedMotion ? '' : 'fc-check-tick'}
              />
            </svg>
          </div>

          <h1 className="mt-5 font-display text-xl font-bold text-white">
            {successKind === 'login'
              ? 'Welcome back to FLICK CHAT'
              : 'Your account is ready!'}
          </h1>

          <p className="mt-2 text-xs text-[#A1A1AA]">
            {syncedProfile?.username
              ? `Signed in as @${syncedProfile.username}`
              : 'Your identity is verified and synced.'}
          </p>

          <button
            type="button"
            onClick={() => onAuthConfirmed(syncedProfile)}
            className="mt-6 w-full min-h-[48px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-display font-bold tracking-wider text-sm cursor-pointer press-scale"
          >
            CONTINUE
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#060607] text-white flex flex-col items-center justify-center px-4 py-8 sm:px-6 lg:px-10 relative overflow-y-auto">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[360px] opacity-40"
        style={{
          background:
            'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(220,38,38,0.16), transparent 72%)',
        }}
      />

      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-[440px] space-y-5 my-auto"
      >
        {/* Centered FLICK CHAT Emblem */}
        <div className="flex flex-col items-center">
          <BrandLogo size="lg" layout="stacked" />
        </div>

        {(!backendReady || missingNativeVars.length > 0) && (
          <div className="rounded-2xl border border-[#DC2626]/50 bg-[#111113] p-4 text-xs text-[#B3B3B3] flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
            <div className="leading-relaxed space-y-1">
              <p>
                Service configuration incomplete. Check your Firebase and Supabase environment variables.
              </p>
              {(missingCoreVars.length > 0 || missingNativeVars.length > 0) && (
                <p className="text-[11px] font-mono-tabular text-[#EF4444]">
                  Missing:{' '}
                  {[...missingCoreVars, ...missingNativeVars].join(', ')}
                </p>
              )}
            </div>
          </div>
        )}

        <div className="rounded-2xl bg-[#111113] border border-[#242429] p-5 sm:p-7 shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
          {/* Mode Switcher Tabs (Login | Create Account) */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#09090B] border border-[#222227] mb-5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfoMsg(null);
                }}
                className={`min-h-[40px] rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-[#1D1D22] text-white border border-[#2E2E36]'
                    : 'text-[#8E8E98] hover:text-white border border-transparent'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setInfoMsg(null);
                }}
                className={`min-h-[40px] rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  mode === 'signup'
                    ? 'bg-[#DC2626] text-white border border-[#EF4444]/40'
                    : 'text-[#8E8E98] hover:text-white border border-transparent'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {mode === 'login' && (
              <motion.div
                key="auth-login"
                initial={reducedMotion ? false : { opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 10 }}
                transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                <div>
                  <h1 className="font-display text-xl font-bold text-white tracking-tight">
                    Welcome back
                  </h1>
                  <p className="text-xs text-[#9E9EA8] mt-1">
                    Sign in to join your squads, friends, and chats.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#EF4444]/45 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-white flex items-start gap-2"
                  >
                    <XCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {infoMsg && (
                  <div
                    role="status"
                    className="rounded-xl border border-white/20 bg-[#18181B] px-3.5 py-2.5 text-xs text-white"
                  >
                    {infoMsg}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-3.5">
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-medium text-[#C4C4CC] mb-1.5">
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] transition-colors duration-150 focus:outline-none focus:border-[#DC2626]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="login-password" className="block text-xs font-medium text-[#C4C4CC]">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setError(null);
                          setInfoMsg(null);
                        }}
                        className="text-xs text-[#EF4444] hover:text-white transition-colors cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-[46px] pl-10 pr-11 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] transition-colors duration-150 focus:outline-none focus:border-[#DC2626]"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#9E9EA8] hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googleLoading}
                    className="w-full min-h-[48px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white press-scale font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>SIGNING IN...</span>
                      </>
                    ) : (
                      <span>LOGIN</span>
                    )}
                  </button>
                </form>

                <div className="relative py-1">
                  <div className="border-t border-[#242429]" />
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#111113] px-3 text-[11px] text-[#71717A]">
                    or
                  </span>
                </div>

                <button
                  type="button"
                  disabled={submitting || googleLoading}
                  onClick={() => void handleGoogleAuth()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#18181C] hover:bg-[#202026] border border-[#2A2A32] text-xs font-semibold text-white flex items-center justify-center gap-2.5 press-scale cursor-pointer disabled:opacity-55"
                >
                  {googleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
                  <span>Continue with Google</span>
                </button>
              </motion.div>
            )}

            {mode === 'signup' && (
              <motion.div
                key="auth-signup"
                initial={reducedMotion ? false : { opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: -10 }}
                transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                <div>
                  <h1 className="font-display text-xl font-bold text-white tracking-tight">
                    Create Account
                  </h1>
                  <p className="text-xs text-[#9E9EA8] mt-1">
                    Join FLICK CHAT and claim a unique username.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#EF4444]/45 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-white flex items-start gap-2"
                  >
                    <XCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSignup} className="space-y-3.5">
                  {/* 1. Name */}
                  <div>
                    <label htmlFor="signup-name" className="block text-xs font-medium text-[#C4C4CC] mb-1.5">
                      Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="signup-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={32}
                        autoComplete="name"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          setError(null);
                        }}
                        placeholder="Your name"
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] transition-colors duration-150 focus:outline-none focus:border-[#DC2626]"
                      />
                    </div>
                  </div>

                  {/* 2. Enter Username (immediately below Name) */}
                  <div>
                    <label
                      htmlFor="signup-username"
                      className="block text-xs font-medium text-[#C4C4CC] mb-1.5"
                    >
                      Enter Username
                    </label>
                    <div className="relative">
                      <AtSign className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="signup-username"
                        type="text"
                        required
                        maxLength={24}
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={username}
                        onKeyDown={(e) => {
                          if (e.key === ' ') {
                            e.preventDefault();
                            setUsernameInputNotice('Spaces are not allowed in usernames.');
                          }
                        }}
                        onChange={(e) => handleUsernameChange(e.target.value)}
                        placeholder="awais_99882"
                        className={`w-full min-h-[46px] pl-10 pr-10 rounded-xl bg-[#09090B] border text-sm font-mono-tabular text-white placeholder:text-[#63636B] transition-colors duration-150 focus:outline-none ${
                          usernameCheck.status === 'available' && usernameCheck.checkedFor === username
                            ? 'border-emerald-500/80 focus:border-emerald-400'
                            : usernameCheck.status === 'taken' || usernameCheck.status === 'invalid'
                            ? 'border-[#EF4444]/80 focus:border-[#EF4444]'
                            : 'border-[#27272D] focus:border-[#DC2626]'
                        }`}
                      />
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                        {usernameCheck.status === 'checking' && (
                          <Loader2 className="w-4 h-4 text-[#A1A1AA] animate-spin" />
                        )}
                        {usernameCheck.status === 'available' &&
                          usernameCheck.checkedFor === username && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          )}
                        {(usernameCheck.status === 'taken' ||
                          usernameCheck.status === 'invalid' ||
                          usernameCheck.status === 'error') && (
                          <XCircle className="w-4 h-4 text-[#EF4444]" />
                        )}
                      </div>
                    </div>

                    {/* Live Availability Status + Helper */}
                    <div className="mt-1.5 min-h-[18px] space-y-2">
                      {usernameInputNotice && (
                        <p className="text-[11px] text-[#EF4444]">{usernameInputNotice}</p>
                      )}

                      {usernameCheck.status === 'idle' && !usernameInputNotice && (
                        <p className="text-[11px] text-[#71717A]">
                          English letters, numbers, and underscores only (no spaces).
                        </p>
                      )}

                      {usernameCheck.status === 'checking' && (
                        <p className="text-[11px] text-[#A1A1AA] flex items-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Checking availability...</span>
                        </p>
                      )}

                      {usernameCheck.status === 'available' &&
                        usernameCheck.checkedFor === username && (
                          <p className="text-[11px] text-emerald-400 font-medium flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{usernameCheck.message}</span>
                          </p>
                        )}

                      {(usernameCheck.status === 'invalid' || usernameCheck.status === 'error') &&
                        usernameCheck.message && (
                          <p className="text-[11px] text-[#EF4444] font-medium flex items-center gap-1.5">
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{usernameCheck.message}</span>
                          </p>
                        )}

                      {usernameCheck.status === 'taken' && (
                        <div className="space-y-2 pt-0.5">
                          <p className="text-[11px] text-[#EF4444] font-medium flex items-center gap-1.5">
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{usernameCheck.message}</span>
                          </p>

                          {usernameCheck.suggestions.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[11px] text-[#9E9EA8]">Available suggestions:</p>
                              <div
                                className="flex flex-wrap gap-2"
                                role="group"
                                aria-label="Username suggestions"
                              >
                                {usernameCheck.suggestions.slice(0, 3).map((suggestion) => (
                                  <button
                                    key={suggestion}
                                    type="button"
                                    onClick={() => handleSelectSuggestion(suggestion)}
                                    className="min-h-[34px] px-3 rounded-lg bg-[#18181D] hover:bg-[#222229] border border-[#2C2C35] hover:border-emerald-400/70 font-mono-tabular text-xs font-medium text-white transition-colors cursor-pointer press-scale whitespace-nowrap"
                                  >
                                    {suggestion}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 3. Email */}
                  <div>
                    <label htmlFor="signup-email" className="block text-xs font-medium text-[#C4C4CC] mb-1.5">
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="signup-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setError(null);
                        }}
                        placeholder="you@domain.com"
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] transition-colors duration-150 focus:outline-none focus:border-[#DC2626]"
                      />
                    </div>
                  </div>

                  {/* 4. Password */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="signup-pw" className="block text-xs font-medium text-[#C4C4CC]">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="text-[11px] text-[#9E9EA8] hover:text-white cursor-pointer"
                      >
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="signup-pw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setError(null);
                        }}
                        placeholder="8+ chars with a letter and number"
                        className="w-full min-h-[46px] pl-10 pr-11 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] transition-colors duration-150 focus:outline-none focus:border-[#DC2626]"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#9E9EA8] hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {passwordErr && (
                      <p className="mt-1 text-[11px] text-[#EF4444]">{passwordErr}</p>
                    )}
                  </div>

                  {/* 5. Confirm Password */}
                  <div>
                    <label htmlFor="signup-cpw" className="block text-xs font-medium text-[#C4C4CC] mb-1.5">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="signup-cpw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setError(null);
                        }}
                        placeholder="Repeat password"
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] transition-colors duration-150 focus:outline-none focus:border-[#DC2626]"
                      />
                    </div>
                    {confirmPassword.length > 0 && !passwordsMatch && (
                      <p className="mt-1 text-[11px] text-[#EF4444]">Passwords do not match.</p>
                    )}
                  </div>

                  {/* 6. Create Account button */}
                  <button
                    type="submit"
                    disabled={!canSubmitSignup}
                    className="w-full min-h-[48px] mt-1 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white press-scale font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>CREATING ACCOUNT...</span>
                      </>
                    ) : (
                      <span>CREATE ACCOUNT</span>
                    )}
                  </button>
                </form>

                <div className="relative py-1">
                  <div className="border-t border-[#242429]" />
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#111113] px-3 text-[11px] text-[#71717A]">
                    or
                  </span>
                </div>

                <button
                  type="button"
                  disabled={submitting || googleLoading}
                  onClick={() => void handleGoogleAuth()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#18181C] hover:bg-[#202026] border border-[#2A2A32] text-xs font-semibold text-white flex items-center justify-center gap-2.5 press-scale cursor-pointer disabled:opacity-55"
                >
                  {googleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
                  <span>Continue with Google</span>
                </button>
              </motion.div>
            )}

            {mode === 'forgot' && (
              <motion.div
                key="auth-forgot"
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className="space-y-4"
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-[#EF4444]" />
                  <h1 className="font-display text-lg font-bold text-white">Reset Password</h1>
                </div>
                <p className="text-xs text-[#9E9EA8]">
                  Enter your account email and we will send a password recovery link.
                </p>

                {error && (
                  <div className="rounded-xl border border-[#EF4444]/45 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-white">
                    {error}
                  </div>
                )}

                <form onSubmit={handleForgotPassword} className="space-y-3.5">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter account email"
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#09090B] border border-[#27272D] text-sm text-white placeholder:text-[#63636B] focus:outline-none focus:border-[#DC2626]"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'SEND RESET LINK'}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="w-full min-h-[40px] text-center text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  Back to Login
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
};
