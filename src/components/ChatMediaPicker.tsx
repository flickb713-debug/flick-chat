import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Film,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Send,
  Smile,
  Sticker,
  X,
} from 'lucide-react';
import {
  fetchGifs,
  fetchStickers,
  uploadCustomChatMedia,
  type GifSearchItem,
  type KlipyCategoryItem,
} from '../services/flickApi';
import { authApiFetch } from '../lib/authFetch';
import { ServerEmojiImg } from './ServerTagBadge';
import type { CustomMediaItem, ShardsTier } from '../types/flick';

interface ServerExpressionItem {
  id: string;
  conversation_id: string;
  server_name?: string;
  server_icon_url?: string | null;
  kind: 'emoji' | 'sticker' | 'icon';
  name: string;
  url: string;
  is_animated?: boolean;
  allowedInDm?: boolean;
  lockReason?: string | null;
}

const ServerXMark: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <path
      d="M3 3L13 13M13 3L3 13"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

export type MediaPickerTab = 'emoji' | 'gif' | 'sticker';

const EMOJI_CATEGORIES: Record<string, string[]> = {
  Popular: ['🔥', '❤️', '😂', '⚡', '🎮', '👑', '💯', '👀', '💀', '🚀', '✨', '🙌', '😎', '🫡', '🤝', '🎯'],
  Reactions: ['👍', '👎', '👏', '🤯', '🥳', '😭', '😤', '🤔', '🫶', '🙏', '💪', '🏆', '💎', '⭐', '🌟', '🎉'],
  Gaming: ['🎮', '🕹️', '⚔️', '🛡️', '🏹', '💣', '🔫', '🏅', '🥇', '🎲', '🃏', '👾', '🤖', '🐉', '🧊', '☄️'],
};

const GIF_CATEGORIES = ['Trending', 'Gaming', 'Hype', 'Reactions', 'GG', 'Funny'];
const DEFAULT_STICKER_CATEGORIES = ['All', 'Custom'];
const RECENT_MEDIA_KEY = 'flick_recent_media_v1';

interface RecentMediaEntry {
  id: string;
  kind: 'gif' | 'sticker';
  title: string;
  url: string;
}

function loadRecentMedia(): RecentMediaEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_MEDIA_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentMediaEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveRecentMedia(entry: RecentMediaEntry) {
  if (typeof window === 'undefined') return;
  try {
    const prev = loadRecentMedia().filter((i) => i.url !== entry.url);
    window.localStorage.setItem(RECENT_MEDIA_KEY, JSON.stringify([entry, ...prev].slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}

function dedupeByKey<T>(items: T[], getKey: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = getKey(item);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

interface ChatMediaPickerProps {
  open: boolean;
  initialTab?: MediaPickerTab;
  userId: string;
  canUploadCustom: boolean;
  groupId?: string | null;
  groupName?: string | null;
  isDm?: boolean;
  shardsTier?: ShardsTier;
  onClose: () => void;
  onInsertEmoji: (emoji: string) => void;
  onSendMedia: (params: {
    kind: 'gif' | 'sticker';
    url: string;
    title: string;
  }) => Promise<void>;
  onOpenShards?: () => void;
}

export const ChatMediaPicker: React.FC<ChatMediaPickerProps> = ({
  open,
  initialTab = 'gif',
  userId,
  canUploadCustom,
  groupId = null,
  groupName = null,
  isDm = false,
  shardsTier = 'free',
  onClose,
  onInsertEmoji,
  onSendMedia,
  onOpenShards,
}) => {
  const [showEmojiOverlay, setShowEmojiOverlay] = useState(initialTab === 'emoji');
  const [emojiCategory, setEmojiCategory] = useState<string>('Popular');

  // Independent GIF panel state
  const [gifQuery, setGifQuery] = useState('');
  const [gifCategory, setGifCategory] = useState('Trending');
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);
  const [gifProviderError, setGifProviderError] = useState<string | null>(null);
  const [gifCustomError, setGifCustomError] = useState<string | null>(null);
  const [gifProviderConfigured, setGifProviderConfigured] = useState(false);
  const [gifProviderName, setGifProviderName] = useState<string | null>(null);
  const [gifMigrationReady, setGifMigrationReady] = useState(true);
  const [trendingGifs, setTrendingGifs] = useState<GifSearchItem[]>([]);
  const [klipyGifCategories, setKlipyGifCategories] = useState<KlipyCategoryItem[]>([]);
  const [customGifs, setCustomGifs] = useState<CustomMediaItem[]>([]);
  const [gifReloadNonce, setGifReloadNonce] = useState(0);
  const [showGifUploadForm, setShowGifUploadForm] = useState(false);
  const [showGifLockNotice, setShowGifLockNotice] = useState(false);
  const [gifTitleDraft, setGifTitleDraft] = useState('');
  const [uploadingGif, setUploadingGif] = useState(false);
  const [gifUploadError, setGifUploadError] = useState<string | null>(null);
  const gifFileInputRef = useRef<HTMLInputElement | null>(null);

  // Independent Sticker panel state
  const [stickerQuery, setStickerQuery] = useState('');
  const [stickerCategory, setStickerCategory] = useState('All');
  const [stickerPack, setStickerPack] = useState('');
  const [stickerLoading, setStickerLoading] = useState(false);
  const [stickerError, setStickerError] = useState<string | null>(null);
  const [stickerProviderError, setStickerProviderError] = useState<string | null>(null);
  const [stickerCustomError, setStickerCustomError] = useState<string | null>(null);
  const [stickerProviderConfigured, setStickerProviderConfigured] = useState(false);
  const [stickerProviderName, setStickerProviderName] = useState<string | null>(null);
  const [stickerMigrationReady, setStickerMigrationReady] = useState(true);
  const [allStickers, setAllStickers] = useState<CustomMediaItem[]>([]);
  const [trendingStickers, setTrendingStickers] = useState<CustomMediaItem[]>([]);
  const [externalStickers, setExternalStickers] = useState<GifSearchItem[]>([]);
  const [klipyStickerCategories, setKlipyStickerCategories] = useState<KlipyCategoryItem[]>([]);
  const [customStickers, setCustomStickers] = useState<CustomMediaItem[]>([]);
  const [stickerPacks, setStickerPacks] = useState<string[]>([]);
  const [stickerReloadNonce, setStickerReloadNonce] = useState(0);
  const [showStickerUploadForm, setShowStickerUploadForm] = useState(false);
  const [showStickerLockNotice, setShowStickerLockNotice] = useState(false);
  const [stickerPackDraft, setStickerPackDraft] = useState('');
  const [uploadingSticker, setUploadingSticker] = useState(false);
  const [stickerUploadError, setStickerUploadError] = useState<string | null>(null);
  const stickerFileInputRef = useRef<HTMLInputElement | null>(null);

  // Shared recent & selection state
  const [recentMedia, setRecentMedia] = useState<RecentMediaEntry[]>([]);
  const [selectedItem, setSelectedItem] = useState<{
    kind: 'gif' | 'sticker';
    url: string;
    title: string;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Server-scoped emojis & stickers
  const [serverExpressions, setServerExpressions] = useState<ServerExpressionItem[]>([]);
  const [serverExprLoading, setServerExprLoading] = useState(false);
  const [serverExprError, setServerExprError] = useState<string | null>(null);
  const [selectedServerExpr, setSelectedServerExpr] = useState<ServerExpressionItem | null>(null);

  useEffect(() => {
    if (open) {
      setShowEmojiOverlay(initialTab === 'emoji');
      setRecentMedia(loadRecentMedia());
      setSelectedItem(null);
      setSendError(null);
      setShowGifLockNotice(false);
      setShowStickerLockNotice(false);
    }
  }, [open, initialTab]);

  const loadGifs = useCallback(async (q: string, category: string) => {
    setGifLoading(true);
    setGifError(null);
    setGifProviderError(null);
    setGifCustomError(null);
    try {
      const res = await fetchGifs({ q, category });
      setTrendingGifs(res.trending ?? []);
      setKlipyGifCategories(res.klipyCategories ?? []);
      setCustomGifs(res.custom ?? []);
      setGifProviderConfigured(Boolean(res.providerConfigured));
      setGifProviderName(res.providerName ?? null);
      setGifProviderError(res.providerError ?? null);
      setGifCustomError(res.customError ?? null);
      setGifMigrationReady(res.migration023Applied !== false);
    } catch (err) {
      setGifError(formatErrorMessage(err, 'Unable to load GIFs.'));
    } finally {
      setGifLoading(false);
    }
  }, []);

  const loadStickers = useCallback(async (q: string, category: string, pack: string) => {
    setStickerLoading(true);
    setStickerError(null);
    setStickerProviderError(null);
    setStickerCustomError(null);
    try {
      const res = await fetchStickers({
        q,
        category: category === 'All' ? '' : category,
        pack,
      });
      const list = res.stickers ?? [];
      setAllStickers(list);
      setExternalStickers(res.externalTrending ?? []);
      setKlipyStickerCategories(res.klipyCategories ?? []);
      setStickerProviderConfigured(Boolean(res.providerConfigured));
      setStickerProviderName(res.providerName ?? null);
      setStickerProviderError(res.providerError ?? null);
      setStickerCustomError(res.customError ?? null);
      setTrendingStickers(res.trending ?? list.filter((s) => s.is_public));
      setCustomStickers(
        res.custom ??
          list.filter((s) => s.owner_id === userId || (s.category || '').toLowerCase() === 'custom')
      );
      setStickerPacks(res.packs ?? []);
      setStickerMigrationReady(res.migration023Applied !== false);
    } catch (err) {
      setStickerError(formatErrorMessage(err, 'Unable to load stickers.'));
    } finally {
      setStickerLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!open || showEmojiOverlay) return;
    const timer = setTimeout(() => {
      void loadGifs(gifQuery, gifCategory);
    }, gifQuery.trim() ? 220 : 0);
    return () => clearTimeout(timer);
  }, [open, showEmojiOverlay, gifQuery, gifCategory, gifReloadNonce, loadGifs]);

  useEffect(() => {
    if (!open || showEmojiOverlay) return;
    const timer = setTimeout(() => {
      void loadStickers(stickerQuery, stickerCategory, stickerPack);
    }, stickerQuery.trim() ? 220 : 0);
    return () => clearTimeout(timer);
  }, [open, showEmojiOverlay, stickerQuery, stickerCategory, stickerPack, stickerReloadNonce, loadStickers]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const loadServerExpressions = async () => {
      setServerExprLoading(true);
      setServerExprError(null);
      try {
        const endpoint = groupId && !isDm
          ? `/api/groups/${encodeURIComponent(groupId)}/expressions`
          : '/api/expressions/available-for-dm';
        const res = await authApiFetch(endpoint);
        if (!res.ok) {
          if (active) setServerExpressions([]);
          return;
        }
        const json = (await res.json()) as { expressions?: ServerExpressionItem[] };
        if (active) {
          setServerExpressions(Array.isArray(json.expressions) ? json.expressions : []);
        }
      } catch {
        if (active) setServerExprError('Unable to load server emojis and stickers.');
      } finally {
        if (active) setServerExprLoading(false);
      }
    };
    void loadServerExpressions();
    return () => {
      active = false;
    };
  }, [open, groupId, isDm]);

  const serverEmojis = useMemo(
    () => serverExpressions.filter((e) => e.kind === 'emoji'),
    [serverExpressions]
  );
  const serverStickers = useMemo(
    () => serverExpressions.filter((e) => e.kind === 'sticker'),
    [serverExpressions]
  );

  const recentGifs = useMemo(
    () => dedupeByKey(recentMedia.filter((r) => r.kind === 'gif'), (r) => r.id).slice(0, 6),
    [recentMedia]
  );
  const recentStickers = useMemo(
    () => dedupeByKey(recentMedia.filter((r) => r.kind === 'sticker'), (r) => r.id).slice(0, 6),
    [recentMedia]
  );

  const gifCategories = useMemo(() => {
    if (klipyGifCategories.length > 0) {
      return dedupeByKey(
        ['Trending', ...klipyGifCategories.map((c) => c.category.trim()).filter(Boolean)],
        (c) => c.toLowerCase()
      ).slice(0, 9);
    }
    return GIF_CATEGORIES;
  }, [klipyGifCategories]);

  const stickerCategories = useMemo(() => {
    const klipyLabels = klipyStickerCategories.map((c) => c.category.trim()).filter(Boolean).slice(0, 6);
    return dedupeByKey(
      [...DEFAULT_STICKER_CATEGORIES, ...klipyLabels, ...stickerPacks.map((p) => p.trim()).filter(Boolean)],
      (c) => c.toLowerCase()
    );
  }, [klipyStickerCategories, stickerPacks]);

  const uniqueTrendingGifs = useMemo(
    () => dedupeByKey(trendingGifs, (item) => item.id),
    [trendingGifs]
  );
  const uniqueCustomGifs = useMemo(
    () => dedupeByKey(customGifs, (item) => item.id),
    [customGifs]
  );
  const uniqueCustomStickers = useMemo(
    () => dedupeByKey(customStickers, (item) => item.id),
    [customStickers]
  );
  const uniqueExternalStickers = useMemo(
    () => dedupeByKey(externalStickers, (item) => item.id),
    [externalStickers]
  );
  const visibleStickersForTrending = useMemo(
    () => dedupeByKey(trendingStickers.length > 0 ? trendingStickers : allStickers, (item) => item.id),
    [trendingStickers, allStickers]
  );

  if (!open) return null;

  const handleConfirmSend = async () => {
    if (!selectedItem || sending) return;
    setSending(true);
    setSendError(null);
    try {
      // Backend-enforced validation when sending a server sticker/emoji
      if (selectedServerExpr) {
        const valRes = await authApiFetch(
          `/api/groups/${encodeURIComponent(selectedServerExpr.conversation_id)}/validate-expression-use`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              expressionId: selectedServerExpr.id,
              targetType: isDm ? 'dm' : 'group',
              targetGroupId: groupId ?? undefined,
            }),
          }
        );
        const valJson = (await valRes.json().catch(() => ({}))) as {
          allowed?: boolean;
          error?: string;
        };
        if (!valRes.ok || valJson.allowed === false) {
          throw new Error(valJson.error || 'This server expression cannot be sent here.');
        }
      }
      await onSendMedia(selectedItem);
      saveRecentMedia({
        id: `${selectedItem.kind}_${Date.now()}`,
        kind: selectedItem.kind,
        title: selectedItem.title,
        url: selectedItem.url,
      });
      setRecentMedia(loadRecentMedia());
      setSelectedItem(null);
      setSelectedServerExpr(null);
      onClose();
    } catch (err) {
      setSendError(formatErrorMessage(err, 'Failed to send media.'));
    } finally {
      setSending(false);
    }
  };

  const handleCustomUpload = async (kind: 'gif' | 'sticker', file: File) => {
    if (!canUploadCustom) return;
    if (kind === 'gif') {
      setUploadingGif(true);
      setGifUploadError(null);
    } else {
      setUploadingSticker(true);
      setStickerUploadError(null);
    }
    try {
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 48);
      const created = await uploadCustomChatMedia({
        userId,
        kind,
        title:
          (kind === 'gif' ? gifTitleDraft.trim() : '') ||
          cleanName ||
          (kind === 'gif' ? 'Custom GIF' : 'Custom Sticker'),
        category: 'Custom',
        packName:
          kind === 'sticker'
            ? stickerPackDraft.trim() || 'My Stickers'
            : 'Custom GIFs',
        file,
        isPublic: false,
      });
      if (kind === 'gif') {
        setCustomGifs((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
        setShowGifUploadForm(false);
        setGifTitleDraft('');
      } else {
        setAllStickers((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
        setCustomStickers((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
        setStickerPacks((prev) =>
          prev.includes(created.pack_name) ? prev : [...prev, created.pack_name]
        );
        setShowStickerUploadForm(false);
        setStickerPackDraft('');
      }
    } catch (err) {
      const msg = formatErrorMessage(err, `Unable to upload custom ${kind}.`);
      if (kind === 'gif') setGifUploadError(msg);
      else setStickerUploadError(msg);
    } finally {
      if (kind === 'gif') setUploadingGif(false);
      else setUploadingSticker(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="GIF and Sticker picker"
      className="mb-2.5 rounded-[22px] bg-[#000000] border border-[#2B2B2B] shadow-[0_24px_60px_rgba(0,0,0,0.95)] overflow-hidden flex flex-col max-h-[440px]"
    >
      {/* Hidden independent file inputs */}
      <input
        ref={gifFileInputRef}
        type="file"
        accept="image/gif,image/webp,video/mp4,video/webm"
        aria-label="Upload custom GIF"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleCustomUpload('gif', f);
          e.target.value = '';
        }}
      />
      <input
        ref={stickerFileInputRef}
        type="file"
        accept="image/webp,image/png,image/gif,image/jpeg"
        aria-label="Upload custom sticker"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleCustomUpload('sticker', f);
          e.target.value = '';
        }}
      />

      {/* Strict B&W Header Bar */}
      <div className="px-3 py-2.5 border-b border-[#222222] bg-[#000000] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-black tracking-[0.14em] uppercase text-[#FFFFFF]">
            {showEmojiOverlay ? 'EMOJI' : 'GIF & STICKER'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowEmojiOverlay((v) => !v)}
            aria-label={showEmojiOverlay ? 'Show GIF and Sticker panels' : 'Show Emoji picker'}
            className="min-h-[30px] px-2.5 rounded-lg bg-[#141414] hover:bg-[#1F1F1F] border border-[#2F2F2F] text-[11px] font-semibold text-[#D4D4D4] hover:text-[#FFFFFF] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Smile className="w-3.5 h-3.5 text-[#D4D4D4]" />
            <span>{showEmojiOverlay ? 'GIF / Sticker' : 'Emoji'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close media picker"
            className="min-h-[30px] min-w-[30px] rounded-lg bg-[#141414] hover:bg-[#1F1F1F] border border-[#2F2F2F] text-[#A3A3A3] hover:text-[#FFFFFF] flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Emoji View (only when explicitly toggled or opened from Emoji icon) */}
      {showEmojiOverlay ? (
        <div className="p-3 bg-[#000000] overflow-y-auto flex-1 space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {Object.keys(EMOJI_CATEGORIES).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setEmojiCategory(cat)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer border transition-colors ${
                  emojiCategory === cat
                    ? 'bg-[#FFFFFF] text-[#000000] border-[#FFFFFF]'
                    : 'bg-[#141414] text-[#A3A3A3] border-[#2B2B2B] hover:text-[#FFFFFF]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-8 gap-1">
            {dedupeByKey(EMOJI_CATEGORIES[emojiCategory] ?? EMOJI_CATEGORIES.Popular, (em) => em).map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onInsertEmoji(em)}
                className="min-h-[38px] rounded-xl hover:bg-[#1A1A1A] text-lg flex items-center justify-center cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>

          {/* Server Emoji Section (scoped strictly to authorized server or DM plan rules) */}
          <div className="pt-2 border-t border-[#222222] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-5 h-5 rounded-md bg-[#1A1A1A] border border-[#3A3A3A] text-[#FFFFFF] inline-flex items-center justify-center shrink-0">
                  <ServerXMark className="w-2.5 h-2.5" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#FFFFFF] truncate">
                  {groupName && !isDm ? `${groupName} · Server Emoji` : 'Server Emoji'}
                </span>
              </div>
              {isDm && shardsTier === 'free' && (
                <span className="text-[9px] text-[#9A9A9A] uppercase tracking-wider shrink-0">
                  Basic / Shards
                </span>
              )}
            </div>

            {serverExprLoading ? (
              <div className="py-2 flex items-center gap-2 text-[10px] text-[#9A9A9A]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FFFFFF]" />
                <span>Loading server emojis...</span>
              </div>
            ) : serverExprError ? (
              <p className="text-[10px] text-[#B3B3B3]">{serverExprError}</p>
            ) : serverEmojis.length === 0 ? (
              <p className="text-[10px] text-[#7A7A7A]">
                {groupId && !isDm
                  ? 'No server emojis uploaded yet.'
                  : 'Join a server with custom emojis to browse them here.'}
              </p>
            ) : (
              <div className="grid grid-cols-6 gap-1.5">
                {serverEmojis.map((em) => {
                  const locked = Boolean(isDm && em.allowedInDm === false);
                  return (
                    <button
                      key={`semoji-${em.id}`}
                      type="button"
                      title={
                        locked
                          ? em.lockReason || 'Locked in Direct Messages'
                          : `:${em.name}:${em.is_animated ? ' (Animated)' : ''}`
                      }
                      onClick={() => {
                        if (locked) {
                          setSendError(em.lockReason || 'This server emoji is not allowed in Direct Messages.');
                          return;
                        }
                        setSendError(null);
                        onInsertEmoji(`:${em.name}:`);
                      }}
                      className={`relative aspect-square rounded-lg bg-[#141414] border flex items-center justify-center p-1 cursor-pointer transition-colors ${
                        locked
                          ? 'border-[#262626] opacity-45'
                          : 'border-[#2F2F2F] hover:border-[#FFFFFF]'
                      }`}
                    >
                      <ServerEmojiImg
                        src={em.url}
                        name={em.name}
                        className="w-full h-full"
                      />
                      {locked && (
                        <span className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded bg-[#000000] border border-[#444444] flex items-center justify-center">
                          <Lock className="w-2 h-2 text-[#FFFFFF]" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TWO SIDE-BY-SIDE EQUAL-WIDTH ROUNDED PANELS (MOBILE + DESKTOP) */
        <div className="p-2 bg-[#000000] flex-1 min-h-0 overflow-hidden grid grid-cols-2 gap-2">
          {/* LEFT PANEL: GIF */}
          <section
            aria-label="GIF panel"
            className="rounded-2xl bg-[#111111] border border-[#2A2A2A] flex flex-col min-h-0 overflow-hidden"
          >
            {/* GIF Header */}
            <div className="px-2.5 pt-2.5 pb-2 border-b border-[#222222] shrink-0 space-y-2">
              <div className="flex items-center justify-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[#D4D4D4]" />
                <h3 className="text-[11px] font-black tracking-[0.14em] uppercase text-[#FFFFFF]">
                  GIF
                </h3>
              </div>

              {/* Search GIFs Input */}
              <div className="flex items-center gap-1.5 px-2.5 min-h-[32px] rounded-xl bg-[#1A1A1A] border border-[#333333] focus-within:border-[#FFFFFF] transition-colors">
                <Search className="w-3.5 h-3.5 text-[#9A9A9A] shrink-0" />
                <input
                  type="text"
                  value={gifQuery}
                  onChange={(e) => setGifQuery(e.target.value)}
                  placeholder="Search GIFs"
                  aria-label="Search GIFs"
                  className="w-full min-w-0 bg-transparent text-[11px] text-[#FFFFFF] placeholder:text-[#787878] focus:outline-none"
                />
                {gifQuery && (
                  <button
                    type="button"
                    aria-label="Clear GIF search"
                    onClick={() => setGifQuery('')}
                    className="text-[#8E8E8E] hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Independent Scrollable Body */}
            <div className="p-2.5 overflow-y-auto flex-1 space-y-2.5 min-h-0">
              {/* Custom GIF Category + [+] Button */}
              <div className="rounded-xl bg-[#0B0B0B] border border-[#262626] p-2 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#CCCCCC]">
                    Custom GIF
                  </span>
                  {!canUploadCustom && (
                    <Lock className="w-3 h-3 text-[#7A7A7A] shrink-0" aria-label="Shards required" />
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (canUploadCustom) {
                      setShowGifUploadForm((v) => !v);
                      setGifUploadError(null);
                    } else {
                      setShowGifLockNotice((v) => !v);
                    }
                  }}
                  aria-label={canUploadCustom ? 'Add custom GIF' : 'Custom GIF locked for Free plan'}
                  className="w-full min-h-[34px] rounded-lg bg-[#1A1A1A] hover:bg-[#252525] border border-[#383838] text-[#FFFFFF] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4 text-[#FFFFFF]" />
                  {!canUploadCustom && <Lock className="w-3 h-3 text-[#8E8E8E]" />}
                </button>

                {showGifLockNotice && !canUploadCustom && (
                  <div className="rounded-lg bg-[#161616] border border-[#303030] p-2 text-center space-y-1.5">
                    <p className="text-[10px] text-[#B3B3B3] leading-snug">
                      Custom GIF uploads require an active Shards plan.
                    </p>
                    {onOpenShards && (
                      <button
                        type="button"
                        onClick={onOpenShards}
                        className="w-full min-h-[26px] px-2 rounded-md bg-[#FFFFFF] text-[#000000] text-[10px] font-bold cursor-pointer"
                      >
                        View Shards
                      </button>
                    )}
                  </div>
                )}

                {showGifUploadForm && canUploadCustom && (
                  <div className="space-y-1.5 pt-0.5">
                    <input
                      type="text"
                      value={gifTitleDraft}
                      onChange={(e) => setGifTitleDraft(e.target.value)}
                      placeholder="GIF label..."
                      className="w-full px-2 py-1.5 rounded-lg bg-[#1A1A1A] border border-[#333333] text-[10px] text-[#FFFFFF] placeholder:text-[#787878] focus:outline-none focus:border-[#FFFFFF]"
                    />
                    <button
                      type="button"
                      disabled={uploadingGif}
                      onClick={() => gifFileInputRef.current?.click()}
                      className="w-full min-h-[28px] rounded-lg bg-[#FFFFFF] text-[#000000] text-[10px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {uploadingGif ? 'Uploading...' : 'Choose GIF'}
                    </button>
                  </div>
                )}

                {gifUploadError && (
                  <p className="text-[10px] text-[#D4D4D4] bg-[#1D1D1D] border border-[#444444] rounded-lg px-2 py-1">
                    {gifUploadError}
                  </p>
                )}

                {uniqueCustomGifs.length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {uniqueCustomGifs.map((item) => (
                      <button
                        key={`cgif-${item.id}`}
                        type="button"
                        onClick={() =>
                          setSelectedItem({ kind: 'gif', url: item.url, title: item.title })
                        }
                        className={`aspect-[4/3] rounded-lg overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                          selectedItem?.url === item.url
                            ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                            : 'border-[#2E2E2E] hover:border-[#666666]'
                        }`}
                      >
                        <img src={item.url} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}

                {gifCustomError && (
                  <p className="text-[10px] text-[#B3B3B3]">{gifCustomError}</p>
                )}
              </div>

              {/* Recently Used GIFs */}
              {recentGifs.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9A9A] flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#8E8E8E]" />
                    <span>Recent</span>
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {recentGifs.map((item) => (
                      <button
                        key={`rgif-${item.id}`}
                        type="button"
                        onClick={() =>
                          setSelectedItem({ kind: 'gif', url: item.url, title: item.title })
                        }
                        className={`aspect-[4/3] rounded-lg overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                          selectedItem?.url === item.url
                            ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                            : 'border-[#2E2E2E]'
                        }`}
                      >
                        <img src={item.url} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* GIF Categories */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9A9A]">
                  GIF Categories
                </p>
                <div className="flex flex-wrap gap-1">
                  {gifCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setGifCategory(cat)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer border transition-colors ${
                        gifCategory === cat
                          ? 'bg-[#FFFFFF] text-[#000000] border-[#FFFFFF]'
                          : 'bg-[#1A1A1A] text-[#A3A3A3] border-[#2E2E2E] hover:text-[#FFFFFF]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Trending GIFs */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9A9A]">
                  Trending GIFs
                </p>

                {gifLoading ? (
                  <div className="py-5 flex flex-col items-center justify-center gap-1.5 text-[10px] text-[#9A9A9A]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#FFFFFF]" />
                    <span>Loading GIFs...</span>
                  </div>
                ) : gifError ? (
                  <div className="rounded-xl bg-[#161616] border border-[#3A3A3A] p-2.5 text-center space-y-2">
                    <AlertCircle className="w-4 h-4 text-[#D4D4D4] mx-auto" />
                    <p className="text-[10px] text-[#E5E5E5] leading-snug">{gifError}</p>
                    <button
                      type="button"
                      onClick={() => setGifReloadNonce((n) => n + 1)}
                      className="min-h-[26px] px-2.5 rounded-lg bg-[#FFFFFF] text-[#000000] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : gifProviderError ? (
                  <div className="rounded-xl bg-[#161616] border border-[#3A3A3A] p-2.5 text-center space-y-2">
                    <p className="text-[10px] text-[#E5E5E5] leading-snug">{gifProviderError}</p>
                    <button
                      type="button"
                      onClick={() => setGifReloadNonce((n) => n + 1)}
                      className="min-h-[26px] px-2.5 rounded-lg bg-[#FFFFFF] text-[#000000] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : uniqueTrendingGifs.length > 0 ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    {uniqueTrendingGifs.map((item) => (
                      <button
                        key={`tgif-${item.id}`}
                        type="button"
                        onClick={() =>
                          setSelectedItem({ kind: 'gif', url: item.url, title: item.title })
                        }
                        className={`aspect-[4/3] rounded-lg overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                          selectedItem?.url === item.url
                            ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                            : 'border-[#2E2E2E] hover:border-[#666666]'
                        }`}
                      >
                        <img
                          src={item.previewUrl || item.url}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#0B0B0B] border border-[#262626] p-2.5 text-center space-y-1">
                    <p className="text-[10px] font-semibold text-[#E5E5E5]">
                      {gifProviderConfigured
                        ? 'No matching GIFs'
                        : 'KLIPY GIF provider not configured'}
                    </p>
                    <p className="text-[9.5px] text-[#8A8A8A] leading-snug">
                      {gifProviderConfigured
                        ? `No results from ${gifProviderName || 'KLIPY'}.`
                        : 'Set KLIPY_API_KEY on the backend (EthioDeploy) to enable trending and searched GIFs.'}
                    </p>
                    {!gifMigrationReady && (
                      <p className="text-[9.5px] text-[#A3A3A3] pt-0.5">
                        Apply migrations 023 &amp; 025 for custom GIF storage.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* RIGHT PANEL: STICKER */}
          <section
            aria-label="STICKER panel"
            className="rounded-2xl bg-[#111111] border border-[#2A2A2A] flex flex-col min-h-0 overflow-hidden"
          >
            {/* STICKER Header */}
            <div className="px-2.5 pt-2.5 pb-2 border-b border-[#222222] shrink-0 space-y-2">
              <div className="flex items-center justify-center gap-1.5">
                <Sticker className="w-3.5 h-3.5 text-[#D4D4D4]" />
                <h3 className="text-[11px] font-black tracking-[0.14em] uppercase text-[#FFFFFF]">
                  STICKER
                </h3>
              </div>

              {/* Search Stickers Input */}
              <div className="flex items-center gap-1.5 px-2.5 min-h-[32px] rounded-xl bg-[#1A1A1A] border border-[#333333] focus-within:border-[#FFFFFF] transition-colors">
                <Search className="w-3.5 h-3.5 text-[#9A9A9A] shrink-0" />
                <input
                  type="text"
                  value={stickerQuery}
                  onChange={(e) => setStickerQuery(e.target.value)}
                  placeholder="Search Stickers"
                  aria-label="Search Stickers"
                  className="w-full min-w-0 bg-transparent text-[11px] text-[#FFFFFF] placeholder:text-[#787878] focus:outline-none"
                />
                {stickerQuery && (
                  <button
                    type="button"
                    aria-label="Clear sticker search"
                    onClick={() => setStickerQuery('')}
                    className="text-[#8E8E8E] hover:text-[#FFFFFF] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Independent Scrollable Body */}
            <div className="p-2.5 overflow-y-auto flex-1 space-y-2.5 min-h-0">
              {/* Custom Sticker Category + [+] Button */}
              <div className="rounded-xl bg-[#0B0B0B] border border-[#262626] p-2 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#CCCCCC]">
                    Custom Sticker
                  </span>
                  {!canUploadCustom && (
                    <Lock className="w-3 h-3 text-[#7A7A7A] shrink-0" aria-label="Shards required" />
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (canUploadCustom) {
                      setShowStickerUploadForm((v) => !v);
                      setStickerUploadError(null);
                    } else {
                      setShowStickerLockNotice((v) => !v);
                    }
                  }}
                  aria-label={canUploadCustom ? 'Add custom sticker' : 'Custom sticker locked for Free plan'}
                  className="w-full min-h-[34px] rounded-lg bg-[#1A1A1A] hover:bg-[#252525] border border-[#383838] text-[#FFFFFF] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4 text-[#FFFFFF]" />
                  {!canUploadCustom && <Lock className="w-3 h-3 text-[#8E8E8E]" />}
                </button>

                {showStickerLockNotice && !canUploadCustom && (
                  <div className="rounded-lg bg-[#161616] border border-[#303030] p-2 text-center space-y-1.5">
                    <p className="text-[10px] text-[#B3B3B3] leading-snug">
                      Custom sticker uploads require an active Shards plan.
                    </p>
                    {onOpenShards && (
                      <button
                        type="button"
                        onClick={onOpenShards}
                        className="w-full min-h-[26px] px-2 rounded-md bg-[#FFFFFF] text-[#000000] text-[10px] font-bold cursor-pointer"
                      >
                        View Shards
                      </button>
                    )}
                  </div>
                )}

                {showStickerUploadForm && canUploadCustom && (
                  <div className="space-y-1.5 pt-0.5">
                    <input
                      type="text"
                      value={stickerPackDraft}
                      onChange={(e) => setStickerPackDraft(e.target.value)}
                      placeholder="Pack name..."
                      className="w-full px-2 py-1.5 rounded-lg bg-[#1A1A1A] border border-[#333333] text-[10px] text-[#FFFFFF] placeholder:text-[#787878] focus:outline-none focus:border-[#FFFFFF]"
                    />
                    <button
                      type="button"
                      disabled={uploadingSticker}
                      onClick={() => stickerFileInputRef.current?.click()}
                      className="w-full min-h-[28px] rounded-lg bg-[#FFFFFF] text-[#000000] text-[10px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {uploadingSticker ? 'Uploading...' : 'Choose Sticker'}
                    </button>
                  </div>
                )}

                {stickerUploadError && (
                  <p className="text-[10px] text-[#D4D4D4] bg-[#1D1D1D] border border-[#444444] rounded-lg px-2 py-1">
                    {stickerUploadError}
                  </p>
                )}

                {uniqueCustomStickers.length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {uniqueCustomStickers.map((item) => (
                      <button
                        key={`cstk-${item.id}`}
                        type="button"
                        onClick={() =>
                          setSelectedItem({ kind: 'sticker', url: item.url, title: item.title })
                        }
                        className={`aspect-square rounded-lg p-1 overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                          selectedItem?.url === item.url
                            ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                            : 'border-[#2E2E2E] hover:border-[#666666]'
                        }`}
                      >
                        <img src={item.url} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-contain" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Recently Used Stickers */}
              {recentStickers.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9A9A] flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#8E8E8E]" />
                    <span>Recent</span>
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {recentStickers.map((item) => (
                      <button
                        key={`rstk-${item.id}`}
                        type="button"
                        onClick={() =>
                          setSelectedItem({ kind: 'sticker', url: item.url, title: item.title })
                        }
                        className={`aspect-square rounded-lg p-1 overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                          selectedItem?.url === item.url
                            ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                            : 'border-[#2E2E2E]'
                        }`}
                      >
                        <img src={item.url} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Sticker Categories */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9A9A]">
                  Sticker Categories
                </p>
                <div className="flex flex-wrap gap-1">
                  {stickerCategories.map((cat) => {
                    const isPack = stickerPacks.includes(cat) && !DEFAULT_STICKER_CATEGORIES.includes(cat);
                    const active = isPack ? stickerPack === cat : !stickerPack && stickerCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          if (isPack) {
                            setStickerPack(cat);
                            setStickerCategory('All');
                          } else {
                            setStickerPack('');
                            setStickerCategory(cat);
                          }
                        }}
                        className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer border transition-colors ${
                          active
                            ? 'bg-[#FFFFFF] text-[#000000] border-[#FFFFFF]'
                            : 'bg-[#1A1A1A] text-[#A3A3A3] border-[#2E2E2E] hover:text-[#FFFFFF]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Trending Stickers */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A9A9A]">
                  Trending Stickers
                </p>

                {stickerLoading ? (
                  <div className="py-5 flex flex-col items-center justify-center gap-1.5 text-[10px] text-[#9A9A9A]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#FFFFFF]" />
                    <span>Loading stickers...</span>
                  </div>
                ) : stickerError ? (
                  <div className="rounded-xl bg-[#161616] border border-[#3A3A3A] p-2.5 text-center space-y-2">
                    <AlertCircle className="w-4 h-4 text-[#D4D4D4] mx-auto" />
                    <p className="text-[10px] text-[#E5E5E5] leading-snug">{stickerError}</p>
                    <button
                      type="button"
                      onClick={() => setStickerReloadNonce((n) => n + 1)}
                      className="min-h-[26px] px-2.5 rounded-lg bg-[#FFFFFF] text-[#000000] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : stickerProviderError && visibleStickersForTrending.length === 0 ? (
                  <div className="rounded-xl bg-[#161616] border border-[#3A3A3A] p-2.5 text-center space-y-2">
                    <p className="text-[10px] text-[#E5E5E5] leading-snug">{stickerProviderError}</p>
                    <button
                      type="button"
                      onClick={() => setStickerReloadNonce((n) => n + 1)}
                      className="min-h-[26px] px-2.5 rounded-lg bg-[#FFFFFF] text-[#000000] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : uniqueExternalStickers.length > 0 || visibleStickersForTrending.length > 0 ? (
                  <div className="space-y-2">
                    {stickerProviderError && (
                      <p className="text-[10px] text-[#B3B3B3]">{stickerProviderError}</p>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      {uniqueExternalStickers.map((item) => (
                        <button
                          key={`ext-${item.id}`}
                          type="button"
                          onClick={() =>
                            setSelectedItem({ kind: 'sticker', url: item.url, title: item.title })
                          }
                          className={`aspect-square rounded-lg p-1 overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                            selectedItem?.url === item.url
                              ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                              : 'border-[#2E2E2E] hover:border-[#666666]'
                          }`}
                        >
                          <img
                            src={item.previewUrl || item.url}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                            loading="lazy"
                          />
                        </button>
                      ))}
                      {visibleStickersForTrending.map((item) => (
                        <button
                          key={`stk-${item.id}`}
                          type="button"
                          onClick={() =>
                            setSelectedItem({ kind: 'sticker', url: item.url, title: item.title })
                          }
                          className={`aspect-square rounded-lg p-1 overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                            selectedItem?.url === item.url
                              ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                              : 'border-[#2E2E2E] hover:border-[#666666]'
                          }`}
                        >
                          <img
                            src={item.url}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                            loading="lazy"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#0B0B0B] border border-[#262626] p-2.5 text-center space-y-1">
                    <p className="text-[10px] font-semibold text-[#E5E5E5]">
                      {stickerProviderConfigured
                        ? 'No matching stickers'
                        : 'KLIPY sticker provider not configured'}
                    </p>
                    <p className="text-[9.5px] text-[#8A8A8A] leading-snug">
                      {stickerProviderConfigured
                        ? `No results from ${stickerProviderName || 'KLIPY'}.`
                        : 'Set KLIPY_API_KEY on the backend (EthioDeploy) to enable trending and searched stickers.'}
                    </p>
                    {!stickerMigrationReady && (
                      <p className="text-[9.5px] text-[#A3A3A3] pt-0.5">
                        Apply migrations 023 &amp; 025 for custom sticker storage.
                      </p>
                    )}
                    {stickerCustomError && (
                      <p className="text-[9.5px] text-[#B3B3B3] pt-0.5">{stickerCustomError}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Server Stickers Section (X-style server icon, scoped strictly to authorized server or DM Shards rule) */}
              <div className="pt-2 border-t border-[#222222] space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="w-4 h-4 rounded bg-[#1A1A1A] border border-[#3A3A3A] text-[#FFFFFF] inline-flex items-center justify-center shrink-0">
                      <ServerXMark className="w-2.5 h-2.5" />
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#FFFFFF] truncate">
                      Server Stickers
                    </span>
                  </div>
                  {isDm && shardsTier !== 'shards' && (
                    <Lock className="w-3 h-3 text-[#7A7A7A] shrink-0" aria-label="Shards plan required in DMs" />
                  )}
                </div>

                {serverExprLoading ? (
                  <div className="py-2 flex items-center gap-1.5 text-[10px] text-[#9A9A9A]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FFFFFF]" />
                    <span>Loading...</span>
                  </div>
                ) : serverStickers.length === 0 ? (
                  <p className="text-[9.5px] text-[#7A7A7A]">
                    No server stickers available.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {serverStickers.map((stk) => {
                      const locked = Boolean(isDm && stk.allowedInDm === false);
                      return (
                        <button
                          key={`sstk-${stk.id}`}
                          type="button"
                          title={locked ? stk.lockReason || 'Shards required in DMs' : stk.name}
                          onClick={() => {
                            if (locked) {
                              setSendError(stk.lockReason || 'Server stickers in DMs require the Shards plan.');
                              return;
                            }
                            setSendError(null);
                            setSelectedServerExpr(stk);
                            setSelectedItem({ kind: 'sticker', url: stk.url, title: stk.name });
                          }}
                          className={`relative aspect-square rounded-lg p-1 overflow-hidden bg-[#1A1A1A] border cursor-pointer ${
                            locked
                              ? 'border-[#262626] opacity-45'
                              : selectedItem?.url === stk.url
                              ? 'border-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                              : 'border-[#2E2E2E] hover:border-[#666666]'
                          }`}
                        >
                          <ServerEmojiImg
                            src={stk.url}
                            name={stk.name}
                            className="w-full h-full"
                          />
                          {locked && (
                            <span className="absolute bottom-1 right-1 w-4 h-4 rounded bg-[#000000] border border-[#444444] flex items-center justify-center">
                              <Lock className="w-2.5 h-2.5 text-[#FFFFFF]" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Send Error */}
      {sendError && (
        <div className="mx-2 mb-2 rounded-xl bg-[#1A1A1A] border border-[#404040] px-3 py-1.5 text-[10px] text-[#FFFFFF]">
          {sendError}
        </div>
      )}

      {/* Strict B&W Send Bar when selected */}
      {selectedItem && (
        <div className="px-3 py-2 border-t border-[#222222] bg-[#000000] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={selectedItem.url}
              alt={selectedItem.title}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-[#FFFFFF] shrink-0 bg-[#1A1A1A]"
            />
            <span className="text-[11px] font-semibold text-[#FFFFFF] truncate">
              {selectedItem.title}
            </span>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleConfirmSend()}
            className="min-h-[32px] px-3.5 rounded-lg bg-[#FFFFFF] hover:bg-[#E5E5E5] text-[#000000] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Send className="w-3 h-3" />
            <span>{sending ? 'Sending...' : 'Send'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
