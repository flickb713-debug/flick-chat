import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Clock, Coins, Gift, Loader2, Sparkles, X } from 'lucide-react';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog';
import { dedupeById } from '../lib/dedupe';
import { formatRelativeTime } from '../lib/validation';
import type { AvatarDecoration, ShopGiftRecord } from '../types/flick';
import { AnimatedAvatarDecoration } from './AnimatedAvatarDecoration';

interface GiftHistoryListProps {
  currentUserId: string;
  gifts: ShopGiftRecord[];
  catalog?: AvatarDecoration[];
  reducedMotion?: boolean;
  onReceiveGift?: (giftId: string) => Promise<void>;
  onOpenPopupForGift?: (gift: ShopGiftRecord) => void;
}

export const GiftHistoryPanel: React.FC<GiftHistoryListProps> = ({
  currentUserId,
  gifts,
  catalog = DEFAULT_AVATAR_DECORATIONS,
  reducedMotion = false,
  onReceiveGift,
  onOpenPopupForGift,
}) => {
  const [tab, setTab] = useState<'received' | 'sent'>('received');
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const uniqueGifts = dedupeById(gifts);
  const receivedList = uniqueGifts.filter((g) => g.recipient_id === currentUserId);
  const sentList = uniqueGifts.filter((g) => g.sender_id === currentUserId);
  const activeList = tab === 'received' ? receivedList : sentList;

  const handleQuickReceive = async (gift: ShopGiftRecord) => {
    if (!onReceiveGift || claimingId) return;
    setActionError(null);
    setClaimingId(gift.id);
    try {
      await onReceiveGift(gift.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to claim gift.');
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sent / Received Tabs */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-[18px] bg-[#0B0B0B] border border-white/25">
        <button
          type="button"
          onClick={() => setTab('received')}
          className={`min-h-[40px] rounded-[14px] text-xs font-bold transition-colors cursor-pointer ${
            tab === 'received'
              ? 'bg-white text-black'
              : 'bg-transparent text-[#A1A1AA] hover:text-white'
          }`}
        >
          Received ({receivedList.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('sent')}
          className={`min-h-[40px] rounded-[14px] text-xs font-bold transition-colors cursor-pointer ${
            tab === 'sent'
              ? 'bg-white text-black'
              : 'bg-transparent text-[#A1A1AA] hover:text-white'
          }`}
        >
          Sent ({sentList.length})
        </button>
      </div>

      {actionError && (
        <div className="rounded-[16px] bg-[#1A0D0D] border border-[#EF4444]/60 px-3.5 py-2.5 text-xs text-red-200">
          {actionError}
        </div>
      )}

      {activeList.length === 0 ? (
        <div className="rounded-[20px] bg-[#0B0B0B] border border-white/20 p-6 text-center space-y-1.5">
          <Gift className="w-7 h-7 text-[#71717A] mx-auto" />
          <p className="text-sm font-semibold text-white">
            {tab === 'received' ? 'No gifts received yet' : 'No gifts sent yet'}
          </p>
          <p className="text-xs text-[#A1A1AA]">
            {tab === 'received'
              ? 'Gifts sent to you by friends will appear here.'
              : 'Send an item from the FLICK CHAT Shop to see it here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {activeList.map((gift) => {
            const isReceivedTab = tab === 'received';
            const peer = isReceivedTab ? gift.sender : gift.recipient;
            const peerHandle = peer?.username?.trim()
              ? `@${peer.username.trim().replace(/^@+/, '')}`
              : peer?.display_name?.trim() || 'friend';
            const matchedDeco =
              catalog.find((d) => d.id === gift.item_id) ??
              DEFAULT_AVATAR_DECORATIONS.find((d) => d.id === gift.item_id) ??
              null;
            const isPending = gift.status === 'pending';
            const isReceived = gift.status === 'received' || gift.status === 'completed';

            return (
              <div
                key={gift.id}
                className="rounded-[18px] bg-[#0B0B0B] border border-white/25 p-3.5 flex items-center gap-3.5"
              >
                <div className="w-14 h-14 rounded-[16px] bg-black border border-white/20 flex items-center justify-center shrink-0">
                  {matchedDeco ? (
                    <AnimatedAvatarDecoration
                      avatarUrl={null}
                      decorationId={matchedDeco.id}
                      name={gift.item_name}
                      size={34}
                      fitWithinPx={50}
                      animated={!reducedMotion}
                    />
                  ) : (
                    <Sparkles className="w-6 h-6 text-white" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display text-sm font-bold text-white truncate">
                      {gift.item_name}
                    </p>
                    <span className="text-[11px] font-mono-tabular text-[#A1A1AA] shrink-0">
                      {formatRelativeTime(gift.created_at)}
                    </span>
                  </div>

                  <p className="text-xs text-[#D4D4D8] truncate">
                    {isReceivedTab ? `From ${peerHandle}` : `To ${peerHandle}`}
                  </p>

                  {gift.message?.trim() && (
                    <p className="text-xs text-[#A1A1AA] italic truncate">
                      &ldquo;{gift.message.trim()}&rdquo;
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/90">
                      {isPending ? (
                        <>
                          <Clock className="w-3 h-3" />
                          <span>Pending</span>
                        </>
                      ) : isReceived ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Received</span>
                        </>
                      ) : (
                        <span>{gift.status}</span>
                      )}
                    </span>

                    {!isReceivedTab && gift.price_coins > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[#A1A1AA]">
                        <Coins className="w-3 h-3" />
                        <span>{gift.price_coins}</span>
                      </span>
                    )}
                  </div>
                </div>

                {isReceivedTab && isPending && (
                  <button
                    type="button"
                    disabled={claimingId === gift.id}
                    onClick={() =>
                      onOpenPopupForGift
                        ? onOpenPopupForGift(gift)
                        : void handleQuickReceive(gift)
                    }
                    className="min-h-[40px] px-3.5 rounded-[14px] bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale shrink-0 disabled:opacity-50"
                  >
                    {claimingId === gift.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Gift className="w-3.5 h-3.5" />
                    )}
                    <span>Receive</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface GiftHistoryModalProps {
  open: boolean;
  currentUserId: string;
  gifts: ShopGiftRecord[];
  catalog?: AvatarDecoration[];
  reducedMotion?: boolean;
  onClose: () => void;
  onReceiveGift?: (giftId: string) => Promise<void>;
  onOpenPopupForGift?: (gift: ShopGiftRecord) => void;
}

export const GiftHistoryModal: React.FC<GiftHistoryModalProps> = ({
  open,
  currentUserId,
  gifts,
  catalog,
  reducedMotion = false,
  onClose,
  onReceiveGift,
  onOpenPopupForGift,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="gift-history-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Gift History"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[85vh] rounded-[24px] bg-black border-[1.5px] border-white shadow-[0_32px_90px_rgba(0,0,0,0.96)] flex flex-col overflow-hidden"
          >
            <header className="px-5 py-4 border-b border-white/20 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[16px] bg-[#0B0B0B] border border-white/75 flex items-center justify-center text-white">
                  <Gift className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-white">Gift History</h2>
                  <p className="text-xs text-[#A1A1AA]">Track gifts received and sent</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Gift History"
                className="min-h-[44px] min-w-[44px] rounded-[16px] bg-[#0B0B0B] hover:bg-[#171717] border border-white/30 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="p-5 overflow-y-auto flex-1">
              <GiftHistoryPanel
                currentUserId={currentUserId}
                gifts={gifts}
                catalog={catalog}
                reducedMotion={reducedMotion}
                onReceiveGift={onReceiveGift}
                onOpenPopupForGift={onOpenPopupForGift}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
