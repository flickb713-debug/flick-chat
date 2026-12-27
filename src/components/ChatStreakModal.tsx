import React from 'react';
import { Check, Flame, Sparkles, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { dedupeByKey } from '../lib/dedupe';
import type { ChatStreakState } from '../types/flick';

interface StreakFlameBadgeProps {
  streak: ChatStreakState | null;
  reducedMotion?: boolean;
  onClick?: () => void;
}

/**
 * Lightweight animated Flame + Streak counter for DM chat header & conversation cards.
 * - Uses orange flame for days 1–99
 * - Unlocks special radiant purple flame at 100+ consecutive mutual days
 * - Compositor-only transform/opacity animations for smooth 4 GB RAM Android performance
 */
export const StreakFlameBadge: React.FC<StreakFlameBadgeProps> = ({
  streak,
  reducedMotion = false,
  onClick,
}) => {
  const count = streak?.currentStreak ?? 0;
  const isPurple = count >= 100 || Boolean(streak?.isPurple);
  const isActive = count > 0;

  const badgeClasses = `relative min-h-[40px] px-3 rounded-2xl border flex items-center gap-1.5 font-mono-tabular text-xs font-bold transition-colors shrink-0 ${
    onClick ? 'cursor-pointer press-scale ' : ''
  }${
    isPurple
      ? 'bg-purple-950/60 border-purple-400/75 text-purple-200 shadow-[0_0_20px_-4px_rgba(168,85,247,0.75)]'
      : isActive
      ? 'bg-orange-950/45 border-orange-400/65 text-orange-200 shadow-[0_0_16px_-5px_rgba(249,115,22,0.65)]'
      : `bg-[#121216] border-white/15 text-[#9E9EA8]${onClick ? ' hover:border-white/40 hover:text-white' : ''}`
  }`;

  const content = (
    <>
      <motion.span
        aria-hidden="true"
        animate={
          reducedMotion || !isActive
            ? undefined
            : { scale: [1, 1.12, 1], opacity: [0.9, 1, 0.9] }
        }
        transition={
          reducedMotion || !isActive
            ? undefined
            : { repeat: Infinity, duration: 2.1, ease: 'easeInOut' }
        }
        className="inline-flex items-center justify-center will-change-transform"
      >
        <Flame
          className={`w-4 h-4 ${
            isPurple
              ? 'text-purple-400 fill-purple-400/40'
              : isActive
              ? 'text-orange-400 fill-orange-400/40'
              : 'text-[#8F8F99]'
          }`}
        />
      </motion.span>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={count}
          initial={reducedMotion ? false : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: 6 }}
          transition={{ duration: reducedMotion ? 0 : 0.18 }}
          className="leading-none"
        >
          {count}
        </motion.span>
      </AnimatePresence>
    </>
  );

  const label = `Chat streak ${count} days${isPurple ? ' (Purple Milestone)' : ''}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={badgeClasses}
      >
        {content}
      </button>
    );
  }

  return (
    <span aria-label={label} className={badgeClasses}>
      {content}
    </span>
  );
};

interface ChatStreakModalProps {
  open: boolean;
  peerName: string;
  streak: ChatStreakState | null;
  reducedMotion: boolean;
  onClose: () => void;
}

export const ChatStreakModal: React.FC<ChatStreakModalProps> = ({
  open,
  peerName,
  streak,
  reducedMotion,
  onClose,
}) => {
  const count = streak?.currentStreak ?? 0;
  const best = streak?.bestStreak ?? 0;
  const isPurple = count >= 100 || Boolean(streak?.isPurple);
  const daysToPurple = Math.max(0, 100 - count);
  const purpleProgressPct = Math.min(100, Math.round((count / 100) * 100));
  const uniqueHistoryDays = dedupeByKey(streak?.historyDays ?? [], (day) => day.date);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="chat-streak-modal-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={onClose}
        >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Mutual Chat Streak"
          initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
          onClick={(e) => e.stopPropagation()}
          className={`w-full max-w-md rounded-[26px] bg-[#0B0B0B] border-2 p-6 space-y-5 shadow-[0_24px_70px_rgba(0,0,0,0.95)] ${
            isPurple ? 'border-purple-400/80' : 'border-white/70'
          }`}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-[#BDBDBD] font-semibold">
                Mutual Chat Streak
              </p>
              <h2 className="font-display text-lg font-bold text-white mt-0.5">
                You &amp; {peerName}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close streak details"
              className="min-h-[38px] min-w-[38px] rounded-full bg-[#151515] border border-white/30 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Animated Hero Flame */}
          <div
            className={`rounded-[22px] p-5 border text-center space-y-2.5 relative overflow-hidden ${
              isPurple
                ? 'bg-purple-950/30 border-purple-400/50'
                : count > 0
                ? 'bg-orange-950/25 border-orange-400/45'
                : 'bg-[#111111] border-white/20'
            }`}
          >
            <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
              <motion.div
                aria-hidden="true"
                animate={
                  reducedMotion || count === 0
                    ? undefined
                    : { scale: [1, 1.15, 1], opacity: [0.35, 0.75, 0.35] }
                }
                transition={
                  reducedMotion || count === 0
                    ? undefined
                    : { repeat: Infinity, duration: 2.3, ease: 'easeInOut' }
                }
                className={`absolute inset-0 rounded-full will-change-transform ${
                  isPurple
                    ? 'bg-purple-500/25'
                    : count > 0
                    ? 'bg-orange-500/25'
                    : 'bg-white/5'
                }`}
              />
              <Flame
                className={`relative w-11 h-11 ${
                  isPurple
                    ? 'text-purple-400 fill-purple-400/45'
                    : count > 0
                    ? 'text-orange-400 fill-orange-400/45'
                    : 'text-[#71717A]'
                }`}
              />
            </div>

            <div>
              <p className="font-display text-3xl font-bold text-white font-mono-tabular">
                {count} {count === 1 ? 'Day' : 'Days'}
              </p>
              <p className="text-xs text-[#DADADA] mt-0.5">
                {isPurple
                  ? '100-Day Purple Streak Unlocked'
                  : count > 0
                  ? `${daysToPurple} more days to unlock the Purple Streak`
                  : 'Both of you must send at least 1 message today to start'}
              </p>
            </div>

            <div className="pt-1">
              <div className="h-1.5 w-full rounded-full bg-black/60 overflow-hidden border border-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isPurple ? 'bg-purple-400' : 'bg-orange-400'
                  }`}
                  style={{ width: `${purpleProgressPct}%` }}
                />
              </div>
              <p className="text-[11px] text-[#9E9EA8] font-mono-tabular mt-1.5">
                Best Streak: {best} {best === 1 ? 'Day' : 'Days'} · Cutoff: Asia/Karachi
              </p>
            </div>
          </div>

          {/* Today's Mutual Status */}
          <div className="rounded-[20px] bg-[#111111] border border-white/20 p-4 space-y-2.5">
            <p className="text-xs font-bold text-white">
              Today&apos;s Mutual Check ({streak?.todayDate ?? 'Asia/Karachi'})
            </p>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div
                className={`rounded-[16px] p-3 border flex items-center justify-between ${
                  streak?.iSentToday
                    ? 'bg-emerald-950/30 border-emerald-400/50 text-white'
                    : 'bg-[#0B0B0B] border-white/15 text-[#A3A3A3]'
                }`}
              >
                <span className="font-semibold">You</span>
                {streak?.iSentToday ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <span>Pending</span>
                )}
              </div>
              <div
                className={`rounded-[16px] p-3 border flex items-center justify-between ${
                  streak?.peerSentToday
                    ? 'bg-emerald-950/30 border-emerald-400/50 text-white'
                    : 'bg-[#0B0B0B] border-white/15 text-[#A3A3A3]'
                }`}
              >
                <span className="font-semibold truncate pr-1">{peerName}</span>
                {streak?.peerSentToday ? (
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <span className="shrink-0">Pending</span>
                )}
              </div>
            </div>
            {streak?.qualifiedToday && (
              <p className="text-[11px] text-emerald-400 flex items-center gap-1.5 font-medium">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Mutual streak secured for today!</span>
              </p>
            )}
          </div>

          {/* 28-Day Streak History Calendar */}
          {uniqueHistoryDays.length > 0 && (
            <div className="rounded-[20px] bg-[#111111] border border-white/20 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-white">28-Day Activity History</p>
                <p className="text-[11px] text-[#9E9EA8]">Daily mutual log</p>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {uniqueHistoryDays.map((day) => {
                  const partial = !day.qualified && (day.iSent || day.peerSent);
                  const dayNum = day.date.slice(8, 10);
                  const dayIsPurple = (day.streakAfterDay ?? 0) >= 100;
                  return (
                    <div
                      key={day.date}
                      title={`${day.date}: ${
                        day.qualified
                          ? 'Mutual streak day'
                          : partial
                          ? 'One-sided message'
                          : 'No streak activity'
                      }`}
                      className={`h-8 rounded-[10px] border text-[11px] font-mono-tabular font-semibold flex items-center justify-center ${
                        day.qualified
                          ? dayIsPurple
                            ? 'bg-purple-500/30 border-purple-400 text-purple-100'
                            : 'bg-orange-500/30 border-orange-400 text-orange-100'
                          : partial
                          ? 'bg-white/10 border-white/35 text-white'
                          : 'bg-[#080808] border-white/10 text-[#666666]'
                      }`}
                    >
                      {dayNum}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
};
