import React, { useEffect, useId, useRef, useState } from 'react';
import { isSafeMediaUrl } from '../lib/validation';
import type { UserStatus } from '../types/flick';

export type AvatarSizeToken = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'hero';

export interface AnimatedAvatarDecorationProps {
  avatarUrl?: string | null;
  decorationId?: string | null;
  size?: number | AvatarSizeToken;
  fitWithinPx?: number;
  animated?: boolean;
  centerMode?: 'avatar' | 'transparent';
  name?: string;
  shape?: 'circle' | 'rounded';
  status?: UserStatus;
  showStatus?: boolean;
  ring?: boolean;
  className?: string;
}

type DecorationIdKey =
  | 'christmas_wreath'
  | 'frozen_icicles'
  | 'snow_forest'
  | 'cozy_winter'
  | 'snow_queen'
  | 'frozen_glass'
  | 'snowman_party'
  | 'inferno_aura'
  | 'thunder_soul'
  | 'angel_wings'
  | 'sakura_dream'
  | 'frost_phantom'
  | 'divine_crown'
  | 'galaxy_soul'
  | 'dragon_spirit'
  | 'cyber_phantom';

interface DecorationFrameConfig {
  id: DecorationIdKey;
  imageUrl: string;
  label: string;
  overlayScale: number;
  offsetXPct: number;
  offsetYPct: number;
  innerCutoutPct: number;
  animClass: string;
  motionClass: string;
}

const DECORATION_FRAME_MAP: Record<DecorationIdKey, DecorationFrameConfig> = {
  christmas_wreath: {
    id: 'christmas_wreath',
    imageUrl: '/assets/decorations/christmas_wreath.png',
    label: 'Christmas Wreath',
    overlayScale: 1.54,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 65,
    animClass: 'fc-dec-anim-wreath',
    motionClass: 'fc-dec-motion-wreath',
  },
  frozen_icicles: {
    id: 'frozen_icicles',
    imageUrl: '/assets/decorations/frozen_icicles.png',
    label: 'Frozen Icicles',
    overlayScale: 1.98,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 50,
    animClass: 'fc-dec-anim-icicles',
    motionClass: 'fc-dec-motion-icicles',
  },
  snow_forest: {
    id: 'snow_forest',
    imageUrl: '/assets/decorations/snow_forest.png',
    label: 'Snow Forest',
    overlayScale: 1.76,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 56,
    animClass: 'fc-dec-anim-forest',
    motionClass: 'fc-dec-motion-forest',
  },
  cozy_winter: {
    id: 'cozy_winter',
    imageUrl: '/assets/decorations/cozy_winter.png',
    label: 'Cozy Winter',
    overlayScale: 2.15,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 46,
    animClass: 'fc-dec-anim-cozy',
    motionClass: 'fc-dec-motion-cozy',
  },
  snow_queen: {
    id: 'snow_queen',
    imageUrl: '/assets/decorations/snow_queen.png',
    label: 'Snow Queen',
    overlayScale: 1.78,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 56,
    animClass: 'fc-dec-anim-snowqueen',
    motionClass: 'fc-dec-motion-snowqueen',
  },
  frozen_glass: {
    id: 'frozen_glass',
    imageUrl: '/assets/decorations/frozen_glass.png',
    label: 'Frozen Glass',
    overlayScale: 1.6,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 62,
    animClass: 'fc-dec-anim-frozenglass',
    motionClass: 'fc-dec-motion-frozenglass',
  },
  snowman_party: {
    id: 'snowman_party',
    imageUrl: '/assets/decorations/snowman_party.png',
    label: 'Snowman Party',
    overlayScale: 1.46,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 68,
    animClass: 'fc-dec-anim-snowman',
    motionClass: 'fc-dec-motion-snowman',
  },
  inferno_aura: {
    id: 'inferno_aura',
    imageUrl: '/assets/decorations/inferno_aura.png',
    label: 'Inferno Aura',
    overlayScale: 2.48,
    offsetXPct: 0,
    offsetYPct: 1.8,
    innerCutoutPct: 39,
    animClass: 'fc-dec-anim-inferno',
    motionClass: 'fc-dec-motion-inferno',
  },
  thunder_soul: {
    id: 'thunder_soul',
    imageUrl: '/assets/decorations/thunder_soul.png',
    label: 'Thunder Soul',
    overlayScale: 1.54,
    offsetXPct: -3.2,
    offsetYPct: 0,
    innerCutoutPct: 65,
    animClass: 'fc-dec-anim-thunder',
    motionClass: 'fc-dec-motion-thunder',
  },
  angel_wings: {
    id: 'angel_wings',
    imageUrl: '/assets/decorations/angel_wings.png',
    label: 'Angel Wings',
    overlayScale: 1.86,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 54,
    animClass: 'fc-dec-anim-angel',
    motionClass: 'fc-dec-motion-angel',
  },
  sakura_dream: {
    id: 'sakura_dream',
    imageUrl: '/assets/decorations/sakura_dream.png',
    label: 'Sakura Dream',
    overlayScale: 1.5,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 66,
    animClass: 'fc-dec-anim-sakura',
    motionClass: 'fc-dec-motion-sakura',
  },
  frost_phantom: {
    id: 'frost_phantom',
    imageUrl: '/assets/decorations/frost_phantom.png',
    label: 'Frost Phantom',
    overlayScale: 1.65,
    offsetXPct: -0.1,
    offsetYPct: 0,
    innerCutoutPct: 60,
    animClass: 'fc-dec-anim-frost',
    motionClass: 'fc-dec-motion-frost',
  },
  divine_crown: {
    id: 'divine_crown',
    imageUrl: '/assets/decorations/divine_crown.png',
    label: 'Divine Crown',
    overlayScale: 2.45,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 39,
    animClass: 'fc-dec-anim-crown',
    motionClass: 'fc-dec-motion-crown',
  },
  galaxy_soul: {
    id: 'galaxy_soul',
    imageUrl: '/assets/decorations/galaxy_soul.png',
    label: 'Galaxy Soul',
    overlayScale: 1.44,
    offsetXPct: -1.2,
    offsetYPct: 0.8,
    innerCutoutPct: 69,
    animClass: 'fc-dec-anim-galaxy',
    motionClass: 'fc-dec-motion-galaxy',
  },
  dragon_spirit: {
    id: 'dragon_spirit',
    imageUrl: '/assets/decorations/dragon_spirit.png',
    label: 'Dragon Spirit',
    overlayScale: 1.94,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 51,
    animClass: 'fc-dec-anim-dragon',
    motionClass: 'fc-dec-motion-dragon',
  },
  cyber_phantom: {
    id: 'cyber_phantom',
    imageUrl: '/assets/decorations/cyber_phantom.png',
    label: 'Cyber Phantom',
    overlayScale: 2.12,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 47,
    animClass: 'fc-dec-anim-cyber',
    motionClass: 'fc-dec-motion-cyber',
  },
};

export function isSupportedDecorationId(decorationId?: string | null): boolean {
  if (!decorationId) return false;
  return Object.prototype.hasOwnProperty.call(DECORATION_FRAME_MAP, decorationId.trim());
}

const TOKEN_TO_PX: Record<AvatarSizeToken, number> = {
  xs: 28,
  sm: 36,
  md: 44,
  lg: 56,
  xl: 80,
  '2xl': 116,
  hero: 156,
};

const STATUS_COLOR: Record<UserStatus, string> = {
  online: 'bg-white',
  away: 'bg-[#B3B3B3]',
  dnd: 'bg-[#FF3333]',
  offline: 'bg-[#525252]',
};

function resolveSizePx(size: number | AvatarSizeToken | undefined): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    return Math.round(size);
  }
  if (typeof size === 'string' && size in TOKEN_TO_PX) {
    return TOKEN_TO_PX[size as AvatarSizeToken];
  }
  return TOKEN_TO_PX.md;
}

const ICICLE_SHARDS: Array<{
  top: string;
  left: string;
  sx: string;
  sy: string;
  sr: string;
  w: number;
  h: number;
  clip: string;
  delay: string;
}> = [
  { top: '6%', left: '44%', sx: '-10px', sy: '-32px', sr: '-115deg', w: 9, h: 15, clip: 'polygon(50% 0%, 100% 65%, 35% 100%, 0% 45%)', delay: '0s' },
  { top: '12%', left: '66%', sx: '24px', sy: '-26px', sr: '95deg', w: 10, h: 12, clip: 'polygon(15% 0%, 100% 25%, 70% 100%, 0% 70%)', delay: '0.03s' },
  { top: '26%', left: '80%', sx: '34px', sy: '-14px', sr: '140deg', w: 8, h: 14, clip: 'polygon(40% 0%, 100% 35%, 65% 100%, 0% 60%)', delay: '0.05s' },
  { top: '46%', left: '84%', sx: '36px', sy: '4px', sr: '175deg', w: 9, h: 11, clip: 'polygon(50% 0%, 100% 40%, 60% 100%, 0% 55%)', delay: '0.02s' },
  { top: '68%', left: '78%', sx: '28px', sy: '24px', sr: '120deg', w: 10, h: 13, clip: 'polygon(20% 0%, 100% 30%, 80% 100%, 0% 80%)', delay: '0.06s' },
  { top: '80%', left: '60%', sx: '14px', sy: '34px', sr: '-145deg', w: 8, h: 14, clip: 'polygon(50% 0%, 100% 50%, 40% 100%, 0% 35%)', delay: '0.04s' },
  { top: '82%', left: '38%', sx: '-12px', sy: '35px', sr: '160deg', w: 10, h: 12, clip: 'polygon(30% 0%, 100% 45%, 70% 100%, 0% 65%)', delay: '0.01s' },
  { top: '70%', left: '16%', sx: '-28px', sy: '22px', sr: '-130deg', w: 9, h: 14, clip: 'polygon(50% 0%, 100% 60%, 35% 100%, 0% 40%)', delay: '0.05s' },
  { top: '48%', left: '8%', sx: '-36px', sy: '2px', sr: '-165deg', w: 8, h: 13, clip: 'polygon(10% 15%, 95% 0%, 80% 100%, 0% 65%)', delay: '0.02s' },
  { top: '26%', left: '12%', sx: '-32px', sy: '-16px', sr: '110deg', w: 10, h: 11, clip: 'polygon(55% 0%, 100% 55%, 45% 100%, 0% 50%)', delay: '0.07s' },
  { top: '12%', left: '26%', sx: '-22px', sy: '-28px', sr: '-95deg', w: 8, h: 14, clip: 'polygon(25% 0%, 100% 40%, 60% 100%, 0% 70%)', delay: '0.03s' },
  { top: '18%', left: '54%', sx: '12px', sy: '-34px', sr: '135deg', w: 7, h: 10, clip: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)', delay: '0.06s' },
];

const GLASS_SHARDS: Array<{
  top: string;
  left: string;
  sx: string;
  sy: string;
  sr: string;
  w: number;
  h: number;
  clip: string;
  delay: string;
}> = [
  { top: '8%', left: '34%', sx: '-18px', sy: '-34px', sr: '-150deg', w: 12, h: 9, clip: 'polygon(0% 20%, 85% 0%, 100% 85%, 25% 100%)', delay: '0s' },
  { top: '8%', left: '58%', sx: '20px', sy: '-34px', sr: '165deg', w: 11, h: 10, clip: 'polygon(20% 0%, 100% 35%, 70% 100%, 0% 70%)', delay: '0.03s' },
  { top: '18%', left: '76%', sx: '32px', sy: '-22px', sr: '120deg', w: 10, h: 13, clip: 'polygon(50% 0%, 100% 60%, 30% 100%, 0% 35%)', delay: '0.05s' },
  { top: '34%', left: '84%', sx: '38px', sy: '-6px', sr: '-125deg', w: 11, h: 11, clip: 'polygon(0% 0%, 100% 45%, 65% 100%, 15% 80%)', delay: '0.02s' },
  { top: '54%', left: '83%', sx: '38px', sy: '14px', sr: '145deg', w: 12, h: 9, clip: 'polygon(15% 0%, 100% 20%, 80% 100%, 0% 75%)', delay: '0.06s' },
  { top: '72%', left: '72%', sx: '28px', sy: '30px', sr: '-160deg', w: 10, h: 12, clip: 'polygon(50% 0%, 100% 40%, 60% 100%, 0% 65%)', delay: '0.04s' },
  { top: '82%', left: '52%', sx: '10px', sy: '38px', sr: '175deg', w: 13, h: 9, clip: 'polygon(0% 15%, 90% 0%, 100% 85%, 20% 100%)', delay: '0.01s' },
  { top: '80%', left: '30%', sx: '-16px', sy: '36px', sr: '-135deg', w: 10, h: 12, clip: 'polygon(40% 0%, 100% 50%, 50% 100%, 0% 55%)', delay: '0.05s' },
  { top: '66%', left: '12%', sx: '-32px', sy: '24px', sr: '140deg', w: 11, h: 10, clip: 'polygon(10% 0%, 100% 35%, 75% 100%, 0% 70%)', delay: '0.03s' },
  { top: '48%', left: '6%', sx: '-40px', sy: '4px', sr: '-170deg', w: 12, h: 9, clip: 'polygon(0% 25%, 95% 0%, 85% 95%, 15% 100%)', delay: '0.02s' },
  { top: '28%', left: '10%', sx: '-36px', sy: '-16px', sr: '155deg', w: 10, h: 13, clip: 'polygon(45% 0%, 100% 45%, 55% 100%, 0% 60%)', delay: '0.06s' },
  { top: '14%', left: '20%', sx: '-26px', sy: '-28px', sr: '-110deg', w: 11, h: 9, clip: 'polygon(20% 0%, 100% 25%, 70% 100%, 0% 80%)', delay: '0.04s' },
  { top: '38%', left: '12%', sx: '-30px', sy: '-4px', sr: '95deg', w: 8, h: 8, clip: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)', delay: '0.07s' },
  { top: '60%', left: '78%', sx: '30px', sy: '18px', sr: '-95deg', w: 8, h: 8, clip: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)', delay: '0.08s' },
];

const DecorationAmbientLayer: React.FC<{
  config: DecorationFrameConfig;
}> = ({ config }) => {
  const rawUid = useId();
  const uid = rawUid.replace(/:/g, '');
  const sqGownId = `sqGown-${uid}`;
  const sqCapeId = `sqCape-${uid}`;
  const ringMask = `radial-gradient(closest-side circle, transparent 0% ${config.innerCutoutPct}%, black ${config.innerCutoutPct + 3}% 88%, transparent 99%)`;

  switch (config.id) {
    case 'christmas_wreath':
      return (
        <>
          <span
            className="fc-fx-wreath-halo absolute inset-0 rounded-full pointer-events-none"
            style={{
              WebkitMaskImage: ringMask,
              maskImage: ringMask,
            }}
          />
          <span className="fc-fx-wreath-bulb fc-fx-wreath-bulb-1" />
          <span className="fc-fx-wreath-bulb fc-fx-wreath-bulb-2" />
          <span className="fc-fx-wreath-bulb fc-fx-wreath-bulb-3" />
          <span className="fc-fx-wreath-bulb fc-fx-wreath-bulb-4" />
          <span className="fc-fx-wreath-bulb fc-fx-wreath-bulb-5" />
          <span className="fc-fx-wreath-bulb fc-fx-wreath-bulb-6" />
        </>
      );

    case 'frozen_icicles':
      return (
        <>
          <svg
            viewBox="0 0 100 100"
            className="fc-fx-icicle-cracks absolute inset-0 w-full h-full pointer-events-none"
            style={{ WebkitMaskImage: ringMask, maskImage: ringMask }}
            fill="none"
          >
            <path d="M50 4 L47 16 L54 22 M47 16 L36 18 M78 16 L69 24 L74 34 M93 48 L80 46 L76 55 M76 82 L67 73 L59 77 M24 84 L32 74 L41 79 M8 50 L20 52 L24 41 M21 19 L30 27 L25 35" stroke="#e0f2fe" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M50 4 L47 16 L54 22 M78 16 L69 24 M93 48 L80 46 M76 82 L67 73 M24 84 L32 74 M8 50 L20 52 M21 19 L30 27" stroke="#ffffff" strokeWidth="0.65" strokeLinecap="round" opacity="0.95" />
          </svg>
          {ICICLE_SHARDS.map((s, i) => (
            <span
              key={i}
              className="fc-fx-icicle-shard"
              style={
                {
                  top: s.top,
                  left: s.left,
                  width: s.w,
                  height: s.h,
                  clipPath: s.clip,
                  animationDelay: s.delay,
                  '--sx': s.sx,
                  '--sy': s.sy,
                  '--sr': s.sr,
                } as React.CSSProperties
              }
            />
          ))}
          <span className="fc-fx-snow fc-fx-snow-1" />
          <span className="fc-fx-snow fc-fx-snow-2" />
          <span className="fc-fx-ice fc-fx-ice-1" />
        </>
      );

    case 'snow_forest':
      return (
        <>
          <span
            className="fc-fx-forest-dusk absolute inset-0 rounded-full pointer-events-none"
            style={{ WebkitMaskImage: ringMask, maskImage: ringMask }}
          />
          <span
            className="fc-fx-forest-fog fc-fx-forest-fog-a absolute inset-0 rounded-full pointer-events-none"
            style={{ WebkitMaskImage: ringMask, maskImage: ringMask }}
          />
          <span
            className="fc-fx-forest-fog fc-fx-forest-fog-b absolute inset-0 rounded-full pointer-events-none"
            style={{ WebkitMaskImage: ringMask, maskImage: ringMask }}
          />
          <span
            className="fc-fx-forest-flash absolute inset-0 rounded-full pointer-events-none"
            style={{ WebkitMaskImage: ringMask, maskImage: ringMask }}
          />
          <span className="fc-fx-snow fc-fx-snow-1" />
          <span className="fc-fx-snow fc-fx-snow-2" />
          <span className="fc-fx-snow fc-fx-snow-3" />
          <span className="fc-fx-snow fc-fx-snow-4" />
        </>
      );

    case 'cozy_winter':
      return (
        <>
          <div className="fc-fx-cozy-orbit absolute inset-0 pointer-events-none">
            {/* Knitted Red Stocking / Sock (top) */}
            <div className="fc-fx-cozy-item" style={{ top: '2%', left: '50%' }}>
              <svg viewBox="0 0 24 24" className="fc-fx-cozy-svg" fill="none">
                <path d="M9 3h6v9c0 2.5 3.5 3 3.5 6 0 2.1-1.7 3.5-4.3 3.5H10C7.8 21.5 6.5 20 6.5 18c0-1.9 1.1-3.3 2.5-4.2V3Z" fill="#ef4444" stroke="#ffffff" strokeWidth="1.2" />
                <rect x="7.8" y="2.5" width="8.4" height="3.6" rx="1.5" fill="#ffffff" />
                <path d="M9 11h6M8 17.5h8.5" stroke="#fecaca" strokeWidth="1.1" strokeLinecap="round" />
              </svg>
            </div>
            {/* Warm Blue Winter Mitten / Glove (upper-right) */}
            <div className="fc-fx-cozy-item" style={{ top: '31%', left: '95%' }}>
              <svg viewBox="0 0 24 24" className="fc-fx-cozy-svg" fill="none">
                <path d="M8 10.5C8 6.9 10.1 4.5 13 4.5s5 2.4 5 6v5.2c0 1.4-1.1 2.5-2.5 2.5h-5c-1.4 0-2.5-1.1-2.5-2.5v-1.8l-2.3-1.4c-.9-.6-1.1-1.8-.5-2.6.6-.8 1.7-1 2.6-.4L8 10.5Z" fill="#38bdf8" stroke="#ffffff" strokeWidth="1.2" />
                <rect x="7.8" y="16.5" width="10.4" height="3.5" rx="1.4" fill="#e0f2fe" />
              </svg>
            </div>
            {/* Cozy Striped Sock (bottom-right) */}
            <div className="fc-fx-cozy-item" style={{ top: '87%', left: '78%' }}>
              <svg viewBox="0 0 24 24" className="fc-fx-cozy-svg" fill="none">
                <path d="M9 3h6v9c0 2.5 3.5 3 3.5 6 0 2.1-1.7 3.5-4.3 3.5H10C7.8 21.5 6.5 20 6.5 18c0-1.9 1.1-3.3 2.5-4.2V3Z" fill="#f472b6" stroke="#ffffff" strokeWidth="1.2" />
                <rect x="7.8" y="2.5" width="8.4" height="3.6" rx="1.5" fill="#ffffff" />
                <path d="M9 9.5h6M9 13h6" stroke="#ffffff" strokeWidth="1.15" strokeLinecap="round" />
              </svg>
            </div>
            {/* Winter Pom-Pom Beanie (bottom-left) */}
            <div className="fc-fx-cozy-item" style={{ top: '87%', left: '22%' }}>
              <svg viewBox="0 0 24 24" className="fc-fx-cozy-svg" fill="none">
                <circle cx="12" cy="4.5" r="2.2" fill="#ffffff" />
                <path d="M5.5 15.5a6.5 6.5 0 0 1 13 0v1.2h-13v-1.2Z" fill="#fbbf24" stroke="#ffffff" strokeWidth="1.15" />
                <rect x="4.5" y="15.8" width="15" height="3.8" rx="1.8" fill="#fef3c7" stroke="#ffffff" strokeWidth="1" />
              </svg>
            </div>
            {/* Knitted Scarf Bow (upper-left) */}
            <div className="fc-fx-cozy-item" style={{ top: '31%', left: '5%' }}>
              <svg viewBox="0 0 24 24" className="fc-fx-cozy-svg" fill="none">
                <rect x="4.5" y="6.5" width="15" height="4.8" rx="2.4" fill="#10b981" stroke="#ffffff" strokeWidth="1.15" />
                <path d="M9.5 11.2h3.4l-1 8.5-2.6-1.2.2-7.3ZM13.2 11.2h3.3l1.2 7.2-2.7 1.1-1.8-8.3Z" fill="#059669" stroke="#ffffff" strokeWidth="1" />
              </svg>
            </div>
          </div>
          <span className="fc-fx-snow fc-fx-snow-2" />
          <span className="fc-fx-snow fc-fx-snow-4" />
        </>
      );

    case 'snow_queen':
      return (
        <>
          <div className="fc-fx-queen-track absolute left-0 right-0 bottom-[-4%] h-[42%] overflow-visible pointer-events-none">
            <div className="fc-fx-queen-walker">
              <div className="fc-fx-queen-step">
                <svg viewBox="0 0 42 54" className="w-full h-full drop-shadow-[0_0_8px_rgba(186,230,253,0.95)]" fill="none">
                  {/* Flowing Icy Cape */}
                  <path
                    className="fc-fx-queen-cape"
                    d="M19 16 C12 20, 6 31, 3 47 C9 46, 15 47, 21 44 L22 18 Z"
                    fill={`url(#${sqCapeId})`}
                    opacity="0.9"
                  />
                  {/* Regal Ice Crown */}
                  <path d="M18 9 L20 3.5 L22.5 7 L25 3 L26.5 9 Z" fill="#f0f9ff" stroke="#7dd3fc" strokeWidth="0.7" />
                  {/* Head & Silver Hair */}
                  <circle cx="22.5" cy="11.5" r="3.6" fill="#f8fafc" />
                  <path d="M19 11 C18 15, 16.5 18, 15 21 C18.5 19, 20 16, 20.5 13 Z" fill="#e0f2fe" />
                  {/* Gown Bodice & Sweeping Skirt */}
                  <path
                    d="M19.5 15.5 L25.5 15.5 L27.5 27 C30 35, 32 43, 33 50 L13 50 C14.5 42, 16.5 34, 18.5 27 Z"
                    fill={`url(#${sqGownId})`}
                    stroke="#ffffff"
                    strokeWidth="0.85"
                  />
                  {/* Frost Trim Hem */}
                  <path d="M13 49 Q23 51.5 33 49" stroke="#e0f2fe" strokeWidth="1.4" strokeLinecap="round" />
                  {/* Raised Arm & Crystal Wand */}
                  <path d="M24.8 18 L32 14.5" stroke="#f0f9ff" strokeWidth="1.6" strokeLinecap="round" />
                  <path d="M32 14.5 L36.5 10" stroke="#7dd3fc" strokeWidth="1.1" strokeLinecap="round" />
                  <circle cx="37" cy="9.5" r="2.2" fill="#ffffff" />
                  <defs>
                    <linearGradient id={sqGownId} x1="15" y1="15" x2="32" y2="50" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#ffffff" />
                      <stop offset="48%" stopColor="#bae6fd" />
                      <stop offset="100%" stopColor="#38bdf8" />
                    </linearGradient>
                    <linearGradient id={sqCapeId} x1="6" y1="18" x2="21" y2="48" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.92" />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.45" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>
              <span className="fc-fx-queen-trail fc-fx-queen-trail-1" />
              <span className="fc-fx-queen-trail fc-fx-queen-trail-2" />
              <span className="fc-fx-queen-trail fc-fx-queen-trail-3" />
            </div>
          </div>
          <span className="fc-fx-ice fc-fx-ice-1" />
          <span className="fc-fx-ice fc-fx-ice-2" />
          <span className="fc-fx-snow fc-fx-snow-3" />
          <span className="fc-fx-ice fc-fx-ice-4" />
        </>
      );

    case 'frozen_glass':
      return (
        <>
          <span
            className="absolute inset-0 rounded-full overflow-hidden pointer-events-none"
            style={{ WebkitMaskImage: ringMask, maskImage: ringMask }}
          >
            <span className="fc-fx-ice-shimmer" />
          </span>
          <svg
            viewBox="0 0 100 100"
            className="fc-fx-glass-cracks absolute inset-0 w-full h-full pointer-events-none"
            style={{ WebkitMaskImage: ringMask, maskImage: ringMask }}
            fill="none"
          >
            <path d="M50 3 L52 15 L44 21 M52 15 L63 19 M84 20 L74 28 L80 39 M74 28 L66 23 M96 52 L83 50 L79 62 M82 81 L71 71 L62 76 M49 97 L47 84 L57 79 M16 79 L27 72 L24 61 M5 46 L19 48 L22 37 M19 20 L29 29 L38 22" stroke="#f0f9ff" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M50 3 L52 15 M84 20 L74 28 M96 52 L83 50 M82 81 L71 71 M49 97 L47 84 M16 79 L27 72 M5 46 L19 48 M19 20 L29 29" stroke="#93c5fd" strokeWidth="0.65" opacity="0.9" />
          </svg>
          {GLASS_SHARDS.map((s, i) => (
            <span
              key={i}
              className="fc-fx-glass-shard"
              style={
                {
                  top: s.top,
                  left: s.left,
                  width: s.w,
                  height: s.h,
                  clipPath: s.clip,
                  animationDelay: s.delay,
                  '--sx': s.sx,
                  '--sy': s.sy,
                  '--sr': s.sr,
                } as React.CSSProperties
              }
            />
          ))}
        </>
      );

    case 'snowman_party':
      return (
        <>
          <div className="fc-fx-snowman-trio absolute left-1/2 -translate-x-1/2 bottom-[-5%] flex items-end justify-center gap-0.5 pointer-events-none">
            {/* Left Snowman (Red Beanie) */}
            <div className="fc-fx-party-man fc-fx-party-man-1">
              <svg viewBox="0 0 28 34" className="w-full h-full drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]" fill="none">
                <line x1="7" y1="18" x2="2" y2="12" stroke="#92400e" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="21" y1="18" x2="26" y2="12" stroke="#92400e" strokeWidth="1.4" strokeLinecap="round" />
                <circle cx="14" cy="24" r="7.5" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.8" />
                <circle cx="14" cy="13.5" r="5.2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.8" />
                <rect x="9.5" y="17.2" width="9" height="2.6" rx="1.2" fill="#ef4444" />
                <path d="M9.2 10a5 5 0 0 1 9.6 0Z" fill="#ef4444" />
                <circle cx="14" cy="5.2" r="1.5" fill="#ffffff" />
                <circle cx="12.2" cy="12.8" r="0.8" fill="#0f172a" />
                <circle cx="15.8" cy="12.8" r="0.8" fill="#0f172a" />
                <path d="M14 14l4 1-4 1Z" fill="#f97316" />
                <circle cx="14" cy="22.5" r="0.9" fill="#0f172a" />
                <circle cx="14" cy="26" r="0.9" fill="#0f172a" />
              </svg>
            </div>
            {/* Center Snowman (Top Hat) */}
            <div className="fc-fx-party-man fc-fx-party-man-2">
              <svg viewBox="0 0 28 36" className="w-full h-full drop-shadow-[0_2px_5px_rgba(0,0,0,0.5)]" fill="none">
                <line x1="7" y1="20" x2="1.5" y2="13" stroke="#92400e" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="21" y1="20" x2="26.5" y2="13" stroke="#92400e" strokeWidth="1.5" strokeLinecap="round" />
                <circle cx="14" cy="26" r="8" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.8" />
                <circle cx="14" cy="15" r="5.5" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.8" />
                <rect x="9" y="19" width="10" height="2.8" rx="1.2" fill="#38bdf8" />
                <rect x="16" y="21" width="2.4" height="5" rx="0.9" fill="#0284c7" />
                <rect x="8.2" y="9" width="11.6" height="2" rx="0.8" fill="#0f172a" />
                <rect x="10.2" y="2.8" width="7.6" height="6.8" rx="1" fill="#1e293b" />
                <rect x="10.2" y="7.5" width="7.6" height="1.4" fill="#ef4444" />
                <circle cx="12.1" cy="14.2" r="0.85" fill="#0f172a" />
                <circle cx="15.9" cy="14.2" r="0.85" fill="#0f172a" />
                <path d="M14 15.5l4.4 1-4.4 1Z" fill="#f97316" />
                <circle cx="14" cy="24.5" r="0.95" fill="#0f172a" />
                <circle cx="14" cy="28" r="0.95" fill="#0f172a" />
              </svg>
            </div>
            {/* Right Snowman (Emerald Scarf) */}
            <div className="fc-fx-party-man fc-fx-party-man-3">
              <svg viewBox="0 0 28 34" className="w-full h-full drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]" fill="none">
                <line x1="7" y1="18" x2="2" y2="12" stroke="#92400e" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="21" y1="18" x2="26" y2="12" stroke="#92400e" strokeWidth="1.4" strokeLinecap="round" />
                <circle cx="14" cy="24" r="7.5" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.8" />
                <circle cx="14" cy="13.5" r="5.2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.8" />
                <rect x="9.5" y="17.2" width="9" height="2.6" rx="1.2" fill="#10b981" />
                <path d="M9.2 10a5 5 0 0 1 9.6 0Z" fill="#2563eb" />
                <circle cx="14" cy="5.2" r="1.5" fill="#e0f2fe" />
                <circle cx="12.2" cy="12.8" r="0.8" fill="#0f172a" />
                <circle cx="15.8" cy="12.8" r="0.8" fill="#0f172a" />
                <path d="M14 14l4 1-4 1Z" fill="#f97316" />
                <circle cx="14" cy="22.5" r="0.9" fill="#0f172a" />
                <circle cx="14" cy="26" r="0.9" fill="#0f172a" />
              </svg>
            </div>
            <span className="fc-fx-party-confetti fc-fx-party-confetti-1" />
            <span className="fc-fx-party-confetti fc-fx-party-confetti-2" />
            <span className="fc-fx-party-confetti fc-fx-party-confetti-3" />
            <span className="fc-fx-party-confetti fc-fx-party-confetti-4" />
          </div>
          <span className="fc-fx-snow fc-fx-snow-1" />
          <span className="fc-fx-snow fc-fx-snow-3" />
        </>
      );

    case 'inferno_aura':
      return (
        <>
          <span className="fc-fx-ember fc-fx-ember-1" />
          <span className="fc-fx-ember fc-fx-ember-2" />
          <span className="fc-fx-ember fc-fx-ember-3" />
          <span className="fc-fx-ember fc-fx-ember-4" />
        </>
      );

    case 'thunder_soul':
      return (
        <>
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-1" />
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-2" />
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-3" />
        </>
      );

    case 'angel_wings':
      return (
        <>
          <span className="fc-fx-mote fc-fx-mote-1" />
          <span className="fc-fx-mote fc-fx-mote-2" />
          <span className="fc-fx-mote fc-fx-mote-3" />
          <span className="fc-fx-mote fc-fx-mote-4" />
        </>
      );

    case 'sakura_dream':
      return (
        <>
          <span className="fc-fx-petal fc-fx-petal-1" />
          <span className="fc-fx-petal fc-fx-petal-2" />
          <span className="fc-fx-petal fc-fx-petal-3" />
          <span className="fc-fx-petal fc-fx-petal-4" />
        </>
      );

    case 'frost_phantom':
      return (
        <>
          <span className="fc-fx-ice fc-fx-ice-1" />
          <span className="fc-fx-ice fc-fx-ice-2" />
          <span className="fc-fx-ice fc-fx-ice-3" />
          <span className="fc-fx-ice fc-fx-ice-4" />
        </>
      );

    case 'divine_crown':
      return (
        <span
          className="absolute inset-0 rounded-full overflow-hidden pointer-events-none"
          style={{
            WebkitMaskImage: ringMask,
            maskImage: ringMask,
          }}
        >
          <span className="fc-fx-crown-shimmer" />
        </span>
      );

    case 'galaxy_soul':
      return (
        <span className="absolute inset-0 pointer-events-none fc-fx-galaxy-orbit">
          <span className="fc-fx-star fc-fx-star-1" />
          <span className="fc-fx-star fc-fx-star-2" />
          <span className="fc-fx-star fc-fx-star-3" />
          <span className="fc-fx-star fc-fx-star-4" />
        </span>
      );

    case 'dragon_spirit':
      return (
        <>
          <span className="fc-fx-chi-orb fc-fx-chi-orb-1" />
          <span className="fc-fx-chi-orb fc-fx-chi-orb-2" />
          <span className="fc-fx-chi-orb fc-fx-chi-orb-3" />
        </>
      );

    case 'cyber_phantom':
      return (
        <span
          className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none"
          style={{
            WebkitMaskImage: ringMask,
            maskImage: ringMask,
          }}
        >
          <span className="fc-fx-cyber-scan" />
        </span>
      );

    default:
      return null;
  }
};

const loadedDecoratedAvatarCache = new Set<string>();

export const AnimatedAvatarDecoration: React.FC<AnimatedAvatarDecorationProps> = ({
  avatarUrl,
  decorationId,
  size = 'md',
  fitWithinPx,
  animated = true,
  centerMode = 'avatar',
  name = 'Player',
  shape = 'circle',
  status,
  showStatus = false,
  ring = false,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(() =>
    Boolean(centerMode !== 'transparent' && avatarUrl && isSafeMediaUrl(avatarUrl) && loadedDecoratedAvatarCache.has(avatarUrl))
  );
  const [inViewport, setInViewport] = useState(true);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const requestedPx = resolveSizePx(size);
  const normalizedDecId = (decorationId ?? '').trim();
  const frameConfig = isSupportedDecorationId(normalizedDecId)
    ? DECORATION_FRAME_MAP[normalizedDecId as DecorationIdKey]
    : null;
  const hasDecoration = frameConfig !== null;
  const isTransparentCenter = centerMode === 'transparent';
  const safeSrc = !isTransparentCenter && !failed && isSafeMediaUrl(avatarUrl) ? avatarUrl! : null;

  const rawOverlay = frameConfig ? requestedPx * frameConfig.overlayScale : requestedPx;
  const fitRatio =
    fitWithinPx && rawOverlay > fitWithinPx ? fitWithinPx / rawOverlay : 1;
  const px = Math.max(24, Math.round(requestedPx * fitRatio));
  const overlaySize = frameConfig ? Math.round(px * frameConfig.overlayScale) : Math.round(px * 1.5);

  useEffect(() => {
    setFailed(false);
    setLoaded(Boolean(avatarUrl && isSafeMediaUrl(avatarUrl) && loadedDecoratedAvatarCache.has(avatarUrl)));
  }, [avatarUrl]);

  useEffect(() => {
    const img = imgRef.current;
    if (safeSrc && img && img.complete && img.naturalWidth > 0) {
      loadedDecoratedAvatarCache.add(safeSrc);
      setLoaded(true);
    }
  }, [safeSrc]);

  useEffect(() => {
    if (!animated || !hasDecoration || typeof IntersectionObserver === 'undefined') return;
    const node = containerRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInViewport(entry.isIntersecting);
      },
      { rootMargin: '80px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [animated, hasDecoration]);

  const initials = (name || 'F')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const useCircle = hasDecoration || shape === 'circle';
  const radiusClass = useCircle ? 'rounded-full' : 'rounded-xl';
  const fontSize = Math.max(10, Math.round(px * 0.34));
  const statusSize = Math.max(10, Math.min(18, Math.round(px * 0.25)));
  const animStateClass = animated
    ? inViewport
      ? 'fc-dec-animated'
      : 'fc-dec-animated fc-dec-paused'
    : 'fc-dec-static';

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: px, height: px }}
    >
      {!isTransparentCenter && (
        <div
          className={`relative w-full h-full ${radiusClass} overflow-hidden font-display font-bold text-white bg-[#111111] ${
            hasDecoration
              ? 'border border-black/80'
              : ring
              ? 'border-2 border-white'
              : 'border border-[#292929]'
          }`}
          style={{ fontSize }}
        >
          <span
            aria-hidden="true"
            className={`absolute inset-0 flex items-center justify-center select-none pointer-events-none transition-opacity duration-200 ${
              safeSrc && loaded ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {initials || 'FC'}
          </span>

          {safeSrc && !loaded && (
            <span
              aria-hidden="true"
              className="absolute inset-0 fc-skeleton opacity-45 pointer-events-none"
            />
          )}

          {safeSrc && (
            <img
              ref={imgRef}
              src={safeSrc}
              alt={name}
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => {
                if (safeSrc) loadedDecoratedAvatarCache.add(safeSrc);
                setLoaded(true);
              }}
              onError={() => {
                if (safeSrc) loadedDecoratedAvatarCache.delete(safeSrc);
                setFailed(true);
                setLoaded(false);
              }}
              className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-200 ${
                loaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
        </div>
      )}

      {frameConfig && (
        <div
          aria-hidden="true"
          data-decoration-id={normalizedDecId}
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none z-10 overflow-visible ${animStateClass} ${frameConfig.animClass}`}
          style={{ width: overlaySize, height: overlaySize }}
        >
          <div
            className="w-full h-full pointer-events-none select-none"
            style={
              frameConfig.offsetXPct !== 0 || frameConfig.offsetYPct !== 0
                ? { transform: `translate(${frameConfig.offsetXPct}%, ${frameConfig.offsetYPct}%)` }
                : undefined
            }
          >
            <img
              src={frameConfig.imageUrl}
              alt=""
              decoding="async"
              draggable={false}
              referrerPolicy="no-referrer"
              className={`w-full h-full object-contain object-center pointer-events-none select-none ${frameConfig.motionClass}`}
              style={{ transformOrigin: 'center center' }}
            />
          </div>
          {animated && <DecorationAmbientLayer config={frameConfig} />}
        </div>
      )}

      {!isTransparentCenter && showStatus && status && (
        <span
          title={`Status: ${status}`}
          aria-label={`Status ${status}`}
          className={`absolute z-20 rounded-full border-2 border-black ${STATUS_COLOR[status]}`}
          style={{
            width: statusSize,
            height: statusSize,
            bottom: useCircle ? 1 : -2,
            right: useCircle ? 1 : -2,
          }}
        />
      )}
    </div>
  );
};
