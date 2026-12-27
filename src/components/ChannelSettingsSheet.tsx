import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  ExternalLink,
  Hash,
  Image as ImageIcon,
  Loader2,
  Lock,
  Megaphone,
  MessageSquare,
  Pin,
  Shield,
  SmilePlus,
  Volume2,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import * as api from '../services/flickApi';
import type {
  ChannelNotifyLevel,
  GroupCategory,
  GroupChannel,
  GroupChannelType,
  Message,
} from '../types/flick';

const CHANNEL_TYPES: Array<{
  value: GroupChannelType;
  labelKey: string;
  fallback: string;
  icon: React.ReactNode;
}> = [
  { value: 'general', labelKey: 'channel.typeGeneral', fallback: 'General', icon: <Hash className="w-3.5 h-3.5" /> },
  { value: 'text', labelKey: 'channel.typeText', fallback: 'Text', icon: <MessageSquare className="w-3.5 h-3.5" /> },
  { value: 'announcement', labelKey: 'channel.typeAnnouncement', fallback: 'Announcement', icon: <Megaphone className="w-3.5 h-3.5" /> },
  { value: 'media', labelKey: 'channel.typeMedia', fallback: 'Media', icon: <ImageIcon className="w-3.5 h-3.5" /> },
  { value: 'memes', labelKey: 'channel.typeMemes', fallback: 'Memes', icon: <SmilePlus className="w-3.5 h-3.5" /> },
  { value: 'staff', labelKey: 'channel.typeStaff', fallback: 'Staff', icon: <Lock className="w-3.5 h-3.5" /> },
  { value: 'voice', labelKey: 'channel.typeVoice', fallback: 'Voice', icon: <Volume2 className="w-3.5 h-3.5" /> },
];

const NOTIFY_LEVELS: Array<{
  value: ChannelNotifyLevel;
  labelKey: string;
  fallback: string;
  icon: React.ReactNode;
}> = [
  { value: 'all', labelKey: 'channel.notifyAll', fallback: 'All messages', icon: <Bell className="w-4 h-4" /> },
  { value: 'mentions', labelKey: 'channel.notifyMentions', fallback: 'Mentions only', icon: <Bell className="w-4 h-4 opacity-70" /> },
  { value: 'nothing', labelKey: 'channel.notifyNothing', fallback: 'Nothing', icon: <BellOff className="w-4 h-4 opacity-50" /> },
  { value: 'mute', labelKey: 'channel.notifyMute', fallback: 'Muted', icon: <BellOff className="w-4 h-4 opacity-80" /> },
];

export interface ChannelSettingsSheetProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  channel: GroupChannel;
  categories: GroupCategory[];
  myNotifyLevel: ChannelNotifyLevel;
  pinnedMessages: Message[];
  canManageChannel: boolean;
  canPinMessages: boolean;
  reducedMotion: boolean;
  onNotifyLevelChange: (next: ChannelNotifyLevel) => Promise<void> | void;
  onJumpToMessage?: (messageId: string) => void;
  onUnpinMessage?: (messageId: string) => Promise<void> | void;
  onManageChannelPermissions?: (channel: GroupChannel) => void;
  onSaved?: (updated: GroupChannel) => Promise<void> | void;
}

export const ChannelSettingsSheet: React.FC<ChannelSettingsSheetProps> = ({
  open,
  onClose,
  groupId,
  channel,
  categories,
  myNotifyLevel,
  pinnedMessages,
  canManageChannel,
  canPinMessages,
  reducedMotion,
  onNotifyLevelChange,
  onJumpToMessage,
  onUnpinMessage,
  onManageChannelPermissions,
  onSaved,
}) => {
  const { t, formatDate } = useI18n();

  const [name, setName] = useState(channel.name);
  const [description, setDescription] = useState(channel.description ?? '');
  const [channelType, setChannelType] = useState<GroupChannelType>(channel.channel_type);
  const [categoryId, setCategoryId] = useState<string>(channel.category_id ?? '');
  const [isReadonly, setIsReadonly] = useState(Boolean(channel.is_readonly));
  const [slowmode, setSlowmode] = useState(String(channel.slowmode_seconds ?? 0));
  const [defaultNotify, setDefaultNotify] = useState<'all' | 'mentions' | 'none'>(
    channel.notify_default ?? 'all'
  );
  const [notifyLevel, setNotifyLevel] = useState<ChannelNotifyLevel>(myNotifyLevel);

  const [saving, setSaving] = useState(false);
  const [savingNotify, setSavingNotify] = useState(false);
  const [unpinningId, setUnpinningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(channel.name);
    setDescription(channel.description ?? '');
    setChannelType(channel.channel_type);
    setCategoryId(channel.category_id ?? '');
    setIsReadonly(Boolean(channel.is_readonly));
    setSlowmode(String(channel.slowmode_seconds ?? 0));
    setDefaultNotify(channel.notify_default ?? 'all');
    setNotifyLevel(myNotifyLevel);
    setError(null);
    setNotice(null);
  }, [open, channel, myNotifyLevel]);

  const handleSelectNotify = async (levelOrAction: ChannelNotifyLevel | { action: 'unmute' }) => {
    if (savingNotify || (typeof levelOrAction === 'string' && levelOrAction === notifyLevel)) return;
    setSavingNotify(true);
    setError(null);
    try {
      const res = await api.putChannelNotificationPref(groupId, channel.id, levelOrAction);
      setNotifyLevel(res.notify_level);
      await onNotifyLevelChange(res.notify_level);
      setNotice(t('channel.notifySaved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update notifications.');
    } finally {
      setSavingNotify(false);
    }
  };

  const handleUnpin = async (messageId: string) => {
    if (!onUnpinMessage || unpinningId) return;
    setUnpinningId(messageId);
    setError(null);
    try {
      await onUnpinMessage(messageId);
      api.invalidateChannelDetailsCache(groupId, channel.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unpin message.');
    } finally {
      setUnpinningId(null);
    }
  };

  const handleSave = async () => {
    if (!canManageChannel || saving) {
      onClose();
      return;
    }
    const cleanName = name.trim();
    if (!cleanName) {
      setError(t('channel.nameRequired'));
      return;
    }
    const parsedSlowmode = Math.max(0, Math.min(21600, Math.floor(Number(slowmode) || 0)));

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.updateGroupChannel(groupId, channel.id, {
        name: cleanName,
        description: description.trim(),
        channel_type: channelType,
        category_id: categoryId || null,
        is_readonly: isReadonly,
        slowmode_seconds: parsedSlowmode,
        notify_default: defaultNotify,
      });
      api.invalidateChannelDetailsCache(groupId, channel.id);
      await onSaved?.(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save channel settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t('channel.settings')}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[85] bg-black/80 light:bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full sm:max-w-xl max-h-[92vh] sm:max-h-[86vh] flex flex-col bg-[#0a0a0a] light:bg-zinc-50 border border-[#292929] light:border-zinc-200 rounded-t-[28px] sm:rounded-[28px] overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <header className="px-4 py-3.5 border-b border-[#222] light:border-zinc-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('common.back')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-2xl bg-[#141414] light:bg-white border border-[#292929] light:border-zinc-200 text-white light:text-zinc-900 cursor-pointer press-scale shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 rtl-flip" />
                </button>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-white light:text-zinc-900 truncate">
                    {t('channel.settings')}
                  </h2>
                  <p className="text-xs text-zinc-400 light:text-zinc-600 truncate">
                    #{channel.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-2xl bg-[#141414] light:bg-white border border-[#292929] light:border-zinc-200 text-zinc-400 hover:text-white light:text-zinc-600 light:hover:text-zinc-900 cursor-pointer press-scale shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            {/* Content */}
            <div className="flex-1 overflow-y-auto smooth-scroll-y p-4 space-y-4">
              {error && (
                <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-200 light:text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400 light:text-red-600" />
                  <span>{error}</span>
                </div>
              )}
              {notice && (
                <div className="p-3 rounded-2xl bg-white/[0.06] light:bg-zinc-200/70 border border-white/15 light:border-zinc-300 text-xs text-white light:text-zinc-900">
                  {notice}
                </div>
              )}

              {/* Personal Notification Settings */}
              <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white light:text-zinc-900">
                    {t('channel.notifications')}
                  </h3>
                  {savingNotify && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" />}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {NOTIFY_LEVELS.map((opt) => {
                    const active = notifyLevel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={savingNotify}
                        onClick={() => void handleSelectNotify(opt.value)}
                        className={`min-h-[44px] px-3 rounded-2xl border flex items-center justify-between gap-2 text-xs font-medium cursor-pointer transition-colors press-scale ${
                          active
                            ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                            : 'bg-[#0a0a0a] light:bg-zinc-50 border-[#292929] light:border-zinc-200 text-white light:text-zinc-800 hover:border-white/35 light:hover:border-zinc-400'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          {opt.icon}
                          <span className="truncate">{t(opt.labelKey)}</span>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                {notifyLevel === 'mute' && (
                  <button
                    type="button"
                    disabled={savingNotify}
                    onClick={() => void handleSelectNotify({ action: 'unmute' })}
                    className="w-full min-h-[40px] px-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 light:text-emerald-700 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>{t('channel.unmuteRestore')}</span>
                  </button>
                )}
              </section>

              {/* Channel Configuration (editable by authorized staff) */}
              {canManageChannel && (
                <>
                  <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-3.5">
                    <h3 className="text-sm font-semibold text-white light:text-zinc-900">
                      {t('channel.infoTitle')}
                    </h3>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="fc-channel-settings-name"
                        className="block text-xs font-medium text-zinc-400 light:text-zinc-600"
                      >
                        {t('channel.name')}
                      </label>
                      <input
                        id="fc-channel-settings-name"
                        type="text"
                        maxLength={60}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-white/50 light:focus:border-zinc-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="fc-channel-settings-desc"
                        className="block text-xs font-medium text-zinc-400 light:text-zinc-600"
                      >
                        {t('channel.description')}
                      </label>
                      <textarea
                        id="fc-channel-settings-desc"
                        rows={3}
                        maxLength={300}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={t('channel.descriptionPlaceholder')}
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-white/50 light:focus:border-zinc-500 resize-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="fc-channel-settings-category"
                          className="block text-xs font-medium text-zinc-400 light:text-zinc-600"
                        >
                          {t('channel.category')}
                        </label>
                        <select
                          id="fc-channel-settings-category"
                          value={categoryId}
                          onChange={(e) => setCategoryId(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 focus:outline-none"
                        >
                          <option value="">{t('channel.uncategorized')}</option>
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="fc-channel-settings-slowmode"
                          className="block text-xs font-medium text-zinc-400 light:text-zinc-600"
                        >
                          {t('channel.slowmode')}
                        </label>
                        <input
                          id="fc-channel-settings-slowmode"
                          type="number"
                          min={0}
                          max={21600}
                          value={slowmode}
                          onChange={(e) => setSlowmode(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 font-mono-tabular focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Channel Type Picker */}
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-zinc-400 light:text-zinc-600">
                        {t('channel.type')}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {CHANNEL_TYPES.map((opt) => {
                          const active = channelType === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setChannelType(opt.value)}
                              className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                active
                                  ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                                  : 'bg-[#0a0a0a] light:bg-zinc-50 border-[#292929] light:border-zinc-200 text-zinc-200 light:text-zinc-800 hover:border-white/35 light:hover:border-zinc-400'
                              }`}
                            >
                              {opt.icon}
                              <span>{t(opt.labelKey)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Read-only / Announcement Toggle */}
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white light:text-zinc-900">
                          {t('channel.readOnly')}
                        </p>
                        <p className="text-xs text-zinc-400 light:text-zinc-600">
                          {t('channel.readOnlyHint')}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isReadonly}
                        onClick={() => setIsReadonly((v) => !v)}
                        className={`w-12 h-7 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                          isReadonly
                            ? 'bg-white light:bg-zinc-900'
                            : 'bg-[#2a2a2a] light:bg-zinc-300'
                        }`}
                      >
                        <span
                          className={`block w-6 h-6 rounded-full transition-transform ${
                            isReadonly
                              ? 'translate-x-5 rtl:-translate-x-5 bg-black light:bg-white'
                              : 'translate-x-0 bg-zinc-400 light:bg-white'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Default Notification Scope for New Members */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="fc-channel-default-notify"
                        className="block text-xs font-medium text-zinc-400 light:text-zinc-600"
                      >
                        {t('channel.defaultNotify')}
                      </label>
                      <select
                        id="fc-channel-default-notify"
                        value={defaultNotify}
                        onChange={(e) =>
                          setDefaultNotify(e.target.value as 'all' | 'mentions' | 'none')
                        }
                        className="w-full min-h-[42px] px-3 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#2a2a2a] light:border-zinc-300 text-sm text-white light:text-zinc-900 focus:outline-none"
                      >
                        <option value="all">{t('channel.notifyAll')}</option>
                        <option value="mentions">{t('channel.notifyMentions')}</option>
                        <option value="none">{t('channel.notifyNone')}</option>
                      </select>
                    </div>
                  </section>

                  {/* Channel Permissions Card */}
                  {onManageChannelPermissions && (
                    <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-[#1a1a1a] light:bg-zinc-100 border border-[#2d2d2d] light:border-zinc-200 flex items-center justify-center shrink-0">
                          <Shield className="w-4 h-4 text-white light:text-zinc-900" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white light:text-zinc-900 truncate">
                            {t('channel.permissions')}
                          </p>
                          <p className="text-xs text-zinc-400 light:text-zinc-600 truncate">
                            {t('channel.permissionsHint')}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onManageChannelPermissions(channel)}
                        className="min-h-[40px] px-4 rounded-2xl bg-[#1a1a1a] light:bg-zinc-100 border border-[#303030] light:border-zinc-300 hover:border-white/40 light:hover:border-zinc-500 text-xs font-semibold text-white light:text-zinc-900 cursor-pointer press-scale shrink-0"
                      >
                        {t('common.manage')}
                      </button>
                    </section>
                  )}
                </>
              )}

              {/* Pinned Messages Management */}
              <section className="p-4 rounded-3xl bg-[#111111] light:bg-white border border-[#242424] light:border-zinc-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white light:text-zinc-900 flex items-center gap-2">
                    <Pin className="w-4 h-4" />
                    <span>{t('channel.tabPins')}</span>
                  </h3>
                  <span className="text-xs text-zinc-400 light:text-zinc-500 font-mono-tabular">
                    {pinnedMessages.length}
                  </span>
                </div>

                {pinnedMessages.length === 0 ? (
                  <p className="text-xs text-zinc-500 light:text-zinc-500 py-1">
                    {t('channel.emptyPins')}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto smooth-scroll-y">
                    {pinnedMessages.map((pm) => (
                      <div
                        key={pm.id}
                        className="p-3 rounded-2xl bg-[#0a0a0a] light:bg-zinc-50 border border-[#242424] light:border-zinc-200 flex items-start justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[11px] text-zinc-400 light:text-zinc-600">
                            <span className="font-semibold text-white light:text-zinc-900 truncate">
                              {pm.sender?.display_name || 'Member'}
                            </span>
                            <span className="font-mono-tabular shrink-0">
                              {formatDate(pm.created_at)}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-200 light:text-zinc-800 line-clamp-2 mt-1 break-words">
                            {pm.content || pm.attachment_name || t('channel.mediaAttachment')}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onJumpToMessage && (
                            <button
                              type="button"
                              onClick={() => onJumpToMessage(pm.id)}
                              aria-label={t('channel.jumpToMessage')}
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl bg-[#181818] light:bg-zinc-200 text-zinc-200 light:text-zinc-800 hover:text-white cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canPinMessages && onUnpinMessage && (
                            <button
                              type="button"
                              disabled={unpinningId === pm.id}
                              onClick={() => void handleUnpin(pm.id)}
                              className="min-h-[34px] px-2.5 rounded-xl bg-[#181818] light:bg-zinc-200 text-xs font-medium text-zinc-200 light:text-zinc-800 hover:text-white cursor-pointer disabled:opacity-50"
                            >
                              {unpinningId === pm.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                t('channel.unpin')
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Footer */}
            <footer className="px-4 py-3.5 border-t border-[#222] light:border-zinc-200 bg-[#0a0a0a] light:bg-white flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-h-[44px] px-5 rounded-2xl bg-[#141414] light:bg-zinc-100 border border-[#2c2c2c] light:border-zinc-300 text-sm font-medium text-white light:text-zinc-900 cursor-pointer press-scale"
              >
                {canManageChannel ? t('common.cancel') : t('common.close')}
              </button>
              {canManageChannel && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="min-h-[44px] px-5 rounded-2xl bg-white text-black hover:bg-zinc-200 light:bg-zinc-900 light:text-white light:hover:bg-zinc-800 text-sm font-semibold flex items-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t('common.save')}</span>
                </button>
              )}
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
