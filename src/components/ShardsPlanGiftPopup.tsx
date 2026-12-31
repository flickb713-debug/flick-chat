import React from 'react';
import { motion } from 'motion/react';
import { Check, Gem, Sparkles, X } from 'lucide-react';

export interface ShardsPlanGiftPopupData {
  giftId?: string;
  planName: string;
  shardsQuantity: number;
  giftedBy: string;
  durationDays?: number | null;
  expiresAt?: string | null;
  giftMessage?: string;
  benefits?: string[];
}

interface ShardsPlanGiftPopupProps {
  gift: ShardsPlanGiftPopupData | null;
  reducedMotion?: boolean;
  onClose: () => void;
  onOpenShards?: () => void;
}

export const ShardsPlanGiftPopup: React.FC<ShardsPlanGiftPopupProps> = ({
  gift,
  reducedMotion = false,
  onClose,
  onOpenShards,
}) => {
  if (!gift) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="You received a Shards Plan!"
      className="fixed inset-0 z-[150] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={reducedMotion ? undefined : { opacity: 0, scale: 0.92, y: 12 }}
        animate={reducedMotion ? undefined : { opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md rounded-[28px] bg-[#0B0B0B] border-[1.5px] border-white text-white p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[10px] bg-white text-black text-[11px] font-bold tracking-widest uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            <span>SHARDS PLAN GIFTED</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss gift popup"
            className="w-8 h-8 rounded-[10px] bg-black border border-white/25 hover:border-white flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-[18px] bg-white text-black flex items-center justify-center shrink-0">
            <Gem className="w-7 h-7" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              You received a Shards Plan!
            </h2>
            <p className="text-xs text-[#DADADA] mt-0.5">
              Plan benefits &amp; shards have been added to your account.
            </p>
          </div>
        </div>

        <div className="rounded-[20px] bg-black border border-white/30 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#BDBDBD]">Plan</span>
            <span className="font-bold text-white">{gift.planName}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#BDBDBD]">Shards</span>
            <span className="font-mono font-bold text-white">
              +{Number(gift.shardsQuantity).toLocaleString()} Shards
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#BDBDBD]">Gifted by</span>
            <span className="font-semibold text-white">{gift.giftedBy || 'Owner'}</span>
          </div>
          {gift.durationDays ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#BDBDBD]">Duration</span>
              <span className="font-mono text-white">{gift.durationDays} days</span>
            </div>
          ) : null}
        </div>

        {gift.giftMessage && (
          <div className="rounded-[16px] bg-[#141414] border border-white/20 px-4 py-3 text-xs text-[#E5E5E5] italic">
            &ldquo;{gift.giftMessage}&rdquo;
          </div>
        )}

        {Array.isArray(gift.benefits) && gift.benefits.length > 0 && (
          <ul className="space-y-1.5 text-xs text-[#DADADA]">
            {gift.benefits.slice(0, 4).map((b, i) => (
              <li key={i} className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-white shrink-0" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-4 rounded-[16px] bg-black border border-white/40 hover:border-white text-xs font-semibold text-white cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenShards?.();
            }}
            className="flex-1 h-11 rounded-[16px] bg-white hover:bg-[#E5E5E5] text-black text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            View My Shards
          </button>
        </div>
      </motion.div>
    </div>
  );
};
