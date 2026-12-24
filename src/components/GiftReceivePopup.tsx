import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Gift, Loader2, Sparkles, X } from 'lucide-react';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog';
import type { AvatarDecoration, ShopGiftRecord } from '../types/flick';
import { AnimatedAvatarDecoration } from './AnimatedAvatarDecoration';

interface GiftReceivePopupProps {
  gift: ShopGiftRecord | null;
  pendingCount?: number;
  recipientAvatarUrl?: string | null;
  recipientDisplayName?: string;
  catalog?: AvatarDecoration[];
  reducedMotion?: boolean;
  onReceiveGift: (giftId: string) => Promise<void>;
  onClose: () => void;
  onOpenInventory?: () => void;
}

export const GiftReceivePopup: React.FC<GiftReceivePopupProps> = ({
  gift,
  pendingCount = 1,
  recipientAvatarUrl = null,
  recipientDisplayName = 'You',
  catalog = DEFAULT_AVATAR_DECORATIONS,
  reducedMotion = false,
  onReceiveGift,
  onClose,
  onOpenInventory,
}) => {
  const [claiming, setClaiming] = useState(false);
  const [claimedSuccess, setClaimedSuccess] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimedItemName, setClaimedItemName] = useState<string>('');
  const [claimedGiftSnapshot, setClaimedGiftSnapshot] = useState<ShopGiftRecord | null>(null);

  useEffect(() => {
    setClaimError(null);
    setClaiming(false);
    if (gift && claimedGiftSnapshot && gift.id !== claimedGiftSnapshot.id && !claimedSuccess) {
      setClaimedSuccess(false);
      setClaimedGiftSnapshot(null);
      setClaimedItemName('');
    }
  }, [gift?.id, gift, claimedGiftSnapshot, claimedSuccess]);

  const activeGift = claimedSuccess && claimedGiftSnapshot ? claimedGiftSnapshot : gift;
  const isOpen = Boolean(gift || (claimedSuccess && claimedGiftSnapshot));

  const senderHandle = activeGift?.sender?.username?.trim()
    ? activeGift.sender.username.trim().replace(/^@+/, '')
    : activeGift?.sender?.display_name?.trim() || 'friend';

  const matchedDecoration =
    catalog.find((d) => d.id === activeGift?.item_id) ??
    DEFAULT_AVATAR_DECORATIONS.find((d) => d.id === activeGift?.item_id) ??
    null;

  const handleReceive = async () => {
    if (!gift || claiming) return;
    setClaiming(true);
    setClaimError(null);
    setClaimedGiftSnapshot(gift);
    setClaimedItemName(gift.item_name);
    try {
      await onReceiveGift(gift.id);
      setClaimedSuccess(true);
    } catch (err) {
      setClaimError(
        err instanceof Error ? err.message : 'Unable to receive this gift right now.'
      );
    } finally {
      setClaiming(false);
    }
  };

  const handleDismiss = () => {
    if (claiming) return;
    setClaimedSuccess(false);
    setClaimedGiftSnapshot(null);
    setClaimError(null);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && activeGift && (
        <motion.div
          key="gift-receive-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.2 }}
          onClick={handleDismiss}
          className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="gift-receive-title"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.92, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md rounded-[24px] bg-black border-[1.5px] border-white p-6 shadow-[0_32px_90px_rgba(0,0,0,0.96)] text-white space-y-5"
          >
            <button
              type="button"
              disabled={claiming}
              onClick={handleDismiss}
              aria-label="Close gift popup"
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-[16px] bg-[#0B0B0B] hover:bg-[#171717] border border-white/30 text-white/80 hover:text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>

            {claimedSuccess ? (
              <div className="py-3 text-center space-y-4">
                <div className="mx-auto w-14 h-14 rounded-[18px] bg-white text-black flex items-center justify-center">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-white">
                    Gift Added to Inventory!
                  </h2>
                  <p className="text-sm text-[#D4D4D8]">
                    {claimedItemName || activeGift.item_name} is now unlocked in your Profile and Shop inventory.
                  </p>
                </div>

                <div className="flex items-center gap-2.5 pt-2">
                  {onOpenInventory && (
                    <button
                      type="button"
                      onClick={() => {
                        handleDismiss();
                        onOpenInventory();
                      }}
                      className="flex-1 min-h-[48px] px-4 rounded-[18px] bg-[#111111] hover:bg-[#1B1B1B] border border-white/40 text-sm font-semibold text-white cursor-pointer press-scale"
                    >
                      View in Profile
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="flex-1 min-h-[48px] px-4 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black text-sm font-bold cursor-pointer press-scale"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Header */}
                <div className="text-center space-y-1 pt-1 pr-6 pl-6">
                  <div className="mx-auto mb-2 w-11 h-11 rounded-[16px] bg-[#0D0D0D] border border-white/75 flex items-center justify-center text-white">
                    <Gift className="w-5 h-5" />
                  </div>
                  <h2
                    id="gift-receive-title"
                    className="font-display text-lg sm:text-xl font-bold tracking-wide text-white"
                  >
                    🎁 YOU RECEIVED A GIFT!
                  </h2>
                  {pendingCount > 1 && (
                    <p className="text-[11px] font-mono-tabular text-[#A1A1AA]">
                      {pendingCount} pending gifts waiting
                    </p>
                  )}
                </div>

                {/* Sender Card */}
                <div className="rounded-[18px] bg-[#0B0B0B] border border-white/25 px-4 py-3 text-center space-y-0.5">
                  <p className="text-xs text-[#A1A1AA]">You received a gift from:</p>
                  <p className="font-display text-base font-bold text-white">
                    @{senderHandle}
                  </p>
                </div>

                {/* Gift Item Preview Card */}
                <div className="rounded-[20px] bg-[#0B0B0B] border border-white/30 p-4 flex flex-col items-center text-center space-y-3">
                  <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-[#A1A1AA]">
                    Gift:
                  </p>
                  <div className="w-32 h-32 rounded-[20px] bg-black border border-white/25 flex items-center justify-center">
                    {matchedDecoration ? (
                      <AnimatedAvatarDecoration
                        avatarUrl={recipientAvatarUrl}
                        decorationId={matchedDecoration.id}
                        name={recipientDisplayName}
                        size={74}
                        fitWithinPx={116}
                        animated={!reducedMotion}
                      />
                    ) : (
                      <Sparkles className="w-10 h-10 text-white" />
                    )}
                  </div>
                  <p className="font-display text-base font-bold text-white">
                    {activeGift.item_name}
                  </p>
                </div>

                {/* Personal Note */}
                <div className="rounded-[18px] bg-[#0B0B0B] border border-white/20 px-4 py-3 space-y-1">
                  <p className="text-[11px] uppercase tracking-[0.12em] font-semibold text-[#A1A1AA]">
                    Personal Note:
                  </p>
                  <p className="text-sm text-white italic leading-relaxed break-words">
                    &ldquo;{activeGift.message?.trim() || 'Enjoy your gift!'}&rdquo;
                  </p>
                </div>

                {claimError && (
                  <div
                    role="alert"
                    className="rounded-[16px] bg-[#1A0D0D] border border-[#EF4444]/60 px-3.5 py-2.5 text-xs text-red-200"
                  >
                    {claimError}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={claiming}
                    onClick={() => void handleReceive()}
                    className="flex-[1.35] min-h-[48px] px-4 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50"
                  >
                    {claiming ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Gift className="w-4 h-4" />
                    )}
                    <span>{claiming ? 'Receiving...' : 'Receive'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={claiming}
                    onClick={handleDismiss}
                    className="flex-1 min-h-[48px] px-4 rounded-[18px] bg-[#121212] hover:bg-[#1B1B1B] border border-white/35 text-white text-sm font-semibold cursor-pointer press-scale disabled:opacity-45"
                  >
                    Close
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
