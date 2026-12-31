import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Search,
  Server,
  Smile,
  X,
  ZoomIn,
} from 'lucide-react';
import type { CommunityExpression, PollIconSelection } from '../../types/flick';
import * as api from '../../services/flickApi';
import { fetchServerEmojisCached, getCachedServerEmojis } from '../../lib/serverEmojiCache';
import { ServerIcon } from '../ServerIcon';
import { ButtonLoader, EmojiPickerLoader, InlineRetryError } from '../PremiumLoader';

export interface JoinedServerSummary {
  id: string;
  name: string;
  icon_url?: string | null;
  icon_emoji?: string | null;
}

interface BasicEmojiCategory {
  id: string;
  label: string;
  items: Array<{ char: string; keywords: string }>;
}

const BASIC_EMOJI_CATEGORIES: BasicEmojiCategory[] = [
  {
    id: 'popular',
    label: 'Polls & Symbols',
    items: [
      { char: '📊', keywords: 'poll chart stats graph vote' },
      { char: '🗳️', keywords: 'vote ballot election box' },
      { char: '🔥', keywords: 'fire hot lit flame trending' },
      { char: '⭐', keywords: 'star favorite gold best' },
      { char: '⚡', keywords: 'lightning bolt fast flash' },
      { char: '🚀', keywords: 'rocket launch ship boost' },
      { char: '📌', keywords: 'pin important notice' },
      { char: '✅', keywords: 'check yes agree done' },
      { char: '❌', keywords: 'cross no cancel reject' },
      { char: '🎯', keywords: 'target goal dart bullseye' },
      { char: '💡', keywords: 'idea bulb tip smart' },
      { char: '🏆', keywords: 'trophy win champion award' },
      { char: '📢', keywords: 'announce megaphone loud news' },
      { char: '👑', keywords: 'crown king queen owner vip' },
      { char: '💎', keywords: 'diamond gem shards premium' },
      { char: '🔔', keywords: 'bell notification alert' },
      { char: '❓', keywords: 'question ask help' },
      { char: '💯', keywords: 'hundred perfect agree' },
    ],
  },
  {
    id: 'smileys',
    label: 'Smileys',
    items: [
      { char: '😀', keywords: 'happy smile grin' },
      { char: '😂', keywords: 'laugh lol funny tears' },
      { char: '😍', keywords: 'love heart eyes' },
      { char: '😎', keywords: 'cool sunglasses chill' },
      { char: '🤔', keywords: 'think hmm wonder' },
      { char: '🥳', keywords: 'party celebrate birthday' },
      { char: '🤯', keywords: 'mind blown shocked wow' },
      { char: '😴', keywords: 'sleep tired zzz' },
      { char: '😭', keywords: 'cry sad tears' },
      { char: '😡', keywords: 'angry mad rage' },
      { char: '👀', keywords: 'eyes look watch see' },
      { char: '🙌', keywords: 'hands praise hype' },
      { char: '👍', keywords: 'thumbs up yes good like' },
      { char: '👎', keywords: 'thumbs down no dislike' },
      { char: '🤝', keywords: 'handshake deal agree' },
      { char: '👏', keywords: 'clap applause bravo' },
      { char: '🫡', keywords: 'salute respect ok' },
      { char: '✨', keywords: 'sparkles magic shine new' },
    ],
  },
  {
    id: 'activities',
    label: 'Gaming & Fun',
    items: [
      { char: '🎮', keywords: 'game controller gaming play' },
      { char: '🎲', keywords: 'dice random chance game' },
      { char: '🎵', keywords: 'music note song audio' },
      { char: '🎬', keywords: 'movie film video cinema' },
      { char: '⚽', keywords: 'soccer football sport' },
      { char: '🏀', keywords: 'basketball hoop sport' },
      { char: '🎉', keywords: 'party confetti celebrate' },
      { char: '🎁', keywords: 'gift present box reward' },
      { char: '🍕', keywords: 'pizza food eat slice' },
      { char: '🍔', keywords: 'burger food eat' },
      { char: '☕', keywords: 'coffee cafe drink morning' },
      { char: '🍿', keywords: 'popcorn movie snack' },
      { char: '🌙', keywords: 'moon night dark sleep' },
      { char: '☀️', keywords: 'sun day bright weather' },
      { char: '❤️', keywords: 'heart love red' },
      { char: '🖤', keywords: 'black heart dark' },
      { char: '🤍', keywords: 'white heart clean' },
      { char: '💜', keywords: 'purple heart boost' },
    ],
  },
];

const ALLOWED_UPLOAD_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const EMOJI_PAGE_SIZE = 36;

export interface PollIconPickerPopoverProps {
  isOpen: boolean;
  joinedServers: JoinedServerSummary[];
  selected?: PollIconSelection | null;
  onSelect: (icon: PollIconSelection) => void;
  onClose: () => void;
  /** Optional alignment override */
  align?: 'left' | 'right';
}

export const PollIconPickerPopover: React.FC<PollIconPickerPopoverProps> = ({
  isOpen,
  joinedServers,
  selected,
  onSelect,
  onClose,
  align = 'left',
}) => {
  const [tab, setTab] = useState<'server' | 'basic' | 'custom'>(
    joinedServers.length > 0 ? 'server' : 'basic'
  );
  const [search, setSearch] = useState('');
  const [activeBasicCat, setActiveBasicCat] = useState<string>('popular');

  // Server emoji state
  const [selectedServerId, setSelectedServerId] = useState<string | null>(
    joinedServers[0]?.id ?? null
  );
  const [serverEmojis, setServerEmojis] = useState<CommunityExpression[]>([]);
  const [emojisLoading, setEmojisLoading] = useState(false);
  const [emojisError, setEmojisError] = useState<string | null>(null);
  const [visibleEmojiCount, setVisibleEmojiCount] = useState(EMOJI_PAGE_SIZE);
  const [brokenEmojiIds, setBrokenEmojiIds] = useState<Set<string>>(() => new Set());

  // Custom crop & upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawImageSrc, setRawImageSrc] = useState<string | null>(null);
  const [rawMime, setRawMime] = useState<string>('image/png');
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffsetX, setCropOffsetX] = useState(0); // -100 to 100 (%)
  const [cropOffsetY, setCropOffsetY] = useState(0); // -100 to 100 (%)
  const [uploadingCustom, setUploadingCustom] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const activeServerRef = useRef<string | null>(selectedServerId);
  activeServerRef.current = selectedServerId;

  // Close on outside click / Escape
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  // Keep selected server inside joinedServers
  useEffect(() => {
    if (joinedServers.length === 0) {
      setSelectedServerId(null);
      if (tab === 'server') setTab('basic');
    } else if (!selectedServerId || !joinedServers.some((s) => s.id === selectedServerId)) {
      setSelectedServerId(joinedServers[0].id);
    }
  }, [joinedServers, selectedServerId, tab]);

  const loadEmojisForServer = useCallback(async (serverId: string, force = false) => {
    const cached = !force ? getCachedServerEmojis(serverId) : null;
    if (cached) {
      setServerEmojis(cached);
      setEmojisError(null);
      setEmojisLoading(false);
      return;
    }
    setEmojisLoading(true);
    setEmojisError(null);
    try {
      const items = await fetchServerEmojisCached(serverId, { force });
      if (activeServerRef.current !== serverId) return;
      setServerEmojis(items);
    } catch (err) {
      if (activeServerRef.current !== serverId) return;
      setEmojisError(err instanceof Error ? err.message : 'Unable to load server emojis.');
    } finally {
      if (activeServerRef.current === serverId) {
        setEmojisLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen || tab !== 'server' || !selectedServerId) return;
    setVisibleEmojiCount(EMOJI_PAGE_SIZE);
    void loadEmojisForServer(selectedServerId, false);
  }, [isOpen, tab, selectedServerId, loadEmojisForServer]);

  const filteredServerEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    return serverEmojis.filter((item) => {
      if (brokenEmojiIds.has(item.id)) return false;
      if (!q) return true;
      return String(item.name || '').toLowerCase().includes(q);
    });
  }, [serverEmojis, search, brokenEmojiIds]);

  const filteredBasicEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return BASIC_EMOJI_CATEGORIES.flatMap((c) => c.items).filter(
        (it) => it.keywords.includes(q) || it.char.includes(q)
      );
    }
    const found = BASIC_EMOJI_CATEGORIES.find((c) => c.id === activeBasicCat) || BASIC_EMOJI_CATEGORIES[0];
    return found.items;
  }, [search, activeBasicCat]);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);

    const mime = (file.type || '').toLowerCase();
    if (!ALLOWED_UPLOAD_MIME.has(mime)) {
      setUploadError('Only PNG, JPG, JPEG, or WebP images are supported.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError('Image must be 4 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setRawMime(mime === 'image/jpg' ? 'image/jpeg' : mime);
      setRawImageSrc(String(reader.result || ''));
      setCropZoom(1);
      setCropOffsetX(0);
      setCropOffsetY(0);
      setTab('custom');
    };
    reader.onerror = () => setUploadError('Failed to read selected image.');
    reader.readAsDataURL(file);
  };

  const renderCroppedSquareDataUrl = async (): Promise<string> => {
    if (!rawImageSrc) throw new Error('No image selected.');
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image.'));
      el.src = rawImageSrc;
    });
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const side = Math.min(natW, natH);
    const zoomedSide = side / Math.max(1, cropZoom);

    const maxShiftX = Math.max(0, (natW - zoomedSide) / 2);
    const maxShiftY = Math.max(0, (natH - zoomedSide) / 2);
    const sx = (natW - zoomedSide) / 2 - (cropOffsetX / 100) * maxShiftX;
    const sy = (natH - zoomedSide) / 2 - (cropOffsetY / 100) * maxShiftY;

    const outSize = 256;
    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(
      img,
      Math.max(0, sx),
      Math.max(0, sy),
      Math.min(natW, zoomedSide),
      Math.min(natH, zoomedSide),
      0,
      0,
      outSize,
      outSize
    );
    const targetMime = rawMime === 'image/webp' ? 'image/webp' : rawMime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    return canvas.toDataURL(targetMime, 0.9);
  };

  const handleConfirmCustomUpload = async () => {
    if (!rawImageSrc || uploadingCustom) return;
    setUploadingCustom(true);
    setUploadError(null);
    try {
      const croppedDataUrl = await renderCroppedSquareDataUrl();
      const uploaded = await api.uploadPollIcon(croppedDataUrl);
      onSelect({
        iconEmoji: '🖼️',
        iconUrl: uploaded.iconUrl,
        iconKind: 'custom',
        iconServerId: null,
      });
      setRawImageSrc(null);
      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload custom icon.');
    } finally {
      setUploadingCustom(false);
    }
  };

  if (!isOpen) return null;

  const selectedServer = joinedServers.find((s) => s.id === selectedServerId) || null;
  const visibleServerEmojis = filteredServerEmojis.slice(0, visibleEmojiCount);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label="Poll icon picker"
      className={`absolute top-full z-[160] mt-2 w-[300px] sm:w-[320px] overflow-hidden rounded-2xl border border-white/20 bg-[#0C0C0C] text-white shadow-2xl ${
        align === 'right' ? 'right-0' : 'left-0'
      }`}
    >
      {/* Hidden file picker for PNG/JPG/JPEG/WebP (Android gallery + desktop) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFilePicked}
        className="hidden"
      />

      {/* Top row: Search Input + Custom Icon Button */}
      <div className="flex items-center gap-1.5 border-b border-white/10 p-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/45" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'server' ? 'Search server emojis' : 'Search emojis'}
            className="h-8 w-full rounded-xl border border-white/15 bg-black pl-8 pr-2.5 text-xs text-white placeholder:text-white/40 focus:border-white focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('custom');
            if (!rawImageSrc) fileInputRef.current?.click();
          }}
          className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold transition cursor-pointer ${
            tab === 'custom'
              ? 'border-white bg-white text-black'
              : 'border-white/15 bg-white/5 text-white hover:bg-white/15'
          }`}
        >
          <ImagePlus className="h-3.5 w-3.5" />
          <span>Custom</span>
        </button>
      </div>

      {/* Category tabs */}
      <div className="flex items-center gap-1 border-b border-white/10 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => setTab('server')}
          className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
            tab === 'server' ? 'bg-white text-black' : 'text-white/65 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Server className="h-3 w-3" />
          Server
        </button>
        <button
          type="button"
          onClick={() => setTab('basic')}
          className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
            tab === 'basic' ? 'bg-white text-black' : 'text-white/65 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Smile className="h-3 w-3" />
          Basic
        </button>
        <button
          type="button"
          onClick={() => setTab('custom')}
          className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
            tab === 'custom' ? 'bg-white text-black' : 'text-white/65 hover:bg-white/10 hover:text-white'
          }`}
        >
          <ImagePlus className="h-3 w-3" />
          Upload
        </button>
      </div>

      {/* Body */}
      <div className="max-h-[260px] overflow-y-auto p-2.5">
        {tab === 'server' && (
          <div className="space-y-2.5">
            {joinedServers.length === 0 ? (
              <div className="py-6 text-center text-xs text-white/55">
                Join a server to pick custom server emojis. Use Basic or Custom meanwhile.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/50">
                    EMOJIS
                  </span>
                  {selectedServer && (
                    <span className="truncate max-w-[170px] text-[10px] font-semibold text-white/70">
                      {selectedServer.name}
                    </span>
                  )}
                </div>

                {/* Joined Server Logos Row */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {joinedServers.map((srv) => {
                    const active = srv.id === selectedServerId;
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => setSelectedServerId(srv.id)}
                        title={srv.name}
                        className={`relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border transition cursor-pointer ${
                          active
                            ? 'border-white ring-1 ring-white/60'
                            : 'border-white/15 opacity-70 hover:opacity-100 hover:border-white/40'
                        }`}
                      >
                        <ServerIcon
                          serverId={srv.id}
                          serverName={srv.name}
                          customIconUrl={srv.icon_url}
                          presetIconKey={srv.icon_emoji}
                          className="h-full w-full flex items-center justify-center"
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Selected Server Custom Emojis Grid */}
                {emojisLoading ? (
                  <EmojiPickerLoader count={12} />
                ) : emojisError ? (
                  <InlineRetryError
                    compact
                    message={emojisError}
                    onRetry={() => selectedServerId && void loadEmojisForServer(selectedServerId, true)}
                  />
                ) : visibleServerEmojis.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/15 bg-black/60 py-6 text-center text-[11px] text-white/55">
                    {search.trim()
                      ? 'No matching custom emojis in this server.'
                      : 'This server has no custom emojis yet.'}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-6 gap-1.5">
                      {visibleServerEmojis.map((em) => {
                        const url = em.thumbnail_url || em.url || em.media_url || '';
                        const fullUrl = em.url || em.media_url || url;
                        const isSelected = selected?.iconUrl === fullUrl;
                        return (
                          <button
                            key={em.id}
                            type="button"
                            title={`:${em.name}:`}
                            onClick={() => {
                              onSelect({
                                iconEmoji: '✨',
                                iconUrl: fullUrl,
                                iconKind: 'server_emoji',
                                iconServerId: selectedServerId,
                              });
                              onClose();
                            }}
                            className={`flex h-9 w-full items-center justify-center overflow-hidden rounded-lg border p-1 transition cursor-pointer ${
                              isSelected
                                ? 'border-white bg-white/15'
                                : 'border-white/10 bg-black hover:border-white/40 hover:bg-white/10'
                            }`}
                          >
                            <img
                              src={url}
                              alt={em.name}
                              loading="lazy"
                              decoding="async"
                              onError={() =>
                                setBrokenEmojiIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(em.id);
                                  return next;
                                })
                              }
                              className="h-full w-full object-contain"
                            />
                          </button>
                        );
                      })}
                    </div>
                    {filteredServerEmojis.length > visibleEmojiCount && (
                      <button
                        type="button"
                        onClick={() => setVisibleEmojiCount((c) => c + EMOJI_PAGE_SIZE)}
                        className="w-full rounded-xl border border-white/15 bg-white/5 py-1.5 text-[11px] font-semibold text-white/80 hover:bg-white/10 cursor-pointer"
                      >
                        Load more ({filteredServerEmojis.length - visibleEmojiCount} left)
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'basic' && (
          <div className="space-y-2.5">
            {!search.trim() && (
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {BASIC_EMOJI_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveBasicCat(cat.id)}
                    className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-bold transition cursor-pointer ${
                      activeBasicCat === cat.id
                        ? 'border-white bg-white text-black'
                        : 'border-white/12 bg-black text-white/65 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}
            {filteredBasicEmojis.length === 0 ? (
              <div className="py-6 text-center text-xs text-white/55">No emojis found.</div>
            ) : (
              <div className="grid grid-cols-6 gap-1.5">
                {filteredBasicEmojis.map((item) => {
                  const isSelected = !selected?.iconUrl && selected?.iconEmoji === item.char;
                  return (
                    <button
                      key={item.char}
                      type="button"
                      onClick={() => {
                        onSelect({
                          iconEmoji: item.char,
                          iconUrl: null,
                          iconKind: 'emoji',
                          iconServerId: null,
                        });
                        onClose();
                      }}
                      className={`flex h-9 w-full items-center justify-center rounded-lg border text-lg transition cursor-pointer ${
                        isSelected
                          ? 'border-white bg-white/15 scale-105'
                          : 'border-white/10 bg-black hover:border-white/35 hover:bg-white/10'
                      }`}
                    >
                      {item.char}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'custom' && (
          <div className="space-y-3">
            {!rawImageSrc ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/25 bg-black/70 px-4 py-7 text-center hover:border-white/55 hover:bg-white/[0.04] cursor-pointer"
              >
                <ImagePlus className="h-6 w-6 text-white/80" />
                <div className="text-xs font-bold text-white">Upload Custom Icon</div>
                <div className="text-[10px] text-white/50">
                  PNG, JPG, JPEG, or WebP · Square crop · Max 4 MB
                </div>
              </button>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-white/80">Adjust Square Crop</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRawImageSrc(null);
                      setUploadError(null);
                    }}
                    className="rounded-lg p-1 text-white/55 hover:bg-white/10 hover:text-white cursor-pointer"
                    aria-label="Clear selected image"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Live square preview */}
                <div className="mx-auto relative h-28 w-28 overflow-hidden rounded-2xl border border-white/30 bg-black">
                  <img
                    src={rawImageSrc}
                    alt="Crop preview"
                    className="h-full w-full object-cover transition-transform duration-75"
                    style={{
                      transform: `scale(${cropZoom}) translate(${cropOffsetX * 0.35}%, ${cropOffsetY * 0.35}%)`,
                    }}
                  />
                </div>

                <div className="space-y-2 text-[10px] text-white/65">
                  <label className="flex items-center gap-2">
                    <ZoomIn className="h-3.5 w-3.5 shrink-0" />
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.05}
                      value={cropZoom}
                      onChange={(e) => setCropZoom(Number(e.target.value))}
                      className="flex-1 accent-white"
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="w-6 shrink-0">X</span>
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      value={cropOffsetX}
                      onChange={(e) => setCropOffsetX(Number(e.target.value))}
                      className="flex-1 accent-white"
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="w-6 shrink-0">Y</span>
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      value={cropOffsetY}
                      onChange={(e) => setCropOffsetY(Number(e.target.value))}
                      className="flex-1 accent-white"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingCustom}
                    className="flex-1 rounded-xl border border-white/20 bg-transparent py-2 text-[11px] font-semibold text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    disabled={uploadingCustom}
                    onClick={() => void handleConfirmCustomUpload()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-[11px] font-extrabold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                  >
                    {uploadingCustom ? (
                      <>
                        <ButtonLoader inverted label="Uploading icon" />
                        <span>Saving</span>
                      </>
                    ) : (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Use Icon</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {uploadError && (
              <div className="rounded-xl border border-white/20 bg-white/10 px-2.5 py-2 text-[11px] text-white">
                {uploadError}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PollIconPickerPopover;
