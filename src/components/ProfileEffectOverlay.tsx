import React from 'react';
import {
  getProfileEffectMeta,
  PROFILE_EFFECT_IDS,
  type ProfileEffectId,
} from '../data/shopCatalog';

interface ProfileEffectOverlayProps {
  effectId?: string | null;
  animated?: boolean;
  variant?: 'full' | 'compact';
  className?: string;
}

const HERO_SPARKS: Array<{ top: string; left: string; color: string; delay: string }> = [
  { top: '16%', left: '16%', color: '#EF4444', delay: '0s' },
  { top: '22%', left: '84%', color: '#3B82F6', delay: '0.5s' },
  { top: '76%', left: '14%', color: '#3B82F6', delay: '0.9s' },
  { top: '72%', left: '86%', color: '#EF4444', delay: '1.4s' },
  { top: '44%', left: '92%', color: '#F87171', delay: '1.8s' },
  { top: '32%', left: '48%', color: '#60A5FA', delay: '2.2s' },
];

function normalizeEffectId(effectId?: string | null): ProfileEffectId | null {
  const meta = getProfileEffectMeta(effectId);
  if (!meta) return null;
  return (PROFILE_EFFECT_IDS as readonly string[]).includes(meta.id)
    ? (meta.id as ProfileEffectId)
    : null;
}

export const ProfileEffectOverlay: React.FC<ProfileEffectOverlayProps> = ({
  effectId,
  animated = true,
  variant = 'full',
  className = '',
}) => {
  const resolved = normalizeEffectId(effectId);
  if (!resolved || resolved !== '1481391006199971951') return null;

  const isCompact = variant === 'compact';
  const motionClass = animated ? 'fc-effect-animated' : '';

  return (
    <div
      aria-hidden="true"
      data-profile-effect="1481391006199971951"
      className={`pointer-events-none select-none absolute inset-0 overflow-hidden rounded-[inherit] ${motionClass} ${className}`}
    >
      {/* Immersive Full-Screen Edge-to-Edge Crimson & Royal Blue Dual-Tone Hero Vignette */}
      <div
        className="fc-effect-pulse absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 10% 10%, rgba(220,38,38,0.32), transparent 52%), radial-gradient(circle at 90% 90%, rgba(37,99,235,0.32), transparent 55%), radial-gradient(circle at 50% 50%, rgba(15,8,16,0.65), rgba(5,5,7,0.85))',
        }}
      />
      <div className="absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-[#EF4444]/45" />

      {/* Top-Left Web Lattice SVG */}
      <svg
        viewBox="0 0 240 240"
        fill="none"
        className={`fc-hero-web absolute top-0 left-0 ${
          isCompact ? 'w-24 h-24 opacity-70' : 'w-48 sm:w-64 h-48 sm:h-64 opacity-85'
        }`}
      >
        <path d="M0 0 L200 70 M0 0 L150 150 M0 0 L70 200 M0 0 L220 16 M0 0 L16 220" stroke="rgba(248,113,113,0.65)" strokeWidth="1.5" />
        <path d="M55 5 Q48 38 5 55" stroke="rgba(255,255,255,0.55)" strokeWidth="1.3" />
        <path d="M105 10 Q90 82 10 105" stroke="rgba(239,68,68,0.75)" strokeWidth="1.4" />
        <path d="M158 15 Q135 128 15 158" stroke="rgba(59,130,246,0.65)" strokeWidth="1.3" />
        <path d="M210 18 Q175 175 18 210" stroke="rgba(239,68,68,0.5)" strokeWidth="1.2" />
      </svg>

      {/* Bottom-Right Mirrored Web Lattice SVG */}
      <svg
        viewBox="0 0 240 240"
        fill="none"
        className={`fc-hero-web absolute bottom-0 right-0 rotate-180 ${
          isCompact ? 'w-24 h-24 opacity-70' : 'w-48 sm:w-64 h-48 sm:h-64 opacity-85'
        }`}
      >
        <path d="M0 0 L200 70 M0 0 L150 150 M0 0 L70 200 M0 0 L220 16 M0 0 L16 220" stroke="rgba(96,165,250,0.68)" strokeWidth="1.5" />
        <path d="M55 5 Q48 38 5 55" stroke="rgba(255,255,255,0.55)" strokeWidth="1.3" />
        <path d="M105 10 Q90 82 10 105" stroke="rgba(59,130,246,0.78)" strokeWidth="1.4" />
        <path d="M158 15 Q135 128 15 158" stroke="rgba(239,68,68,0.6)" strokeWidth="1.3" />
      </svg>

      {/* Kinetic Diagonal Streaks */}
      {!isCompact && (
        <>
          <span
            className="fc-hero-streak absolute top-[20%] right-[12%] w-24 h-[2.5px] -rotate-45 rounded-full bg-gradient-to-r from-transparent via-[#EF4444] to-white"
          />
          <span
            className="fc-hero-streak absolute bottom-[25%] left-[10%] w-20 h-[2.5px] -rotate-45 rounded-full bg-gradient-to-r from-transparent via-[#3B82F6] to-white"
            style={{ animationDelay: '0.8s' }}
          />
        </>
      )}

      {/* Electric Dual-Tone Spark Nodes */}
      {HERO_SPARKS.slice(0, isCompact ? 3 : 6).map((spark, idx) => (
        <span
          key={idx}
          className="fc-effect-pulse absolute rounded-full"
          style={{
            top: spark.top,
            left: spark.left,
            width: isCompact ? 5 : 7,
            height: isCompact ? 5 : 7,
            backgroundColor: spark.color,
            boxShadow: `0 0 14px ${spark.color}`,
            animationDelay: spark.delay,
          }}
        />
      ))}
    </div>
  );
};
