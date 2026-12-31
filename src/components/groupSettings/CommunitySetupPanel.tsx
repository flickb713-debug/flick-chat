import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Hash,
  Loader2,
  Megaphone,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { authApiFetch } from '../../lib/authFetch';
import type { Conversation, GroupChannel } from '../../types/flick';

export interface CommunitySetupPanelProps {
  group: Conversation;
  channels: GroupChannel[];
  canManage: boolean;
  developerMode?: boolean;
  copiedCode?: string | null;
  onCopyText?: (value: string, key: string) => void;
  onActivated: (notice: string) => Promise<void> | void;
  onError: (msg: string) => void;
}

const VERIFICATION_OPTIONS: Array<{
  value: 'none' | 'low' | 'medium' | 'high' | 'highest';
  label: string;
  hint: string;
}> = [
  { value: 'none', label: 'None', hint: 'Unrestricted access for everyone.' },
  { value: 'low', label: 'Low', hint: 'Verified email required to chat.' },
  { value: 'medium', label: 'Medium', hint: 'Registered on FLICK for at least 5 minutes.' },
  { value: 'high', label: 'High', hint: 'Member of the server for at least 10 minutes.' },
  { value: 'highest', label: 'Highest', hint: 'Strict verification for public communities.' },
];

export const CommunitySetupPanel: React.FC<CommunitySetupPanelProps> = ({
  group,
  channels,
  canManage,
  developerMode = false,
  copiedCode = null,
  onCopyText,
  onActivated,
  onError,
}) => {
  const isEnabled = Boolean(group.community_enabled);

  const textChannels = useMemo(
    () => channels.filter((c) => c.channel_type !== 'voice'),
    [channels]
  );

  const defaultRulesId = useMemo(() => {
    if (group.rules_channel_id && textChannels.some((c) => c.id === group.rules_channel_id)) {
      return group.rules_channel_id;
    }
    const found = textChannels.find((c) => /^(rules|guidelines)$/i.test(c.slug || c.name || ''));
    return found?.id || '';
  }, [group.rules_channel_id, textChannels]);

  const defaultAnnId = useMemo(() => {
    if (
      group.announcements_channel_id &&
      textChannels.some((c) => c.id === group.announcements_channel_id)
    ) {
      return group.announcements_channel_id;
    }
    const found = textChannels.find(
      (c) => c.channel_type === 'announcement' || /^announcements?$/i.test(c.slug || c.name || '')
    );
    return found?.id || '';
  }, [group.announcements_channel_id, textChannels]);

  const [rulesChannelId, setRulesChannelId] = useState(defaultRulesId);
  const [announcementsChannelId, setAnnouncementsChannelId] = useState(defaultAnnId);
  const [createMissing, setCreateMissing] = useState(!defaultRulesId || !defaultAnnId);
  const [verificationLevel, setVerificationLevel] = useState<
    'none' | 'low' | 'medium' | 'high' | 'highest'
  >(group.security_verification_level || 'low');
  const [welcomeMessage, setWelcomeMessage] = useState(group.welcome_message || '');
  const [memberRules, setMemberRules] = useState(group.member_rules || '');
  const [saving, setSaving] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);

  useEffect(() => {
    setRulesChannelId(defaultRulesId);
    setAnnouncementsChannelId(defaultAnnId);
    setVerificationLevel(group.security_verification_level || 'low');
    setWelcomeMessage(group.welcome_message || '');
    setMemberRules(group.member_rules || '');
  }, [
    group.id,
    group.security_verification_level,
    group.welcome_message,
    group.member_rules,
    defaultRulesId,
    defaultAnnId,
  ]);

  const handleActivate = async () => {
    if (!canManage || saving) return;
    if (!createMissing && (!rulesChannelId || !announcementsChannelId)) {
      const msg =
        'Select both a Rules channel and an Announcements channel, or enable automatic creation of missing channels.';
      setLocalError(msg);
      onError(msg);
      return;
    }

    setSaving(true);
    setLocalError(null);
    setCreatedNotice(null);
    try {
      const res = await authApiFetch(`/api/groups/${encodeURIComponent(group.id)}/community/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rulesChannelId: rulesChannelId || null,
          announcementsChannelId: announcementsChannelId || null,
          createMissingChannels: createMissing,
          welcomeMessage: welcomeMessage.trim(),
          memberRules: memberRules.trim(),
          verificationLevel,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        createdChannels?: Array<{ name?: string }>;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to activate Community.');
      }

      const createdNames = (data.createdChannels ?? [])
        .map((c) => (c.name ? `#${c.name}` : ''))
        .filter(Boolean);
      const notice = isEnabled
        ? 'Community settings updated successfully.'
        : createdNames.length > 0
        ? `Community enabled! Created read-only ${createdNames.join(' & ')}.`
        : 'Community enabled successfully.';
      if (createdNames.length > 0) {
        setCreatedNotice(`Created read-only channels: ${createdNames.join(', ')}`);
      }
      await onActivated(notice);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to activate Community.';
      setLocalError(msg);
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDisable = async () => {
    if (!canManage || disabling) return;
    setDisabling(true);
    setLocalError(null);
    try {
      const res = await authApiFetch(`/api/groups/${encodeURIComponent(group.id)}/community/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disable: true }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to disable Community.');
      await onActivated('Community mode disabled.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to disable Community.';
      setLocalError(msg);
      onError(msg);
    } finally {
      setDisabling(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Status Banner */}
      <div className="rounded-[20px] bg-[#141417] border border-white/15 p-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              isEnabled
                ? 'bg-white text-black border-white'
                : 'bg-[#0B0B0D] text-white border-white/20'
            }`}
          >
            {isEnabled ? <CheckCircle2 className="w-5 h-5" /> : <Sparkles className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-base font-bold text-white">Community Setup</h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                  isEnabled
                    ? 'bg-white text-black border-white'
                    : 'bg-[#1D1D22] text-[#C4C4CC] border-white/15'
                }`}
              >
                {isEnabled ? 'Active' : 'Not Enabled'}
              </span>
            </div>
            <p className="text-xs text-[#A1A1AA] mt-0.5 leading-relaxed">
              {isEnabled
                ? 'Your server has Community features active with dedicated rules and announcements channels.'
                : 'Transform this server into a full Community with read-only rules, announcements, verification, and welcome onboarding.'}
            </p>
            {group.community_activated_at && isEnabled && (
              <p className="text-[11px] font-mono text-[#7E7E88] mt-1">
                Activated {new Date(group.community_activated_at).toLocaleDateString()}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Setup Form */}
      <div className="rounded-[20px] bg-[#141417] border border-[#2C2C34] divide-y divide-[#25252C] overflow-hidden">
        {/* Rules Channel */}
        <div className="p-4 space-y-2">
          <label
            htmlFor="community-rules-channel"
            className="flex items-center gap-1.5 text-xs font-semibold text-white"
          >
            <Hash className="w-3.5 h-3.5 text-[#A1A1AA]" />
            <span>Rules & Guidelines Channel</span>
          </label>
          <select
            id="community-rules-channel"
            value={rulesChannelId}
            disabled={!canManage || saving}
            onChange={(e) => setRulesChannelId(e.target.value)}
            className="w-full h-11 px-3.5 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white focus:outline-none focus:border-white/50 disabled:opacity-50"
          >
            <option value="">
              {createMissing ? 'Auto-create #rules (read-only)' : 'Select a Rules channel'}
            </option>
            {textChannels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                #{ch.name}
              </option>
            ))}
          </select>
        </div>

        {/* Announcements Channel */}
        <div className="p-4 space-y-2">
          <label
            htmlFor="community-announcements-channel"
            className="flex items-center gap-1.5 text-xs font-semibold text-white"
          >
            <Megaphone className="w-3.5 h-3.5 text-[#A1A1AA]" />
            <span>Announcements Channel</span>
          </label>
          <select
            id="community-announcements-channel"
            value={announcementsChannelId}
            disabled={!canManage || saving}
            onChange={(e) => setAnnouncementsChannelId(e.target.value)}
            className="w-full h-11 px-3.5 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white focus:outline-none focus:border-white/50 disabled:opacity-50"
          >
            <option value="">
              {createMissing
                ? 'Auto-create #announcements (read-only)'
                : 'Select an Announcements channel'}
            </option>
            {textChannels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                #{ch.name}
              </option>
            ))}
          </select>
        </div>

        {/* Create Missing Channels Checkbox */}
        <label className="px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer">
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">
              Automatically create missing #rules or #announcements
            </p>
            <p className="text-[11px] text-[#A1A1AA]">
              Never duplicates existing channels. Configures them as read-only for members.
            </p>
          </div>
          <input
            type="checkbox"
            checked={createMissing}
            disabled={!canManage || saving}
            onChange={(e) => setCreateMissing(e.target.checked)}
            className="w-4 h-4 accent-white shrink-0 cursor-pointer"
          />
        </label>

        {/* Verification Level */}
        <div className="p-4 space-y-2">
          <label
            htmlFor="community-verification-level"
            className="flex items-center gap-1.5 text-xs font-semibold text-white"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#A1A1AA]" />
            <span>Member Verification Level</span>
          </label>
          <select
            id="community-verification-level"
            value={verificationLevel}
            disabled={!canManage || saving}
            onChange={(e) =>
              setVerificationLevel(
                e.target.value as 'none' | 'low' | 'medium' | 'high' | 'highest'
              )
            }
            className="w-full h-11 px-3.5 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white focus:outline-none focus:border-white/50 disabled:opacity-50"
          >
            {VERIFICATION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} — {opt.hint}
              </option>
            ))}
          </select>
        </div>

        {/* Welcome Message */}
        <div className="p-4 space-y-2">
          <label htmlFor="community-welcome-msg" className="block text-xs font-semibold text-white">
            Welcome Screen Message
          </label>
          <textarea
            id="community-welcome-msg"
            rows={2}
            maxLength={500}
            value={welcomeMessage}
            disabled={!canManage || saving}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            placeholder="Welcome to our community! Read #rules and pick a channel to chat."
            className="w-full p-3 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white placeholder:text-neutral-500 resize-none focus:outline-none focus:border-white/50 disabled:opacity-50"
          />
        </div>

        {/* Member Rules */}
        <div className="p-4 space-y-2">
          <label htmlFor="community-member-rules" className="block text-xs font-semibold text-white">
            Member Rules Summary
          </label>
          <textarea
            id="community-member-rules"
            rows={4}
            maxLength={2000}
            value={memberRules}
            disabled={!canManage || saving}
            onChange={(e) => setMemberRules(e.target.value)}
            placeholder={'1. Be respectful\n2. No spam or self-promo\n3. Stay on topic'}
            className="w-full p-3 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white placeholder:text-neutral-500 resize-none focus:outline-none focus:border-white/50 disabled:opacity-50"
          />
        </div>

        {developerMode && (
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-[#A1A1AA]">Server ID</p>
              <p className="font-mono text-xs text-white truncate">{group.id}</p>
            </div>
            {onCopyText && (
              <button
                type="button"
                onClick={() => onCopyText(group.id, 'server-id')}
                className="h-9 px-3 rounded-[12px] bg-[#1E1E24] border border-white/15 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedCode === 'server-id' ? 'Copied' : 'Copy'}
              </button>
            )}
          </div>
        )}
      </div>

      {createdNotice && (
        <div className="rounded-2xl bg-[#18181D] border border-white/25 px-4 py-3 text-xs text-white">
          {createdNotice}
        </div>
      )}
      {localError && (
        <div className="rounded-2xl bg-[#18181D] border border-white/30 px-4 py-3 text-xs text-white">
          {localError}
        </div>
      )}

      {canManage && (
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            disabled={saving || disabling}
            onClick={() => void handleActivate()}
            className="flex-1 min-h-[48px] px-5 rounded-[16px] bg-white text-black text-sm font-bold hover:bg-neutral-200 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isEnabled ? 'Save Community Settings' : 'Enable Community'}</span>
          </button>
          {isEnabled && (
            <button
              type="button"
              disabled={saving || disabling}
              onClick={() => void handleDisable()}
              className="min-h-[48px] px-5 rounded-[16px] bg-[#19191E] border border-white/20 text-white text-sm font-semibold hover:bg-[#24242C] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {disabling && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Disable Community</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
