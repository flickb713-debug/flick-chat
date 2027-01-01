import React, { useEffect, useRef, useState } from 'react';
import { getAdaptiveCanvasBudget } from '../lib/performanceMode';

export interface NewYear2027FireworksOverlayProps {
  open: boolean;
  userName?: string | null;
  reducedMotion?: boolean;
  durationMs?: number;
  onComplete?: () => void;
  className?: string;
}

interface FireworkRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  trail: Array<{ x: number; y: number }>;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  coreColor: string;
  size: number;
  drag: number;
  gravity: number;
  flicker: number;
  trail: Array<{ x: number; y: number }>;
}

interface BloomFlash {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

const GOLD_PALETTES = [
  ['#FFFFFF', '#FFFBEB', '#FDE047', '#F59E0B', '#B45309'],
  ['#FFFBEB', '#FEF08A', '#FACC15', '#EA580C', '#92400E'],
];

export const NewYear2027FireworksOverlay: React.FC<NewYear2027FireworksOverlayProps> = ({
  open,
  userName = 'Player',
  reducedMotion = false,
  durationMs = 3600,
  onComplete,
  className = '',
}) => {
  const [fadingOut, setFadingOut] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!open) {
      setFadingOut(false);
      return;
    }

    setFadingOut(false);
    const fadeStartMs = Math.max(1800, durationMs - 650);
    const fadeTimer = window.setTimeout(() => setFadingOut(true), fadeStartMs);
    const doneTimer = window.setTimeout(() => {
      onCompleteRef.current?.();
    }, durationMs);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [open, durationMs]);

  useEffect(() => {
    if (!open || reducedMotion || typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const budget = getAdaptiveCanvasBudget(2);
    let rafId = 0;
    let width = 1;
    let height = 1;
    let lastTime = performance.now();
    let lastRenderTime = 0;
    let elapsed = 0;
    const rockets: FireworkRocket[] = [];
    const sparks: FireworkSpark[] = [];
    const flashes: BloomFlash[] = [];
    const maxParticles = Math.max(90, Math.round(320 * budget.particleScale));

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = budget.dpr;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const spawnBurst = (cxPct: number, cyPct: number, scale = 1) => {
      const cx = width * cxPct;
      const cy = height * cyPct;
      const palette = GOLD_PALETTES[Math.floor(Math.random() * GOLD_PALETTES.length)];
      flashes.push({ x: cx, y: cy, radius: 135 * scale, life: 0, maxLife: 0.55 });
      const count = Math.max(24, Math.round(82 * budget.particleScale));
      for (let i = 0; i < count; i++) {
        if (sparks.length >= maxParticles) break;
        const inner = i % 3 === 0 ? 0.54 : 1;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
        const speed = (105 + Math.random() * 88) * scale * inner;
        sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 1.45 + Math.random() * 0.85,
          color: palette[2 + Math.floor(Math.random() * 3)],
          coreColor: palette[0],
          size: 1.5 + Math.random() * 1.4,
          drag: 0.958,
          gravity: 48,
          flicker: Math.random() * Math.PI * 2,
          trail: [{ x: cx, y: cy }],
        });
      }
    };

    const launchRocket = (xPct: number, targetYPct: number) => {
      const sx = width * xPct;
      const sy = height * 0.96;
      rockets.push({
        x: sx,
        y: sy,
        vx: (Math.random() - 0.5) * 16,
        vy: -height * 0.95,
        targetY: height * targetYPct,
        trail: [{ x: sx, y: sy }],
      });
    };

    spawnBurst(0.22, 0.24, 1.0);
    spawnBurst(0.78, 0.22, 0.96);
    const t1 = window.setTimeout(() => spawnBurst(0.5, 0.17, 1.15), 420);
    const t2 = window.setTimeout(() => launchRocket(0.18, 0.42), 620);
    const t3 = window.setTimeout(() => launchRocket(0.82, 0.4), 950);
    const t4 = window.setTimeout(() => spawnBurst(0.32, 0.34, 0.88), 1650);
    const t5 = window.setTimeout(() => spawnBurst(0.7, 0.32, 0.88), 2050);

    const tick = (now: number) => {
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
      elapsed += dt;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i];
        f.life += dt;
        if (f.life >= f.maxLife) {
          flashes.splice(i, 1);
          continue;
        }
        const t = 1 - f.life / f.maxLife;
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius * (1.25 - t * 0.2));
        g.addColorStop(0, `rgba(255, 251, 235, ${t * 0.5})`);
        g.addColorStop(0.35, `rgba(250, 204, 21, ${t * 0.26})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius * 1.25, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy += 120 * dt;
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 9) r.trail.shift();
        if (r.trail.length > 1) {
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.78)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(r.trail[0].x, r.trail[0].y);
          for (let j = 1; j < r.trail.length; j++) ctx.lineTo(r.trail[j].x, r.trail[j].y);
          ctx.stroke();
        }
        if (r.y <= r.targetY || r.vy >= -20) {
          spawnBurst(r.x / width, r.y / height, 0.92);
          rockets.splice(i, 1);
        }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        const damp = Math.pow(p.drag, dt * 60);
        p.vx *= damp;
        p.vy = p.vy * damp + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 10) p.trail.shift();

        const norm = p.life / p.maxLife;
        const fade = Math.max(0, 1 - Math.pow(norm, 1.8));
        const flicker = norm > 0.55 ? 0.65 + 0.35 * Math.sin(elapsed * 28 + p.flicker) : 1;
        const alpha = fade * flicker;

        if (p.trail.length > 1) {
          const grad = ctx.createLinearGradient(p.trail[0].x, p.trail[0].y, p.x, p.y);
          grad.addColorStop(0, 'rgba(245, 158, 11, 0)');
          grad.addColorStop(1, p.color);
          ctx.globalAlpha = alpha * 0.85;
          ctx.strokeStyle = grad;
          ctx.lineWidth = p.size;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.trail[0].x, p.trail[0].y);
          for (let j = 1; j < p.trail.length; j++) ctx.lineTo(p.trail[j].x, p.trail[j].y);
          ctx.stroke();
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = norm < 0.25 ? p.coreColor : p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - norm * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
      window.clearTimeout(t5);
      window.removeEventListener('resize', resize);
    };
  }, [open, reducedMotion]);

  if (!open) return null;

  const cleanName = (userName || 'Friend').trim() || 'Friend';

  return (
    <div
      aria-live="polite"
      data-testid="ny2027-profile-fireworks-overlay"
      className={`pointer-events-none select-none absolute inset-0 z-30 overflow-hidden rounded-[inherit] transition-opacity duration-600 ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      } ${className}`}
      style={{
        background:
          'radial-gradient(circle at 50% 22%, rgba(250,204,21,0.18), rgba(0,0,0,0.28) 58%, transparent 100%)',
      }}
    >
      {!reducedMotion && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none"
        />
      )}

      {/* Clean unboxed golden HDR greeting preserving underlying avatar & buttons */}
      <div className="relative z-10 flex flex-col items-center justify-start pt-5 sm:pt-7 px-4 text-center">
        <div
          className="font-display font-black tracking-tight text-4xl sm:text-5xl leading-none"
          style={{
            background: 'linear-gradient(180deg, #FFFFFF 0%, #FEF08A 38%, #D97706 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            filter: 'drop-shadow(0 4px 22px rgba(250, 204, 21, 0.78))',
          }}
        >
          2027
        </div>
        <p
          className="mt-1.5 text-sm sm:text-base font-bold text-amber-50 tracking-wide"
          style={{
            textShadow: '0 2px 14px rgba(0,0,0,0.95), 0 0 18px rgba(245,158,11,0.55)',
          }}
        >
          Happy New Year, {cleanName}!
        </p>
      </div>
    </div>
  );
};
