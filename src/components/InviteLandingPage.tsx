import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  LogIn,
  RefreshCw,
  ShieldBan,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { LoadingSpinner } from './LoadingSpinner';
import * as api from '../services/flickApi';
import type { InvitePreviewPayload } from '../types/flick';

export const PENDING_INVITE_STORAGE_KEY = 'flick_pending_invite_token';

export function savePendingInviteToken(token: string | null) {
  try {
    if (!token) {
      sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    } else {
      sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, token.trim());
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function readPendingInviteToken(): string | null {
  try {
    const val = sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    return val ? val.trim() : null;
  } catch {
    return null;
  }
}

interface InviteLandingPageProps {
  inviteToken: string;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onJoinedServer: (conversationId: string) => Promise<void> | void;
  onClose: () => void;
}

export const InviteLandingPage: React.FC<InviteLandingPageProps> = ({
  inviteToken,
  isAuthenticated,
  onRequireAuth,
  onJoinedServer,
  onClose,
}) => {
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<InvitePreviewPayload | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const joiningRef = useRef(false);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setJoinError(null);
    try {
      const data = await api.fetchInvitePreview(inviteToken);
      setPreview(data);
    } catch (err) {
      setPreview({
        valid: false,
        status: 'error',
        error: api.extractApiErrorMessage(err, 'Unable to verify this invite link.'),
      });
    } finally {
      setLoading(false);
    }
  }, [inviteToken]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const handleJoinClick = async () => {
    if (joiningRef.current || joining) return;

    if (!isAuthenticated) {
      savePendingInviteToken(inviteToken);
      onRequireAuth();
      return;
    }

    joiningRef.current = true;
    setJoining(true);
    setJoinError(null);
    try {
      if (preview?.status === 'already_member' && preview.group?.id) {
        await onJoinedServer(preview.group.id);
        savePendingInviteToken(null);
        return;
      }

      // Re-validate right before joining
      const latest = await api.fetchInvitePreview(inviteToken);
      if (!latest.valid && latest.status !== 'already_member') {
        setPreview(latest);
        return;
      }
      if (latest.status === 'already_member' && latest.group?.id) {
        await onJoinedServer(latest.group.id);
        savePendingInviteToken(null);
        return;
      }

      const res = await api.acceptGroupInvite(inviteToken);
      await onJoinedServer(res.conversationId);
      savePendingInviteToken(null);
    } catch (err) {
      setJoinError(api.extractApiErrorMessage(err, 'Could not join this server right now.'));
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  };

  const renderInvalidState = (payload: InvitePreviewPayload) => {
    const status = payload.status;
    let heading = 'Invite Link Invalid';
    let description = payload.error || 'This server invite link does not exist or could not be verified.';
    let showRetry = status === 'error';

    if (status === 'expired') {
      heading = 'Invite Link Expired';
      description = 'This invitation has passed its expiration time. Ask a server member for a fresh link.';
    } else if (status === 'revoked') {
      heading = 'Invite Link Revoked';
      description = 'A server administrator revoked this invite link.';
    } else if (status === 'exhausted') {
      heading = 'Invite Limit Reached';
      description = 'This invite has reached its maximum number of uses.';
    } else if (status === 'banned') {
      heading = 'Unable to Join Server';
      description = 'You are not allowed to join this server.';
    }

    return (
      <div className="p-6 sm:p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-[#1A1214] border border-[#DC2626]/40 flex items-center justify-center mx-auto">
          {status === 'banned' ? (
            <ShieldBan className="w-6 h-6 text-[#DC2626]" />
          ) : (
            <AlertTriangle className="w-6 h-6 text-[#DC2626]" />
          )}
        </div>
        <div className="space-y-1.5">
          <h1 className="font-display text-xl font-bold text-white">{heading}</h1>
          <p className="text-xs sm:text-sm text-[#A1A1AA] leading-relaxed">{description}</p>
        </div>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
          {showRetry && (
            <button
              type="button"
              onClick={() => void loadPreview()}
              className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-white text-black text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              savePendingInviteToken(null);
              onClose();
            }}
            className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#18181D] border border-white/15 text-xs font-semibold text-white cursor-pointer press-scale"
          >
            Back to FLICK CHAT
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-dvh pt-safe pb-safe bg-[#050505] text-white flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <BrandLogo size="sm" />
          <button
            type="button"
            onClick={() => {
              savePendingInviteToken(null);
              onClose();
            }}
            className="min-h-[36px] px-3 rounded-xl bg-[#111114] border border-white/12 text-xs font-semibold text-[#B3B3B3] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>

        <div className="rounded-[26px] bg-[#111114] border border-white/15 overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.8)]">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center">
              <LoadingSpinner size="lg" label="Validating server invitation" />
            </div>
          ) : !preview || (!preview.valid && preview.status !== 'already_member') ? (
            renderInvalidState(
              preview ?? { valid: false, status: 'error', error: 'Unable to validate invite.' }
            )
          ) : (
            <div>
              {/* Optional Banner */}
              <div className="h-24 sm:h-28 bg-[#18181D] relative overflow-hidden">
                {((preview.group as { invite_banner_url?: string | null } | undefined)?.invite_banner_url ||
                  preview.group?.banner_url) && (
                  <img
                    src={
                      (preview.group as { invite_banner_url?: string | null } | undefined)
                        ?.invite_banner_url || preview.group!.banner_url!
                    }
                    alt=""
                    className="w-full h-full object-cover opacity-80"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#111114] via-transparent to-transparent" />
              </div>

              <div className="px-6 pb-6 -mt-9 relative z-10 text-center space-y-4">
                <div className="w-18 h-18 mx-auto rounded-[20px] bg-[#0B0B0E] border-2 border-[#111114] shadow-xl overflow-hidden flex items-center justify-center">
                  {preview.group?.icon_url ? (
                    <img
                      src={preview.group.icon_url}
                      alt={preview.group.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-xl font-bold text-white">
                      {(preview.group?.name || 'FC').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>

                {preview.inviter && (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[11px] text-[#D4D4D8]">
                    <Avatar
                      src={preview.inviter.avatar_url}
                      name={preview.inviter.display_name || 'Friend'}
                      size="xs"
                    />
                    <span>
                      Invited by <strong className="text-white">{preview.inviter.display_name}</strong>
                    </span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <h1 className="font-display text-xl sm:text-2xl font-bold text-white inline-flex items-center justify-center gap-1.5">
                    <span>{preview.group?.name}</span>
                    {preview.group?.is_verified && (
                      <BadgeCheck className="w-5 h-5 text-white shrink-0" />
                    )}
                  </h1>
                  {preview.group?.description && (
                    <p className="text-xs sm:text-sm text-[#A1A1AA] leading-relaxed line-clamp-3">
                      {preview.group.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-center gap-3 text-xs text-[#D4D4D8]">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black border border-white/10 font-mono-tabular">
                    <Users className="w-3.5 h-3.5 text-[#A1A1AA]" />
                    <span>{preview.group?.member_count ?? 1} Members</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black border border-white/10">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    <span>{preview.group?.is_public ? 'Public Server' : 'Private Invite'}</span>
                  </span>
                </div>

                {joinError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-[#1A1214] border border-[#DC2626]/45 text-xs text-white text-left"
                  >
                    {joinError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={joining}
                  onClick={() => void handleJoinClick()}
                  className="w-full min-h-[48px] rounded-2xl bg-white hover:bg-[#EAEAEA] text-black font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 press-scale shadow-[0_8px_24px_rgba(255,255,255,0.12)]"
                >
                  {joining ? (
                    <LoadingSpinner size="xs" inverted />
                  ) : !isAuthenticated ? (
                    <LogIn className="w-4 h-4" />
                  ) : preview.status === 'already_member' ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : null}
                  <span>
                    {joining
                      ? 'Joining Server...'
                      : !isAuthenticated
                      ? 'Sign in to Join Server'
                      : preview.status === 'already_member'
                      ? 'Already a Member · Open Server'
                      : 'Join Server'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
