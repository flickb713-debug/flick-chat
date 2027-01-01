import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  Coins,
  HelpCircle,
  Megaphone,
  Search,
  UserMinus,
  X,
} from 'lucide-react';
import type { ConversationMember, GroupChannel } from '../../types/flick';
import {
  ECONOMY_COMMAND_REGISTRY,
  SLASH_COMMAND_REGISTRY,
} from '../../lib/commandRegistry';
import { OFFICIAL_BOT_AVATAR_URL, OFFICIAL_BOT_NAME } from '../../lib/officialBot';
import { createDefaultEmbed, createDefaultImageDesign } from '../../lib/messageSettings';
import { publishOfficialAnnouncement } from '../../services/commandEconomyApi';
import { ButtonLoader } from '../PremiumLoader';
import { DiscordEmbedPreview } from '../groupSettings/DiscordEmbedPreview';

export type ActiveCommandModalType = 'ban' | 'kick' | 'help' | 'announce' | null;

export interface CommandActionModalsProps {
  activeModal: ActiveCommandModalType;
  groupId: string;
  groupName: string;
  currentUserId: string;
  groupOwnerId?: string | null;
  members: ConversationMember[];
  channels: GroupChannel[];
  activeChannelId: string | null;
  canBan: boolean;
  canKick: boolean;
  canAnnounce: boolean;
  onClose: () => void;
  onExecuteSlash: (command: string, channelId?: string | null) => Promise<{ message: string } | void>;
  onAnnouncementPosted?: (postedMessage: Record<string, unknown> | null, notice: string) => void;
  onSuccessNotice: (msg: string) => void;
}

export const CommandActionModals: React.FC<CommandActionModalsProps> = ({
  activeModal,
  groupId,
  groupName,
  currentUserId,
  groupOwnerId,
  members,
  channels,
  activeChannelId,
  canBan,
  canKick,
  canAnnounce,
  onClose,
  onExecuteSlash,
  onAnnouncementPosted,
  onSuccessNotice,
}) => {
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Announcement state
  const textChannels = useMemo(
    () => channels.filter((c) => c.channel_type !== 'voice'),
    [channels]
  );
  const [targetChannelId, setTargetChannelId] = useState<string>(
    activeChannelId || textChannels[0]?.id || ''
  );
  const [announceText, setAnnounceText] = useState('');
  const [embedEnabled, setEmbedEnabled] = useState(true);
  const [embedColor, setEmbedColor] = useState('#FFFFFF');
  const [embedTitle, setEmbedTitle] = useState('');
  const [embedDescription, setEmbedDescription] = useState('');
  const [embedImageUrl, setEmbedImageUrl] = useState('');
  const [embedThumbnailUrl, setEmbedThumbnailUrl] = useState('');
  const [embedFooterText, setEmbedFooterText] = useState('');
  const [embedFooterIconUrl, setEmbedFooterIconUrl] = useState('');

  const eligibleMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (m.user_id === currentUserId) return false;
      if (m.user_id === groupOwnerId || m.role === 'owner') return false;
      const name = String(m.profile?.display_name || '').toLowerCase();
      const user = String(m.profile?.username || '').toLowerCase();
      if (!q) return true;
      return name.includes(q) || user.includes(q);
    });
  }, [members, memberSearch, currentUserId, groupOwnerId]);

  const selectedMember = useMemo(
    () => eligibleMembers.find((m) => m.user_id === selectedUserId) ?? null,
    [eligibleMembers, selectedUserId]
  );

  if (!activeModal) return null;

  const resetAndClose = () => {
    if (submitting) return;
    setMemberSearch('');
    setSelectedUserId('');
    setReason('');
    setConfirmed(false);
    setError(null);
    setAnnounceText('');
    setEmbedTitle('');
    setEmbedDescription('');
    setEmbedImageUrl('');
    setEmbedThumbnailUrl('');
    setEmbedFooterText('');
    setEmbedFooterIconUrl('');
    onClose();
  };

  const handleModSubmit = async (kind: 'ban' | 'kick') => {
    const allowed = kind === 'ban' ? canBan : canKick;
    if (!allowed) {
      setError(`You do not have permission to ${kind} members.`);
      return;
    }
    if (!selectedMember) {
      setError('Select a member first.');
      return;
    }
    if (!confirmed) {
      setError(`Please confirm you want to ${kind} this member.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const targetHandle = selectedMember.profile?.username || selectedMember.user_id;
      const cleanReason = reason.trim() || `${kind === 'ban' ? 'Banned' : 'Kicked'} via /${kind}`;
      const res = await onExecuteSlash(
        `/${kind} ${targetHandle} ${cleanReason}`,
        activeChannelId
      );
      onSuccessNotice(
        res?.message ||
          `${selectedMember.profile?.display_name || targetHandle} has been ${kind === 'ban' ? 'banned' : 'kicked'}.`
      );
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${kind} member.`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAnnounceSubmit = async () => {
    if (!canAnnounce) {
      setError('You do not have permission to publish announcements.');
      return;
    }
    if (!announceText.trim() && !embedTitle.trim() && !embedDescription.trim()) {
      setError('Enter an announcement message or embed content.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await publishOfficialAnnouncement(groupId, {
        channelId: targetChannelId || activeChannelId || null,
        message: announceText.trim(),
        embed: embedEnabled
          ? {
              enabled: true,
              title: embedTitle.trim(),
              description: embedDescription.trim(),
              color: embedColor,
              imageUrl: embedImageUrl.trim(),
              thumbnailUrl: embedThumbnailUrl.trim(),
              footerText: embedFooterText.trim(),
              footerIconUrl: embedFooterIconUrl.trim(),
            }
          : { enabled: false },
      });
      onAnnouncementPosted?.(res.postedMessage, res.message);
      onSuccessNotice(res.message || 'Announcement published.');
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish announcement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0B0B0D] text-white shadow-2xl ${
          activeModal === 'announce' ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={OFFICIAL_BOT_AVATAR_URL}
              alt={OFFICIAL_BOT_NAME}
              className="h-9 w-9 rounded-xl object-cover border border-white/15 shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                {activeModal === 'ban' && (
                  <>
                    <Ban className="w-4 h-4 text-rose-400" /> /ban Member
                  </>
                )}
                {activeModal === 'kick' && (
                  <>
                    <UserMinus className="w-4 h-4 text-amber-400" /> /kick Member
                  </>
                )}
                {activeModal === 'help' && (
                  <>
                    <HelpCircle className="w-4 h-4 text-sky-400" /> Bot & Economy Commands
                  </>
                )}
                {activeModal === 'announce' && (
                  <>
                    <Megaphone className="w-4 h-4 text-white" /> /announce Official Message
                  </>
                )}
              </h3>
              <p className="text-xs text-neutral-400 truncate">
                {OFFICIAL_BOT_NAME} · {groupName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close modal"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {(activeModal === 'ban' || activeModal === 'kick') && (
            <>
              {!(activeModal === 'ban' ? canBan : canKick) ? (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Missing required permission: {activeModal === 'ban' ? 'Ban Members' : 'Kick Members'}.
                  </span>
                </div>
              ) : (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-neutral-300">
                      Select Member
                    </label>
                    <div className="relative mb-2">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
                      <input
                        type="text"
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder="Search member by name or username..."
                        className="w-full rounded-xl border border-white/15 bg-black pl-9 pr-3 py-2.5 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                      />
                    </div>
                    <div className="max-h-44 overflow-y-auto rounded-xl border border-white/10 bg-black/50 divide-y divide-white/5">
                      {eligibleMembers.length === 0 ? (
                        <div className="py-6 text-center text-xs text-neutral-500">
                          No matching removable members found.
                        </div>
                      ) : (
                        eligibleMembers.map((m) => {
                          const active = m.user_id === selectedUserId;
                          return (
                            <button
                              key={m.user_id}
                              type="button"
                              onClick={() => {
                                setSelectedUserId(m.user_id);
                                setConfirmed(false);
                              }}
                              className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                                active ? 'bg-white/15 text-white' : 'hover:bg-white/8 text-neutral-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold truncate">
                                  {m.profile?.display_name || 'Member'}
                                </p>
                                <p className="text-[11px] text-neutral-500 truncate">
                                  @{m.profile?.username || m.user_id.slice(0, 8)} · {m.role}
                                </p>
                              </div>
                              {active && (
                                <span className="text-[11px] font-semibold text-white shrink-0">
                                  Selected
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-neutral-300">
                      Reason (recorded in audit log)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder={`Why are you ${activeModal === 'ban' ? 'banning' : 'kicking'} this member?`}
                      className="w-full resize-none rounded-xl border border-white/15 bg-black px-3 py-2.5 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 rounded-xl border border-white/12 bg-white/[0.03] px-3.5 py-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-white"
                    />
                    <span className="text-neutral-300 leading-relaxed">
                      I confirm I want to{' '}
                      <strong className="text-white">{activeModal}</strong>{' '}
                      {selectedMember
                        ? selectedMember.profile?.display_name || selectedMember.profile?.username
                        : 'the selected member'}{' '}
                      from {groupName}. This action is logged under {OFFICIAL_BOT_NAME}.
                    </span>
                  </label>
                </>
              )}
            </>
          )}

          {activeModal === 'help' && (
            <div className="space-y-4">
              {(['Moderation', 'General', 'Announcements', 'Polls'] as const).map((cat) => {
                const items = SLASH_COMMAND_REGISTRY.filter((c) => c.category === cat);
                return (
                  <div key={cat} className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                      {cat === 'Polls' && <BarChart3 className="w-3.5 h-3.5" />}
                      {cat}
                    </h4>
                    <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-black/50">
                      {items.map((cmd) => (
                        <div key={cmd.name} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-white">{cmd.usage}</span>
                            </div>
                            <p className="text-[11px] text-neutral-400 mt-0.5">{cmd.description}</p>
                          </div>
                          <span className="text-[11px] text-neutral-500 whitespace-nowrap shrink-0">
                            {cmd.requiredPermissionLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}

              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5" /> Economy (uses ? prefix)
                </h4>
                <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-black/50 max-h-60 overflow-y-auto">
                  {ECONOMY_COMMAND_REGISTRY.map((cmd) => (
                    <div key={cmd.name} className="px-3.5 py-2 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-bold text-white">{cmd.usage}</span>
                        <p className="text-[11px] text-neutral-400">{cmd.description}</p>
                      </div>
                      <span className="text-[11px] text-neutral-500 whitespace-nowrap shrink-0">
                        {cmd.requiredPermissionLabel}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeModal === 'announce' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-300">
                    Target Channel
                  </label>
                  <select
                    value={targetChannelId}
                    onChange={(e) => setTargetChannelId(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white focus:border-white focus:outline-none"
                  >
                    {textChannels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-300">
                    Announcement Message
                  </label>
                  <textarea
                    rows={3}
                    value={announceText}
                    onChange={(e) => setAnnounceText(e.target.value)}
                    placeholder="Write your announcement text..."
                    className="w-full resize-none rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                  />
                </div>

                <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs cursor-pointer">
                  <span className="font-medium text-neutral-200">Include Rich Embed</span>
                  <input
                    type="checkbox"
                    checked={embedEnabled}
                    onChange={(e) => setEmbedEnabled(e.target.checked)}
                    className="h-4 w-4 accent-white"
                  />
                </label>

                {embedEnabled && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={embedColor}
                        onChange={(e) => setEmbedColor(e.target.value)}
                        className="h-9 w-11 rounded-lg border border-white/15 bg-black cursor-pointer"
                        aria-label="Embed color"
                      />
                      <input
                        type="text"
                        value={embedTitle}
                        onChange={(e) => setEmbedTitle(e.target.value)}
                        placeholder="Embed title"
                        className="flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={embedDescription}
                      onChange={(e) => setEmbedDescription(e.target.value)}
                      placeholder="Embed description"
                      className="w-full resize-none rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                    />
                    <input
                      type="url"
                      value={embedImageUrl}
                      onChange={(e) => setEmbedImageUrl(e.target.value)}
                      placeholder="Main banner image URL (https://...)"
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                    />
                    <input
                      type="url"
                      value={embedThumbnailUrl}
                      onChange={(e) => setEmbedThumbnailUrl(e.target.value)}
                      placeholder="Thumbnail URL (https://...)"
                      className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={embedFooterText}
                        onChange={(e) => setEmbedFooterText(e.target.value)}
                        placeholder="Footer text"
                        className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                      />
                      <input
                        type="url"
                        value={embedFooterIconUrl}
                        onChange={(e) => setEmbedFooterIconUrl(e.target.value)}
                        placeholder="Footer icon URL"
                        className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:border-white focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-neutral-400">Live Preview</p>
                <div className="rounded-2xl border border-white/10 bg-[#121216] p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <img
                      src={OFFICIAL_BOT_AVATAR_URL}
                      alt={OFFICIAL_BOT_NAME}
                      className="h-6 w-6 rounded-full object-cover"
                    />
                    <span className="text-xs font-bold text-white">{OFFICIAL_BOT_NAME}</span>
                    <span className="text-[10px] text-neutral-400">OFFICIAL BOT</span>
                  </div>
                  {announceText.trim() && (
                    <p className="text-xs text-neutral-200 whitespace-pre-wrap leading-relaxed">
                      {announceText}
                    </p>
                  )}
                  <DiscordEmbedPreview
                    compact
                    normalMessage={announceText}
                    embeds={
                      embedEnabled
                        ? [
                            {
                              ...createDefaultEmbed('welcome', 'announce-preview'),
                              color: embedColor,
                              authorName: OFFICIAL_BOT_NAME,
                              authorIcon: OFFICIAL_BOT_AVATAR_URL,
                              title: embedTitle || 'Announcement Title',
                              description:
                                embedDescription ||
                                'Preview of your official embed announcement.',
                              imageUrl: embedImageUrl,
                              thumbnailUrl: embedThumbnailUrl,
                              footerText:
                                embedFooterText || `${groupName} · Official Announcement`,
                              footerIcon: embedFooterIconUrl,
                            },
                          ]
                        : []
                    }
                    actionRows={[]}
                    imageDesign={createDefaultImageDesign('welcome')}
                    variableContext={{
                      serverName: groupName,
                      serverMemberCount: members.length,
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-xl border border-white/15 bg-transparent px-4 py-2 text-xs font-semibold text-neutral-300 hover:bg-white/10 cursor-pointer"
          >
            {activeModal === 'help' ? 'Close' : 'Cancel'}
          </button>

          {(activeModal === 'ban' || activeModal === 'kick') && (
            <button
              type="button"
              disabled={submitting || !selectedMember || !confirmed || !(activeModal === 'ban' ? canBan : canKick)}
              onClick={() => void handleModSubmit(activeModal)}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-40 cursor-pointer"
            >
              {submitting ? (
                <ButtonLoader label={activeModal === 'ban' ? 'Banning' : 'Kicking'} />
              ) : activeModal === 'ban' ? (
                'Confirm Ban'
              ) : (
                'Confirm Kick'
              )}
            </button>
          )}

          {activeModal === 'announce' && (
            <button
              type="button"
              disabled={submitting || !canAnnounce}
              onClick={() => void handleAnnounceSubmit()}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-bold text-black hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
            >
              {submitting ? <ButtonLoader inverted label="Publishing" /> : 'Publish Announcement'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
