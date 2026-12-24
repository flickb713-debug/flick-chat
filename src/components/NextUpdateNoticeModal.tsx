import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, X } from 'lucide-react';

interface NextUpdateNoticeModalProps {
  open: boolean;
  reducedMotion?: boolean;
  onClose: () => void;
}

export const NextUpdateNoticeModal: React.FC<NextUpdateNoticeModalProps> = ({
  open,
  reducedMotion = false,
  onClose,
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
          key="next-update-notice-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[85] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="next-update-notice-title"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md rounded-[24px] bg-black border-[1.5px] border-white p-6 sm:p-7 shadow-[0_28px_80px_rgba(0,0,0,0.96)] text-center space-y-5"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notice"
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-[16px] bg-[#0B0B0B] hover:bg-[#171717] border border-white/30 text-white/80 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mx-auto w-14 h-14 rounded-[18px] bg-[#0C0C0C] border border-white/80 flex items-center justify-center text-white">
              <Sparkles className="w-7 h-7" />
            </div>

            <div className="space-y-2.5 pt-1">
              <h2
                id="next-update-notice-title"
                className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight"
              >
                Coming in the Next Update! 🚀
              </h2>
              <p className="text-sm text-[#D4D4D8] leading-relaxed">
                This feature is currently being prepared. Shards and Basic purchases will be available in an upcoming FLICK CHAT update.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[48px] px-6 rounded-[18px] bg-white hover:bg-[#E5E5E5] text-black font-bold text-sm cursor-pointer press-scale transition-colors"
            >
              OK
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
