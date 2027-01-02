import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

export interface NewYearLaunchPopupProps {
  open: boolean;
  userName?: string | null;
  username?: string | null;
  reducedMotion?: boolean;
  onDismiss: () => void | Promise<void>;
  onOpenFestival?: () => void;
}

interface LaunchRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  trail: Array<{ x: number; y: number }>;
}

interface LaunchSpark {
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

interface LaunchFlash {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
}

const POPUP_PALETTES = [
  ['#FFFFFF', '#FFFBEB', '#FDE047', '#F59E0B', '#B45309'],
  ['#FFFFFF', '#FEF08A', '#FACC15', '#EA580C', '#78350F'],
  ['#FFF7ED', '#FED7AA', '#FBBF24', '#D97706', '#92400E'],
];

export const NewYearLaunchPopup: React.FC<NewYearLaunchPopupProps> = ({
  open,
  userName = 'Player',
  username,
  reducedMotion = false,
  onDismiss,
  onOpenFestival,
}) => {
  // Stage 1: Full-screen realistic HDR fireworks (0-2s)
  // Stage 2: Glowing 2027 hero title reveal (~2s)
  // Stage 3: Full greeting + actions
  const [stage, setStage] = useState<1 | 2 | 3>(reducedMotion ? 3 : 1);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (reducedMotion) {
      setStage(3);
      return;
    }
    setStage(1);
    const tYear = window.setTimeout(() => setStage(2), 1950);
    const tGreet = window.setTimeout(() => setStage(3), 2450);
    return () => {
      window.clearTimeout(tYear);
      window.clearTimeout(tGreet);
    };
  }, [open, reducedMotion]);

  // Full-screen photorealistic HDR Canvas 2D fireworks engine
  useEffect(() => {
    if (!open || reducedMotion || typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let width = 1;
    let height = 1;
    let lastTime = performance.now();
    let elapsed = 0;
    let nextLaunchAt = 0.25;
    const rockets: LaunchRocket[] = [];
    const sparks: LaunchSpark[] = [];
    const flashes: LaunchFlash[] = [];
    const maxSparks = 520;

    const resize = () => {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const spawnBurst = (cx: number, cy: number, scale = 1) => {
      const palette = POPUP_PALETTES[Math.floor(Math.random() * POPUP_PALETTES.length)];
      const count = 95;
      flashes.push({
        x: cx,
        y: cy,
        radius: 175 * scale,
        life: 0,
        maxLife: 0.65,
        color: palette[2],
      });
      for (let i = 0; i < count; i++) {
        if (sparks.length >= maxSparks) break;
        const layer = i % 4 === 0 ? 0.45 : i % 2 === 0 ? 0.78 : 1;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
        const speed = (135 + Math.random() * 145) * scale * layer;
        sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 1.5 + Math.random() * 1.1,
          color: palette[2 + Math.floor(Math.random() * 3)],
          coreColor: palette[0],
          size: 1.5 + Math.random() * 1.8,
          drag: 0.96,
          gravity: 54,
          flicker: Math.random() * Math.PI * 2,
          trail: [{ x: cx, y: cy }],
        });
      }
    };

    const launchRocket = (xPct?: number) => {
      const sx = width * (xPct ?? 0.1 + Math.random() * 0.8);
      const sy = height + 10;
      rockets.push({
        x: sx,
        y: sy,
        vx: (Math.random() - 0.5) * 35,
        vy: -(height * (0.68 + Math.random() * 0.25)),
        targetY: height * (0.14 + Math.random() * 0.34),
        trail: [{ x: sx, y: sy }],
      });
    };

    // Grand opening full-viewport fireworks salvo
    spawnBurst(width * 0.24, height * 0.28, 1.15);
    spawnBurst(width * 0.76, height * 0.26, 1.1);
    const tMid = window.setTimeout(() => spawnBurst(width * 0.5, height * 0.22, 1.35), 420);
    const tL = window.setTimeout(() => spawnBurst(width * 0.18, height * 0.55, 0.95), 900);
    const tR = window.setTimeout(() => spawnBurst(width * 0.84, height * 0.52, 0.95), 1180);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      if (elapsed >= nextLaunchAt) {
        launchRocket();
        if (elapsed < 2.2) launchRocket();
        nextLaunchAt = elapsed + (elapsed < 2.2 ? 0.58 : 1.05) + Math.random() * 0.45;
      }

      // Deep night-sky motion fade for realistic lingering smoke trails
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(4, 4, 8, 0.22)';
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = 'lighter';

      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i];
        f.life += dt;
        if (f.life >= f.maxLife) {
          flashes.splice(i, 1);
          continue;
        }
        const t = 1 - f.life / f.maxLife;
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius * (1.28 - t * 0.2));
        g.addColorStop(0, `rgba(255, 251, 235, ${t * 0.55})`);
        g.addColorStop(0.32, `rgba(250, 204, 21, ${t * 0.28})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius * 1.28, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy += 125 * dt;
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 10) r.trail.shift();
        if (r.trail.length > 1) {
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.78)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(r.trail[0].x, r.trail[0].y);
          for (let j = 1; j < r.trail.length; j++) ctx.lineTo(r.trail[j].x, r.trail[j].y);
          ctx.stroke();
        }
        ctx.fillStyle = '#FFFBEB';
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
        if (r.y <= r.targetY || r.vy >= -30) {
          spawnBurst(r.x, r.y, 0.85 + Math.random() * 0.45);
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
        if (p.trail.length > 12) p.trail.shift();

        const norm = p.life / p.maxLife;
        const fade = Math.max(0, 1 - Math.pow(norm, 1.75));
        const flicker = norm > 0.55 ? 0.6 + 0.4 * Math.sin(elapsed * 30 + p.flicker) : 1;
        const alpha = fade * flicker;

        if (p.trail.length > 1) {
          const grad = ctx.createLinearGradient(p.trail[0].x, p.trail[0].y, p.x, p.y);
          grad.addColorStop(0, 'rgba(245, 158, 11, 0)');
          grad.addColorStop(1, p.color);
          ctx.globalAlpha = alpha * 0.88;
          ctx.strokeStyle = grad;
          ctx.lineWidth = p.size;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.trail[0].x, p.trail[0].y);
          for (let j = 1; j < p.trail.length; j++) ctx.lineTo(p.trail[j].x, p.trail[j].y);
          ctx.stroke();
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = norm < 0.22 ? p.coreColor : p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - norm * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(tMid);
      window.clearTimeout(tL);
      window.clearTimeout(tR);
      window.removeEventListener('resize', resize);
    };
  }, [open, reducedMotion]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onDismiss]);

  const cleanName = (userName || 'Friend').trim() || 'Friend';
  const cleanHandle = (username || '').trim().replace(/^@+/, '');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Happy New Year 2027"
          data-testid="ny2027-launch-popup"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.12 : 0.35 }}
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center p-6 bg-[#040408]/95 overflow-hidden"
        >
          {/* Full-screen Photorealistic HDR Fireworks Canvas */}
          {!reducedMotion && (
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 w-full h-full"
            />
          )}

          {/* Warm ambient rim glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 50% 42%, rgba(250,204,21,0.16), rgba(0,0,0,0.4) 65%, rgba(0,0,0,0.8) 100%)',
            }}
          />

          {/* Top-right Close X button */}
          <button
            type="button"
            onClick={() => void onDismiss()}
            aria-label="Close celebration popup"
            data-testid="ny2027-launch-popup-close"
            className="fixed top-5 right-5 z-30 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/55 border border-amber-300/35 text-amber-100 hover:bg-black/80 hover:text-white cursor-pointer transition-colors backdrop-blur-md"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Foreground Typography Reveal */}
          <div className="relative z-20 flex flex-col items-center text-center max-w-xl w-full">
            <p className="text-xs font-semibold tracking-[0.22em] text-amber-200/90 uppercase mb-4">
              Flick Chat New Year Festival
            </p>

            <motion.div
              initial={reducedMotion ? false : { opacity: 0, scale: 0.78, y: 12 }}
              animate={{
                opacity: stage >= 2 ? 1 : 0.25,
                scale: stage >= 2 ? 1 : 0.88,
                y: stage >= 2 ? 0 : 12,
              }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              className="font-display font-black text-7xl sm:text-9xl tracking-tight leading-none select-none"
              style={{
                background:
                  'linear-gradient(180deg, #FFFFFF 0%, #FEF08A 35%, #F59E0B 72%, #92400E 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                filter: 'drop-shadow(0 6px 40px rgba(250, 204, 21, 0.65))',
              }}
            >
              2027
            </motion.div>

            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 14 }}
              animate={{
                opacity: stage >= 3 ? 1 : 0,
                y: stage >= 3 ? 0 : 14,
              }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="mt-5 space-y-2.5"
            >
              <h2
                className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight"
                style={{ textShadow: '0 4px 24px rgba(0,0,0,0.9)' }}
              >
                Happy New Year 2027!
              </h2>
              <p
                className="text-lg sm:text-xl font-semibold text-amber-200 tracking-wide"
                style={{ textShadow: '0 2px 16px rgba(0,0,0,0.95)' }}
              >
                Happy New Year, {cleanHandle ? `@${cleanHandle}` : cleanName}!
              </p>
              <p className="text-sm text-neutral-300 max-w-md mx-auto leading-relaxed pt-1">
                Join the 6-day celebration (Jan 1 – Jan 6) to unlock exclusive photorealistic 2027 profile decorations, HDR profile effects, and daily coin rewards.
              </p>

              <div className="pt-6 flex flex-col sm:flex-row items-center justify-center gap-3 w-full">
                {onOpenFestival && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenFestival();
                      void onDismiss();
                    }}
                    className="w-full sm:w-auto min-h-[46px] px-7 rounded-2xl bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 text-black font-bold text-sm hover:brightness-105 cursor-pointer transition-all shadow-[0_12px_36px_rgba(245,158,11,0.4)]"
                  >
                    Explore 2027 Festival
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onDismiss()}
                  className="w-full sm:w-auto min-h-[46px] px-7 rounded-2xl bg-white/10 border border-white/20 text-white font-semibold text-sm hover:bg-white/20 cursor-pointer transition-colors backdrop-blur-md"
                >
                  Continue to Flick Chat
                </button>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
