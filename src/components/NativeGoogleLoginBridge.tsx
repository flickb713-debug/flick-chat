import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getAdditionalUserInfo,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User as FirebaseUser,
  type UserCredential,
} from 'firebase/auth';
import { ExternalLink, Loader2, CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  firebaseAuth,
  firebaseConfig,
  googleAuthProvider,
  waitForFirebaseAuthReady,
} from '../lib/firebase';
import { submitNativeBrowserGoogleHandoff } from '../services/flickApi';

const STATE_STORAGE_KEY = 'flick_native_browser_bridge_state';
const ATTEMPT_STORAGE_KEY = 'flick_native_browser_bridge_attempt';
const ATTEMPT_TTL_MS = 10 * 60 * 1000;

interface BridgeAttempt {
  mode: 'popup' | 'redirect';
  state: string;
  startedAt: number;
}

function isValidStateToken(val: string | null): val is string {
  return typeof val === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(val);
}

function logBridgeDiag(step: string, details: Record<string, unknown> = {}) {
  console.info(`[FLICK GoogleAuth][Bridge] ${step}`, {
    origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
    authDomain: firebaseConfig.authDomain,
    projectId: firebaseConfig.projectId,
    ...details,
  });
}

function saveBridgeState(state: string) {
  try {
    window.sessionStorage.setItem(STATE_STORAGE_KEY, state);
  } catch {
    // Ignore storage errors
  }
  try {
    window.localStorage.setItem(STATE_STORAGE_KEY, state);
  } catch {
    // Ignore storage errors
  }
}

function readBridgeState(): string | null {
  try {
    const s = window.sessionStorage.getItem(STATE_STORAGE_KEY);
    if (isValidStateToken(s)) return s;
  } catch {
    // Ignore storage errors
  }
  try {
    const l = window.localStorage.getItem(STATE_STORAGE_KEY);
    if (isValidStateToken(l)) return l;
  } catch {
    // Ignore storage errors
  }
  return null;
}

function clearBridgeStorage() {
  try {
    window.sessionStorage.removeItem(STATE_STORAGE_KEY);
    window.sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  try {
    window.localStorage.removeItem(STATE_STORAGE_KEY);
    window.localStorage.removeItem(ATTEMPT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function saveAttempt(attempt: BridgeAttempt) {
  const raw = JSON.stringify(attempt);
  try {
    window.sessionStorage.setItem(ATTEMPT_STORAGE_KEY, raw);
  } catch {
    // Ignore storage errors
  }
  try {
    window.localStorage.setItem(ATTEMPT_STORAGE_KEY, raw);
  } catch {
    // Ignore storage errors
  }
}

function consumeAttempt(): BridgeAttempt | null {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(ATTEMPT_STORAGE_KEY);
    window.sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  try {
    const localRaw = window.localStorage.getItem(ATTEMPT_STORAGE_KEY);
    window.localStorage.removeItem(ATTEMPT_STORAGE_KEY);
    if (!raw) raw = localRaw;
  } catch {
    // Ignore storage errors
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BridgeAttempt>;
    if (
      (parsed.mode === 'popup' || parsed.mode === 'redirect') &&
      typeof parsed.state === 'string' &&
      typeof parsed.startedAt === 'number' &&
      Date.now() - parsed.startedAt >= 0 &&
      Date.now() - parsed.startedAt <= ATTEMPT_TTL_MS
    ) {
      return {
        mode: parsed.mode,
        state: parsed.state,
        startedAt: parsed.startedAt,
      };
    }
  } catch {
    // Ignore malformed storage data
  }
  return null;
}

function extractAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) return code.trim();
  }
  return '';
}

function isGoogleUser(user: FirebaseUser | null | undefined): user is FirebaseUser {
  return Boolean(user && user.providerData.some((p) => p.providerId === 'google.com'));
}

export const NativeGoogleLoginBridge: React.FC = () => {
  const initialStateParam = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const s = params.get('state');
    if (isValidStateToken(s)) {
      saveBridgeState(s);
      return s;
    }
    return readBridgeState();
  }, []);

  const [stateToken] = useState<string | null>(initialStateParam);
  const [status, setStatus] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [statusLabel, setStatusLabel] = useState('Connecting Google...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [deepLinkUrl, setDeepLinkUrl] = useState<string | null>(null);
  const finalizedRef = useRef(false);

  const waitForRestoredGoogleUser = async (timeoutMs = 4000): Promise<FirebaseUser | null> => {
    if (!firebaseAuth) return null;
    await waitForFirebaseAuthReady();
    if (isGoogleUser(firebaseAuth.currentUser)) {
      return firebaseAuth.currentUser;
    }
    return new Promise((resolve) => {
      if (!firebaseAuth) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        unsub();
        resolve(isGoogleUser(firebaseAuth?.currentUser) ? firebaseAuth.currentUser : null);
      }, timeoutMs);
      const unsub = onAuthStateChanged(firebaseAuth, (u) => {
        if (isGoogleUser(u)) {
          window.clearTimeout(timer);
          unsub();
          resolve(u);
        }
      });
    });
  };

  const finalizeWithTokens = async (
    user: FirebaseUser,
    activeState: string,
    idToken: string | null,
    accessToken: string | null,
    isNewUser: boolean
  ) => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;
    setStatus('working');
    setStatusLabel('Returning to FLICK CHAT...');
    logBridgeDiag('submitting-handoff', {
      uid: user.uid,
      hasIdToken: Boolean(idToken),
      hasAccessToken: Boolean(accessToken),
      isNewUser,
    });
    const firebaseIdToken = await user.getIdToken();
    const code = await submitNativeBrowserGoogleHandoff({
      state: activeState,
      idToken,
      accessToken,
      firebaseIdToken,
      isNewUser,
    });
    const returnUrl = `flickchat://auth?code=${encodeURIComponent(code)}&state=${encodeURIComponent(activeState)}`;
    setSignedInEmail(user.email || null);
    setDeepLinkUrl(returnUrl);
    setStatus('done');
    clearBridgeStorage();
    logBridgeDiag('handoff-ready', { uid: user.uid });
    window.location.href = returnUrl;
  };

  const finalizeCredential = async (userResult: UserCredential, activeState: string) => {
    const googleCred = GoogleAuthProvider.credentialFromResult(userResult);
    const idToken = googleCred?.idToken ?? null;
    const accessToken = googleCred?.accessToken ?? null;
    const isNewUser = Boolean(getAdditionalUserInfo(userResult)?.isNewUser);
    await finalizeWithTokens(userResult.user, activeState, idToken, accessToken, isNewUser);
  };

  useEffect(() => {
    if (!firebaseAuth || !stateToken) return;
    let cancelled = false;
    const pendingAttempt = consumeAttempt();

    if (pendingAttempt) {
      setStatus('working');
      setStatusLabel('Finishing Google sign-in...');
      logBridgeDiag('mount-resume-attempt', {
        mode: pendingAttempt.mode,
        elapsedMs: Date.now() - pendingAttempt.startedAt,
      });
    }

    void (async () => {
      try {
        await waitForFirebaseAuthReady();
        if (cancelled) return;

        const res = await getRedirectResult(firebaseAuth);
        if (cancelled) return;

        if (res) {
          logBridgeDiag('redirect-result-success', {
            uid: res.user.uid,
            providers: res.user.providerData.map((p) => p.providerId),
          });
          await finalizeCredential(res, stateToken);
          return;
        }

        if (pendingAttempt) {
          logBridgeDiag('redirect-result-null-after-attempt', {
            mode: pendingAttempt.mode,
            hasCurrentUser: Boolean(firebaseAuth.currentUser),
          });
          const restored = await waitForRestoredGoogleUser(4000);
          if (cancelled) return;
          if (restored) {
            logBridgeDiag('restored-google-user-after-reload', {
              uid: restored.uid,
              mode: pendingAttempt.mode,
            });
            await finalizeWithTokens(restored, stateToken, null, null, false);
            return;
          }
          setStatus('error');
          setErrorMsg(
            pendingAttempt.mode === 'popup'
              ? 'Chrome reloaded this tab while returning from Google, and no sign-in session was persisted. Tap "Try Again" and keep popups allowed for this site.'
              : 'Chrome did not return the Google sign-in session after redirect (cross-site cookie/storage restriction). Tap "Try Again" to sign in again.'
          );
        }
      } catch (err) {
        if (cancelled) return;
        finalizedRef.current = false;
        const code = extractAuthErrorCode(err);
        const msg = err instanceof Error ? err.message : 'Unable to complete Google sign-in.';
        logBridgeDiag('mount-error', { code, message: msg });
        setStatus('error');
        setErrorMsg(code ? `${msg} (${code})` : msg);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [stateToken]);

  const handleContinue = async () => {
    if (!firebaseAuth || !stateToken || status === 'working') return;
    finalizedRef.current = false;
    setErrorMsg(null);
    setStatus('working');
    setStatusLabel('Waiting for Google account...');
    saveBridgeState(stateToken);
    saveAttempt({ mode: 'popup', state: stateToken, startedAt: Date.now() });
    logBridgeDiag('starting-popup');

    try {
      const result = await signInWithPopup(firebaseAuth, googleAuthProvider);
      logBridgeDiag('popup-success', { uid: result.user.uid });
      await finalizeCredential(result, stateToken);
    } catch (err) {
      const code = extractAuthErrorCode(err);
      const msg = err instanceof Error ? err.message : 'Google sign-in failed. Please try again.';
      logBridgeDiag('popup-error', { code, message: msg });

      if (code === 'auth/popup-blocked') {
        try {
          setStatusLabel('Redirecting to Google...');
          saveAttempt({ mode: 'redirect', state: stateToken, startedAt: Date.now() });
          logBridgeDiag('falling-back-to-redirect');
          await signInWithRedirect(firebaseAuth, googleAuthProvider);
          return;
        } catch (redirErr) {
          consumeAttempt();
          const redirCode = extractAuthErrorCode(redirErr);
          const redirMsg =
            redirErr instanceof Error ? redirErr.message : 'Unable to start Google sign-in.';
          logBridgeDiag('redirect-start-error', { code: redirCode, message: redirMsg });
          setStatus('error');
          setErrorMsg(redirCode ? `${redirMsg} (${redirCode})` : redirMsg);
          return;
        }
      }

      // Check if Firebase actually finished signing the user in before the tab closed
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        const restored = await waitForRestoredGoogleUser(1500);
        if (restored) {
          logBridgeDiag('recovered-after-popup-close', { uid: restored.uid });
          await finalizeWithTokens(restored, stateToken, null, null, false);
          return;
        }
        consumeAttempt();
        setStatus('error');
        setErrorMsg(
          `The Google sign-in window closed before finishing (${code}). Allow popups in Chrome or tap "Try Again".`
        );
        return;
      }

      consumeAttempt();
      setStatus('error');
      setErrorMsg(code ? `${msg} (${code})` : msg);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#050505] text-white flex flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#0D0D11] p-7 text-center space-y-5 shadow-[0_24px_80px_rgba(0,0,0,0.8)]">
        <div className="flex flex-col items-center">
          <div className="p-1.5 rounded-[22px] border border-white/10 bg-black">
            <BrandLogo size="lg" layout="stacked" showWordmark={false} />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold tracking-tight">
            FLICK • CHAT
          </h1>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Complete Google sign-in and return to the app
          </p>
        </div>

        {!stateToken && (
          <div className="rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3.5 text-xs text-white flex items-start gap-2 text-left">
            <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
            <span>
              Missing sign-in session. Go back to the FLICK CHAT app and tap &ldquo;Continue with Google&rdquo; again.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3.5 text-xs text-white flex items-start gap-2 text-left">
            <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {status === 'done' && deepLinkUrl ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200 flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {signedInEmail
                  ? `Signed in as ${signedInEmail}! Returning to FLICK CHAT...`
                  : 'Signed in! Returning to FLICK CHAT...'}
              </span>
            </div>
            <a
              href={deepLinkUrl}
              className="w-full min-h-[48px] rounded-2xl bg-white hover:bg-[#EAEAEA] text-black font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2"
            >
              <ExternalLink className="w-4 h-4" />
              <span>OPEN FLICK CHAT</span>
            </a>
          </div>
        ) : (
          <button
            type="button"
            disabled={!stateToken || status === 'working'}
            onClick={() => void handleContinue()}
            className="w-full min-h-[48px] rounded-2xl bg-white hover:bg-[#EAEAEA] text-black font-display font-bold tracking-wider text-sm flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
          >
            {status === 'working' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{statusLabel}</span>
              </>
            ) : errorMsg ? (
              <>
                <RotateCcw className="w-4 h-4" />
                <span>Try Again</span>
              </>
            ) : (
              <span>Continue with Google</span>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
