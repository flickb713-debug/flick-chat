import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Check,
  Loader2,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { acceptGroupInvite, extractApiErrorMessage, fetchInvitePreview } from '../services/flickApi';
import type { InvitePreviewPayload } from '../types/flick';
import { ServerIcon } from './ServerIcon';
import { ServerTagBadge } from './ServerTagBadge';

interface CachedPreview {
  data: InvitePreviewPayload;
  expiresAt: number;
}

const PREVIEW_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const previewCache = new Map<string, CachedPreview>();
const inFlightPreviews = new Map<string, Promise<InvitePreviewPayload>>();

export function clearInvitePreviewCache(token?: string): void {
  if (token) {
    previewCache.delete(token.trim().toLowerCase());
  } else {
    previewCache.clear();
  }
}

async function loadCachedInvitePreview(token: string): Promise<InvitePreviewPayload> {
  const key = token.trim().toLowerCase();
  const now = Date.now();
  const cached = previewCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  const existing = inFlightPreviews.get(key);
  if (existing) return existing;

  const promise = fetchInvitePreview(token)
    .then((data) => {
      if (data && data.status !== 'error') {
        previewCache.set(key, {
          data,
          expiresAt: Date.now() + PREVIEW_CACHE_TTL_MS,
        });
      }
      return data;
    })
    .finally(() => {
      inFlightPreviews.delete(key);
    });

  inFlightPreviews.set(key, promise);
  return promise;
}

export interface ServerInviteCardProps {
  token: string;
  initialPreview?: InvitePreviewPayload | null;
  isAuthenticated?: boolean;
  onRequireAuth?: () => void;
  onJoinedServer?: (conversationId: string) => Promise<void> | void;
  className?: string;
}

/**
 * Rich Discord-style Server Invite Embed Card rendered automatically in chat
 * whenever a valid FLICK CHAT invite URL is detected.
 * Layout:
 *   [ SERVER BANNER IMAGE ]
 *   [ SERVER LOGO ]  SERVER NAME
 *                    Server Description
 *   [       Join Now        ]
 */
export const ServerInviteCard: React.FC<ServerInviteCardProps> = ({
  token,
  initialPreview = null,
  isAuthenticated = true,
  onRequireAuth,
  onJoinedServer,
  className = '',
}) => {
  const [preview, setPreview] = useState<InvitePreviewPayload | null>(initialPreview);
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>(
    initialPreview ? 'loaded' : 'loading'
  );
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinedConvId, setJoinedConvId] = useState<string | null>(null);
  const [bannerFailed, setBannerFailed] = useState(false);
  const joiningRef = useRef(false);

  useEffect(() => {
    setBannerFailed(false);
    setJoinError(null);
    if (initialPreview) {
      setPreview(initialPreview);
      setState('loaded');
      return;
    }
    let active = true;
    setState('loading');
    const timeoutId = window.setTimeout(() => {
      if (active) {
        setState((prev) => (prev === 'loading' ? 'error' : prev));
      }
    }, 9000);

    loadCachedInvitePreview(token)
      .then((data) => {
        if (!active) return;
        window.clearTimeout(timeoutId);
        setPreview(data);
        setState(data.status === 'error' ? 'error' : 'loaded');
      })
      .catch(() => {
        if (!active) return;
        window.clearTimeout(timeoutId);
        setState('error');
      });

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [token, initialPreview]);

  const handleJoin = async () => {
    if (joiningRef.current || joining) return;

    if (!isAuthenticated) {
      try {
        sessionStorage.setItem('flick_pending_invite_token', token.trim());
      } catch {
        // Ignore storage errors
      }
      onRequireAuth?.();
      return;
    }

    joiningRef.current = true;
    setJoining(true);
    setJoinError(null);
    try {
      if (joinedConvId) {
        await onJoinedServer?.(joinedConvId);
        return;
      }
      if (preview?.status === 'already_member' && preview.group?.id) {
        await onJoinedServer?.(preview.group.id);
        return;
      }
      if (!preview?.valid) {
        setJoinError(preview?.error || 'This invite link is no longer valid.');
        return;
      }

      const res = await acceptGroupInvite(token);
      clearInvitePreviewCache(token);
      const targetId = res.conversationId || preview.group?.id || '';
      setJoinedConvId(targetId);
      setPreview((prev) =>
        prev
          ? {
              ...prev,
              status: 'already_member',
              valid: true,
            }
          : prev
      );
      if (targetId && onJoinedServer) {
        await onJoinedServer(targetId);
      }
    } catch (err) {
      setJoinError(extractApiErrorMessage(err, 'Unable to join this server.'));
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  };

  if (state === 'loading') {
    return (
      <div
        data-testid="server-invite-card-loading"
        className={`w-full max-w-[340px] rounded-[20px] bg-[#111114] border border-white/15 overflow-hidden text-white ${className}`}
      >
        <div className="h-24 w-full bg-white/[0.06] animate-pulse" />
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/10 animate-pulse shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-3/4 rounded-md bg-white/10 animate-pulse" />
              <div className="h-3 w-1/2 rounded-md bg-white/[0.07] animate-pulse" />
            </div>
          </div>
          <div className="h-10 w-full rounded-xl bg-white/10 animate-pulse" />
        </div>
      </div>
    );
  }

  if (state === 'error' || !preview || !preview.group) {
    const errorText =
      preview?.error ||
      (preview?.status === 'revoked'
        ? 'This server invitation has been revoked.'
        : preview?.status === 'expired'
        ? 'This server invitation has expired.'
        : preview?.status === 'exhausted'
        ? 'This server invitation has reached its use limit.'
        : 'Invalid or unavailable server invitation.');

    return (
      <div
        data-testid="server-invite-card-invalid"
        className={`w-full max-w-[340px] rounded-[20px] bg-[#121216] border border-white/15 p-4 text-white space-y-2 ${className}`}
      >
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
          <ShieldAlert className="w-4 h-4 text-white shrink-0" />
          <span>Server Invite Unavailable</span>
        </div>
        <p className="text-xs text-[#D4D4D8] leading-relaxed">{errorText}</p>
      </div>
    );
  }

  const group = preview.group;
  const isInvalid =
    preview.status === 'expired' ||
    preview.status === 'revoked' ||
    preview.status === 'exhausted' ||
    preview.status === 'banned' ||
    preview.status === 'not_found' ||
    preview.status === 'invalid';
  const isMember = preview.status === 'already_member' || Boolean(joinedConvId);
  const resolvedInviteBanner =
    (group as { invite_banner_url?: string | null }).invite_banner_url || group.banner_url;
  const showBanner = Boolean(resolvedInviteBanner && !bannerFailed);
  const description = (group.description || '').trim() || 'Join this community on FLICK CHAT.';

  return (
    <div
      data-testid="server-invite-card"
      data-invite-token={token}
      className={`w-full max-w-[340px] rounded-[20px] bg-[#0F0F12] border border-white/15 overflow-hidden text-white shadow-xl ${className}`}
    >
      {/* Top: Server Banner Image (or clean dark fallback) */}
      <div className="relative h-24 w-full bg-gradient-to-br from-[#23232A] via-[#15151A] to-[#0B0B0D] overflow-hidden">
        {showBanner && (
          <img
            src={resolvedInviteBanner!}
            alt={`${group.name} banner`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="w-full h-full object-cover object-center"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#0F0F12] to-transparent pointer-events-none"
        />
        <span className="absolute top-2.5 start-3 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur-sm border border-white/15 text-[10px] font-bold uppercase tracking-wider text-white/90">
          Server Invite
        </span>
      </div>

      {/* Body: Logo + Name + Description + Join Now */}
      <div className="px-4 pb-4 pt-2 space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#18181D] border border-white/20 flex items-center justify-center shrink-0 overflow-hidden p-1.5 -mt-6 relative z-10 shadow-lg">
            {group.icon_url ? (
              <ServerIcon
                serverId={group.id}
                serverName={group.name}
                customIconUrl={group.icon_url}
                className="w-full h-full flex items-center justify-center"
              />
            ) : (
              <span className="text-base font-bold text-white">
                {(group.icon_emoji || group.name || 'S').slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <h4 className="font-display text-sm sm:text-[15px] font-bold text-white truncate">
                {group.name}
              </h4>
              {group.is_verified && (
                <BadgeCheck className="w-4 h-4 text-white shrink-0" aria-label="Verified server" />
              )}
              {group.server_tag && (
                <ServerTagBadge
                  serverId={group.id}
                  serverName={group.name}
                  label={group.server_tag}
                  iconKey={group.server_tag_icon_key}
                  iconUrl={group.server_tag_icon_url}
                  bgColor={group.server_tag_bg_color}
                  textColor={group.server_tag_text_color}
                  size="compact"
                  sizeConfig={group.server_tag_size_config}
                  badgePack={(group as { server_tag_badge_pack?: string | null }).server_tag_badge_pack ?? null}
                />
              )}
            </div>
            <p className="text-[11px] text-[#9E9EA8] font-mono-tabular flex items-center gap-1 mt-0.5">
              <Users className="w-3 h-3 shrink-0" />
              <span>
                {group.member_count} {group.member_count === 1 ? 'member' : 'members'}
              </span>
            </p>
          </div>
        </div>

        <p className="text-xs text-[#D4D4D8] leading-relaxed line-clamp-2">{description}</p>

        {joinError && (
          <div className="rounded-xl bg-[#1A1415] border border-white/25 px-3 py-2 text-[11px] text-white">
            {joinError}
          </div>
        )}

        {isInvalid ? (
          <div className="w-full min-h-[40px] rounded-xl bg-[#19191E] border border-white/15 px-3 text-xs font-semibold text-[#A1A1AA] flex items-center justify-center gap-1.5 text-center">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>
              {preview.status === 'expired'
                ? 'Invite Expired'
                : preview.status === 'revoked'
                ? 'Invite Revoked'
                : preview.status === 'exhausted'
                ? 'Invite Limit Reached'
                : preview.status === 'banned'
                ? 'Access Restricted'
                : 'Invalid Invite'}
            </span>
          </div>
        ) : (
          <button
            type="button"
            disabled={joining}
            onClick={() => void handleJoin()}
            className="w-full min-h-[42px] px-4 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 press-scale"
          >
            {joining ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Joining...</span>
              </>
            ) : isMember ? (
              <>
                <Check className="w-4 h-4" />
                <span>Open Server</span>
              </>
            ) : (
              <span>Join Now</span>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
