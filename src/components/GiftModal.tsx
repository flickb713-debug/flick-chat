import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { fetchGiftRecipientsPage } from '../services/flickApi';
import type { Profile } from '../types/flick';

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
  }) => Promise<void>;
}

const PAGE_SIZE = 24;

export const GiftModal: React.FC<GiftModalProps> = ({
  open,
  mode = 'coins',
  currentUserId,
  itemName,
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
  const [recipients, setRecipients] = useState<GiftRecipientOption[]>(
    () => (initialRecipients ?? []).filter((u) => u.id !== currentUserId)
  );
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string | null>(null);
  const [giftMessage, setGiftMessage] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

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
        const filtered = page.recipients.filter((u) => u.id !== currentUserId);
        setRecipients((prev) => {
          if (!append) return filtered;
          const seen = new Set(prev.map((u) => u.id));
          return [...prev, ...filtered.filter((u) => !seen.has(u.id))];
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
      return;
    }

    if (initialRecipients && initialRecipients.length > 0 && !searchQuery.trim() && reloadNonce === 0) {
      setRecipients(initialRecipients.filter((u) => u.id !== currentUserId));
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
    typeof priceCoins === 'number' &&
    typeof userCoins === 'number' &&
    userCoins < 999_000_000 &&
    userCoins < priceCoins;
  const blockedUnavailablePrice = isSubscription && !priceAvailable;

  const handlePrimaryClick = async () => {
    if (!selectedRecipient || insufficientCoins || blockedUnavailablePrice) return;
    if (!confirmStep) {
      setSendError(null);
      setConfirmStep(true);
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      await onConfirmGift({
        recipient: selectedRecipient,
        message: giftMessage.trim(),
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
          className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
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
            className="w-full max-w-lg rounded-[26px] bg-[#0B0D12] border border-white/15 shadow-[0_32px_90px_rgba(0,0,0,0.92)] overflow-hidden flex flex-col max-h-[88vh]"
          >
            {/* Header */}
            <header className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-gradient-to-r from-[#0B0D12] via-[#101828] to-[#0B0D12]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center text-sky-400 shrink-0">
                  <Gift className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-white tracking-tight truncate">
                    Gift FLICK CHAT
                  </h2>
                  <p className="text-xs text-[#9EA6B8] truncate">
                    {itemName}
                    {planDuration ? ` · ${planDuration}` : ''} · {priceLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={onClose}
                aria-label="Close gift modal"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-[#9EA6B8] hover:text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {confirmStep && selectedRecipient ? (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-[#111622] border border-sky-400/45 p-4 flex items-center gap-3.5">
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
                      <p className="text-xs uppercase tracking-wider font-semibold text-sky-400">
                        Confirm Recipient
                      </p>
                      <p className="font-display text-base font-bold text-white truncate">
                        {selectedRecipient.display_name}
                      </p>
                      {selectedRecipient.username && (
                        <p className="text-xs font-mono-tabular text-[#9EA6B8] truncate">
                          @{selectedRecipient.username}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#111318] border border-white/10 p-4 space-y-2.5 text-xs text-[#C7CDD9]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#8E96A8]">
                        {isSubscription ? 'Shards Plan' : 'Shop Item'}
                      </span>
                      <span className="font-semibold text-white">{itemName}</span>
                    </div>
                    {isSubscription && planDuration && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#8E96A8]">Duration</span>
                        <span className="font-semibold text-white">{planDuration}</span>
                      </div>
                    )}
                    {isSubscription && countryLabel && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#8E96A8]">Selected Region</span>
                        <span className="font-medium text-white">{countryLabel}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#8E96A8]">
                        {isSubscription ? 'Payment Total' : 'Coin Cost'}
                      </span>
                      <span className="font-mono-tabular font-bold text-white inline-flex items-center gap-1.5">
                        {isSubscription ? (
                          <CreditCard className="w-3.5 h-3.5 text-sky-400" />
                        ) : (
                          <Coins className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        {priceLabel}
                      </span>
                    </div>
                    {!isSubscription &&
                      typeof priceCoins === 'number' &&
                      typeof userCoins === 'number' &&
                      userCoins < 999_000_000 && (
                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
                          <span className="text-[#8E96A8]">Remaining Coins</span>
                          <span className="font-mono-tabular text-sky-300 font-semibold">
                            {Math.max(0, userCoins - priceCoins)} Coins
                          </span>
                        </div>
                      )}
                  </div>

                  {isSubscription ? (
                    <div className="rounded-2xl bg-sky-500/10 border border-sky-400/35 p-3.5 flex items-start gap-2.5 text-xs text-sky-100 leading-relaxed">
                      <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                      <p>
                        You pay for this subscription gift through the configured payment provider. The recipient&apos;s Shards plan activates only after verified payment confirmation.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5 flex items-start gap-2.5 text-xs text-[#C7CDD9] leading-relaxed">
                      <Coins className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <p>
                        Coins will be deducted securely from your balance and the item will be added directly to {selectedRecipient.display_name}&apos;s inventory.
                      </p>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="gift-note-input"
                      className="block text-xs font-medium text-[#A8B0C2] mb-1.5"
                    >
                      Optional note
                    </label>
                    <textarea
                      id="gift-note-input"
                      rows={2}
                      maxLength={200}
                      value={giftMessage}
                      onChange={(e) => setGiftMessage(e.target.value)}
                      placeholder="Write a short message for your friend..."
                      className="w-full rounded-2xl bg-[#111318] border border-white/12 px-3.5 py-2.5 text-sm text-white placeholder:text-[#667085] focus:outline-none focus:border-sky-400/70 resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5 px-3.5 min-h-[44px] rounded-2xl bg-[#12141B] border border-white/12 focus-within:border-sky-400/70 transition-colors">
                    <Search className="w-4 h-4 text-[#8E96A8] shrink-0" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search users by name or @username..."
                      aria-label="Search gift recipients"
                      className="w-full bg-transparent text-sm text-white placeholder:text-[#667085] focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="text-[#8E96A8] hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {insufficientCoins && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 px-3.5 py-2.5 text-xs text-amber-200">
                      Insufficient coins. You need {priceCoins} Coins to send this gift.
                    </div>
                  )}

                  {blockedUnavailablePrice && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 px-3.5 py-2.5 text-xs text-amber-200">
                      Price unavailable for your selected country. An administrator must configure regional pricing before gifting this plan.
                    </div>
                  )}

                  {loadError ? (
                    <div className="rounded-2xl bg-red-500/10 border border-red-400/40 p-5 text-center space-y-3">
                      <p className="text-xs text-red-100 leading-relaxed">{loadError}</p>
                      <button
                        type="button"
                        onClick={() => setReloadNonce((n) => n + 1)}
                        className="min-h-[38px] px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry</span>
                      </button>
                    </div>
                  ) : loading ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#9EA6B8]">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                      <span>Loading players...</span>
                    </div>
                  ) : recipients.length === 0 ? (
                    <div className="rounded-2xl bg-[#111318] border border-white/10 p-8 text-center">
                      <p className="text-sm font-semibold text-white">No eligible users found</p>
                      <p className="mt-1 text-xs text-[#8E96A8]">
                        Try another username. You cannot send a gift to yourself.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {recipients.map((user) => {
                          const selected = user.id === selectedRecipientId;
                          return (
                            <motion.button
                              key={user.id}
                              type="button"
                              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                              onClick={() => setSelectedRecipientId(user.id)}
                              aria-pressed={selected}
                              className={`relative rounded-2xl p-3 border text-left transition-all cursor-pointer flex flex-col items-center text-center gap-2 min-h-[104px] justify-center ${
                                selected
                                  ? 'bg-sky-500/20 border-sky-400 shadow-[0_0_24px_-6px_rgba(56,189,248,0.65)]'
                                  : 'bg-[#12141B] border-white/10 hover:border-white/25'
                              }`}
                            >
                              {selected && (
                                <span
                                  aria-hidden="true"
                                  className="absolute top-2 right-2 w-5 h-5 rounded-full bg-sky-400 text-[#04101B] flex items-center justify-center"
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
                                <p className="text-[11px] font-mono-tabular text-[#9EA6B8] truncate">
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
                          className="w-full min-h-[38px] rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{loadingMore ? 'Loading more...' : 'Load more users'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {sendError && (
                <div className="rounded-xl bg-red-500/15 border border-red-400/50 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
                  {sendError}
                </div>
              )}
            </div>

            {/* Footer */}
            <footer className="px-5 py-4 border-t border-white/10 bg-[#090B10] flex items-center gap-2.5 shrink-0">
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
                className="flex-1 min-h-[46px] px-4 rounded-2xl bg-[#151821] hover:bg-[#1E2230] border border-white/12 text-sm font-semibold text-white cursor-pointer press-scale disabled:opacity-45"
              >
                {confirmStep ? 'Back' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={
                  sending || !selectedRecipient || insufficientCoins || blockedUnavailablePrice
                }
                onClick={() => void handlePrimaryClick()}
                className="flex-[1.35] min-h-[46px] px-4 rounded-2xl bg-sky-500 hover:bg-sky-400 text-[#031321] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-40 disabled:cursor-not-allowed shadow-[0_10px_28px_-10px_rgba(56,189,248,0.85)]"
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
