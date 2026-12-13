import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, User } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { isFirebaseConfigured } from '../lib/firebase';
import { isSupabaseConfigured } from '../lib/supabase';
import { isValidEmail, validatePasswordStrength } from '../lib/validation';
import {
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../services/flickApi';
import type { GenderOption, Profile } from '../types/flick';

interface AuthGateProps {
  reducedMotion: boolean;
  initialSuccessKind?: 'login' | 'signup' | null;
  onPendingAuthSuccess: (pending: boolean) => void;
  onAuthConfirmed: (profile?: Profile) => void;
}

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
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [gender, setGender] = useState<GenderOption>('prefer_not_to_say');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [successKind, setSuccessKind] = useState<'login' | 'signup' | null>(initialSuccessKind);
  const [syncedProfile, setSyncedProfile] = useState<Profile | undefined>(undefined);

  const backendReady = isFirebaseConfigured && isSupabaseConfigured;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);

    if (!backendReady) {
      setError(
        'Backend configuration incomplete. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.'
      );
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
      setSubmitting(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);

    if (!backendReady) {
      setError(
        'Backend configuration incomplete. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.'
      );
      return;
    }
    if (name.trim().length < 2) {
      setError('Enter your name (minimum 2 characters).');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Enter a valid email address.');
      return;
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    onPendingAuthSuccess(true);
    try {
      const res = await signUpWithEmail({
        email,
        password,
        confirmPassword,
        displayName: name,
        gender,
      });
      setSyncedProfile(res.profile);
      setSuccessKind('signup');
    } catch (err) {
      onPendingAuthSuccess(false);
      setError(err instanceof Error ? err.message : 'Account creation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    if (!isFirebaseConfigured) {
      setError('Firebase Authentication is not configured.');
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordReset(email);
      setInfoMsg('Password reset link sent to your email.');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError(null);
    setInfoMsg(null);
    if (!backendReady) {
      setError(
        'Backend configuration incomplete. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.'
      );
      return;
    }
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
      setGoogleLoading(false);
    }
  };

  // Cinematic Post-Authentication Success Screen
  if (successKind) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute w-96 h-96 rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.02) 45%, transparent 72%)',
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
          initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: reducedMotion ? 0 : 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-sm rounded-2xl bg-[#111111] border border-[#292929] p-8 text-center"
        >
          <div className="w-20 h-20 mx-auto flex items-center justify-center">
            <svg viewBox="0 0 80 80" className="w-20 h-20" aria-hidden="true">
              <circle
                cx="40"
                cy="40"
                r="36"
                fill="none"
                stroke="#FFFFFF"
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
              ? 'Your account successfully logged in!'
              : 'Your account successfully created!'}
          </h1>

          <p className="mt-2 text-xs text-[#B3B3B3]">
            Your Firebase identity is verified and synced with flick • Chat.
          </p>

          <button
            type="button"
            onClick={() => onAuthConfirmed(syncedProfile)}
            className="mt-6 w-full min-h-[48px] rounded-xl fc-btn-primary font-display font-bold tracking-wider text-sm cursor-pointer"
          >
            CONTINUE
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-4 py-8 sm:p-8 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[560px] h-[340px] opacity-25"
        style={{
          background:
            'radial-gradient(ellipse at top, rgba(255,255,255,0.12), transparent 70%)',
        }}
      />

      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-md space-y-5"
      >
        {/* Top F•C Monogram + Wordmark */}
        <div className="flex flex-col items-center">
          <BrandLogo size="lg" layout="stacked" />
        </div>

        {!isSupabaseConfigured && (
          <div className="rounded-2xl border border-[#FF3333]/50 bg-[#111111] p-4 text-xs text-[#B3B3B3] flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-[#FF3333] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-white">Supabase Database Bridge Required</p>
              <p className="mt-1 leading-relaxed">
                Configure <code className="font-mono-tabular text-white">VITE_SUPABASE_URL</code>,{' '}
                <code className="font-mono-tabular text-white">VITE_SUPABASE_ANON_KEY</code>, and server-side{' '}
                <code className="font-mono-tabular text-white">SUPABASE_SERVICE_ROLE_KEY</code> +{' '}
                <code className="font-mono-tabular text-white">SUPABASE_JWT_SECRET</code> in{' '}
                <code className="font-mono-tabular text-white">.env</code>, then run{' '}
                <code className="font-mono-tabular text-white">
                  supabase/migrations/002_firebase_auth_bridge.sql
                </code>
                .
              </p>
            </div>
          </div>
        )}

        <div className="rounded-2xl bg-[#111111] border border-[#292929] p-6 sm:p-7">
          <AnimatePresence mode="wait">
            {mode === 'login' && (
              <motion.div
                key="auth-login"
                initial={reducedMotion ? false : { opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 12 }}
                transition={{ duration: reducedMotion ? 0 : 0.18 }}
                className="space-y-4"
              >
                <div>
                  <h1 className="font-display text-xl font-bold text-white">Welcome back</h1>
                  <p className="text-xs text-[#B3B3B3] mt-1">
                    Sign in to access your friends, chats, and gaming squads.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#FF3333]/50 bg-[#FF3333]/10 px-3.5 py-2.5 text-xs text-white"
                  >
                    {error}
                  </div>
                )}

                {infoMsg && (
                  <div
                    role="status"
                    className="rounded-xl border border-white/25 bg-[#181818] px-3.5 py-2.5 text-xs text-white"
                  >
                    {infoMsg}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-3.5">
                  <div>
                    <label htmlFor="login-email" className="block text-xs text-[#B3B3B3] mb-1.5">
                      Enter account email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="login-password" className="block text-xs text-[#B3B3B3]">
                        Enter account password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setError(null);
                          setInfoMsg(null);
                        }}
                        className="text-xs text-[#FF0000] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-[46px] pl-10 pr-11 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googleLoading}
                    className="w-full min-h-[48px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white press-scale font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>AUTHENTICATING...</span>
                      </>
                    ) : (
                      <span>LOGIN</span>
                    )}
                  </button>
                </form>

                <div className="text-center text-xs text-[#B3B3B3]">
                  I don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                      setInfoMsg(null);
                    }}
                    className="text-white font-semibold hover:underline cursor-pointer"
                  >
                    Create account
                  </button>
                </div>

                <div className="relative py-1">
                  <div className="border-t border-[#292929]" />
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#111111] px-3 text-[11px] text-[#777777]">
                    or continue with
                  </span>
                </div>

                <button
                  type="button"
                  disabled={submitting || googleLoading}
                  onClick={() => void handleGoogleAuth()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#181818] hover:bg-[#222222] border border-[#292929] text-xs font-semibold text-white flex items-center justify-center gap-2.5 press-scale cursor-pointer disabled:opacity-60"
                >
                  {googleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
                  <span>Continue with Google</span>
                </button>
              </motion.div>
            )}

            {mode === 'signup' && (
              <motion.div
                key="auth-signup"
                initial={reducedMotion ? false : { opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: -12 }}
                transition={{ duration: reducedMotion ? 0 : 0.18 }}
                className="space-y-4"
              >
                <div>
                  <h1 className="font-display text-xl font-bold text-white">Create account</h1>
                  <p className="text-xs text-[#B3B3B3] mt-1">
                    Join flick • Chat and claim your unique FLICK ID.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#FF3333]/50 bg-[#FF3333]/10 px-3.5 py-2.5 text-xs text-white"
                  >
                    {error}
                  </div>
                )}

                <form onSubmit={handleSignup} className="space-y-3">
                  <div>
                    <label htmlFor="signup-name" className="block text-xs text-[#B3B3B3] mb-1">
                      Enter your name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="signup-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={32}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Gamer tag or full name"
                        className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="signup-email" className="block text-xs text-[#B3B3B3] mb-1">
                      Enter your email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="signup-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="signup-pw" className="block text-xs text-[#B3B3B3] mb-1">
                        Enter your password
                      </label>
                      <input
                        id="signup-pw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="8+ chars, letter & number"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                      />
                    </div>

                    <div>
                      <label htmlFor="signup-cpw" className="block text-xs text-[#B3B3B3] mb-1">
                        Confirm your password
                      </label>
                      <input
                        id="signup-cpw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#B3B3B3]">Gender</span>
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="text-[11px] text-[#B3B3B3] hover:text-white cursor-pointer"
                    >
                      {showPassword ? 'Hide passwords' : 'Show passwords'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'male', label: 'Male' },
                        { id: 'female', label: 'Female' },
                        { id: 'prefer_not_to_say', label: 'Prefer not to say' },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setGender(g.id)}
                        className={`min-h-[40px] px-2 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer ${
                          gender === g.id
                            ? 'bg-white border-white text-black font-semibold'
                            : 'bg-black border-[#292929] text-[#B3B3B3] hover:text-white'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googleLoading}
                    className="w-full min-h-[48px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white press-scale font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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

                <div className="text-center text-xs text-[#B3B3B3]">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="text-white font-semibold hover:underline cursor-pointer"
                  >
                    Login
                  </button>
                </div>

                <button
                  type="button"
                  disabled={submitting || googleLoading}
                  onClick={() => void handleGoogleAuth()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#181818] hover:bg-[#222222] border border-[#292929] text-xs font-semibold text-white flex items-center justify-center gap-2.5 press-scale cursor-pointer disabled:opacity-60"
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
                className="space-y-4"
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-white" />
                  <h1 className="font-display text-lg font-bold text-white">Reset Password</h1>
                </div>
                <p className="text-xs text-[#B3B3B3]">
                  Enter your account email and we will send a password recovery link.
                </p>

                {error && (
                  <div className="rounded-xl border border-[#FF3333]/50 bg-[#FF3333]/10 px-3.5 py-2.5 text-xs text-white">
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
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] rounded-xl fc-btn-primary font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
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
                  className="w-full text-center text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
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
