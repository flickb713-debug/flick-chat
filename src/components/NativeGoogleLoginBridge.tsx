import React, { useEffect, useMemo, useState } from 'react';
import {
  getAdditionalUserInfo,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { ExternalLink, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { firebaseAuth, googleAuthProvider } from '../lib/firebase';
import { submitNativeBrowserGoogleHandoff } from '../services/flickApi';

const STATE_STORAGE_KEY = 'flick_native_browser_bridge_state';

function isValidStateToken(val: string | null): val is string {
  return typeof val === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(val);
}

export const NativeGoogleLoginBridge: React.FC = () => {
  const initialStateParam = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const s = params.get('state');
    if (isValidStateToken(s)) {
      try {
        window.sessionStorage.setItem(STATE_STORAGE_KEY, s);
      } catch {
        // Ignore storage errors
      }
      return s;
    }
    try {
      const saved = window.sessionStorage.getItem(STATE_STORAGE_KEY);
      if (isValidStateToken(saved)) return saved;
    } catch {
      // Ignore storage errors
    }
    return null;
  }, []);

  const [stateToken] = useState<string | null>(initialStateParam);
  const [status, setStatus] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deepLinkUrl, setDeepLinkUrl] = useState<string | null>(null);

  const finalizeCredential = async (
    userResult: Awaited<ReturnType<typeof signInWithPopup>>,
    activeState: string
  ) => {
    const googleCred = GoogleAuthProvider.credentialFromResult(userResult);
    const idToken = googleCred?.idToken ?? null;
    const accessToken = googleCred?.accessToken ?? null;
    if (!idToken && !accessToken) {
      throw new Error('Google did not return a valid sign-in token. Please try again.');
    }
    const firebaseIdToken = await userResult.user.getIdToken();
    const isNewUser = Boolean(getAdditionalUserInfo(userResult)?.isNewUser);
    const code = await submitNativeBrowserGoogleHandoff({
      state: activeState,
      idToken,
      accessToken,
      firebaseIdToken,
      isNewUser,
    });
    const returnUrl = `flickchat://auth?code=${encodeURIComponent(code)}&state=${encodeURIComponent(activeState)}`;
    setDeepLinkUrl(returnUrl);
    setStatus('done');
    try {
      window.sessionStorage.removeItem(STATE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    window.location.href = returnUrl;
  };

  useEffect(() => {
    if (!firebaseAuth || !stateToken) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await getRedirectResult(firebaseAuth);
        if (cancelled || !res) return;
        setStatus('working');
        await finalizeCredential(res, stateToken);
      } catch (err) {
        if (cancelled) return;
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
    setErrorMsg(null);
    setStatus('working');
    try {
      const result = await signInWithPopup(firebaseAuth, googleAuthProvider);
      await finalizeCredential(result, stateToken);
    } catch (err) {
      const code = (err as { code?: unknown })?.code;
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(firebaseAuth, googleAuthProvider);
          return;
        } catch (redirErr) {
          setStatus('error');
          setErrorMsg(
            redirErr instanceof Error ? redirErr.message : 'Unable to start Google sign-in.'
          );
          return;
        }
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
              <span>Signed in! Returning to FLICK CHAT...</span>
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
                <span>Connecting Google...</span>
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
