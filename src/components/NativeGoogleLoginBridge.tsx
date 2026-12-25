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
import { firebaseAuth, googleAuthProvider } from '../lib/firebase';
import { submitNativeBrowserGoogleHandoff } from '../services/flickApi';

const STATE_STORAGE_KEY = 'flick_native_browser_bridge_state';
const REDIRECT_PENDING_KEY = 'flick_native_browser_bridge_redirect_pending';

function isValidStateToken(val: string | null): val is string {
  return typeof val === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(val);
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

function clearBridgeState() {
  try {
    window.sessionStorage.removeItem(STATE_STORAGE_KEY);
    window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
  } catch {
    // Ignore storage errors
  }
  try {
    window.localStorage.removeItem(STATE_STORAGE_KEY);
    window.localStorage.removeItem(REDIRECT_PENDING_KEY);
  } catch {
    // Ignore storage errors
  }
}

function markRedirectPending() {
  try {
    window.sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
  } catch {
    // Ignore storage errors
  }
  try {
    window.localStorage.setItem(REDIRECT_PENDING_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

function consumeRedirectPending(): boolean {
  let pending = false;
  try {
    if (window.sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1') {
      pending = true;
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  try {
    if (window.localStorage.getItem(REDIRECT_PENDING_KEY) === '1') {
      pending = true;
      window.localStorage.removeItem(REDIRECT_PENDING_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  return pending;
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

  const finalizeWithTokens = async (
    user: FirebaseUser,
    activeState: string,
    idToken: string | null,
    accessToken: string | null,
    isNewUser: boolean
  ) => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;
    setStatusLabel('Returning to FLICK CHAT...');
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
    clearBridgeState();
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
    const wasRedirecting = consumeRedirectPending();
    if (wasRedirecting) {
      setStatus('working');
      setStatusLabel('Finishing Google sign-in...');
    }

    const waitForRestoredGoogleUser = (): Promise<FirebaseUser | null> =>
      new Promise((resolve) => {
        if (!firebaseAuth) {
          resolve(null);
          return;
        }
        const existing = firebaseAuth.currentUser;
        if (existing && existing.providerData.some((p) => p.providerId === 'google.com')) {
          resolve(existing);
          return;
        }
        const timer = window.setTimeout(() => {
          unsub();
          resolve(null);
        }, 2500);
        const unsub = onAuthStateChanged(firebaseAuth, (u) => {
          if (u && u.providerData.some((p) => p.providerId === 'google.com')) {
            window.clearTimeout(timer);
            unsub();
            resolve(u);
          }
        });
      });

    void (async () => {
      try {
        const res = await getRedirectResult(firebaseAuth);
        if (cancelled) return;
        if (res) {
          setStatus('working');
          await finalizeCredential(res, stateToken);
          return;
        }
        if (wasRedirecting) {
          const restored = await waitForRestoredGoogleUser();
          if (cancelled) return;
          if (restored) {
            await finalizeWithTokens(restored, stateToken, null, null, false);
            return;
          }
          setStatus('error');
          setErrorMsg(
            'Chrome did not return the Google sign-in session after redirect. Tap "Try Again" to sign in using a popup window.'
          );
        }
      } catch (err) {
        if (cancelled) return;
        finalizedRef.current = false;
        setStatus('error');
        setErrorMsg(err instanceof Error ? err.message : 'Unable to complete Google sign-in.');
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
    try {
      const result = await signInWithPopup(firebaseAuth, googleAuthProvider);
      await finalizeCredential(result, stateToken);
    } catch (err) {
      const code = typeof (err as { code?: unknown })?.code === 'string'
        ? (err as { code: string }).code
        : '';
      if (code === 'auth/popup-blocked') {
        try {
          setStatusLabel('Redirecting to Google...');
          markRedirectPending();
          await signInWithRedirect(firebaseAuth, googleAuthProvider);
          return;
        } catch (redirErr) {
          clearBridgeState();
          saveBridgeState(stateToken);
          setStatus('error');
          setErrorMsg(
            redirErr instanceof Error ? redirErr.message : 'Unable to start Google sign-in.'
          );
          return;
        }
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setStatus('error');
        setErrorMsg(
          'The Google sign-in window closed before finishing. Allow popups in Chrome or tap "Try Again".'
        );
        return;
      }
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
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
