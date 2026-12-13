import React from 'react';
import { motion } from 'motion/react';
import { BrandLogo } from './BrandLogo';

interface LoadingSplashProps {
  reducedMotion?: boolean;
  label?: string;
}

const PARTICLES = [
  { left: '42%', top: '54%', px: '-18px', delay: '0s' },
  { left: '56%', top: '52%', px: '20px', delay: '0.3s' },
  { left: '48%', top: '46%', px: '-8px', delay: '0.6s' },
  { left: '53%', top: '58%', px: '14px', delay: '0.9s' },
  { left: '45%', top: '44%', px: '-14px', delay: '1.1s' },
];

export const LoadingSplash: React.FC<LoadingSplashProps> = ({
  reducedMotion = false,
  label,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center px-6 overflow-hidden"
      role="status"
      aria-live="polite"
    >
      {/* Subtle monochrome aura behind logo */}
      <motion.div
        aria-hidden="true"
        initial={reducedMotion ? { opacity: 0.35 } : { opacity: 0, scale: 0.75 }}
        animate={{ opacity: 0.45, scale: 1 }}
        transition={{ duration: reducedMotion ? 0 : 0.75, ease: [0.16, 1, 0.3, 1] }}
        className="absolute w-80 h-80 rounded-full pointer-events-none"
        style={{
          background:
            'radial-gradient(circle, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.03) 45%, transparent 72%)',
        }}
      />

      {/* Subtle floating monochrome light motes */}
      {!reducedMotion &&
        PARTICLES.map((p, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            className="absolute w-1 h-1 rounded-full bg-white/70 fc-particle pointer-events-none"
            style={
              {
                left: p.left,
                top: p.top,
                animationDelay: p.delay,
                '--px': p.px,
              } as React.CSSProperties
            }
          />
        ))}

      {/* Centered FLICK CHAT Emblem + Wordmark */}
      <motion.div
        initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.88 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: reducedMotion ? 0 : 0.55, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex flex-col items-center text-center"
      >
        <div className="p-1.5 rounded-[30px] border border-[#292929] bg-[#0A0A0A]">
          <BrandLogo size="xl" layout="stacked" showWordmark={false} />
        </div>

        <motion.div
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.45, delay: reducedMotion ? 0 : 0.3 }}
          className="mt-5 flex flex-col items-center"
        >
          <span className="font-display text-3xl font-bold tracking-tight flex items-center gap-2">
            <span className="text-white">FLICK</span>
            <span className="inline-block w-2 h-2 rounded-full bg-white/80" />
            <span className="text-[#B3B3B3]">CHAT</span>
          </span>
          <span className="mt-1.5 text-[11px] font-medium tracking-[0.24em] uppercase text-[#777777]">
            Gaming Squad Network
          </span>
          {label && (
            <p className="mt-2.5 text-xs text-[#B3B3B3] tracking-wide">{label}</p>
          )}
        </motion.div>
      </motion.div>
    </div>
  );
};
