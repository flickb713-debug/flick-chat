import React, { useEffect, useRef, useState } from 'react';
import { getProfileEffectMeta } from '../data/shopCatalog';
import {
  DEFAULT_PROFILE_EFFECT_DURATION_SEC,
  normalizeProfileEffectDuration,
  type ProfileEffectDurationSec,
} from '../lib/profileEffectPrefs';
import { getAdaptiveCanvasBudget } from '../lib/performanceMode';
import royalCrownVfxUrl from '../assets/images/ny2027_royal_crown_vfx_1798795116530.jpg';

interface ProfileEffectOverlayProps {
  effectId?: string | null;
  animated?: boolean;
  variant?: 'full' | 'compact';
  className?: string;
  /** Configurable playback duration in seconds (3, 4, 5, or 6). */
  durationSec?: ProfileEffectDurationSec;
  /** When true, plays once from start for durationSec then fades out and stops rAF. */
  playOnce?: boolean;
  /** When false, stops rAF immediately and clears canvas (used when leaving profile). */
  active?: boolean;
  /** Increment/change to force a clean replay from t = 0. */
  replayKey?: number | string;
  /** Called once playback finishes in playOnce mode. */
  onComplete?: () => void;
}

const HERO_SPARKS: Array<{ top: string; left: string; color: string; delay: string }> = [
  { top: '16%', left: '16%', color: '#EF4444', delay: '0s' },
  { top: '22%', left: '84%', color: '#3B82F6', delay: '0.5s' },
  { top: '76%', left: '14%', color: '#3B82F6', delay: '0.9s' },
  { top: '72%', left: '86%', color: '#EF4444', delay: '1.4s' },
  { top: '44%', left: '92%', color: '#F87171', delay: '1.8s' },
  { top: '32%', left: '48%', color: '#60A5FA', delay: '2.2s' },
];

type NyEffectKind =
  | 'ny2027_fx_fireworks'
  | 'ny2027_fx_starfall'
  | 'ny2027_fx_neon_galaxy'
  | 'ny2027_fx_royal_sparkle';

interface FireworkRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  trail: Array<{ x: number; y: number }>;
  exploded: boolean;
}

interface FireworkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  coreColor: string;
  size: number;
  drag: number;
  gravity: number;
  flicker: number;
  trail: Array<{ x: number; y: number }>;
  willow: boolean;
}

interface BloomFlash {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
}

interface StarfallComet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  size: number;
  alpha: number;
  phase: number;
  depth: number;
  color: string;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  color: string;
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vRot: number;
  tilt: number;
  vTilt: number;
  swayPhase: number;
  swaySpeed: number;
  depth: number;
  tone: 0 | 1 | 2;
}

interface GalaxyParticle {
  angle: number;
  ring: number;
  speed: number;
  radiusRatioX: number;
  radiusRatioY: number;
  tilt: number;
  size: number;
  color: string;
  twinklePhase: number;
}

const FIREWORK_PALETTES = [
  ['#FFFBEB', '#FEF08A', '#FACC15', '#F59E0B', '#B45309'],
  ['#FFFFFF', '#FDE68A', '#FBBF24', '#EA580C', '#92400E'],
  ['#FFF7ED', '#FED7AA', '#FDBA74', '#F59E0B', '#D97706'],
];

const CONFETTI_TONES: Array<{ lit: string; mid: string; dark: string }> = [
  { lit: '#FFFBEB', mid: '#FACC15', dark: '#A16207' },
  { lit: '#FEF08A', mid: '#EAB308', dark: '#78350F' },
  { lit: '#FFFFFF', mid: '#F5D08A', dark: '#92400E' },
];

const CinematicProfileVfxCanvas: React.FC<{
  kind: NyEffectKind;
  compact: boolean;
  animated: boolean;
  active: boolean;
  playOnce: boolean;
  durationSec: ProfileEffectDurationSec;
  replayKey: number | string;
}> = ({ kind, compact, animated, active, playOnce, durationSec, replayKey }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [inViewport, setInViewport] = useState(true);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const node = hostRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setInViewport(entries[0].isIntersecting);
      },
      { rootMargin: '60px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    if (!active) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const budget = getAdaptiveCanvasBudget(compact ? 1.5 : 2);
    const pScale = budget.particleScale;

    let width = 1;
    let height = 1;
    let dpr = 1;
    let rafId = 0;
    let lastTime = performance.now();
    let lastRenderTime = 0;
    let elapsed = 0;
    let stopped = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = budget.dpr;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    // --- 1. GOLDEN FIREWORKS STATE ---
    const rockets: FireworkRocket[] = [];
    const particles: FireworkParticle[] = [];
    const flashes: BloomFlash[] = [];
    let nextLaunchAt = 0;

    const spawnBurst = (cx: number, cy: number, scale = 1) => {
      const palette = FIREWORK_PALETTES[Math.floor(Math.random() * FIREWORK_PALETTES.length)];
      const count = Math.max(12, Math.round((compact ? 34 : 78) * pScale));
      const maxBurstParticles = Math.max(40, Math.round((compact ? 120 : 280) * pScale));
      const isWillow = Math.random() > 0.35;
      flashes.push({
        x: cx,
        y: cy,
        radius: (compact ? 42 : 120) * scale,
        life: 0,
        maxLife: 0.55,
        color: palette[2],
      });
      for (let i = 0; i < count; i++) {
        if (particles.length >= maxBurstParticles) break;
        const ringFactor = i % 3 === 0 ? 0.58 : 1;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
        const baseSpeed = (compact ? 48 : 118) * scale * ringFactor;
        const speed = baseSpeed * (0.72 + Math.random() * 0.45);
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 1,
          life: 0,
          maxLife: (isWillow ? 1.55 : 1.15) + Math.random() * 0.75,
          color: palette[2 + Math.floor(Math.random() * 3)],
          coreColor: palette[0],
          size: (compact ? 1.1 : 1.7) + Math.random() * (compact ? 0.7 : 1.1),
          drag: isWillow ? 0.962 : 0.945,
          gravity: isWillow ? 46 : 36,
          flicker: Math.random() * Math.PI * 2,
          trail: [{ x: cx, y: cy }],
          willow: isWillow,
        });
      }
    };

    const launchPeripheralRocket = () => {
      const side = Math.random();
      const xPct = side < 0.38 ? 0.1 + Math.random() * 0.2 : side < 0.76 ? 0.7 + Math.random() * 0.2 : 0.35 + Math.random() * 0.3;
      const targetYPct = side >= 0.76 ? 0.12 + Math.random() * 0.14 : 0.16 + Math.random() * 0.32;
      const startX = width * xPct;
      const startY = height * 0.98;
      rockets.push({
        x: startX,
        y: startY,
        vx: (Math.random() - 0.5) * 18,
        vy: -(height * (0.72 + Math.random() * 0.28)),
        targetY: height * targetYPct,
        color: '#FDE047',
        trail: [{ x: startX, y: startY }],
        exploded: false,
      });
    };

    // Seed an immediate grand opening burst framing the avatar
    if (kind === 'ny2027_fx_fireworks') {
      spawnBurst(width * 0.2, height * 0.28, compact ? 0.75 : 1.05);
      spawnBurst(width * 0.82, height * 0.3, compact ? 0.7 : 0.95);
      nextLaunchAt = 0.55;
    }

    // --- 2. GOLDEN STARFALL STATE ---
    const comets: StarfallComet[] = [];
    const starDust: DustMote[] = [];
    if (kind === 'ny2027_fx_starfall') {
      const cometCount = compact ? 7 : 18;
      for (let i = 0; i < cometCount; i++) {
        const depth = 0.45 + Math.random() * 0.85;
        comets.push({
          x: Math.random() * width * 1.4 - width * 0.2,
          y: Math.random() * height,
          vx: -(compact ? 42 : 95) * depth,
          vy: (compact ? 64 : 145) * depth,
          len: (compact ? 26 : 72) * depth,
          size: (compact ? 1.1 : 2.1) * depth,
          alpha: 0.45 + depth * 0.45,
          phase: Math.random() * Math.PI * 2,
          depth,
          color: i % 3 === 0 ? '#FFFBEB' : i % 3 === 1 ? '#FDE047' : '#F59E0B',
        });
      }
      const dustCount = compact ? 18 : 54;
      for (let i = 0; i < dustCount; i++) {
        starDust.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: -6 - Math.random() * 14,
          vy: 10 + Math.random() * 24,
          size: (compact ? 0.8 : 1.2) + Math.random() * 2.2,
          alpha: 0.25 + Math.random() * 0.65,
          phase: Math.random() * Math.PI * 2,
          color: i % 2 === 0 ? '#FEF08A' : '#F59E0B',
        });
      }
    }

    // --- 3. NEON GALAXY STATE ---
    const galaxyParticles: GalaxyParticle[] = [];
    if (kind === 'ny2027_fx_neon_galaxy') {
      const count = compact ? 42 : 120;
      const gColors = ['#38BDF8', '#60A5FA', '#818CF8', '#A855F7', '#E879F9', '#F0F9FF'];
      for (let i = 0; i < count; i++) {
        const ring = i % 3;
        galaxyParticles.push({
          angle: Math.random() * Math.PI * 2,
          ring,
          speed: (ring === 0 ? 0.55 : ring === 1 ? -0.42 : 0.3) * (0.8 + Math.random() * 0.4),
          radiusRatioX: ring === 0 ? 0.46 : ring === 1 ? 0.38 : 0.54,
          radiusRatioY: ring === 0 ? 0.16 : ring === 1 ? 0.22 : 0.12,
          tilt: ring === 0 ? -0.26 : ring === 1 ? 0.34 : -0.08,
          size: (compact ? 0.9 : 1.3) + Math.random() * (compact ? 1.0 : 2.1),
          color: gColors[i % gColors.length],
          twinklePhase: Math.random() * Math.PI * 2,
        });
      }
    }

    // --- 4. ROYAL CELEBRATION STATE ---
    const confetti: ConfettiPiece[] = [];
    const royalDust: DustMote[] = [];
    if (kind === 'ny2027_fx_royal_sparkle') {
      const cCount = Math.max(8, Math.round((compact ? 18 : 48) * pScale));
      for (let i = 0; i < cCount; i++) {
        const depth = 0.5 + Math.random() * 0.85;
        confetti.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 26,
          vy: (compact ? 22 : 48) * depth + Math.random() * 18,
          w: (compact ? 4 : 7.5) * depth,
          h: (compact ? 2.4 : 4.2) * depth,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 3.8,
          tilt: Math.random() * Math.PI * 2,
          vTilt: 2.2 + Math.random() * 3.4,
          swayPhase: Math.random() * Math.PI * 2,
          swaySpeed: 1.4 + Math.random() * 1.6,
          depth,
          tone: (i % 3) as 0 | 1 | 2,
        });
      }
      const dCount = Math.max(6, Math.round((compact ? 14 : 42) * pScale));
      for (let i = 0; i < dCount; i++) {
        royalDust.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 8,
          vy: -(8 + Math.random() * 16),
          size: (compact ? 1.0 : 1.5) + Math.random() * 2.6,
          alpha: 0.2 + Math.random() * 0.55,
          phase: Math.random() * Math.PI * 2,
          color: i % 2 === 0 ? '#FEF08A' : '#F59E0B',
        });
      }
    }

    const renderFrame = (dt: number) => {
      elapsed += dt;
      ctx.clearRect(0, 0, width, height);

      if (kind === 'ny2027_fx_fireworks') {
        const allowNewLaunches = !playOnce || elapsed < Math.max(0.8, durationSec - 1.35);
        if (animated && allowNewLaunches && elapsed >= nextLaunchAt) {
          launchPeripheralRocket();
          if (!compact && Math.random() > 0.55) {
            launchPeripheralRocket();
          }
          nextLaunchAt = elapsed + (compact ? 1.15 : 0.78) + Math.random() * 0.45;
        }

        ctx.globalCompositeOperation = 'lighter';

        // Ambient warm cinematic rim light
        const ambient = ctx.createRadialGradient(
          width * 0.5,
          height * 0.26,
          width * 0.04,
          width * 0.5,
          height * 0.4,
          Math.max(width, height) * 0.72
        );
        ambient.addColorStop(0, 'rgba(250, 204, 21, 0.12)');
        ambient.addColorStop(0.55, 'rgba(217, 119, 6, 0.05)');
        ambient.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = ambient;
        ctx.fillRect(0, 0, width, height);

        // Volumetric explosion flashes
        for (let i = flashes.length - 1; i >= 0; i--) {
          const f = flashes[i];
          f.life += dt;
          if (f.life >= f.maxLife) {
            flashes.splice(i, 1);
            continue;
          }
          const t = 1 - f.life / f.maxLife;
          const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius * (1.25 - t * 0.25));
          grad.addColorStop(0, `rgba(255, 251, 235, ${t * 0.45})`);
          grad.addColorStop(0.35, `rgba(250, 204, 21, ${t * 0.24})`);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.radius * 1.25, 0, Math.PI * 2);
          ctx.fill();
        }

        // Rising rockets
        for (let i = rockets.length - 1; i >= 0; i--) {
          const r = rockets[i];
          r.x += r.vx * dt;
          r.y += r.vy * dt;
          r.vy += 120 * dt;
          r.trail.push({ x: r.x, y: r.y });
          if (r.trail.length > 9) r.trail.shift();

          if (r.trail.length > 1) {
            ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
            ctx.lineWidth = compact ? 1.2 : 2;
            ctx.beginPath();
            ctx.moveTo(r.trail[0].x, r.trail[0].y);
            for (let j = 1; j < r.trail.length; j++) ctx.lineTo(r.trail[j].x, r.trail[j].y);
            ctx.stroke();
          }

          ctx.fillStyle = '#FFFBEB';
          ctx.beginPath();
          ctx.arc(r.x, r.y, compact ? 1.6 : 2.3, 0, Math.PI * 2);
          ctx.fill();

          if (r.y <= r.targetY || r.vy >= -20) {
            spawnBurst(r.x, r.y, compact ? 0.7 : 0.9 + Math.random() * 0.35);
            rockets.splice(i, 1);
          }
        }

        // Exploded HDR willow/chrysanthemum sparks with incandescent trails
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.life += dt;
          if (p.life >= p.maxLife) {
            particles.splice(i, 1);
            continue;
          }
          const damp = Math.pow(p.drag, dt * 60);
          p.vx *= damp;
          p.vy = p.vy * damp + p.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.trail.push({ x: p.x, y: p.y });
          const maxTrail = p.willow ? (compact ? 6 : 11) : (compact ? 4 : 7);
          if (p.trail.length > maxTrail) p.trail.shift();

          const norm = p.life / p.maxLife;
          const fade = Math.max(0, 1 - Math.pow(norm, 1.8));
          const sparkle = norm > 0.55 ? 0.65 + 0.35 * Math.sin(elapsed * 28 + p.flicker) : 1;
          const alpha = fade * sparkle;

          if (p.trail.length > 1) {
            const grad = ctx.createLinearGradient(
              p.trail[0].x,
              p.trail[0].y,
              p.x,
              p.y
            );
            grad.addColorStop(0, 'rgba(245, 158, 11, 0)');
            grad.addColorStop(1, p.color);
            ctx.globalAlpha = alpha * 0.85;
            ctx.strokeStyle = grad;
            ctx.lineWidth = p.size * 0.95;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p.trail[0].x, p.trail[0].y);
            for (let j = 1; j < p.trail.length; j++) ctx.lineTo(p.trail[j].x, p.trail[j].y);
            ctx.stroke();
          }

          ctx.globalAlpha = alpha;
          ctx.fillStyle = norm < 0.25 ? p.coreColor : p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1 - norm * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        return;
      }

      if (kind === 'ny2027_fx_starfall') {
        ctx.globalCompositeOperation = 'lighter';

        // Warm atmospheric gold-champagne depth haze
        const haze = ctx.createLinearGradient(0, 0, width, height);
        haze.addColorStop(0, 'rgba(250, 204, 21, 0.14)');
        haze.addColorStop(0.5, 'rgba(217, 119, 6, 0.04)');
        haze.addColorStop(1, 'rgba(245, 158, 11, 0.12)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 0, width, height);

        // Soft drifting champagne bokeh dust
        for (const d of starDust) {
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          if (d.y > height + 10) {
            d.y = -10;
            d.x = Math.random() * width;
          }
          if (d.x < -10) d.x = width + 10;
          const pulse = 0.55 + 0.45 * Math.sin(elapsed * 2.6 + d.phase);
          const a = d.alpha * pulse;
          const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.size * 3.4);
          g.addColorStop(0, `rgba(255, 251, 235, ${a})`);
          g.addColorStop(0.35, `rgba(250, 204, 21, ${a * 0.5})`);
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.size * 3.4, 0, Math.PI * 2);
          ctx.fill();
        }

        // Photorealistic falling golden stars with tapered comet tails & anamorphic lens flare
        for (const c of comets) {
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          if (c.y > height + c.len || c.x < -c.len) {
            c.x = Math.random() * width * 1.4;
            c.y = -20 - Math.random() * 60;
          }
          const mag = Math.hypot(c.vx, c.vy) || 1;
          const tailX = c.x - (c.vx / mag) * c.len;
          const tailY = c.y - (c.vy / mag) * c.len;
          const shimmer = 0.72 + 0.28 * Math.sin(elapsed * 4.5 + c.phase);
          const alpha = c.alpha * shimmer;

          const grad = ctx.createLinearGradient(tailX, tailY, c.x, c.y);
          grad.addColorStop(0, 'rgba(245, 158, 11, 0)');
          grad.addColorStop(0.65, `rgba(251, 191, 36, ${alpha * 0.55})`);
          grad.addColorStop(1, `rgba(255, 251, 235, ${alpha})`);
          ctx.strokeStyle = grad;
          ctx.lineWidth = c.size * 1.15;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(c.x, c.y);
          ctx.stroke();

          // Volumetric glowing star head
          const haloR = c.size * (compact ? 4.5 : 6.8);
          const halo = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, haloR);
          halo.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
          halo.addColorStop(0.28, `rgba(253, 224, 71, ${alpha * 0.65})`);
          halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(c.x, c.y, haloR, 0, Math.PI * 2);
          ctx.fill();

          // Subtle horizontal anamorphic glint
          if (!compact && c.depth > 0.78) {
            const flareLen = c.size * 8.5;
            const fg = ctx.createLinearGradient(c.x - flareLen, c.y, c.x + flareLen, c.y);
            fg.addColorStop(0, 'rgba(255, 251, 235, 0)');
            fg.addColorStop(0.5, `rgba(255, 251, 235, ${alpha * 0.7})`);
            fg.addColorStop(1, 'rgba(255, 251, 235, 0)');
            ctx.strokeStyle = fg;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(c.x - flareLen, c.y);
            ctx.lineTo(c.x + flareLen, c.y);
            ctx.stroke();
          }
        }
        ctx.globalCompositeOperation = 'source-over';
        return;
      }

      if (kind === 'ny2027_fx_neon_galaxy') {
        const cx = width * 0.5;
        const cy = compact ? height * 0.5 : height * 0.36;

        ctx.globalCompositeOperation = 'lighter';

        // Deep volumetric blue/purple nebula bloom
        const nebula1 = ctx.createRadialGradient(
          cx + Math.sin(elapsed * 0.55) * width * 0.14,
          cy + Math.cos(elapsed * 0.4) * height * 0.08,
          0,
          cx,
          cy,
          Math.max(width, height) * 0.65
        );
        nebula1.addColorStop(0, 'rgba(139, 92, 246, 0.28)');
        nebula1.addColorStop(0.4, 'rgba(56, 189, 248, 0.16)');
        nebula1.addColorStop(0.75, 'rgba(88, 28, 135, 0.08)');
        nebula1.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = nebula1;
        ctx.fillRect(0, 0, width, height);

        const nebula2 = ctx.createRadialGradient(
          width * 0.2 + Math.cos(elapsed * 0.45) * 20,
          height * 0.75,
          0,
          width * 0.2,
          height * 0.75,
          width * 0.55
        );
        nebula2.addColorStop(0, 'rgba(192, 132, 252, 0.2)');
        nebula2.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = nebula2;
        ctx.fillRect(0, 0, width, height);

        // 3D tilted HDR cosmic energy rings
        const ringSpecs = [
          { rx: width * 0.46, ry: height * (compact ? 0.18 : 0.16), tilt: -0.26 + Math.sin(elapsed * 0.45) * 0.04, c1: '#38BDF8', c2: '#A855F7', lw: compact ? 2.2 : 4.2, speed: 0.7 },
          { rx: width * 0.39, ry: height * (compact ? 0.23 : 0.21), tilt: 0.34 + Math.cos(elapsed * 0.38) * 0.04, c1: '#E879F9', c2: '#60A5FA', lw: compact ? 1.8 : 3.2, speed: -0.55 },
          { rx: width * 0.54, ry: height * (compact ? 0.13 : 0.11), tilt: -0.08 + Math.sin(elapsed * 0.3) * 0.03, c1: '#6366F1', c2: '#22D3EE', lw: compact ? 1.5 : 2.6, speed: 0.4 },
        ];

        for (const ring of ringSpecs) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(ring.tilt);
          const sweep = ctx.createLinearGradient(-ring.rx, 0, ring.rx, 0);
          sweep.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
          sweep.addColorStop(0.28, ring.c1);
          sweep.addColorStop(0.55, '#F5F3FF');
          sweep.addColorStop(0.78, ring.c2);
          sweep.addColorStop(1, 'rgba(168, 85, 247, 0.08)');

          // Outer soft HDR glow pass
          ctx.strokeStyle = sweep;
          ctx.lineWidth = ring.lw * 3.4;
          ctx.globalAlpha = 0.22;
          ctx.beginPath();
          ctx.ellipse(0, 0, ring.rx, ring.ry, 0, 0, Math.PI * 2);
          ctx.stroke();

          // Sharp plasma core arc
          const arcStart = elapsed * ring.speed;
          ctx.lineWidth = ring.lw;
          ctx.globalAlpha = 0.85;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.ellipse(0, 0, ring.rx, ring.ry, 0, arcStart, arcStart + Math.PI * 1.45);
          ctx.stroke();

          // Orbiting incandescent node
          const hx = Math.cos(arcStart + Math.PI * 1.45) * ring.rx;
          const hy = Math.sin(arcStart + Math.PI * 1.45) * ring.ry;
          const hGrad = ctx.createRadialGradient(hx, hy, 0, hx, hy, ring.lw * 5);
          hGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
          hGrad.addColorStop(0.35, ring.c1);
          hGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = hGrad;
          ctx.beginPath();
          ctx.arc(hx, hy, ring.lw * 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Orbiting depth-sorted stardust
        for (const p of galaxyParticles) {
          p.angle += p.speed * dt;
          const rx = width * p.radiusRatioX;
          const ry = height * p.radiusRatioY;
          const lx = Math.cos(p.angle) * rx;
          const ly = Math.sin(p.angle) * ry;
          const x = cx + lx * Math.cos(p.tilt) - ly * Math.sin(p.tilt);
          const y = cy + lx * Math.sin(p.tilt) + ly * Math.cos(p.tilt);
          const depthAlpha = 0.45 + 0.55 * ((Math.sin(p.angle) + 1) * 0.5);
          const twinkle = 0.6 + 0.4 * Math.sin(elapsed * 4 + p.twinklePhase);
          ctx.globalAlpha = depthAlpha * twinkle;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(x, y, p.size * (0.65 + depthAlpha * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        return;
      }

      // --- 4. ROYAL CELEBRATION (Gold confetti + volumetric rays + golden bokeh) ---
      ctx.globalCompositeOperation = 'lighter';
      const rayOriginX = width * 0.5;
      const rayOriginY = -height * 0.12;
      const rayCount = compact ? 3 : 6;
      for (let i = 0; i < rayCount; i++) {
        const sway = Math.sin(elapsed * 0.45 + i * 1.1) * 0.08;
        const ang = Math.PI * 0.28 + (i / Math.max(1, rayCount - 1)) * Math.PI * 0.44 + sway;
        const rLen = Math.hypot(width, height) * 1.15;
        const halfSpread = 0.065;
        const rg = ctx.createRadialGradient(rayOriginX, rayOriginY, 0, rayOriginX, rayOriginY, rLen);
        rg.addColorStop(0, 'rgba(254, 240, 138, 0.18)');
        rg.addColorStop(0.45, 'rgba(245, 158, 11, 0.06)');
        rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(rayOriginX, rayOriginY);
        ctx.lineTo(rayOriginX + Math.cos(ang - halfSpread) * rLen, rayOriginY + Math.sin(ang - halfSpread) * rLen);
        ctx.lineTo(rayOriginX + Math.cos(ang + halfSpread) * rLen, rayOriginY + Math.sin(ang + halfSpread) * rLen);
        ctx.closePath();
        ctx.fill();
      }

      // Warm golden bokeh dust floating upward
      for (const d of royalDust) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.y < -12) {
          d.y = height + 12;
          d.x = Math.random() * width;
        }
        const a = d.alpha * (0.55 + 0.45 * Math.sin(elapsed * 2.2 + d.phase));
        const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.size * 3.8);
        g.addColorStop(0, `rgba(255, 251, 235, ${a})`);
        g.addColorStop(0.35, `rgba(250, 204, 21, ${a * 0.45})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * 3.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalCompositeOperation = 'source-over';

      // Realistic 3D-tumbling metallic gold confetti ribbons
      for (const c of confetti) {
        c.tilt += c.vTilt * dt;
        c.rot += c.vRot * dt;
        c.x += (c.vx + Math.sin(elapsed * c.swaySpeed + c.swayPhase) * 24) * dt;
        c.y += c.vy * dt;
        if (c.y > height + 16) {
          c.y = -14;
          c.x = Math.random() * width;
        }
        if (c.x < -16) c.x = width + 16;
        if (c.x > width + 16) c.x = -16;

        const faceCos = Math.cos(c.tilt);
        const absCos = Math.abs(faceCos);
        const tone = CONFETTI_TONES[c.tone];
        const color = absCos > 0.72 ? tone.lit : faceCos > 0 ? tone.mid : tone.dark;

        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.scale(1, Math.max(0.16, absCos));
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.75 + 0.25 * c.depth;
        ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h);

        // Specular glint flash when ribbon faces camera
        if (absCos > 0.88) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w * 0.55, c.h);
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };

    // Draw initial crisp frame immediately
    renderFrame(0.016);

    if (animated && active && inViewport) {
      const tick = (now: number) => {
        if (stopped) return;
        if (typeof document !== 'undefined' && document.hidden) {
          lastTime = now;
          rafId = window.requestAnimationFrame(tick);
          return;
        }
        if (budget.minFrameMs > 0 && now - lastRenderTime < budget.minFrameMs) {
          rafId = window.requestAnimationFrame(tick);
          return;
        }
        lastRenderTime = now;
        const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
        lastTime = now;
        renderFrame(dt);
        if (playOnce && elapsed >= durationSec) {
          stopped = true;
          ctx.clearRect(0, 0, width, height);
          return;
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    }

    window.addEventListener('resize', resize);
    return () => {
      stopped = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [kind, compact, animated, active, playOnce, durationSec, replayKey, inViewport]);

  return (
    <div ref={hostRef} className="absolute inset-0 w-full h-full pointer-events-none select-none overflow-hidden rounded-[inherit]">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="w-full h-full block pointer-events-none"
      />
    </div>
  );
};

export const ProfileEffectOverlay: React.FC<ProfileEffectOverlayProps> = ({
  effectId,
  animated = true,
  variant = 'full',
  className = '',
  durationSec = DEFAULT_PROFILE_EFFECT_DURATION_SEC,
  playOnce = false,
  active = true,
  replayKey = 0,
  onComplete,
}) => {
  const meta = getProfileEffectMeta(effectId);
  const safeDurationSec = normalizeProfileEffectDuration(durationSec);
  const [phase, setPhase] = useState<'playing' | 'fading' | 'done'>(
    active ? 'playing' : 'done'
  );
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!meta || !active) {
      setPhase('done');
      return;
    }

    if (!playOnce) {
      setPhase('playing');
      return;
    }

    setPhase('playing');
    const totalMs = safeDurationSec * 1000;
    const fadeLeadMs = Math.min(700, Math.round(totalMs * 0.2));
    const fadeStartMs = Math.max(400, totalMs - fadeLeadMs);

    const fadeTimer = window.setTimeout(() => {
      setPhase('fading');
    }, fadeStartMs);
    const doneTimer = window.setTimeout(() => {
      setPhase('done');
      onCompleteRef.current?.();
    }, totalMs);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [meta?.id, active, playOnce, safeDurationSec, replayKey]);

  if (!meta) return null;
  if (!active || (playOnce && phase === 'done')) return null;

  const isCompact = variant === 'compact';
  const motionClass = animated && phase !== 'done' ? 'fc-effect-animated' : '';
  const opacityClass = playOnce && phase === 'fading' ? 'opacity-0' : 'opacity-100';

  if (meta.id === '1481391006199971951') {
    return (
      <div
        aria-hidden="true"
        data-profile-effect="1481391006199971951"
        data-effect-duration={safeDurationSec}
        data-effect-state={phase}
        className={`pointer-events-none select-none absolute inset-0 overflow-hidden rounded-[inherit] transition-opacity duration-500 ${opacityClass} ${motionClass} ${className}`}
      >
        <div
          className="fc-effect-pulse absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 10% 10%, rgba(220,38,38,0.32), transparent 52%), radial-gradient(circle at 90% 90%, rgba(37,99,235,0.32), transparent 55%), radial-gradient(circle at 50% 50%, rgba(15,8,16,0.65), rgba(5,5,7,0.85))',
          }}
        />
        <div className="absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-[#EF4444]/45" />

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

        {!isCompact && (
          <>
            <span className="fc-hero-streak absolute top-[20%] right-[12%] w-24 h-[2.5px] -rotate-45 rounded-full bg-gradient-to-r from-transparent via-[#EF4444] to-white" />
            <span
              className="fc-hero-streak absolute bottom-[25%] left-[10%] w-20 h-[2.5px] -rotate-45 rounded-full bg-gradient-to-r from-transparent via-[#3B82F6] to-white"
              style={{ animationDelay: '0.8s' }}
            />
          </>
        )}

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
  }

  if (
    meta.id === 'ny2027_fx_fireworks' ||
    meta.id === 'ny2027_fx_starfall' ||
    meta.id === 'ny2027_fx_neon_galaxy' ||
    meta.id === 'ny2027_fx_royal_sparkle'
  ) {
    const ringStyle =
      meta.id === 'ny2027_fx_neon_galaxy'
        ? 'ring-purple-400/40'
        : meta.id === 'ny2027_fx_royal_sparkle'
        ? 'ring-yellow-300/45'
        : 'ring-amber-400/35';

    const bgGlow =
      meta.id === 'ny2027_fx_neon_galaxy'
        ? 'radial-gradient(ellipse at 50% 25%, rgba(76,29,149,0.28), rgba(15,23,42,0.16) 55%, transparent 80%)'
        : meta.id === 'ny2027_fx_royal_sparkle'
        ? 'radial-gradient(ellipse at 50% 10%, rgba(250,204,21,0.22), rgba(180,83,9,0.08) 55%, transparent 85%)'
        : meta.id === 'ny2027_fx_starfall'
        ? 'linear-gradient(145deg, rgba(251,191,36,0.12) 0%, transparent 48%, rgba(217,119,6,0.14) 100%)'
        : 'radial-gradient(circle at 20% 20%, rgba(245,158,11,0.14), transparent 50%), radial-gradient(circle at 82% 24%, rgba(250,204,21,0.12), transparent 52%)';

    return (
      <div
        aria-hidden="true"
        data-profile-effect={meta.id}
        data-effect-duration={safeDurationSec}
        data-effect-state={phase}
        className={`pointer-events-none select-none absolute inset-0 overflow-hidden rounded-[inherit] transition-opacity duration-500 ${opacityClass} ${motionClass} ${className}`}
      >
        {/* Base atmospheric HDR tint */}
        <div
          className="absolute inset-0"
          style={{ background: bgGlow }}
        />

        {/* Photorealistic 60 FPS Canvas 2D Particle Engine */}
        <CinematicProfileVfxCanvas
          kind={meta.id}
          compact={isCompact}
          animated={animated}
          active={active && phase !== 'done'}
          playOnce={playOnce}
          durationSec={safeDurationSec}
          replayKey={replayKey}
        />

        {/* Photorealistic floating 3D HDR Royal Crown emblem for Royal Celebration */}
        {meta.id === 'ny2027_fx_royal_sparkle' && (
          <img
            src={royalCrownVfxUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            className={`pointer-events-none select-none absolute left-1/2 -translate-x-1/2 object-contain mix-blend-screen transition-transform ${
              isCompact
                ? 'top-1 w-12 h-12 opacity-80'
                : 'top-2 sm:top-3 w-24 h-24 sm:w-32 sm:h-32 opacity-75 fc-ny-crown-float'
            }`}
            style={{
              WebkitMaskImage:
                'radial-gradient(circle at 50% 50%, black 38%, transparent 74%)',
              maskImage:
                'radial-gradient(circle at 50% 50%, black 38%, transparent 74%)',
            }}
          />
        )}

        <div className={`absolute inset-0 rounded-[inherit] ring-1 ring-inset ${ringStyle}`} />
      </div>
    );
  }

  return null;
};
