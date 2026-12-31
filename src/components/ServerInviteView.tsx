import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Link2,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { LoadingSpinner } from './LoadingSpinner';
import { buildCanonicalInviteUrl } from '../lib/inviteLinks';
import * as api from '../services/flickApi';
import type { Conversation, Friendship, GroupInvite, Profile } from '../types/flick';

interface ServerInviteViewProps {
  group: Conversation;
  friendships: Friendship[];
  currentUserId: string;
  canCreateInvites?: boolean;
  onBack: () => void;
  onOpenConversation?: (conversationId: string) => void;
}

const EXPIRY_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: '24 Hours', value: 24 },
  { label: '7 Days', value: 168 },
  { label: 'Never', value: null },
];

const MAX_USE_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: 'Unlimited', value: null },
  { label: '10 Uses', value: 10 },
  { label: '25 Uses', value: 25 },
  { label: '100 Uses', value: 100 },
];

function buildShareInviteUrl(token: string): string {
  return buildCanonicalInviteUrl(token);
}

export const ServerInviteView: React.FC<ServerInviteViewProps> = ({
  group,
  friendships,
  currentUserId,
  canCreateInvites = true,
  onBack,
  onOpenConversation,
}) => {
  const [invites, setInvites] = useState<GroupInvite[]>([]);
  const [fallbackCode, setFallbackCode] = useState<string | null>(group.invite_code ?? null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [expiresInHours, setExpiresInHours] = useState<number | null>(168);
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [friendSearch, setFriendSearch] = useState('');
  const [sendingToUserId, setSendingToUserId] = useState<string | null>(null);
  const [sentUserIds, setSentUserIds] = useState<Record<string, boolean>>({});
  const [sentDmByUserId, setSentDmByUserId] = useState<Record<string, string>>({});

  const loadInvites = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.fetchGroupInvitesList(group.id);
      setInvites(res.invites ?? []);
      setFallbackCode(res.fallbackInviteCode ?? group.invite_code ?? null);
    } catch (err) {
      setLoadError(api.extractApiErrorMessage(err, 'Unable to load server invite links.'));
    } finally {
      setLoading(false);
    }
  }, [group.id, group.invite_code]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const primaryInvite = useMemo(() => {
    const now = Date.now();
    const usable = invites.find((inv) => {
      const notExpired = !inv.expires_at || new Date(inv.expires_at).getTime() > now;
      const notExhausted = inv.max_uses == null || inv.uses_count < inv.max_uses;
      return notExpired && notExhausted;
    });
    return usable ?? invites[0] ?? null;
  }, [invites]);

  const activeToken = primaryInvite?.token || fallbackCode || '';
  const inviteUrl = activeToken ? buildShareInviteUrl(activeToken) : '';

  const memberIds = useMemo(() => {
    return new Set((group.members ?? []).map((m) => m.user_id));
  }, [group.members]);

  const acceptedFriends = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const f of friendships) {
      if (f.status !== 'accepted' || !f.peer || f.peer.id === currentUserId) continue;
      map.set(f.peer.id, f.peer);
    }
    const list = Array.from(map.values());
    const q = friendSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (p) =>
            (p.display_name || '').toLowerCase().includes(q) ||
            (p.username || '').toLowerCase().includes(q)
        )
      : list;
    return filtered.sort((a, b) => {
      const aOnline = a.status === 'online' ? 0 : 1;
      const bOnline = b.status === 'online' ? 0 : 1;
      if (aOnline !== bOnline) return aOnline - bOnline;
      return (a.display_name || '').localeCompare(b.display_name || '');
    });
  }, [friendships, currentUserId, friendSearch]);

  const handleCopyLink = async () => {
    if (!inviteUrl) return;
    setActionError(null);
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setActionError('Clipboard unavailable. Select and copy the invite link below.');
    }
  };

  const handleShareNative = async () => {
    if (!inviteUrl || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        title: `Join ${group.name || 'this server'} on FLICK CHAT`,
        text: `You're invited to ${group.name || 'our server'} on FLICK CHAT.`,
        url: inviteUrl,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  const handleRegenerateLink = async () => {
    if (!canCreateInvites || creatingLink) return;
    setCreatingLink(true);
    setActionError(null);
    try {
      const created = await api.createGroupInvite(group.id, {
        expiresInHours,
        maxUses,
      });
      setInvites((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
    } catch (err) {
      setActionError(api.extractApiErrorMessage(err, 'Failed to generate new invite link.'));
    } finally {
      setCreatingLink(false);
    }
  };

  const handleRevokeLink = async (inviteId: string) => {
    if (!canCreateInvites || revokingId) return;
    setRevokingId(inviteId);
    setActionError(null);
    try {
      await api.revokeGroupInvite(group.id, inviteId);
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
    } catch (err) {
      setActionError(api.extractApiErrorMessage(err, 'Unable to revoke invite link.'));
    } finally {
      setRevokingId(null);
    }
  };

  const handleSendFriendInvite = async (friend: Profile) => {
    if (sendingToUserId || sentUserIds[friend.id] || memberIds.has(friend.id)) return;
    setSendingToUserId(friend.id);
    setActionError(null);
    try {
      const res = await api.sendGroupFriendInvite(group.id, friend.id, activeToken || undefined);
      setSentUserIds((prev) => ({ ...prev, [friend.id]: true }));
      if (res.dmConversationId) {
        setSentDmByUserId((prev) => ({ ...prev, [friend.id]: res.dmConversationId! }));
      }
      if (!activeToken && res.inviteToken) {
        setFallbackCode(res.inviteToken);
      }
    } catch (err) {
      const msg = api.extractApiErrorMessage(err, 'Could not send invitation.');
      if (/already invited|already sent/i.test(msg)) {
        setSentUserIds((prev) => ({ ...prev, [friend.id]: true }));
      }
      setActionError(msg);
    } finally {
      setSendingToUserId(null);
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#050505] light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] overflow-hidden">
      {/* Header: Back | Server Logo | Server Name */}
      <header className="px-4 py-3.5 border-b border-white/10 light:border-black/10 bg-[#0A0A0A] light:bg-white flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to server"
          className="w-10 h-10 rounded-[14px] bg-[#151515] light:bg-[#F1F1F4] border border-[#303030] light:border-black/12 flex items-center justify-center text-white light:text-[#0A0A0A] hover:border-white/40 cursor-pointer shrink-0 press-scale"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        </button>

        {group.icon_url ? (
          <img
            src={group.icon_url}
            alt={group.name || 'Server'}
            className="w-10 h-10 rounded-[14px] object-cover border border-white/15 shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-[14px] bg-[#181818] light:bg-[#E7E7EC] border border-white/15 light:border-black/10 flex items-center justify-center shrink-0 text-sm font-bold">
            {(group.name || 'S').slice(0, 2).toUpperCase()}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9AA6] light:text-[#555555]">
            Invite People
          </p>
          <h1 className="text-sm sm:text-base font-bold truncate">
            {group.name || 'Server'}
          </h1>
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
        <div className="max-w-2xl mx-auto space-y-5">
          {actionError && (
            <div
              role="alert"
              className="p-3.5 rounded-[18px] bg-[#161214] border border-[#DC2626]/45 text-xs text-white flex items-start gap-2.5"
            >
              <ShieldAlert className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
              <span className="flex-1">{actionError}</span>
            </div>
          )}

          {/* Share Invite Link Card */}
          <section className="rounded-[22px] bg-[#111114] light:bg-white border border-white/12 light:border-black/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-white light:text-[#0A0A0A]" />
                <h2 className="text-sm font-bold">Server Invite Link</h2>
              </div>
              {primaryInvite && (
                <span className="text-[11px] font-mono-tabular text-[#9E9EA8] light:text-[#555555]">
                  {primaryInvite.uses_count}
                  {primaryInvite.max_uses != null ? ` / ${primaryInvite.max_uses}` : ''} uses
                </span>
              )}
            </div>

            {loading ? (
              <div className="py-6 flex justify-center">
                <LoadingSpinner size="md" label="Loading invite links" />
              </div>
            ) : loadError ? (
              <div className="p-4 rounded-2xl bg-black/50 light:bg-[#F5F5F7] border border-white/10 text-center space-y-3">
                <p className="text-xs text-[#B3B3B3] light:text-[#555555]">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void loadInvites()}
                  className="min-h-[38px] px-4 rounded-xl bg-white text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inviteUrl || 'No active invite link generated yet'}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label="Server invite URL"
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-black light:bg-[#F5F5F7] border border-white/15 light:border-black/15 text-xs font-mono-tabular text-white light:text-[#0A0A0A] focus:outline-none focus:border-white"
                  />
                  <button
                    type="button"
                    disabled={!inviteUrl}
                    onClick={() => void handleCopyLink()}
                    className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 press-scale shrink-0"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                  </button>
                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && inviteUrl && (
                    <button
                      type="button"
                      onClick={() => void handleShareNative()}
                      aria-label="Share invite link"
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-[#18181D] light:bg-[#F1F1F4] border border-white/15 light:border-black/15 flex items-center justify-center cursor-pointer shrink-0 press-scale"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {canCreateInvites && (
                  <div className="pt-2 border-t border-white/10 light:border-black/10 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9E9EA8] light:text-[#555555] mb-1">
                          Expire After
                        </label>
                        <div className="grid grid-cols-3 gap-1">
                          {EXPIRY_OPTIONS.map((opt) => (
                            <button
                              key={String(opt.value)}
                              type="button"
                              onClick={() => setExpiresInHours(opt.value)}
                              className={`min-h-[34px] rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                                expiresInHours === opt.value
                                  ? 'bg-white text-black border-white light:bg-[#0A0A0A] light:text-white'
                                  : 'bg-black light:bg-[#F5F5F7] text-[#B3B3B3] light:text-[#555555] border-[#303030] light:border-black/12'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9E9EA8] light:text-[#555555] mb-1">
                          Max Uses
                        </label>
                        <div className="grid grid-cols-4 gap-1">
                          {MAX_USE_OPTIONS.map((opt) => (
                            <button
                              key={String(opt.value)}
                              type="button"
                              onClick={() => setMaxUses(opt.value)}
                              className={`min-h-[34px] rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                                maxUses === opt.value
                                  ? 'bg-white text-black border-white light:bg-[#0A0A0A] light:text-white'
                                  : 'bg-black light:bg-[#F5F5F7] text-[#B3B3B3] light:text-[#555555] border-[#303030] light:border-black/12'
                              }`}
                            >
                              {opt.value === null ? 'Any' : opt.value}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={creatingLink}
                        onClick={() => void handleRegenerateLink()}
                        className="min-h-[38px] px-4 rounded-xl bg-[#18181D] light:bg-[#F1F1F4] hover:bg-[#222229] border border-white/20 light:border-black/15 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 press-scale"
                      >
                        {creatingLink ? (
                          <LoadingSpinner size="xs" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>{creatingLink ? 'Generating...' : 'Generate New Link'}</span>
                      </button>

                      {primaryInvite && (
                        <button
                          type="button"
                          disabled={revokingId === primaryInvite.id}
                          onClick={() => void handleRevokeLink(primaryInvite.id)}
                          className="min-h-[38px] px-3 rounded-xl bg-black light:bg-[#F5F5F7] border border-[#303030] light:border-black/12 text-xs font-medium text-[#A0A0A0] hover:text-white light:hover:text-[#0A0A0A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {revokingId === primaryInvite.id ? (
                            <LoadingSpinner size="xs" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>Revoke Link</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Send to Your Friend Section */}
          <section className="rounded-[22px] bg-[#111114] light:bg-white border border-white/12 light:border-black/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-white light:text-[#0A0A0A]" />
                <h2 className="text-sm font-bold">Send to Your Friend</h2>
              </div>
              <span className="text-xs text-[#9E9EA8] light:text-[#555555] font-mono-tabular">
                {acceptedFriends.length}
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#777777] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={friendSearch}
                onChange={(e) => setFriendSearch(e.target.value)}
                placeholder="Search friends by name or @username..."
                aria-label="Search friends to invite"
                className="w-full min-h-[42px] ps-10 pe-3.5 rounded-xl bg-black light:bg-[#F5F5F7] border border-white/15 light:border-black/15 text-xs sm:text-sm text-white light:text-[#0A0A0A] placeholder:text-[#71717A] focus:outline-none focus:border-white"
              />
            </div>

            {acceptedFriends.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <p className="text-sm font-semibold">
                  {friendSearch.trim() ? 'No matching friends' : 'No friends available to invite'}
                </p>
                <p className="text-xs text-[#9E9EA8] light:text-[#555555]">
                  {friendSearch.trim()
                    ? 'Try another display name or username.'
                    : 'Add friends from Home or share your invite link directly.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {acceptedFriends.map((friend) => {
                  const isAlreadyMember = memberIds.has(friend.id);
                  const isSent = Boolean(sentUserIds[friend.id]);
                  const isSending = sendingToUserId === friend.id;
                  const showOnline = friend.show_online_status ? friend.status : 'offline';

                  return (
                    <div
                      key={friend.id}
                      className="p-3 rounded-[16px] bg-black/55 light:bg-[#F5F5F7] border border-white/10 light:border-black/10 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          src={friend.avatar_url}
                          name={friend.display_name || friend.username || 'Friend'}
                          size="sm"
                          shape="circle"
                          status={showOnline}
                          showStatus
                          decorationId={friend.equipped_decoration_id}
                        />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold truncate">
                            {friend.display_name}
                          </p>
                          <p className="text-[11px] text-[#9E9EA8] light:text-[#555555] font-mono-tabular truncate">
                            @{friend.username || friend.flick_id}
                          </p>
                        </div>
                      </div>

                      {isAlreadyMember ? (
                        <span className="px-3 py-1.5 rounded-xl bg-white/10 light:bg-black/10 text-[11px] font-semibold text-[#A0A0A0] light:text-[#555555] shrink-0">
                          Member
                        </span>
                      ) : isSent ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-3 py-1.5 rounded-xl bg-white/15 light:bg-black/15 text-[11px] font-bold text-white light:text-[#0A0A0A] inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            <span>Sent</span>
                          </span>
                          {sentDmByUserId[friend.id] && onOpenConversation && (
                            <button
                              type="button"
                              onClick={() => onOpenConversation(sentDmByUserId[friend.id]!)}
                              className="min-h-[32px] px-2.5 rounded-xl bg-white text-black text-[11px] font-bold cursor-pointer hover:bg-neutral-200"
                            >
                              Open
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(sendingToUserId) || !canCreateInvites}
                          onClick={() => void handleSendFriendInvite(friend)}
                          className="min-h-[36px] px-3.5 rounded-xl bg-white hover:bg-[#E5E5E5] text-black light:bg-[#0A0A0A] light:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 press-scale shrink-0"
                        >
                          {isSending ? (
                            <LoadingSpinner size="xs" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>{isSending ? 'Sending...' : 'Send'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
