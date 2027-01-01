import React, { useEffect, useId, useRef, useState } from 'react';
import { isSafeMediaUrl } from '../lib/validation';
import type { UserStatus } from '../types/flick';
import ny2027GoldenFireworksUrl from '../assets/images/ny2027_golden_fireworks_frame_1798795113073.jpg';
import ny2027DiamondBlueUrl from '../assets/images/ny2027_diamond_blue_frame_1798795114852.jpg';
import ny2027PurpleGalaxyUrl from '../assets/images/ny2027_purple_galaxy_frame_1798795115033.jpg';
import ny2027RoyalCrownUrl from '../assets/images/ny2027_royal_crown_frame_1798795116692.jpg';

const NEW_YEAR_2027_FRAME_URLS: Record<string, string> = {
  ny2027_golden_fireworks: ny2027GoldenFireworksUrl,
  ny2027_diamond_blue: ny2027DiamondBlueUrl,
  ny2027_purple_galaxy: ny2027PurpleGalaxyUrl,
  ny2027_royal_crown: ny2027RoyalCrownUrl,
};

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
  | 'cyber_phantom'
  | 'ny2027_golden_fireworks'
  | 'ny2027_diamond_blue'
  | 'ny2027_purple_galaxy'
  | 'ny2027_royal_crown';

export interface DecorationFrameConfig {
  id: DecorationIdKey;
  imageUrl: string;
  fallbackUrl?: string;
  label: string;
  overlayScale: number;
  offsetXPct: number;
  offsetYPct: number;
  innerCutoutPct: number;
  visualExtentRatio: number;
  effectHeadroom: number;
  rotationDeg?: number;
  zIndex?: number;
  opacity?: number;
  animSpeed?: string;
  animIntensity?: number;
  cropMode?: 'contain' | 'cover';
  glowColor?: string;
  animClass: string;
  motionClass: string;
}

export const DECORATION_FRAME_MAP: Record<DecorationIdKey, DecorationFrameConfig> = {
  christmas_wreath: {
    id: 'christmas_wreath',
    imageUrl: '/assets/decorations/christmas_wreath.png',
    label: 'Christmas Wreath',
    overlayScale: 1.54,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 65,
    visualExtentRatio: 0.92,
    effectHeadroom: 1.07,
    animSpeed: '28s',
    glowColor: 'rgba(253, 224, 71, 0.32)',
    animClass: 'fc-dec-anim-wreath',
    motionClass: 'fc-dec-motion-wreath',
  },
  frozen_icicles: {
    id: 'frozen_icicles',
    imageUrl: '/assets/decorations/frozen_icicles.webp',
    fallbackUrl: '/assets/decorations/frozen_icicles.png',
    label: 'Frozen Icicles',
    overlayScale: 2.34,
    offsetXPct: 1.8,
    offsetYPct: 0.4,
    innerCutoutPct: 43,
    visualExtentRatio: 0.96,
    effectHeadroom: 1.1,
    animSpeed: '7.4s',
    glowColor: 'rgba(125, 211, 252, 0.38)',
    animClass: 'fc-dec-anim-icicles',
    motionClass: 'fc-dec-motion-icicles',
  },
  snow_forest: {
    id: 'snow_forest',
    imageUrl: '/assets/decorations/snow_forest.webp',
    fallbackUrl: '/assets/decorations/snow_forest.png',
    label: 'Snow Forest',
    overlayScale: 1.68,
    offsetXPct: 1.4,
    offsetYPct: 1.4,
    innerCutoutPct: 60,
    visualExtentRatio: 0.98,
    effectHeadroom: 1.06,
    animSpeed: '9.8s',
    glowColor: 'rgba(167, 243, 208, 0.28)',
    animClass: 'fc-dec-anim-forest',
    motionClass: 'fc-dec-motion-forest',
  },
  cozy_winter: {
    id: 'cozy_winter',
    imageUrl: '/assets/decorations/cozy_winter.webp',
    fallbackUrl: '/assets/decorations/cozy_winter.png',
    label: 'Cozy Winter',
    overlayScale: 2.86,
    offsetXPct: -0.4,
    offsetYPct: 2.2,
    innerCutoutPct: 32,
    visualExtentRatio: 0.86,
    effectHeadroom: 1.08,
    animSpeed: '3.8s',
    glowColor: 'rgba(244, 114, 182, 0.3)',
    animClass: 'fc-dec-anim-cozy',
    motionClass: 'fc-dec-motion-cozy',
  },
  snow_queen: {
    id: 'snow_queen',
    imageUrl: '/assets/decorations/snow_queen.webp',
    fallbackUrl: '/assets/decorations/snow_queen.png',
    label: 'Snow Queen',
    overlayScale: 1.68,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 60,
    visualExtentRatio: 0.94,
    effectHeadroom: 1.08,
    animSpeed: '10.6s',
    glowColor: 'rgba(186, 230, 253, 0.38)',
    animClass: 'fc-dec-anim-snowqueen',
    motionClass: 'fc-dec-motion-snowqueen',
  },
  frozen_glass: {
    id: 'frozen_glass',
    imageUrl: '/assets/decorations/frozen_glass.webp',
    fallbackUrl: '/assets/decorations/frozen_glass.png',
    label: 'Frozen Glass',
    overlayScale: 1.28,
    offsetXPct: 0,
    offsetYPct: 1.2,
    innerCutoutPct: 78,
    visualExtentRatio: 1,
    effectHeadroom: 1.1,
    animSpeed: '7.8s',
    glowColor: 'rgba(147, 197, 253, 0.4)',
    animClass: 'fc-dec-anim-frozenglass',
    motionClass: 'fc-dec-motion-frozenglass',
  },
  snowman_party: {
    id: 'snowman_party',
    imageUrl: '/assets/decorations/snowman_party.webp',
    fallbackUrl: '/assets/decorations/snowman_party.png',
    label: 'Snowman Party',
    overlayScale: 1.44,
    offsetXPct: 0,
    offsetYPct: 1.4,
    innerCutoutPct: 70,
    visualExtentRatio: 0.86,
    effectHeadroom: 1.1,
    animSpeed: '3.2s',
    glowColor: 'rgba(94, 234, 212, 0.32)',
    animClass: 'fc-dec-anim-snowman',
    motionClass: 'fc-dec-motion-snowman',
  },
  inferno_aura: {
    id: 'inferno_aura',
    imageUrl: '/assets/decorations/inferno_aura.webp',
    fallbackUrl: '/assets/decorations/inferno_aura.png',
    label: 'Inferno Aura',
    overlayScale: 2.44,
    offsetXPct: 0,
    offsetYPct: 1.2,
    innerCutoutPct: 42,
    visualExtentRatio: 0.84,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 12,
    opacity: 1,
    animSpeed: '2.6s',
    animIntensity: 1,
    cropMode: 'contain',
    glowColor: 'rgba(255,115,24,0.46)',
    animClass: 'fc-dec-anim-inferno',
    motionClass: 'fc-dec-motion-inferno',
  },
  thunder_soul: {
    id: 'thunder_soul',
    imageUrl: '/assets/decorations/thunder_soul.webp',
    fallbackUrl: '/assets/decorations/thunder_soul.png',
    label: 'Thunder Soul',
    overlayScale: 1.56,
    offsetXPct: -2.6,
    offsetYPct: 0,
    innerCutoutPct: 64,
    visualExtentRatio: 0.96,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 12,
    opacity: 1,
    animSpeed: '2.2s',
    animIntensity: 1,
    cropMode: 'contain',
    glowColor: 'rgba(130,195,255,0.46)',
    animClass: 'fc-dec-anim-thunder',
    motionClass: 'fc-dec-motion-thunder',
  },
  angel_wings: {
    id: 'angel_wings',
    imageUrl: '/assets/decorations/angel_wings.webp',
    fallbackUrl: '/assets/decorations/angel_wings.png',
    label: 'Angel Wings',
    overlayScale: 1.86,
    offsetXPct: 0,
    offsetYPct: -0.4,
    innerCutoutPct: 54,
    visualExtentRatio: 0.86,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 11,
    opacity: 1,
    animSpeed: '4.4s',
    animIntensity: 0.9,
    cropMode: 'contain',
    glowColor: 'rgba(255,248,220,0.42)',
    animClass: 'fc-dec-anim-angel',
    motionClass: 'fc-dec-motion-angel',
  },
  sakura_dream: {
    id: 'sakura_dream',
    imageUrl: '/assets/decorations/sakura_dream.webp',
    fallbackUrl: '/assets/decorations/sakura_dream.png',
    label: 'Sakura Dream',
    overlayScale: 1.52,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 67,
    visualExtentRatio: 0.88,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 12,
    opacity: 1,
    animSpeed: '4.8s',
    animIntensity: 0.85,
    cropMode: 'contain',
    glowColor: 'rgba(255,175,205,0.4)',
    animClass: 'fc-dec-anim-sakura',
    motionClass: 'fc-dec-motion-sakura',
  },
  frost_phantom: {
    id: 'frost_phantom',
    imageUrl: '/assets/decorations/frost_phantom.webp',
    fallbackUrl: '/assets/decorations/frost_phantom.png',
    label: 'Frost Phantom',
    overlayScale: 1.66,
    offsetXPct: -0.1,
    offsetYPct: 0.4,
    innerCutoutPct: 61,
    visualExtentRatio: 0.88,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 12,
    opacity: 1,
    animSpeed: '3.6s',
    animIntensity: 0.95,
    cropMode: 'contain',
    glowColor: 'rgba(165,230,255,0.4)',
    animClass: 'fc-dec-anim-frost',
    motionClass: 'fc-dec-motion-frost',
  },
  divine_crown: {
    id: 'divine_crown',
    imageUrl: '/assets/decorations/divine_crown.webp',
    fallbackUrl: '/assets/decorations/divine_crown.png',
    label: 'Divine Crown',
    overlayScale: 2.54,
    offsetXPct: 0,
    offsetYPct: 0.4,
    innerCutoutPct: 39,
    visualExtentRatio: 0.78,
    effectHeadroom: 1.07,
    rotationDeg: 0,
    zIndex: 13,
    opacity: 1,
    animSpeed: '3.6s',
    animIntensity: 0.95,
    cropMode: 'contain',
    glowColor: 'rgba(255,215,105,0.46)',
    animClass: 'fc-dec-anim-crown',
    motionClass: 'fc-dec-motion-crown',
  },
  galaxy_soul: {
    id: 'galaxy_soul',
    imageUrl: '/assets/decorations/galaxy_soul.webp',
    fallbackUrl: '/assets/decorations/galaxy_soul.png',
    label: 'Galaxy Soul',
    overlayScale: 1.48,
    offsetXPct: -1.0,
    offsetYPct: 0.6,
    innerCutoutPct: 68,
    visualExtentRatio: 0.9,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 12,
    opacity: 1,
    animSpeed: '6.4s',
    animIntensity: 0.95,
    cropMode: 'contain',
    glowColor: 'rgba(180,145,255,0.44)',
    animClass: 'fc-dec-anim-galaxy',
    motionClass: 'fc-dec-motion-galaxy',
  },
  dragon_spirit: {
    id: 'dragon_spirit',
    imageUrl: '/assets/decorations/dragon_spirit.webp',
    fallbackUrl: '/assets/decorations/dragon_spirit.png',
    label: 'Dragon Spirit',
    overlayScale: 1.94,
    offsetXPct: 0,
    offsetYPct: 0.2,
    innerCutoutPct: 52,
    visualExtentRatio: 0.92,
    effectHeadroom: 1.07,
    rotationDeg: 0,
    zIndex: 12,
    opacity: 1,
    animSpeed: '3.4s',
    animIntensity: 1,
    cropMode: 'contain',
    glowColor: 'rgba(255,155,75,0.42)',
    animClass: 'fc-dec-anim-dragon',
    motionClass: 'fc-dec-motion-dragon',
  },
  cyber_phantom: {
    id: 'cyber_phantom',
    imageUrl: '/assets/decorations/cyber_phantom.webp',
    fallbackUrl: '/assets/decorations/cyber_phantom.png',
    label: 'Cyber Phantom',
    overlayScale: 2.12,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 48,
    visualExtentRatio: 0.76,
    effectHeadroom: 1.05,
    rotationDeg: 0,
    zIndex: 12,
    opacity: 1,
    animSpeed: '2.9s',
    animIntensity: 0.95,
    cropMode: 'contain',
    glowColor: 'rgba(110,235,255,0.42)',
    animClass: 'fc-dec-anim-cyber',
    motionClass: 'fc-dec-motion-cyber',
  },
  ny2027_golden_fireworks: {
    id: 'ny2027_golden_fireworks',
    imageUrl: ny2027GoldenFireworksUrl,
    label: 'Golden Fireworks 2027',
    overlayScale: 1.72,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 58,
    visualExtentRatio: 0.94,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 14,
    opacity: 1,
    animSpeed: '10s',
    animIntensity: 1,
    cropMode: 'contain',
    glowColor: 'rgba(250,204,21,0.48)',
    animClass: 'fc-dec-anim-ny2027-gold',
    motionClass: 'fc-dec-motion-ny2027-gold',
  },
  ny2027_diamond_blue: {
    id: 'ny2027_diamond_blue',
    imageUrl: ny2027DiamondBlueUrl,
    label: 'Diamond Blue 2027',
    overlayScale: 1.72,
    offsetXPct: 0,
    offsetYPct: -1,
    innerCutoutPct: 58,
    visualExtentRatio: 0.94,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 14,
    opacity: 1,
    animSpeed: '9s',
    animIntensity: 1,
    cropMode: 'contain',
    glowColor: 'rgba(56,189,248,0.48)',
    animClass: 'fc-dec-anim-ny2027-diamond',
    motionClass: 'fc-dec-motion-ny2027-diamond',
  },
  ny2027_purple_galaxy: {
    id: 'ny2027_purple_galaxy',
    imageUrl: ny2027PurpleGalaxyUrl,
    label: 'Purple Galaxy 2027',
    overlayScale: 1.74,
    offsetXPct: 0,
    offsetYPct: 0,
    innerCutoutPct: 58,
    visualExtentRatio: 0.95,
    effectHeadroom: 1.08,
    rotationDeg: 0,
    zIndex: 14,
    opacity: 1,
    animSpeed: '12s',
    animIntensity: 1,
    cropMode: 'contain',
    glowColor: 'rgba(168,85,247,0.52)',
    animClass: 'fc-dec-anim-ny2027-galaxy',
    motionClass: 'fc-dec-motion-ny2027-galaxy',
  },
  ny2027_royal_crown: {
    id: 'ny2027_royal_crown',
    imageUrl: ny2027RoyalCrownUrl,
    label: 'Royal Golden Crown 2027',
    overlayScale: 1.76,
    offsetXPct: 0,
    offsetYPct: -2.5,
    innerCutoutPct: 56,
    visualExtentRatio: 0.95,
    effectHeadroom: 1.09,
    rotationDeg: 0,
    zIndex: 15,
    opacity: 1,
    animSpeed: '9.5s',
    animIntensity: 1,
    cropMode: 'contain',
    glowColor: 'rgba(253,224,71,0.52)',
    animClass: 'fc-dec-anim-ny2027-crown',
    motionClass: 'fc-dec-motion-ny2027-crown',
  },
};

export function isSupportedDecorationId(decorationId?: string | null): boolean {
  if (!decorationId) return false;
  return Object.prototype.hasOwnProperty.call(DECORATION_FRAME_MAP, decorationId.trim());
}

export const TOKEN_TO_PX: Record<AvatarSizeToken, number> = {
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

export function resolveSizePx(size: number | AvatarSizeToken | undefined): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    return Math.round(size);
  }
  if (typeof size === 'string' && size in TOKEN_TO_PX) {
    return TOKEN_TO_PX[size as AvatarSizeToken];
  }
  return TOKEN_TO_PX.md;
}

export function computeDecorationGeometry(
  frameConfig: DecorationFrameConfig | null,
  requestedPx: number,
  fitWithinPx?: number
): { px: number; overlaySize: number; visualSpanPx: number } {
  if (!frameConfig) {
    return {
      px: Math.max(24, requestedPx),
      overlaySize: Math.round(Math.max(24, requestedPx) * 1.5),
      visualSpanPx: Math.max(24, requestedPx),
    };
  }
  const effectiveOuterScale =
    frameConfig.overlayScale * frameConfig.visualExtentRatio * frameConfig.effectHeadroom;
  const rawVisualSpan = requestedPx * effectiveOuterScale;
  const fitRatio =
    fitWithinPx && rawVisualSpan > fitWithinPx ? fitWithinPx / rawVisualSpan : 1;
  const minPx = fitWithinPx && fitWithinPx < 64 ? 14 : 24;
  const px = Math.max(minPx, Math.floor(requestedPx * fitRatio));
  const overlaySize = Math.round(px * frameConfig.overlayScale);
  const visualSpanPx = Math.round(px * effectiveOuterScale);
  return { px, overlaySize, visualSpanPx };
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
          <span className="fc-fx-inferno-glow" />
          <span className="fc-fx-ember fc-fx-ember-1" />
          <span className="fc-fx-ember fc-fx-ember-2" />
          <span className="fc-fx-ember fc-fx-ember-3" />
          <span className="fc-fx-ember fc-fx-ember-4" />
          <span className="fc-fx-ember fc-fx-ember-5" />
          <span className="fc-fx-ember fc-fx-ember-6" />
        </>
      );

    case 'thunder_soul':
      return (
        <>
          <span className="fc-fx-thunder-halo" />
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-1" />
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-2" />
          <span className="fc-fx-spark-bolt fc-fx-spark-bolt-3" />
        </>
      );

    case 'angel_wings':
      return (
        <>
          <span className="fc-fx-angel-glow" />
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
        <>
          <span className="fc-fx-crown-aura" />
          <span
            className="absolute inset-0 rounded-full overflow-hidden pointer-events-none"
            style={{
              WebkitMaskImage: ringMask,
              maskImage: ringMask,
            }}
          >
            <span className="fc-fx-crown-shimmer" />
          </span>
        </>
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
          <span className="fc-fx-dragon-chi" />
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

    case 'ny2027_golden_fireworks':
      return (
        <>
          <span
            className="fc-ny-twinkle absolute rounded-full bg-amber-200"
            style={{ top: '8%', left: '18%', width: 6, height: 6, boxShadow: '0 0 10px #FACC15' }}
          />
          <span
            className="fc-ny-twinkle absolute rounded-full bg-yellow-100"
            style={{ top: '12%', right: '16%', width: 7, height: 7, boxShadow: '0 0 12px #F59E0B', animationDelay: '0.6s' }}
          />
          <span
            className="fc-ny-ember absolute rounded-full bg-amber-300"
            style={{ bottom: '12%', left: '14%', width: 5, height: 5, boxShadow: '0 0 8px #F59E0B', ['--nx' as string]: '-6px' }}
          />
          <span
            className="fc-ny-ember absolute rounded-full bg-yellow-200"
            style={{ bottom: '14%', right: '14%', width: 5, height: 5, boxShadow: '0 0 8px #FDE047', ['--nx' as string]: '6px', animationDelay: '0.9s' }}
          />
        </>
      );

    case 'ny2027_diamond_blue':
      return (
        <>
          <span
            className="fc-ny-twinkle absolute rotate-45 bg-sky-200"
            style={{ top: '10%', left: '18%', width: 6, height: 6, boxShadow: '0 0 12px #38BDF8' }}
          />
          <span
            className="fc-ny-twinkle absolute rotate-45 bg-white"
            style={{ bottom: '12%', right: '16%', width: 7, height: 7, boxShadow: '0 0 14px #60A5FA', animationDelay: '0.7s' }}
          />
          <span
            className="fc-ny-twinkle absolute rotate-45 bg-cyan-200"
            style={{ top: '48%', right: '5%', width: 5, height: 5, boxShadow: '0 0 10px #22D3EE', animationDelay: '1.2s' }}
          />
        </>
      );

    case 'ny2027_purple_galaxy':
      return (
        <>
          <span
            className="fc-ny-twinkle absolute rounded-full bg-fuchsia-300"
            style={{ top: '12%', left: '16%', width: 6, height: 6, boxShadow: '0 0 12px #E879F9' }}
          />
          <span
            className="fc-ny-twinkle absolute rounded-full bg-cyan-200"
            style={{ top: '20%', right: '12%', width: 5, height: 5, boxShadow: '0 0 10px #38BDF8', animationDelay: '0.5s' }}
          />
          <span
            className="fc-ny-twinkle absolute rounded-full bg-purple-200"
            style={{ bottom: '12%', left: '22%', width: 6, height: 6, boxShadow: '0 0 12px #A855F7', animationDelay: '1.1s' }}
          />
        </>
      );

    case 'ny2027_royal_crown':
      return (
        <>
          <span
            className="fc-ny-twinkle absolute rounded-full bg-yellow-100"
            style={{ top: '6%', left: '48%', width: 6, height: 6, boxShadow: '0 0 14px #FACC15' }}
          />
          <span
            className="fc-ny-twinkle absolute rounded-full bg-amber-200"
            style={{ top: '20%', left: '14%', width: 5, height: 5, boxShadow: '0 0 10px #FACC15', animationDelay: '0.6s' }}
          />
          <span
            className="fc-ny-twinkle absolute rounded-full bg-amber-200"
            style={{ top: '20%', right: '14%', width: 5, height: 5, boxShadow: '0 0 10px #FACC15', animationDelay: '1.2s' }}
          />
        </>
      );

    default:
      return null;
  }
};

const NEW_YEAR_SVG_IDS = new Set<string>([
  'ny2027_golden_fireworks',
  'ny2027_diamond_blue',
  'ny2027_purple_galaxy',
  'ny2027_royal_crown',
]);

const NewYear3DFrameSvg: React.FC<{ id: DecorationIdKey; shape: 'circle' | 'rounded' }> = ({
  id,
  shape,
}) => {
  const uid = useId().replace(/:/g, '');
  const imgUrl = NEW_YEAR_2027_FRAME_URLS[id];
  const isRounded = shape === 'rounded';

  const sheenColor =
    id === 'ny2027_diamond_blue'
      ? '#BAE6FD'
      : id === 'ny2027_purple_galaxy'
      ? '#E879F9'
      : '#FEF08A';

  const ringMask = isRounded
    ? 'radial-gradient(closest-side circle, transparent 0% 42%, black 56% 96%, transparent 100%)'
    : 'radial-gradient(closest-side circle, transparent 0% 48%, black 58% 96%, transparent 100%)';

  return (
    <div className="relative w-full h-full pointer-events-none select-none flex items-center justify-center">
      {imgUrl && (
        <img
          src={imgUrl}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          className="w-full h-full object-contain pointer-events-none select-none mix-blend-screen"
          style={{
            WebkitMaskImage: ringMask,
            maskImage: ringMask,
          }}
        />
      )}
      {/* Subtle optical specular glint sweep around the photorealistic 3D frame */}
      <svg
        viewBox="0 0 200 200"
        className="absolute inset-0 w-full h-full pointer-events-none select-none opacity-65"
        fill="none"
      >
        <defs>
          <linearGradient id={`nySheen-${uid}`} x1="0" y1="0" x2="200" y2="200" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={sheenColor} stopOpacity="0.85" />
            <stop offset="42%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="68%" stopColor={sheenColor} stopOpacity="0.55" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>
        {isRounded ? (
          <rect
            x="28"
            y="28"
            width="144"
            height="144"
            rx="34"
            stroke={`url(#nySheen-${uid})`}
            strokeWidth="1.6"
          />
        ) : (
          <circle
            cx="100"
            cy="100"
            r="64"
            stroke={`url(#nySheen-${uid})`}
            strokeWidth="1.4"
          />
        )}
      </svg>
    </div>
  );
};

const loadedDecoratedAvatarCache = new Set<string>();
const loadedDecorationFrameCache = new Set<string>();
const preloadedDecorationIds = new Set<string>();

const preloadedAvatarUrlCache = new Set<string>();

export function getAllDecorationIds(): string[] {
  return Object.keys(DECORATION_FRAME_MAP).filter((id) => !id.startsWith('ny2027_'));
}

export function warmAvatarUrls(urls: Array<string | null | undefined>, maxItems = 32): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  let queued = 0;
  for (const raw of urls) {
    if (queued >= maxItems) break;
    const url = (raw ?? '').trim();
    if (!url || !isSafeMediaUrl(url) || preloadedAvatarUrlCache.has(url)) continue;
    preloadedAvatarUrlCache.add(url);
    queued += 1;
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      loadedDecoratedAvatarCache.add(url);
    };
    img.src = url;
  }
}

/**
 * Preloads avatar decoration assets (WebP with automatic PNG fallback cache)
 * once per session so switching decorations or opening sheets never re-downloads.
 */
export function preloadDecorationAssets(ids: string[]): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const rawId of ids) {
    const id = (rawId ?? '').trim();
    if (!id || !isSupportedDecorationId(id) || preloadedDecorationIds.has(id)) continue;
    const cfg = DECORATION_FRAME_MAP[id as DecorationIdKey];
    if (!cfg) continue;
    preloadedDecorationIds.add(id);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      loadedDecorationFrameCache.add(cfg.imageUrl);
    };
    img.onerror = () => {
      if (cfg.fallbackUrl) {
        const fallbackImg = new Image();
        fallbackImg.decoding = 'async';
        fallbackImg.onload = () => {
          loadedDecorationFrameCache.add(cfg.fallbackUrl!);
        };
        fallbackImg.src = cfg.fallbackUrl;
      }
    };
    img.src = cfg.imageUrl;
  }
}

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
  const frameImgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const requestedPx = resolveSizePx(size);
  const normalizedDecId = (decorationId ?? '').trim();
  const frameConfig = isSupportedDecorationId(normalizedDecId)
    ? DECORATION_FRAME_MAP[normalizedDecId as DecorationIdKey]
    : null;
  const hasDecoration = frameConfig !== null;
  const isTransparentCenter = centerMode === 'transparent';
  const safeSrc = !isTransparentCenter && !failed && isSafeMediaUrl(avatarUrl) ? avatarUrl! : null;

  const [frameSrc, setFrameSrc] = useState<string | null>(() => frameConfig?.imageUrl ?? null);
  const [frameLoaded, setFrameLoaded] = useState<boolean>(() =>
    Boolean(frameConfig && loadedDecorationFrameCache.has(frameConfig.imageUrl))
  );

  useEffect(() => {
    if (!frameConfig) {
      setFrameSrc(null);
      setFrameLoaded(false);
      return;
    }
    const nextUrl = frameConfig.imageUrl;
    setFrameSrc(nextUrl);
    setFrameLoaded(loadedDecorationFrameCache.has(nextUrl));
  }, [frameConfig?.id, frameConfig?.imageUrl]);

  useEffect(() => {
    const fImg = frameImgRef.current;
    if (frameSrc && fImg && fImg.complete && fImg.naturalWidth > 0) {
      loadedDecorationFrameCache.add(frameSrc);
      setFrameLoaded(true);
    }
  }, [frameSrc]);

  const { px, overlaySize } = computeDecorationGeometry(frameConfig, requestedPx, fitWithinPx);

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
              loading={px >= 72 ? 'eager' : 'lazy'}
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

      {frameConfig && (NEW_YEAR_SVG_IDS.has(frameConfig.id) || frameSrc) && (
        <div
          aria-hidden="true"
          data-decoration-id={normalizedDecId}
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none overflow-visible ${animStateClass} ${frameConfig.animClass}`}
          style={{
            width: overlaySize,
            height: overlaySize,
            zIndex: frameConfig.zIndex ?? 10,
            opacity: frameConfig.opacity ?? 1,
            willChange: animated && inViewport ? 'transform' : 'auto',
            filter:
              animated && inViewport && frameConfig.glowColor
                ? `drop-shadow(0 0 ${Math.max(4, Math.round(px * 0.08))}px ${frameConfig.glowColor})`
                : undefined,
          }}
        >
          <div
            className="w-full h-full pointer-events-none select-none relative"
            style={{
              transform: `translate(${frameConfig.offsetXPct}%, ${frameConfig.offsetYPct}%) rotate(${frameConfig.rotationDeg ?? 0}deg)`,
            }}
          >
            {NEW_YEAR_SVG_IDS.has(frameConfig.id) ? (
              <div
                className={`w-full h-full pointer-events-none select-none ${frameConfig.motionClass}`}
                style={{
                  transformOrigin: 'center center',
                  animationDuration: frameConfig.animSpeed,
                }}
              >
                <NewYear3DFrameSvg id={frameConfig.id} shape={shape} />
              </div>
            ) : (
              <img
                ref={frameImgRef}
                src={frameSrc!}
                alt=""
                loading={px >= 64 ? 'eager' : 'lazy'}
                fetchPriority={px >= 72 ? 'high' : 'auto'}
                decoding="async"
                draggable={false}
                referrerPolicy="no-referrer"
                onLoad={() => {
                  if (frameSrc) loadedDecorationFrameCache.add(frameSrc);
                  setFrameLoaded(true);
                }}
                onError={() => {
                  if (frameConfig.fallbackUrl && frameSrc !== frameConfig.fallbackUrl) {
                    setFrameSrc(frameConfig.fallbackUrl);
                    setFrameLoaded(true);
                  } else {
                    setFrameSrc('');
                  }
                }}
                className={`w-full h-full object-center pointer-events-none select-none transition-opacity duration-200 ${
                  frameConfig.cropMode === 'cover' ? 'object-cover' : 'object-contain'
                } ${frameLoaded ? 'opacity-100' : 'opacity-90'} ${frameConfig.motionClass}`}
                style={{
                  transformOrigin: 'center center',
                  animationDuration: frameConfig.animSpeed,
                }}
              />
            )}
            {animated && <DecorationAmbientLayer config={frameConfig} />}
          </div>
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
