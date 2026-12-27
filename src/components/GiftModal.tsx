import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Coins,
  CreditCard,
  Gift,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { AnimatedAvatarDecoration } from './AnimatedAvatarDecoration';
import { dedupeById } from '../lib/dedupe';
import { generateCollisionResistantSuffix } from '../lib/validation';
import { fetchGiftRecipientsPage } from '../services/flickApi';
import type { AvatarDecoration, Profile } from '../types/flick';

export interface GiftRecipientOption {
  id: string;
  display_name: string;
  username?: string | null;
  avatar_url?: string | null;
  status?: Profile['status'];
  equipped_decoration_id?: string | null;
}

interface GiftModalProps {
  open: boolean;
  mode?: 'coins' | 'subscription';
  currentUserId: string;
  itemName: string;
  itemId?: string;
  catalogItems?: AvatarDecoration[];
  onSelectItem?: (item: AvatarDecoration) => void;
  priceLabel: string;
  priceCoins?: number;
  userCoins?: number;
  planDuration?: string;
  countryLabel?: string;
  priceAvailable?: boolean;
  reducedMotion?: boolean;
  initialRecipients?: GiftRecipientOption[];
  onClose: () => void;
  onConfirmGift: (params: {
    recipient: GiftRecipientOption;
    message: string;
    idempotencyKey?: string;
    selectedItemId?: string;
  }) => Promise<void>;
}

const PAGE_SIZE = 24;

export const GiftModal: React.FC<GiftModalProps> = ({
  open,
  mode = 'coins',
  currentUserId,
  itemName,
  itemId,
  catalogItems,
  onSelectItem,
  priceLabel,
  priceCoins,
  userCoins,
  planDuration,
  countryLabel,
  priceAvailable = true,
  reducedMotion = false,
  initialRecipients,
  onClose,
  onConfirmGift,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [recipients, setRecipients] = useState<GiftRecipientOption[]>(() =>
    dedupeById((initialRecipients ?? []).filter((u) => u.id !== currentUserId))
  );
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | undefined>(itemId);
  const [giftMessage, setGiftMessage] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const idempotencyKeyRef = useRef<string>('');
  const submitLockRef = useRef(false);

  useEffect(() => {
    setActiveItemId(itemId);
  }, [itemId]);

  const uniqueCatalogItems = useMemo(
    () => dedupeById(catalogItems ?? []),
    [catalogItems]
  );

  const activeCatalogItem = useMemo(() => {
    if (uniqueCatalogItems.length === 0) return null;
    return (
      uniqueCatalogItems.find((c) => c.id === (activeItemId ?? itemId)) ??
      uniqueCatalogItems[0] ??
      null
    );
  }, [uniqueCatalogItems, activeItemId, itemId]);

  const resolvedItemName = activeCatalogItem?.name ?? itemName;
  const resolvedItemId = activeCatalogItem?.id ?? activeItemId ?? itemId;
  const resolvedPriceCoins = activeCatalogItem?.price_coins ?? priceCoins;
  const resolvedPriceLabel =
    activeCatalogItem && mode === 'coins'
      ? `${activeCatalogItem.price_coins} Coins`
      : priceLabel;

  const loadRecipients = useCallback(
    async (query: string, offset = 0, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const page = await fetchGiftRecipientsPage({
          query,
          limit: PAGE_SIZE,
          offset,
        });
        const filtered = dedupeById(page.recipients.filter((u) => u.id !== currentUserId));
        setRecipients((prev) => {
          if (!append) return filtered;
          return dedupeById([...prev, ...filtered]);
        });
        setHasMore(page.hasMore);
        setLoadError(null);
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Unable to load gift recipients. Please check your connection and retry.';
        setLoadError(msg);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [currentUserId]
  );

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setSelectedRecipientId(null);
      setGiftMessage('');
      setConfirmStep(false);
      setSendError(null);
      setLoadError(null);
      setHasMore(false);
      idempotencyKeyRef.current = '';
      submitLockRef.current = false;
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `gift_${Date.now()}_${generateCollisionResistantSuffix()}`;
    }

    if (
      initialRecipients &&
      initialRecipients.length > 0 &&
      !searchQuery.trim() &&
      reloadNonce === 0
    ) {
      setRecipients(dedupeById(initialRecipients.filter((u) => u.id !== currentUserId)));
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        void loadRecipients(searchQuery, 0, false);
      }
    }, searchQuery.trim() ? 220 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, searchQuery, currentUserId, initialRecipients, reloadNonce, loadRecipients]);

  const selectedRecipient = useMemo(
    () => recipients.find((u) => u.id === selectedRecipientId) ?? null,
    [recipients, selectedRecipientId]
  );

  const isSubscription = mode === 'subscription';
  const insufficientCoins =
    !isSubscription &&
    typeof resolvedPriceCoins === 'number' &&
    typeof userCoins === 'number' &&
    userCoins < 999_000_000 &&
    userCoins < resolvedPriceCoins;
  const blockedUnavailablePrice = isSubscription && !priceAvailable;

  const handleChooseItem = (item: AvatarDecoration) => {
    setActiveItemId(item.id);
    onSelectItem?.(item);
    idempotencyKeyRef.current = `gift_${Date.now()}_${generateCollisionResistantSuffix()}`;
    setSendError(null);
  };

  const handleSelectRecipient = (user: GiftRecipientOption) => {
    setSelectedRecipientId(user.id);
    idempotencyKeyRef.current = `gift_${Date.now()}_${generateCollisionResistantSuffix()}`;
    setSendError(null);
  };

  const handlePrimaryClick = async () => {
    if (!selectedRecipient || insufficientCoins || blockedUnavailablePrice) return;
    if (!confirmStep) {
      setSendError(null);
      setConfirmStep(true);
      return;
    }
    if (submitLockRef.current || sending) return;
    submitLockRef.current = true;
    setSending(true);
    setSendError(null);
    try {
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = `gift_${Date.now()}_${generateCollisionResistantSuffix()}`;
      }
      await onConfirmGift({
        recipient: selectedRecipient,
        message: giftMessage.trim(),
        idempotencyKey: idempotencyKeyRef.current,
        selectedItemId: resolvedItemId,
      });
      onClose();
    } catch (err) {
      setSendError(
        err instanceof Error
          ? err.message
          : isSubscription
          ? 'Unable to start subscription gift payment right now.'
          : 'Unable to send gift right now.'
      );
      submitLockRef.current = false;
    } finally {
      setSending(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="gift-modal-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          onClick={() => !sending && onClose()}
          className="fixed inset-0 z-[75] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Gift FLICK CHAT"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[24px] bg-black border-[1.5px] border-white shadow-[0_32px_90px_rgba(0,0,0,0.96)] overflow-hidden flex flex-col max-h-[88vh]"
          >
            {/* Pure Black & White Header */}
            <header className="px-5 py-4 border-b border-white/20 flex items-center justify-between gap-3 shrink-0 bg-black">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[16px] bg-[#0B0B0B] border border-white/75 flex items-center justify-center text-white shrink-0">
                  <Gift className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-white tracking-tight truncate">
                    Gift FLICK CHAT
                  </h2>
                  <p className="text-xs text-[#A1A1AA] truncate">
                    {resolvedItemName}
                    {planDuration ? ` · ${planDuration}` : ''} · {resolvedPriceLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={onClose}
                aria-label="Close gift modal"
                className="min-h-[44px] min-w-[44px] rounded-[16px] bg-[#0B0B0B] hover:bg-[#171717] border border-white/25 text-white/80 hover:text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {confirmStep && selectedRecipient ? (
                <div className="space-y-4">
                  {/* Recipient Summary */}
                  <div className="rounded-[18px] bg-[#0B0B0B] border border-white/70 p-4 flex items-center gap-3.5">
                    <Avatar
                      src={selectedRecipient.avatar_url ?? null}
                      name={selectedRecipient.display_name}
                      size="md"
                      shape="circle"
                      status={selectedRecipient.status}
                      showStatus={Boolean(selectedRecipient.status)}
                      decorationId={selectedRecipient.equipped_decoration_id ?? undefined}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wider font-semibold text-[#A1A1AA]">
                        Confirm Recipient
                      </p>
                      <p className="font-display text-base font-bold text-white truncate">
                        {selectedRecipient.display_name}
                      </p>
                      {selectedRecipient.username && (
                        <p className="text-xs font-mono-tabular text-white/85 truncate">
                          @{selectedRecipient.username}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Gift Item Preview + Cost Summary */}
                  <div className="rounded-[18px] bg-[#0B0B0B] border border-white/25 p-4 space-y-3 text-xs text-[#D4D4D8]">
                    {resolvedItemId && !isSubscription && (
                      <div className="flex items-center gap-3 pb-3 border-b border-white/15">
                        <div className="w-16 h-16 rounded-[16px] bg-black border border-white/25 flex items-center justify-center shrink-0">
                          <AnimatedAvatarDecoration
                            avatarUrl={selectedRecipient.avatar_url ?? null}
                            decorationId={resolvedItemId}
                            name={selectedRecipient.display_name}
                            size={38}
                            fitWithinPx={58}
                            animated={!reducedMotion}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                            Selected Gift Item
                          </p>
                          <p className="font-display text-sm font-bold text-white truncate">
                            {resolvedItemName}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#A1A1AA]">
                        {isSubscription ? 'Shards Plan' : 'Shop Item'}
                      </span>
                      <span className="font-semibold text-white">{resolvedItemName}</span>
                    </div>

                    {isSubscription && planDuration && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#A1A1AA]">Duration</span>
                        <span className="font-semibold text-white">{planDuration}</span>
                      </div>
                    )}
                    {isSubscription && countryLabel && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#A1A1AA]">Selected Region</span>
                        <span className="font-medium text-white">{countryLabel}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#A1A1AA]">
                        {isSubscription ? 'Payment Total' : 'Coin Cost'}
                      </span>
                      <span className="font-mono-tabular font-bold text-white inline-flex items-center gap-1.5">
                        {isSubscription ? (
                          <CreditCard className="w-3.5 h-3.5 text-white" />
                        ) : (
                          <Coins className="w-3.5 h-3.5 text-white" />
                        )}
                        {resolvedPriceLabel}
                      </span>
                    </div>

                    {!isSubscription &&
                      typeof resolvedPriceCoins === 'number' &&
                      typeof userCoins === 'number' &&
                      userCoins < 999_000_000 && (
                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/15">
                          <span className="text-[#A1A1AA]">Remaining Coins</span>
                          <span className="font-mono-tabular text-white font-semibold">
                            {Math.max(0, userCoins - resolvedPriceCoins)} Coins
                          </span>
                        </div>
                      )}
                  </div>

                  {isSubscription ? (
                    <div className="rounded-[18px] bg-[#0B0B0B] border border-white/30 p-3.5 flex items-start gap-2.5 text-xs text-[#E4E4E7] leading-relaxed">
                      <ShieldCheck className="w-4 h-4 text-white shrink-0 mt-0.5" />
                      <p>
                        You pay for this subscription gift through the configured payment provider. The recipient&apos;s Shards plan activates only after verified payment confirmation.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-[18px] bg-[#0B0B0B] border border-white/25 p-3.5 flex items-start gap-2.5 text-xs text-[#D4D4D8] leading-relaxed">
                      <Sparkles className="w-4 h-4 text-white shrink-0 mt-0.5" />
                      <p>
                        Coins will be deducted securely and{' '}
                        <span className="text-white font-semibold">
                          @{selectedRecipient.username || selectedRecipient.display_name}
                        </span>{' '}
                        will receive an instant gift popup to claim the item into their inventory.
                      </p>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="gift-note-input"
                      className="block text-xs font-semibold text-white mb-1.5"
                    >
                      Personal Note (optional)
                    </label>
                    <textarea
                      id="gift-note-input"
                      rows={2}
                      maxLength={200}
                      value={giftMessage}
                      onChange={(e) => setGiftMessage(e.target.value)}
                      placeholder="Write a personal note for your friend..."
                      className="w-full rounded-[16px] bg-[#0B0B0B] border border-white/30 px-3.5 py-2.5 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-white resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Optional Item Selector Strip when gifting from Shop catalog */}
                  {!isSubscription && uniqueCatalogItems.length > 1 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-white">Select Gift Item</p>
                      <div className="flex gap-2 overflow-x-auto smooth-scroll-x pb-1">
                        {uniqueCatalogItems.map((item) => {
                          const isCurrentItem = item.id === resolvedItemId;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleChooseItem(item)}
                              className={`shrink-0 w-28 rounded-[16px] p-2.5 border text-center transition-colors cursor-pointer flex flex-col items-center gap-1.5 ${
                                isCurrentItem
                                  ? 'bg-[#171717] border-white text-white'
                                  : 'bg-[#0B0B0B] border-white/20 text-[#A1A1AA] hover:border-white/50'
                              }`}
                            >
                              <AnimatedAvatarDecoration
                                avatarUrl={null}
                                decorationId={item.id}
                                name={item.name}
                                size={32}
                                fitWithinPx={44}
                                animated={false}
                              />
                              <span className="text-[11px] font-semibold text-white truncate w-full">
                                {item.name}
                              </span>
                              <span className="text-[10px] font-mono-tabular text-[#D4D4D8]">
                                {item.price_coins} Coins
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Recipient Username Search */}
                  <div className="flex items-center gap-2.5 px-3.5 min-h-[46px] rounded-[18px] bg-[#0B0B0B] border border-white/30 focus-within:border-white transition-colors">
                    <Search className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Enter @username or display name..."
                      aria-label="Search gift recipients"
                      className="w-full bg-transparent text-sm text-white placeholder:text-[#71717A] focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="text-[#A1A1AA] hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {insufficientCoins && (
                    <div className="rounded-[16px] bg-[#17120A] border border-white/35 px-3.5 py-2.5 text-xs text-white">
                      Insufficient coins. You need {resolvedPriceCoins} Coins to send this gift.
                    </div>
                  )}

                  {blockedUnavailablePrice && (
                    <div className="rounded-[16px] bg-[#17120A] border border-white/35 px-3.5 py-2.5 text-xs text-white">
                      Price unavailable for your selected country. An administrator must configure regional pricing before gifting this plan.
                    </div>
                  )}

                  {loadError ? (
                    <div className="rounded-[18px] bg-[#1A0D0D] border border-[#EF4444]/60 p-5 text-center space-y-3">
                      <p className="text-xs text-red-100 leading-relaxed">{loadError}</p>
                      <button
                        type="button"
                        onClick={() => setReloadNonce((n) => n + 1)}
                        className="min-h-[38px] px-4 rounded-[14px] bg-white text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry</span>
                      </button>
                    </div>
                  ) : loading ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#A1A1AA]">
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>Loading players...</span>
                    </div>
                  ) : recipients.length === 0 ? (
                    <div className="rounded-[18px] bg-[#0B0B0B] border border-white/20 p-8 text-center">
                      <p className="text-sm font-semibold text-white">No eligible users found</p>
                      <p className="mt-1 text-xs text-[#A1A1AA]">
                        Try another @username. You cannot send a gift to yourself.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {dedupeById(recipients).map((user) => {
                          const selected = user.id === selectedRecipientId;
                          return (
                            <motion.button
                              key={user.id}
                              type="button"
                              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                              onClick={() => handleSelectRecipient(user)}
                              aria-pressed={selected}
                              className={`relative rounded-[18px] p-3 border text-left transition-all cursor-pointer flex flex-col items-center text-center gap-2 min-h-[104px] justify-center ${
                                selected
                                  ? 'bg-[#181818] border-white shadow-[0_0_24px_-10px_rgba(255,255,255,0.45)]'
                                  : 'bg-[#0B0B0B] border-white/20 hover:border-white/55'
                              }`}
                            >
                              {selected && (
                                <span
                                  aria-hidden="true"
                                  className="absolute top-2 right-2 w-5 h-5 rounded-full bg-white text-black flex items-center justify-center"
                                >
                                  <Check className="w-3 h-3 stroke-[3]" />
                                </span>
                              )}
                              <Avatar
                                src={user.avatar_url ?? null}
                                name={user.display_name || user.username || 'User'}
                                size="sm"
                                shape="circle"
                                status={user.status}
                                showStatus={false}
                                decorationId={user.equipped_decoration_id ?? undefined}
                              />
                              <div className="w-full min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {user.display_name}
                                </p>
                                <p className="text-[11px] font-mono-tabular text-[#A1A1AA] truncate">
                                  @{user.username || 'player'}
                                </p>
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>

                      {hasMore && (
                        <button
                          type="button"
                          disabled={loadingMore}
                          onClick={() => void loadRecipients(searchQuery, recipients.length, true)}
                          className="w-full min-h-[40px] rounded-[14px] bg-[#0B0B0B] hover:bg-[#171717] border border-white/25 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{loadingMore ? 'Loading more...' : 'Load more users'}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Optional Note Field directly accessible too */}
                  <div>
                    <label
                      htmlFor="gift-note-preview-input"
                      className="block text-xs font-semibold text-white mb-1.5"
                    >
                      Personal Note (optional)
                    </label>
                    <input
                      id="gift-note-preview-input"
                      type="text"
                      maxLength={200}
                      value={giftMessage}
                      onChange={(e) => setGiftMessage(e.target.value)}
                      placeholder="Add a personal message for the gift popup..."
                      className="w-full min-h-[42px] rounded-[16px] bg-[#0B0B0B] border border-white/25 px-3.5 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-white"
                    />
                  </div>
                </div>
              )}

              {sendError && (
                <div className="rounded-[16px] bg-[#1A0D0D] border border-[#EF4444]/60 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
                  {sendError}
                </div>
              )}
            </div>

            {/* Footer */}
            <footer className="px-5 py-4 border-t border-white/20 bg-black flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  if (confirmStep) {
                    setConfirmStep(false);
                    setSendError(null);
                  } else {
                    onClose();
                  }
                }}
                className="flex-1 min-h-[48px] px-4 rounded-[18px] bg-[#121212] hover:bg-[#1C1C1C] border border-white/30 text-sm font-semibold text-white cursor-pointer press-scale disabled:opacity-45"
              >
                {confirmStep ? 'Back' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={
                  sending || !selectedRecipient || insufficientCoins || blockedUnavailablePrice
                }
                onClick={() => void handlePrimaryClick()}
                className="flex-[1.35] min-h-[48px] px-4 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : confirmStep && isSubscription ? (
                  <CreditCard className="w-4 h-4" />
                ) : (
                  <Gift className="w-4 h-4" />
                )}
                <span>
                  {sending
                    ? isSubscription
                      ? 'Starting Payment...'
                      : 'Sending Gift...'
                    : confirmStep
                    ? isSubscription
                      ? 'Confirm & Pay'
                      : 'Confirm Send Gift'
                    : 'Continue'}
                </span>
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
