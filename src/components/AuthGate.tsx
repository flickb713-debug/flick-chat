import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  AtSign,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { ALL_COUNTRIES, findCountryByCode, searchCountries } from '../data/countries';
import { checkBackendConnectivity, formatNetworkFetchError } from '../lib/apiConfig';
import { isNativeAndroid, pickNativeImageAsFile } from '../lib/capacitorBridge';
import {
  getStartupConfigDiagnostics,
  logSafeStartupConfigDiagnostics,
} from '../lib/configDiagnostics';
import { isFirebaseConfigured } from '../lib/firebase';
import { initializeSupabaseFromRuntime, isSupabaseConfigured } from '../lib/supabase';
import {
  isValidEmail,
  sanitizeUsernameInput,
  validateAttachmentFile,
  validateDateOfBirth,
  validatePasswordStrength,
  validateUsername,
} from '../lib/validation';
import {
  AuthAccountConflictError,
  checkUsernameAvailability,
  linkPendingGoogleCredentialWithPassword,
  resolveSignInMethods,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  startNativeBrowserGoogleAuth,
  type AuthConflictKind,
} from '../services/flickApi';
import { consumeSwitchAccountHint } from './SwitchAccountModal';
import type { Profile } from '../types/flick';

interface AuthGateProps {
  reducedMotion: boolean;
  initialSuccessKind?: 'login' | 'signup' | null;
  initialAuthError?: string | null;
  initialPendingLink?: AuthAccountConflictError | null;
  addAccountMode?: boolean;
  onCancelAddAccount?: () => void;
  onPendingAuthSuccess: (pending: boolean) => void;
  onAuthConfirmed: (profile?: Profile) => void;
}

type SignupStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

type UsernameCheckState =
  | { status: 'idle'; checkedFor: string; message: string | null; suggestions: string[] }
  | { status: 'checking'; checkedFor: string; message: string | null; suggestions: string[] }
  | { status: 'available'; checkedFor: string; message: string; suggestions: string[] }
  | { status: 'taken'; checkedFor: string; message: string; suggestions: string[] }
  | { status: 'invalid'; checkedFor: string; message: string; suggestions: string[] }
  | { status: 'error'; checkedFor: string; message: string; suggestions: string[] };

const CELEBRATION_PARTICLES = [
  { left: '30%', top: '42%', px: '-30px', delay: '0s', color: 'bg-emerald-400/80' },
  { left: '70%', top: '40%', px: '28px', delay: '0.15s', color: 'bg-white/80' },
  { left: '42%', top: '32%', px: '-16px', delay: '0.3s', color: 'bg-emerald-300/80' },
  { left: '58%', top: '34%', px: '18px', delay: '0.45s', color: 'bg-white/75' },
  { left: '50%', top: '28%', px: '4px', delay: '0.2s', color: 'bg-emerald-400/85' },
  { left: '36%', top: '56%', px: '-22px', delay: '0.55s', color: 'bg-white/70' },
  { left: '64%', top: '54%', px: '22px', delay: '0.4s', color: 'bg-emerald-400/80' },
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

function formatReadableDob(iso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  reducedMotion,
  initialSuccessKind = null,
  initialAuthError = null,
  initialPendingLink = null,
  addAccountMode = false,
  onCancelAddAccount,
  onPendingAuthSuccess,
  onAuthConfirmed,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [signupStep, setSignupStep] = useState<SignupStep>(1);
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);

  // Ordered 6-step Create Account & Login fields
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [username, setUsername] = useState('');
  const [usernameInputNotice, setUsernameInputNotice] = useState<string | null>(null);
  const [usernameCheck, setUsernameCheck] = useState<UsernameCheckState>({
    status: 'idle',
    checkedFor: '',
    message: null,
    suggestions: [],
  });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const [countryCode, setCountryCode] = useState<string>('');
  const [countrySearch, setCountrySearch] = useState('');
  const [countryDropdownOpen, setCountryDropdownOpen] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [checkingStepEmail, setCheckingStepEmail] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [offerBrowserGoogle, setOfferBrowserGoogle] = useState(false);
  const [offerNewTabGoogle, setOfferNewTabGoogle] = useState(false);
  const [retryingBackend, setRetryingBackend] = useState(false);
  const [connectivityError, setConnectivityError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialAuthError);
  const [conflictKind, setConflictKind] = useState<AuthConflictKind | null>(
    initialPendingLink?.kind ?? null
  );
  const [pendingGoogleLink, setPendingGoogleLink] = useState<AuthAccountConflictError | null>(
    initialPendingLink
  );
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [successKind, setSuccessKind] = useState<'login' | 'signup' | null>(initialSuccessKind);
  const [syncedProfile, setSyncedProfile] = useState<Profile | undefined>(undefined);

  const [configDiag, setConfigDiag] = useState(() => getStartupConfigDiagnostics());

  const submitLockRef = useRef(false);
  const usernameAbortRef = useRef<AbortController | null>(null);
  const usernameSeqRef = useRef(0);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const todayIso = getTodayIsoDate();

  useEffect(() => {
    logSafeStartupConfigDiagnostics();
    setConfigDiag(getStartupConfigDiagnostics());

    let active = true;
    const hydrate = async () => {
      await initializeSupabaseFromRuntime(true);
      if (active) {
        setConfigDiag(getStartupConfigDiagnostics());
      }
    };
    void hydrate();
    window.addEventListener('online', hydrate);
    return () => {
      active = false;
      window.removeEventListener('online', hydrate);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (avatarPreviewUrl && avatarPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(avatarPreviewUrl);
      }
    };
  }, [avatarPreviewUrl]);

  useEffect(() => {
    if (initialPendingLink) {
      setPendingGoogleLink(initialPendingLink);
      setConflictKind(initialPendingLink.kind);
      if (initialPendingLink.email) {
        setEmail(initialPendingLink.email);
      }
      setMode('login');
      setError(initialPendingLink.message);
    } else if (initialAuthError) {
      setError(initialAuthError);
    } else {
      const hintEmail = consumeSwitchAccountHint();
      if (hintEmail) {
        setEmail(hintEmail);
        setMode('login');
      }
    }
  }, [initialPendingLink, initialAuthError]);

  // Handle browser Back & Android system Back gracefully during Switch/Add Account
  useEffect(() => {
    if (!addAccountMode || !onCancelAddAccount) return;
    if (typeof window === 'undefined') return;
    try {
      window.history.pushState({ flickAddAccount: true }, '');
    } catch {
      // Ignore history API errors inside restricted WebViews
    }
    const handlePop = () => {
      onCancelAddAccount();
    };
    const handleNativeBack = (ev: Event) => {
      ev.preventDefault();
      onCancelAddAccount();
    };
    window.addEventListener('popstate', handlePop);
    window.addEventListener('flick:back-press', handleNativeBack);
    return () => {
      window.removeEventListener('popstate', handlePop);
      window.removeEventListener('flick:back-press', handleNativeBack);
    };
  }, [addAccountMode, onCancelAddAccount]);

  const supabaseReady = configDiag.supabaseConfigured || isSupabaseConfigured;
  const firebaseReady = configDiag.firebaseConfigured && isFirebaseConfigured;
  const backendReady = firebaseReady && supabaseReady;
  const missingCoreVars = configDiag.missingPublicEnvVars;
  const missingNativeVars = configDiag.missingNativeEnvVars;

  const handleRetryConnection = async () => {
    if (retryingBackend) return;
    setRetryingBackend(true);
    setConnectivityError(null);
    setError(null);
    try {
      await initializeSupabaseFromRuntime(true);
      const nextDiag = getStartupConfigDiagnostics();
      setConfigDiag(nextDiag);
      const health = await checkBackendConnectivity();
      if (!health.ok) {
        setConnectivityError(health.error || 'Backend unreachable. Please retry.');
      } else {
        setConnectivityError(null);
        setInfoMsg('Connection restored.');
        if (mode === 'signup' && signupStep === 4 && username) {
          void verifyUsernameLive(username);
        }
      }
    } catch (err) {
      setConnectivityError(formatNetworkFetchError(err, 'FLICK CHAT backend'));
    } finally {
      setRetryingBackend(false);
    }
  };

  const verifyUsernameLive = useCallback(async (candidate: string): Promise<boolean> => {
    usernameAbortRef.current?.abort();
    const seq = ++usernameSeqRef.current;

    if (!candidate) {
      setUsernameCheck({ status: 'idle', checkedFor: '', message: null, suggestions: [] });
      return false;
    }

    const localErr = validateUsername(candidate);
    if (localErr) {
      setUsernameCheck({
        status: 'invalid',
        checkedFor: candidate,
        message: localErr,
        suggestions: [],
      });
      return false;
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
      if (seq !== usernameSeqRef.current) return false;

      if (!result.valid) {
        setUsernameCheck({
          status: 'invalid',
          checkedFor: candidate,
          message: result.reason || 'Invalid username format.',
          suggestions: [],
        });
        return false;
      }

      if (result.available) {
        setUsernameCheck({
          status: 'available',
          checkedFor: candidate,
          message: 'Username is available',
          suggestions: [],
        });
        return true;
      }

      setUsernameCheck({
        status: 'taken',
        checkedFor: candidate,
        message: result.reason || 'This username is already taken.',
        suggestions: result.suggestions.slice(0, 5),
      });
      return false;
    } catch (err) {
      if (controller.signal.aborted || seq !== usernameSeqRef.current) return false;
      setUsernameCheck({
        status: 'error',
        checkedFor: candidate,
        message: formatNetworkFetchError(err, 'FLICK CHAT backend'),
        suggestions: [],
      });
      return false;
    }
  }, []);

  useEffect(() => {
    if (mode !== 'signup' || signupStep !== 4) return;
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
  }, [mode, signupStep, username, verifyUsernameLive]);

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

  const applyAvatarFile = (file: File) => {
    const check = validateAttachmentFile(file, 'avatar');
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError(null);
    setAvatarFile(file);
    if (avatarPreviewUrl && avatarPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(avatarPreviewUrl);
    }
    setAvatarPreviewUrl(URL.createObjectURL(file));
  };

  const handleAvatarUploadTap = async () => {
    if (pickingAvatar || submitting) return;
    setError(null);
    if (isNativeAndroid()) {
      setPickingAvatar(true);
      try {
        const picked = await pickNativeImageAsFile();
        if (picked) {
          applyAvatarFile(picked);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to pick image.');
      } finally {
        setPickingAvatar(false);
      }
      return;
    }
    avatarInputRef.current?.click();
  };

  const handleClearAvatar = () => {
    if (avatarPreviewUrl && avatarPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(avatarPreviewUrl);
    }
    setAvatarFile(null);
    setAvatarPreviewUrl(null);
    if (avatarInputRef.current) {
      avatarInputRef.current.value = '';
    }
  };

  const emailValid = isValidEmail(email);
  const nameValid = name.trim().length >= 2 && name.trim().length <= 32;
  const dobErr = dateOfBirth ? validateDateOfBirth(dateOfBirth) : 'Please select your date of birth.';
  const dobValid = dobErr === null;
  const usernameLocalErr = validateUsername(username);
  const usernameVerifiedAvailable =
    Boolean(username) &&
    usernameLocalErr === null &&
    usernameCheck.status === 'available' &&
    usernameCheck.checkedFor === username;
  const passwordErr = password ? validatePasswordStrength(password) : null;
  const passwordValid = password.length >= 8 && passwordErr === null;
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const selectedCountry = findCountryByCode(countryCode);
  const filteredCountries = searchCountries(countrySearch);

  const goToStep = (next: SignupStep) => {
    setError(null);
    setStepDirection(next >= signupStep ? 1 : -1);
    setSignupStep(next);
  };

  const handleStepContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (signupStep === 1) {
      if (!emailValid) {
        setError('Please enter a valid Gmail or email address.');
        return;
      }
      if (checkingStepEmail) return;
      const normalizedEmail = email.trim().toLowerCase();
      setEmail(normalizedEmail);
      setCheckingStepEmail(true);
      try {
        const existingMethods = await resolveSignInMethods(normalizedEmail);
        if (existingMethods.length > 0) {
          if (existingMethods.includes('google.com') && !existingMethods.includes('password')) {
            setConflictKind('google_account_exists');
            setError(
              'An account with this email already exists via Google. Tap "Continue with Google" to sign in.'
            );
            return;
          }
          setConflictKind('email_account_exists');
          setError(
            'An account with this email already exists. Log in with your password or reset it.'
          );
          return;
        }
      } catch {
        // Proceed cleanly to step 2 if pre-check is temporarily unavailable; final submit re-verifies
      } finally {
        setCheckingStepEmail(false);
      }
      setConflictKind(null);
      goToStep(2);
      return;
    }

    if (signupStep === 2) {
      if (!nameValid) {
        setError('Please enter your name (2-32 characters).');
        return;
      }
      goToStep(3);
      return;
    }

    if (signupStep === 3) {
      const checkDob = validateDateOfBirth(dateOfBirth);
      if (checkDob) {
        setError(checkDob);
        return;
      }
      goToStep(4);
      return;
    }

    if (signupStep === 4) {
      if (usernameLocalErr) {
        setError(usernameLocalErr);
        return;
      }
      if (usernameCheck.status === 'checking') {
        return;
      }
      if (!usernameVerifiedAvailable) {
        const ok = await verifyUsernameLive(username);
        if (!ok) {
          setError('Choose an available username before continuing.');
          return;
        }
      }
      goToStep(5);
      return;
    }

    if (signupStep === 5) {
      const pwCheck = validatePasswordStrength(password);
      if (pwCheck) {
        setError(pwCheck);
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      goToStep(6);
      return;
    }

    if (signupStep === 6) {
      goToStep(7);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting || googleLoading) return;
    setError(null);
    setConflictKind(null);
    setInfoMsg(null);

    let readyNow = backendReady;
    if (!readyNow) {
      await initializeSupabaseFromRuntime(true);
      const refreshed = getStartupConfigDiagnostics();
      setConfigDiag(refreshed);
      readyNow = (refreshed.firebaseConfigured && isFirebaseConfigured) && (refreshed.supabaseConfigured || isSupabaseConfigured);
    }
    if (!readyNow) {
      setError('Service configuration incomplete. Check your Firebase and Supabase environment variables.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Please enter a valid account email address.');
      return;
    }
    if (!password) {
      setError('Please enter your account password.');
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    submitLockRef.current = true;
    setSubmitting(true);
    onPendingAuthSuccess(true);
    try {
      if (pendingGoogleLink && pendingGoogleLink.pendingCredential) {
        const res = await linkPendingGoogleCredentialWithPassword(
          normalizedEmail,
          password,
          pendingGoogleLink.pendingCredential
        );
        setPendingGoogleLink(null);
        setSyncedProfile(res.profile);
        setInfoMsg('Google has been linked to your account.');
        setSuccessKind('login');
        return;
      }

      const res = await signInWithEmail(normalizedEmail, password);
      setSyncedProfile(res.profile);
      setSuccessKind('login');
    } catch (err) {
      onPendingAuthSuccess(false);
      if (err instanceof AuthAccountConflictError) {
        setConflictKind(err.kind);
        setError(err.message);
      } else {
        setConflictKind(null);
        setError(
          err instanceof Error ? err.message : 'Unable to log in. Check your credentials.'
        );
      }
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleFinalSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting || googleLoading) return;
    setError(null);
    setInfoMsg(null);

    if (!backendReady) {
      setError('Service configuration incomplete. Check your Firebase and Supabase environment variables.');
      return;
    }
    if (!emailValid) {
      goToStep(1);
      setError('Enter a valid Gmail or email address.');
      return;
    }
    if (!nameValid) {
      goToStep(2);
      setError('Enter your name (2-32 characters).');
      return;
    }
    const finalDobErr = validateDateOfBirth(dateOfBirth);
    if (finalDobErr) {
      goToStep(3);
      setError(finalDobErr);
      return;
    }
    const finalUsernameErr = validateUsername(username);
    if (finalUsernameErr) {
      goToStep(4);
      setError(finalUsernameErr);
      return;
    }
    if (!usernameVerifiedAvailable) {
      goToStep(4);
      setError('Please verify an available username.');
      return;
    }
    const finalPwErr = validatePasswordStrength(password);
    if (finalPwErr || !passwordsMatch) {
      goToStep(5);
      setError(finalPwErr || 'Passwords do not match.');
      return;
    }
    if (!selectedCountry) {
      goToStep(7);
      setError('Please select your country to continue.');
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
        dateOfBirth,
        country: selectedCountry.name,
        countryCode: selectedCountry.code,
        avatarFile,
      });
      setSyncedProfile(res.profile);
      setSuccessKind('signup');
    } catch (err) {
      onPendingAuthSuccess(false);
      if (err instanceof AuthAccountConflictError) {
        setConflictKind(err.kind);
        goToStep(1);
        setError(err.message);
      } else {
        setConflictKind(null);
        setError(err instanceof Error ? err.message : 'Account creation failed.');
      }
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

  const handleGoogleBrowserFallback = async () => {
    setError(null);
    setInfoMsg('Opening Google sign-in in your browser. After signing in, return to FLICK CHAT.');
    try {
      await startNativeBrowserGoogleAuth();
    } catch (err) {
      setInfoMsg(null);
      setError(err instanceof Error ? err.message : 'Unable to open browser for Google sign-in.');
    }
  };

  const handleGoogleAuth = async () => {
    if (submitLockRef.current || submitting || googleLoading) return;
    setError(null);
    setConflictKind(null);
    setInfoMsg(null);
    setOfferBrowserGoogle(false);
    setOfferNewTabGoogle(false);
    let readyNow = backendReady;
    if (!readyNow) {
      await initializeSupabaseFromRuntime(true);
      const refreshed = getStartupConfigDiagnostics();
      setConfigDiag(refreshed);
      readyNow = (refreshed.firebaseConfigured && isFirebaseConfigured) && (refreshed.supabaseConfigured || isSupabaseConfigured);
    }
    if (!readyNow) {
      setError('Service configuration incomplete. Check your Firebase and Supabase environment variables.');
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
        setPendingGoogleLink(null);
        setSyncedProfile(res.profile);
        setSuccessKind(res.isNewUser ? 'signup' : 'login');
      } else {
        onPendingAuthSuccess(false);
      }
    } catch (err) {
      onPendingAuthSuccess(false);
      if (err instanceof AuthAccountConflictError && err.kind === 'link_google_to_password') {
        setPendingGoogleLink(err);
        setConflictKind(err.kind);
        if (err.email) {
          setEmail(err.email);
        }
        setPassword('');
        setMode('login');
        setError(err.message);
        return;
      }
      const rawMsg = err instanceof Error ? err.message : String(err ?? '');
      if (rawMsg === 'Google sign-in was cancelled.') {
        setError(null);
        if (isNativeAndroid()) {
          setOfferBrowserGoogle(true);
          setInfoMsg(
            'Google sign-in did not finish in Android. Tap "Continue in Browser" below to sign in smoothly with Google.'
          );
        } else {
          setInfoMsg('Google sign-in was cancelled. Tap "Continue with Google" to try again or sign in with Email.');
        }
      } else {
        if (isNativeAndroid()) {
          setOfferBrowserGoogle(true);
        } else if (
          rawMsg.toLowerCase().includes('new tab') ||
          rawMsg.toLowerCase().includes('auth/internal-error') ||
          rawMsg.toLowerCase().includes('popup')
        ) {
          setOfferNewTabGoogle(true);
        }
        setError(rawMsg || 'Google sign-in failed. Please try again.');
      }
    } finally {
      submitLockRef.current = false;
      setGoogleLoading(false);
    }
  };

  const primaryWhiteBtnClass =
    'w-full min-h-[48px] rounded-2xl bg-white hover:bg-[#EAEAEA] text-black font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2 shadow-[0_8px_28px_rgba(255,255,255,0.14)] hover:shadow-[0_10px_34px_rgba(255,255,255,0.22)] transition-all duration-150 press-scale disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer';

  const glassBtnClass =
    'w-full min-h-[46px] px-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 backdrop-blur-md text-xs font-semibold text-white flex items-center justify-center gap-2.5 transition-all duration-150 press-scale cursor-pointer disabled:opacity-50';

  const inputClass =
    'w-full min-h-[48px] rounded-2xl bg-[#111116] border border-white/10 text-sm text-white placeholder:text-[#6B6B76] transition-colors duration-150 focus:outline-none focus:border-white/45 focus:ring-1 focus:ring-[#DC2626]/40';

  // Post-Authentication Cinematic Success Screen (strictly after verified backend confirmation)
  if (successKind) {
    return (
      <div className="min-h-dvh pt-safe pb-safe bg-[#050507] text-white flex items-center justify-center p-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute w-[26rem] h-[26rem] rounded-full pointer-events-none"
          style={{
            background:
              'radial-gradient(circle, rgba(16,185,129,0.22) 0%, rgba(255,255,255,0.04) 48%, transparent 72%)',
          }}
        />

        {!reducedMotion &&
          CELEBRATION_PARTICLES.map((p, i) => (
            <span
              key={i}
              aria-hidden="true"
              className={`absolute w-1.5 h-1.5 rounded-full fc-particle pointer-events-none ${p.color}`}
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
          initial={reducedMotion ? false : { opacity: 0, scale: 0.92, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.34, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-sm rounded-3xl bg-[#0D0D11]/95 border border-emerald-500/30 p-8 text-center shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-xl"
        >
          <motion.div
            initial={reducedMotion ? false : { scale: 0.65, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-24 h-24 mx-auto flex items-center justify-center rounded-full bg-emerald-500/12 border border-emerald-400/35 shadow-[0_0_40px_rgba(16,185,129,0.28)]"
          >
            <svg viewBox="0 0 80 80" className="w-20 h-20" aria-hidden="true">
              <circle
                cx="40"
                cy="40"
                r="34"
                fill="none"
                stroke="#22C55E"
                strokeWidth="3.2"
                strokeLinecap="round"
                className={reducedMotion ? '' : 'fc-check-circle'}
              />
              <path
                d="M25 41L35.5 51.5L56 30"
                fill="none"
                stroke="#ECFDF5"
                strokeWidth="4.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={reducedMotion ? '' : 'fc-check-tick'}
              />
            </svg>
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 text-lg leading-none select-none"
            >
              ✅
            </span>
          </motion.div>

          <h1 className="mt-6 font-display text-xl font-bold text-white leading-snug">
            {successKind === 'login'
              ? 'Welcome back to FLICK CHAT'
              : 'Your account has been successfully created!'}
          </h1>

          <p className="mt-2 text-sm text-[#D4D4D8]">
            {successKind === 'login'
              ? syncedProfile?.username
                ? `Signed in as @${syncedProfile.username}`
                : 'Your identity is verified and synced.'
              : 'Welcome to FLICK CHAT.'}
          </p>

          {successKind === 'signup' && syncedProfile?.username && (
            <p className="mt-1.5 text-xs font-mono-tabular text-emerald-400">
              @{syncedProfile.username}
            </p>
          )}

          <button
            type="button"
            onClick={() => onAuthConfirmed(syncedProfile)}
            className={`${primaryWhiteBtnClass} mt-7`}
          >
            <span>Continue to App</span>
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh pt-safe pb-safe bg-[#050507] text-white flex flex-col items-center justify-center px-4 py-8 sm:px-6 lg:px-10 relative overflow-y-auto">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[360px] opacity-35"
        style={{
          background:
            'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(220,38,38,0.14), transparent 72%)',
        }}
      />

      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-[440px] space-y-5 my-auto"
      >
        {addAccountMode && onCancelAddAccount && (
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onCancelAddAccount}
              aria-label="Back to current account"
              className="min-h-[40px] px-3.5 rounded-xl bg-[#111111] border border-white/25 hover:border-white text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4 text-white" />
              <span>Back</span>
            </button>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
              Add Account
            </span>
          </div>
        )}

        {/* Unified Shark Emblem */}
        <div className="flex flex-col items-center">
          <BrandLogo size="lg" layout="stacked" />
        </div>

        {(!backendReady || missingNativeVars.length > 0 || connectivityError) && (
          <div className="rounded-2xl border border-[#DC2626]/45 bg-[#101014] p-4 text-xs text-[#D4D4D8] space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <div className="leading-relaxed space-y-1 flex-1 min-w-0">
                <p>
                  {connectivityError ||
                    'Service configuration incomplete. Check your Firebase and Supabase environment variables.'}
                </p>
                {(missingCoreVars.length > 0 || missingNativeVars.length > 0) && (
                  <p className="text-[11px] font-mono-tabular text-[#EF4444] break-words">
                    Missing: {[...missingCoreVars, ...missingNativeVars].join(', ')}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={retryingBackend}
              onClick={() => void handleRetryConnection()}
              className="w-full min-h-[38px] rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
            >
              {retryingBackend ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{retryingBackend ? 'Checking connection...' : 'Retry Connection'}</span>
            </button>
          </div>
        )}

        <div className="rounded-3xl bg-[#0D0D11]/95 border border-white/10 p-5 sm:p-7 shadow-[0_28px_72px_rgba(0,0,0,0.82)] backdrop-blur-xl">
          {/* High-contrast White/Glass Mode Switcher (Login | Create Account) */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-[#070709] border border-white/10 mb-5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setConflictKind(null);
                  setInfoMsg(null);
                }}
                className={`min-h-[42px] rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap press-scale ${
                  mode === 'login'
                    ? 'bg-white text-black shadow-[0_6px_20px_rgba(255,255,255,0.16)]'
                    : 'text-[#A1A1AA] hover:text-white border border-transparent'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setPendingGoogleLink(null);
                  setConflictKind(null);
                  setError(null);
                  setInfoMsg(null);
                }}
                className={`min-h-[42px] rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap press-scale ${
                  mode === 'signup'
                    ? 'bg-white text-black shadow-[0_6px_20px_rgba(255,255,255,0.16)]'
                    : 'text-[#A1A1AA] hover:text-white border border-transparent'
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
                transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                <div>
                  <h1 className="font-display text-xl font-bold text-white tracking-tight">
                    Welcome back
                  </h1>
                  <p className="text-xs text-[#A1A1AA] mt-1">
                    Sign in to join your squads, friends, and chats.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-3 text-xs text-white space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <XCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {conflictKind === 'google_account_exists' && (
                        <button
                          type="button"
                          onClick={() => void handleGoogleAuth()}
                          className="min-h-[32px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <GoogleIcon />
                          <span>Continue with Google</span>
                        </button>
                      )}
                      {conflictKind === 'account_not_found' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('signup');
                            setSignupStep(1);
                            setConflictKind(null);
                            setError(null);
                          }}
                          className="min-h-[32px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold cursor-pointer"
                        >
                          Create Account
                        </button>
                      )}
                      {conflictKind === 'wrong_password' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('forgot');
                            setConflictKind(null);
                            setError(null);
                          }}
                          className="min-h-[32px] px-3 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Reset Password
                        </button>
                      )}
                      {error.toLowerCase().includes('retry') && (
                        <button
                          type="button"
                          onClick={() => void handleRetryConnection()}
                          className="min-h-[32px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}
                      {pendingGoogleLink && (
                        <button
                          type="button"
                          onClick={() => {
                            setPendingGoogleLink(null);
                            setConflictKind(null);
                            setError(null);
                          }}
                          className="min-h-[32px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Cancel Linking
                        </button>
                      )}
                      {offerBrowserGoogle && (
                        <button
                          type="button"
                          onClick={() => void handleGoogleBrowserFallback()}
                          className="min-h-[32px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Continue in Browser</span>
                        </button>
                      )}
                      {offerNewTabGoogle && typeof window !== 'undefined' && (
                        <a
                          href={window.location.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[32px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Open in New Tab</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {pendingGoogleLink && (
                  <div className="rounded-2xl border border-white/15 bg-white/[0.05] px-3.5 py-2.5 text-[11px] text-[#D4D4D8]">
                    Link Google sign-in to <span className="font-semibold text-white">{pendingGoogleLink.email || email}</span> by entering your existing password below.
                  </div>
                )}

                {infoMsg && (
                  <div
                    role="status"
                    className="rounded-2xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-xs text-white space-y-2"
                  >
                    <p>{infoMsg}</p>
                    {offerBrowserGoogle && (
                      <button
                        type="button"
                        onClick={() => void handleGoogleBrowserFallback()}
                        className="min-h-[32px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Continue in Browser</span>
                      </button>
                    )}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-3.5">
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-medium text-[#D4D4D8] mb-1.5">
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
                        placeholder="you@gmail.com"
                        className={`${inputClass} pl-10 pr-3.5`}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="login-password" className="block text-xs font-medium text-[#D4D4D8]">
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
                        className={`${inputClass} pl-10 pr-11`}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googleLoading}
                    className={primaryWhiteBtnClass}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{pendingGoogleLink ? 'LINKING GOOGLE...' : 'SIGNING IN...'}</span>
                      </>
                    ) : (
                      <span>{pendingGoogleLink ? 'SIGN IN & LINK GOOGLE' : 'LOGIN'}</span>
                    )}
                  </button>
                </form>

                <div className="relative py-1">
                  <div className="border-t border-white/10" />
                  <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#0D0D11] px-3 text-[11px] text-[#71717A]">
                    or
                  </span>
                </div>

                <button
                  type="button"
                  disabled={submitting || googleLoading}
                  onClick={() => void handleGoogleAuth()}
                  className={glassBtnClass}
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
                transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                {/* 7-Step Progress Bar & Navigation Header */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 min-h-[28px]">
                    {signupStep > 1 ? (
                      <button
                        type="button"
                        onClick={() => goToStep((signupStep - 1) as SignupStep)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors cursor-pointer min-h-[32px] pr-2"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>
                    ) : (
                      <span className="text-[11px] uppercase tracking-widest text-[#EF4444] font-semibold">
                        FLICK CHAT ID
                      </span>
                    )}
                    <span className="text-[11px] font-mono-tabular text-[#A1A1AA]">
                      Step {signupStep} of 7
                    </span>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5" aria-label="Account setup progress">
                    {([1, 2, 3, 4, 5, 6, 7] as SignupStep[]).map((stepIdx) => (
                      <span
                        key={stepIdx}
                        className={`h-1 rounded-full transition-all duration-200 ${
                          stepIdx < signupStep
                            ? 'bg-white'
                            : stepIdx === signupStep
                            ? signupStep === 7
                              ? 'bg-sky-400'
                              : 'bg-[#EF4444]'
                            : 'bg-white/12'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-white space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <XCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                      <span className="flex-1">{error}</span>
                    </div>
                    {(conflictKind === 'email_account_exists' ||
                      conflictKind === 'google_account_exists') && (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setMode('login');
                            setError(null);
                            setConflictKind(null);
                          }}
                          className="min-h-[30px] px-3 rounded-lg bg-white/12 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Go to Login
                        </button>
                        {conflictKind === 'email_account_exists' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMode('forgot');
                              setError(null);
                              setConflictKind(null);
                            }}
                            className="min-h-[30px] px-3 rounded-lg bg-white/12 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            Reset Password
                          </button>
                        )}
                      </div>
                    )}
                    {offerBrowserGoogle && (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleGoogleBrowserFallback()}
                          className="min-h-[30px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Continue in Browser</span>
                        </button>
                      </div>
                    )}
                    {offerNewTabGoogle && typeof window !== 'undefined' && (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        <a
                          href={window.location.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[30px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Open in New Tab</span>
                        </a>
                      </div>
                    )}
                  </div>
                )}

                {infoMsg && (
                  <div
                    role="status"
                    className="rounded-2xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-xs text-white space-y-2"
                  >
                    <p>{infoMsg}</p>
                    {offerBrowserGoogle && (
                      <button
                        type="button"
                        onClick={() => void handleGoogleBrowserFallback()}
                        className="min-h-[30px] px-3 rounded-lg bg-white text-black hover:bg-[#EAEAEA] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Continue in Browser</span>
                      </button>
                    )}
                  </div>
                )}

                <AnimatePresence mode="wait">
                  {signupStep === 1 && (
                    <motion.form
                      key="signup-step-1"
                      onSubmit={handleStepContinue}
                      initial={reducedMotion ? false : { opacity: 0, x: stepDirection * 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, x: -stepDirection * 18 }}
                      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-4"
                    >
                      <div>
                        <h1 className="font-display text-xl font-bold text-white tracking-tight">
                          Create Account
                        </h1>
                        <p className="text-xs text-[#A1A1AA] mt-1">
                          Start with your Gmail to join FLICK CHAT.
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="signup-email"
                          className="block text-xs font-medium text-[#D4D4D8] mb-1.5"
                        >
                          Enter your Gmail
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
                            placeholder="you@gmail.com"
                            className={`${inputClass} pl-10 pr-3.5`}
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={!emailValid || checkingStepEmail}
                        className={primaryWhiteBtnClass}
                      >
                        {checkingStepEmail ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Checking...</span>
                          </>
                        ) : (
                          <span>Continue</span>
                        )}
                      </button>

                      <div className="relative py-1">
                        <div className="border-t border-white/10" />
                        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#0D0D11] px-3 text-[11px] text-[#71717A]">
                          or
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={submitting || googleLoading}
                        onClick={() => void handleGoogleAuth()}
                        className={glassBtnClass}
                      >
                        {googleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
                        <span>Continue with Google</span>
                      </button>
                    </motion.form>
                  )}

                  {signupStep === 2 && (
                    <motion.form
                      key="signup-step-2"
                      onSubmit={handleStepContinue}
                      initial={reducedMotion ? false : { opacity: 0, x: stepDirection * 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, x: -stepDirection * 18 }}
                      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-4"
                    >
                      <div>
                        <h1 className="font-display text-xl font-bold text-white tracking-tight">
                          What&apos;s your name?
                        </h1>
                        <p className="text-xs text-[#A1A1AA] mt-1">
                          This display name appears on your FLICK CHAT profile.
                        </p>
                      </div>

                      <div>
                        <label htmlFor="signup-name" className="sr-only">
                          Enter your name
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
                            placeholder="Enter your name"
                            className={`${inputClass} pl-10 pr-3.5`}
                          />
                        </div>
                      </div>

                      <button type="submit" disabled={!nameValid} className={primaryWhiteBtnClass}>
                        <span>Continue</span>
                      </button>
                    </motion.form>
                  )}

                  {signupStep === 3 && (
                    <motion.form
                      key="signup-step-3"
                      onSubmit={handleStepContinue}
                      initial={reducedMotion ? false : { opacity: 0, x: stepDirection * 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, x: -stepDirection * 18 }}
                      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-4"
                    >
                      <div>
                        <h1 className="font-display text-xl font-bold text-white tracking-tight">
                          When were you born?
                        </h1>
                        <p className="text-xs text-[#A1A1AA] mt-1">
                          Used only for account age verification and kept private.
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="signup-dob"
                          className="block text-xs font-medium text-[#D4D4D8] mb-1.5"
                        >
                          Enter your date of birth
                        </label>
                        <div className="relative">
                          <Calendar className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="signup-dob"
                            type="date"
                            required
                            min="1900-01-01"
                            max={todayIso}
                            value={dateOfBirth}
                            onChange={(e) => {
                              setDateOfBirth(e.target.value);
                              setError(null);
                            }}
                            style={{ colorScheme: 'dark' }}
                            className={`${inputClass} pl-10 pr-3.5 font-mono-tabular`}
                          />
                        </div>
                        {dateOfBirth && dobValid && formatReadableDob(dateOfBirth) && (
                          <p className="mt-1.5 text-[11px] text-emerald-400">
                            Selected: {formatReadableDob(dateOfBirth)}
                          </p>
                        )}
                      </div>

                      <button type="submit" disabled={!dobValid} className={primaryWhiteBtnClass}>
                        <span>Continue</span>
                      </button>
                    </motion.form>
                  )}

                  {signupStep === 4 && (
                    <motion.form
                      key="signup-step-4"
                      onSubmit={handleStepContinue}
                      initial={reducedMotion ? false : { opacity: 0, x: stepDirection * 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, x: -stepDirection * 18 }}
                      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-4"
                    >
                      <div>
                        <h1 className="font-display text-xl font-bold text-white tracking-tight">
                          Choose your username
                        </h1>
                        <p className="text-xs text-[#A1A1AA] mt-1">
                          Pick a unique handle so friends can find you easily.
                        </p>
                      </div>

                      <div>
                        <label htmlFor="signup-username" className="sr-only">
                          Enter your username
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
                            placeholder="Enter your username"
                            className={`w-full min-h-[48px] pl-10 pr-10 rounded-2xl bg-[#111116] border text-sm font-mono-tabular text-white placeholder:text-[#6B6B76] transition-colors duration-150 focus:outline-none ${
                              usernameCheck.status === 'available' && usernameCheck.checkedFor === username
                                ? 'border-emerald-500/80 focus:border-emerald-400'
                                : usernameCheck.status === 'taken' || usernameCheck.status === 'invalid'
                                ? 'border-[#EF4444]/80 focus:border-[#EF4444]'
                                : 'border-white/10 focus:border-white/45'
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

                        <div className="mt-2 min-h-[20px] space-y-2.5">
                          {usernameInputNotice && (
                            <p className="text-[11px] text-[#EF4444]">{usernameInputNotice}</p>
                          )}

                          {usernameCheck.status === 'idle' && !usernameInputNotice && (
                            <p className="text-[11px] text-[#71717A]">
                              Use 3-24 English letters, numbers, or underscores (no spaces).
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

                          {usernameCheck.status === 'invalid' && usernameCheck.message && (
                            <p className="text-[11px] text-[#EF4444] font-medium flex items-center gap-1.5">
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>{usernameCheck.message}</span>
                            </p>
                          )}

                          {usernameCheck.status === 'error' && usernameCheck.message && (
                            <div className="rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 p-2.5 text-[11px] text-[#FCA5A5] space-y-2">
                              <p>{usernameCheck.message}</p>
                              <button
                                type="button"
                                onClick={() => void verifyUsernameLive(username)}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Retry Check</span>
                              </button>
                            </div>
                          )}

                          {usernameCheck.status === 'taken' && (
                            <div className="rounded-2xl border border-white/10 bg-[#131319] p-3 space-y-2.5">
                              <p className="text-[11px] text-[#EF4444] font-medium flex items-center gap-1.5">
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>{usernameCheck.message}</span>
                              </p>

                              {usernameCheck.suggestions.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-[11px] text-[#A1A1AA]">
                                    Available suggestions (tap to use):
                                  </p>
                                  <div
                                    className="flex flex-wrap gap-2"
                                    role="group"
                                    aria-label="Username suggestions"
                                  >
                                    {Array.from(new Set(usernameCheck.suggestions)).map((suggestion) => (
                                      <button
                                        key={suggestion}
                                        type="button"
                                        onClick={() => handleSelectSuggestion(suggestion)}
                                        className="min-h-[34px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/15 hover:border-emerald-400/70 font-mono-tabular text-xs font-medium text-white transition-all cursor-pointer press-scale whitespace-nowrap"
                                      >
                                        @{suggestion}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={!usernameVerifiedAvailable || (usernameCheck as { status: string }).status === 'checking'}
                        className={primaryWhiteBtnClass}
                      >
                        {usernameCheck.status === 'checking' ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Checking...</span>
                          </>
                        ) : (
                          <span>Continue</span>
                        )}
                      </button>
                    </motion.form>
                  )}

                  {signupStep === 5 && (
                    <motion.form
                      key="signup-step-5"
                      onSubmit={handleStepContinue}
                      initial={reducedMotion ? false : { opacity: 0, x: stepDirection * 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, x: -stepDirection * 18 }}
                      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-4"
                    >
                      <div>
                        <h1 className="font-display text-xl font-bold text-white tracking-tight">
                          Create your password
                        </h1>
                        <p className="text-xs text-[#A1A1AA] mt-1">
                          Use at least 8 characters with letters and numbers.
                        </p>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label htmlFor="signup-pw" className="sr-only">
                            Enter your password
                          </label>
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
                              placeholder="Enter your password"
                              className={`${inputClass} pl-10 pr-11`}
                            />
                            <button
                              type="button"
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              onClick={() => setShowPassword((v) => !v)}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
                            >
                              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                          {passwordErr && (
                            <p className="mt-1 text-[11px] text-[#EF4444]">{passwordErr}</p>
                          )}
                        </div>

                        <div>
                          <label htmlFor="signup-cpw" className="sr-only">
                            Confirm password
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="signup-cpw"
                              type={showConfirmPassword ? 'text' : 'password'}
                              required
                              minLength={8}
                              autoComplete="new-password"
                              value={confirmPassword}
                              onChange={(e) => {
                                setConfirmPassword(e.target.value);
                                setError(null);
                              }}
                              placeholder="Confirm password"
                              className={`${inputClass} pl-10 pr-11`}
                            />
                            <button
                              type="button"
                              aria-label={
                                showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                              }
                              onClick={() => setShowConfirmPassword((v) => !v)}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
                            >
                              {showConfirmPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                          {confirmPassword.length > 0 && !passwordsMatch && (
                            <p className="mt-1 text-[11px] text-[#EF4444]">
                              Passwords do not match.
                            </p>
                          )}
                        </div>

                        <div className="rounded-2xl bg-[#111116] border border-white/10 p-3 space-y-1.5 text-[11px]">
                          <div
                            className={`flex items-center gap-2 ${
                              password.length >= 8 ? 'text-emerald-400' : 'text-[#71717A]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>At least 8 characters</span>
                          </div>
                          <div
                            className={`flex items-center gap-2 ${
                              /[A-Za-z]/.test(password) && /[0-9]/.test(password)
                                ? 'text-emerald-400'
                                : 'text-[#71717A]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>Includes letters and numbers</span>
                          </div>
                          <div
                            className={`flex items-center gap-2 ${
                              passwordsMatch ? 'text-emerald-400' : 'text-[#71717A]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>Passwords match</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={!passwordValid || !passwordsMatch}
                        className={primaryWhiteBtnClass}
                      >
                        <span>Continue</span>
                      </button>
                    </motion.form>
                  )}

                  {signupStep === 6 && (
                    <motion.form
                      key="signup-step-6"
                      onSubmit={handleStepContinue}
                      initial={reducedMotion ? false : { opacity: 0, x: stepDirection * 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, x: -stepDirection * 18 }}
                      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-5"
                    >
                      <div className="text-center">
                        <h1 className="font-display text-xl font-bold text-white tracking-tight">
                          Choose your avatar
                        </h1>
                        <p className="text-xs text-[#A1A1AA] mt-1">
                          Upload a profile picture now or add one later in settings.
                        </p>
                      </div>

                      <input
                        ref={avatarInputRef}
                        id="signup-avatar"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            applyAvatarFile(file);
                          }
                        }}
                      />

                      <div className="flex flex-col items-center gap-3 py-2">
                        <motion.button
                          type="button"
                          whileHover={reducedMotion ? undefined : { scale: 1.03 }}
                          whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                          onClick={() => void handleAvatarUploadTap()}
                          disabled={pickingAvatar || submitting}
                          aria-label={avatarPreviewUrl ? 'Change avatar image' : 'Upload avatar image'}
                          className="relative w-32 h-32 rounded-full bg-white text-black flex items-center justify-center shadow-[0_14px_40px_rgba(255,255,255,0.18)] ring-4 ring-white/15 hover:ring-white/30 transition-all cursor-pointer overflow-hidden group"
                        >
                          {pickingAvatar ? (
                            <Loader2 className="w-8 h-8 text-black animate-spin" />
                          ) : avatarPreviewUrl ? (
                            <>
                              <motion.img
                                key={avatarPreviewUrl}
                                initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
                                animate={{ opacity: 1, scale: 1 }}
                                transition={{ duration: reducedMotion ? 0 : 0.22 }}
                                src={avatarPreviewUrl}
                                alt="Selected avatar preview"
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <Camera className="w-6 h-6 text-white" />
                              </div>
                            </>
                          ) : (
                            <Plus className="w-10 h-10 text-black stroke-[2.5]" />
                          )}
                        </motion.button>

                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void handleAvatarUploadTap()}
                            className="text-xs font-medium text-[#D4D4D8] hover:text-white cursor-pointer"
                          >
                            {avatarPreviewUrl ? 'Change photo' : 'Tap + to upload'}
                          </button>
                          {avatarPreviewUrl && (
                            <button
                              type="button"
                              onClick={handleClearAvatar}
                              className="text-xs font-medium text-[#EF4444] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || googleLoading}
                        className={primaryWhiteBtnClass}
                      >
                        <span>Continue</span>
                      </button>
                    </motion.form>
                  )}

                  {signupStep === 7 && (
                    <motion.form
                      key="signup-step-7"
                      onSubmit={handleFinalSignupSubmit}
                      initial={reducedMotion ? false : { opacity: 0, x: stepDirection * 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, x: -stepDirection * 18 }}
                      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="space-y-4"
                    >
                      <div>
                        <h1 className="font-display text-xl font-bold text-white tracking-tight">
                          Select Your Country
                        </h1>
                        <p className="text-xs text-[#A1A1AA] mt-1">
                          Choose your country to see the correct Shards subscription prices.
                        </p>
                      </div>

                      {/* Premium Rounded Country Selection Box */}
                      <button
                        type="button"
                        onClick={() => setCountryDropdownOpen((prev) => !prev)}
                        aria-expanded={countryDropdownOpen}
                        aria-label="Select Your Country"
                        className={`w-full min-h-[54px] px-4 rounded-2xl border flex items-center justify-between gap-3 transition-all cursor-pointer press-scale ${
                          selectedCountry
                            ? 'bg-sky-500/15 border-sky-400 shadow-[0_0_24px_-10px_rgba(56,189,248,0.7)]'
                            : 'bg-[#111116] border-white/15 hover:border-white/30'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {selectedCountry ? (
                            <span className="text-xl leading-none shrink-0" aria-hidden="true">
                              {selectedCountry.flag}
                            </span>
                          ) : (
                            <Globe className="w-5 h-5 text-sky-400 shrink-0" />
                          )}
                          <div className="min-w-0 text-left">
                            <p className="text-sm font-semibold text-white truncate">
                              {selectedCountry ? selectedCountry.name : 'Choose a country or territory'}
                            </p>
                            <p className="text-[11px] font-mono-tabular text-[#A1A1AA]">
                              {selectedCountry
                                ? `${selectedCountry.code} · ${selectedCountry.currency}`
                                : `${ALL_COUNTRIES.length} countries & territories`}
                            </p>
                          </div>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 text-[#A1A1AA] shrink-0 transition-transform ${
                            countryDropdownOpen ? 'rotate-180 text-sky-300' : ''
                          }`}
                        />
                      </button>

                      {/* Searchable Dropdown List */}
                      {countryDropdownOpen && (
                        <div className="rounded-2xl bg-[#0E1016] border border-white/12 overflow-hidden shadow-[0_18px_40px_rgba(0,0,0,0.65)]">
                          <div className="p-2.5 border-b border-white/10">
                            <div className="flex items-center gap-2 px-3 min-h-[40px] rounded-xl bg-[#151822] border border-white/10 focus-within:border-sky-400/70">
                              <Search className="w-4 h-4 text-[#8E96A8] shrink-0" />
                              <input
                                type="text"
                                value={countrySearch}
                                onChange={(e) => setCountrySearch(e.target.value)}
                                placeholder="Search country name or ISO code..."
                                aria-label="Search country"
                                className="w-full bg-transparent text-xs text-white placeholder:text-[#6B7280] focus:outline-none"
                              />
                              {countrySearch && (
                                <button
                                  type="button"
                                  onClick={() => setCountrySearch('')}
                                  aria-label="Clear country search"
                                  className="text-[#8E96A8] hover:text-white cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div
                            role="listbox"
                            aria-label="Countries and territories"
                            className="max-h-56 overflow-y-auto p-1.5 space-y-1"
                          >
                            {filteredCountries.length === 0 ? (
                              <p className="py-6 text-center text-xs text-[#8E96A8]">
                                No matching country or territory found.
                              </p>
                            ) : (
                              filteredCountries.map((country) => {
                                const isSelected = country.code === selectedCountry?.code;
                                return (
                                  <button
                                    key={country.code}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => {
                                      setCountryCode(country.code);
                                      setCountryDropdownOpen(false);
                                      setError(null);
                                    }}
                                    className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer ${
                                      isSelected
                                        ? 'bg-sky-500/20 border-sky-400 text-white'
                                        : 'bg-transparent border-transparent hover:bg-white/[0.06] text-[#E4E7EE]'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span className="text-lg leading-none shrink-0" aria-hidden="true">
                                        {country.flag}
                                      </span>
                                      <span className="text-xs font-medium truncate">
                                        {country.name}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span
                                        className={`text-[11px] font-mono-tabular ${
                                          isSelected ? 'text-sky-300 font-semibold' : 'text-[#8E96A8]'
                                        }`}
                                      >
                                        {country.code}
                                      </span>
                                      {isSelected && <Check className="w-3.5 h-3.5 text-sky-400" />}
                                    </div>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={!selectedCountry || submitting || googleLoading || !backendReady}
                        className="w-full min-h-[48px] rounded-2xl bg-sky-500 hover:bg-sky-400 text-[#031321] font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2 shadow-[0_10px_28px_-10px_rgba(56,189,248,0.85)] transition-all duration-150 press-scale disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Creating Account...</span>
                          </>
                        ) : (
                          <span>Continue</span>
                        )}
                      </button>
                    </motion.form>
                  )}
                </AnimatePresence>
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
                <p className="text-xs text-[#A1A1AA]">
                  Enter your account email and we will send a password recovery link.
                </p>

                {error && (
                  <div className="rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-white">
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
                    className={`${inputClass} px-3.5`}
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className={primaryWhiteBtnClass}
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
