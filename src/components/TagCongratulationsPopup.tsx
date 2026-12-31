import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Award, Sparkles, X } from 'lucide-react';
import type { TagAssignmentEvent } from '../types/flick';
import { ProfileTagBadge } from './ProfileTagBadge';

interface TagCongratulationsPopupProps {
  event: TagAssignmentEvent | null;
  reducedMotion?: boolean;
  onDismiss: (eventId: string) => void;
}

const CELEBRATION_PARTICLES = [
  { x: -64, y: -42, delay: 0.05, size: 5 },
  { x: 68, y: -38, delay: 0.1, size: 4 },
  { x: -82, y: 12, delay: 0.15, size: 3.5 },
  { x: 84, y: 8, delay: 0.18, size: 4.5 },
  { x: -42, y: 54, delay: 0.12, size: 3.5 },
  { x: 46, y: 50, delay: 0.08, size: 5 },
];

export const TagCongratulationsPopup: React.FC<TagCongratulationsPopupProps> = ({
  event,
  reducedMotion = false,
  onDismiss,
}) => {
  useEffect(() => {
    if (!event) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss(event.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [event, onDismiss]);

  return (
    <AnimatePresence>
      {event && (
        <motion.div
          key={event.id}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.2 }}
          className="fixed inset-0 z-[220] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Congratulations on your new tag"
          onClick={() => onDismiss(event.id)}
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.94, y: 12 }}
            transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-sm rounded-[28px] bg-[#080808] border-[1.5px] border-white/85 p-6 text-center text-white shadow-[0_32px_90px_rgba(0,0,0,0.95)] overflow-hidden"
          >
            {/* Subtle ambient top glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-40 rounded-full opacity-25 blur-3xl"
              style={{ backgroundColor: event.bg_color || '#FFFFFF' }}
            />

            <button
              type="button"
              onClick={() => onDismiss(event.id)}
              aria-label="Close congratulations popup"
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 flex items-center justify-center text-white transition cursor-pointer z-10"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Animated Badge Emblem + Subtle Particles */}
            <div className="relative mx-auto w-20 h-20 flex items-center justify-center mb-4">
              {!reducedMotion &&
                CELEBRATION_PARTICLES.map((p, idx) => (
                  <motion.span
                    key={idx}
                    aria-hidden="true"
                    initial={{ opacity: 0, scale: 0.2, x: 0, y: 0 }}
                    animate={{
                      opacity: [0, 0.9, 0],
                      scale: [0.2, 1, 0.4],
                      x: p.x,
                      y: p.y,
                    }}
                    transition={{
                      duration: 1.6,
                      delay: p.delay,
                      repeat: Infinity,
                      repeatDelay: 1.2,
                      ease: 'easeOut',
                    }}
                    className="pointer-events-none absolute rounded-full"
                    style={{
                      width: p.size,
                      height: p.size,
                      backgroundColor: idx % 2 === 0 ? '#FFFFFF' : event.bg_color || '#FFFFFF',
                    }}
                  />
                ))}

              <motion.div
                initial={reducedMotion ? false : { scale: 0.7, rotate: -10 }}
                animate={
                  reducedMotion
                    ? { scale: 1, rotate: 0 }
                    : { scale: [1, 1.05, 1], rotate: [0, 2, -2, 0] }
                }
                transition={{
                  duration: 2.8,
                  repeat: reducedMotion ? 0 : Infinity,
                  ease: 'easeInOut',
                }}
                className="relative w-16 h-16 rounded-2xl bg-white text-black flex items-center justify-center shadow-[0_0_32px_rgba(255,255,255,0.28)]"
              >
                <Award className="w-8 h-8" />
                <Sparkles className="w-4 h-4 absolute -top-1.5 -right-1.5 text-white drop-shadow" />
              </motion.div>
            </div>

            <h2 className="font-display text-2xl font-extrabold uppercase tracking-wider text-white">
              Congratulations!
            </h2>
            <p className="mt-2 text-xs text-[#D4D4D8] leading-relaxed">
              You have been assigned a new profile tag on FLICK CHAT. It is now visible across your profile, chats, and groups.
            </p>

            {/* Actual Assigned Tag with Exact Custom Colors */}
            <div className="my-5 p-4 rounded-2xl bg-[#111114] border border-white/15 flex items-center justify-center">
              <ProfileTagBadge
                tag={{
                  type: event.tag_type,
                  label: event.tag_label,
                  bgColor: event.bg_color,
                  textColor: event.text_color,
                  iconKey: event.icon_key,
                  showIcon: event.show_icon,
                  colorMode: event.color_mode,
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => onDismiss(event.id)}
              className="w-full min-h-[46px] rounded-2xl bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer"
            >
              Awesome, Got It
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
