import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AnimatedAvatarDecoration,
  DECORATION_FRAME_MAP,
  TOKEN_TO_PX,
  computeDecorationGeometry,
  getAllDecorationIds,
  isSupportedDecorationId,
  resolveSizePx,
  type AvatarSizeToken,
} from '../components/AnimatedAvatarDecoration';
import { Avatar } from '../components/Avatar';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog';

const ALL_DECORATION_IDS = getAllDecorationIds();
const ALL_SIZE_TOKENS: AvatarSizeToken[] = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', 'hero'];
const CONSTRAINED_BOX_SIZES = [36, 44, 54, 68, 96, 108, 120, 154, 188];

function decodePngRgba512(filePath: string): { width: number; height: number; pixels: Buffer } {
  const buf = fs.readFileSync(filePath);
  const sig = buf.subarray(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') {
    throw new Error(`Invalid PNG signature in ${filePath}`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  let pos = 8;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString();
    if (type === 'IDAT') idat.push(buf.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rowBytes = width * 4;
  const stride = rowBytes + 1;
  const recon = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * stride];
    for (let x = 0; x < rowBytes; x++) {
      const val = raw[y * stride + 1 + x];
      const a = x >= 4 ? recon[y * rowBytes + x - 4] : 0;
      const b = y > 0 ? recon[(y - 1) * rowBytes + x] : 0;
      const c = x >= 4 && y > 0 ? recon[(y - 1) * rowBytes + x - 4] : 0;
      let out = val;
      if (filter === 1) out = (val + a) & 255;
      else if (filter === 2) out = (val + b) & 255;
      else if (filter === 3) out = (val + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        out = (val + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      recon[y * rowBytes + x] = out;
    }
  }
  return { width, height, pixels: recon };
}

describe('Avatar Decoration Geometry, Cropping Prevention & Realistic Physics Animations', () => {
  it('registers all 16 catalog decorations in DECORATION_FRAME_MAP', () => {
    expect(ALL_DECORATION_IDS.length).toBe(16);
    for (const item of DEFAULT_AVATAR_DECORATIONS) {
      expect(isSupportedDecorationId(item.id)).toBe(true);
      expect(DECORATION_FRAME_MAP[item.id as keyof typeof DECORATION_FRAME_MAP]).toBeDefined();
    }
  });

  it.each(ALL_DECORATION_IDS)(
    'verifies on-disk 512x512 RGBA PNG + WebP exist and center cutout is transparent for %s',
    (decId) => {
      const decDir = path.join(process.cwd(), 'public/assets/decorations');
      const pngPath = path.join(decDir, `${decId}.png`);
      const webpPath = path.join(decDir, `${decId}.webp`);
      expect(fs.existsSync(pngPath)).toBe(true);
      expect(fs.existsSync(webpPath)).toBe(true);
      expect(fs.statSync(pngPath).size).toBeGreaterThan(2048);
      expect(fs.statSync(webpPath).size).toBeGreaterThan(1024);

      const { width, height, pixels } = decodePngRgba512(pngPath);
      expect(width).toBe(512);
      expect(height).toBe(512);

      // Center face cutout must be transparent so avatar faces never get occluded
      const centerAlpha = pixels[(256 * 512 + 256) * 4 + 3];
      expect(centerAlpha).toBeLessThanOrEqual(5);
    }
  );

  it.each(ALL_DECORATION_IDS)(
    'validates asset URLs, calibrated scale, cutout coverage, headroom, and glow config for %s',
    (decId) => {
      const cfg = DECORATION_FRAME_MAP[decId as keyof typeof DECORATION_FRAME_MAP];
      expect(cfg.imageUrl.startsWith('/assets/decorations/')).toBe(true);
      expect(cfg.overlayScale).toBeGreaterThanOrEqual(1.25);
      expect(cfg.overlayScale).toBeLessThanOrEqual(3.0);
      expect(cfg.innerCutoutPct).toBeGreaterThanOrEqual(28);
      expect(cfg.innerCutoutPct).toBeLessThanOrEqual(82);
      const cutoutToAvatarRatio = (cfg.overlayScale * cfg.innerCutoutPct) / 100;
      expect(cutoutToAvatarRatio).toBeGreaterThanOrEqual(0.88);
      expect(cutoutToAvatarRatio).toBeLessThanOrEqual(1.06);
      expect(cfg.visualExtentRatio).toBeGreaterThan(0.7);
      expect(cfg.visualExtentRatio).toBeLessThanOrEqual(1.0);
      expect(cfg.effectHeadroom).toBeGreaterThanOrEqual(1.0);
      expect(cfg.glowColor).toBeTruthy();
      expect(cfg.motionClass.startsWith('fc-dec-motion-')).toBe(true);
    }
  );

  it.each(ALL_DECORATION_IDS)(
    'guarantees zero container clipping across all constrained box sizes for %s',
    (decId) => {
      const cfg = DECORATION_FRAME_MAP[decId as keyof typeof DECORATION_FRAME_MAP];
      for (const boxPx of CONSTRAINED_BOX_SIZES) {
        const { px, overlaySize, visualSpanPx } = computeDecorationGeometry(cfg, 104, boxPx);
        expect(px).toBeGreaterThanOrEqual(boxPx < 64 ? 14 : 24);
        expect(overlaySize).toBeGreaterThanOrEqual(px);
        if (px > (boxPx < 64 ? 14 : 24)) {
          expect(visualSpanPx).toBeLessThanOrEqual(boxPx + 1);
        }
      }
    }
  );

  it.each(ALL_DECORATION_IDS)(
    'renders animated DOM layer cleanly with overflow-visible and centered origin for %s',
    (decId) => {
      const cfg = DECORATION_FRAME_MAP[decId as keyof typeof DECORATION_FRAME_MAP];
      const html = renderToStaticMarkup(
        React.createElement(AnimatedAvatarDecoration, {
          avatarUrl: 'https://cdn.example.com/player.png',
          decorationId: decId,
          size: 'lg',
          fitWithinPx: 120,
          animated: true,
          name: 'Pro Gamer',
        })
      );
      expect(html).toContain('overflow-visible');
      expect(html).toContain(`data-decoration-id="${decId}"`);
      expect(html).toContain('fc-dec-animated');
      expect(html).toContain(cfg.motionClass);
      expect(html).toContain('transform-origin:center center');
      expect(html).toContain(`translate(${cfg.offsetXPct}%, ${cfg.offsetYPct}%)`);
    }
  );

  it.each(ALL_DECORATION_IDS)(
    'renders cleanly inside Avatar wrapper with status indicator and fitWithinPx forwarding for %s',
    (decId) => {
      const html = renderToStaticMarkup(
        React.createElement(Avatar, {
          src: 'https://cdn.example.com/u.png',
          name: 'Squad Ace',
          decorationId: decId,
          size: 'md',
          fitWithinPx: 92,
          showStatus: true,
          status: 'online',
        })
      );
      expect(html).toContain(`data-decoration-id="${decId}"`);
      expect(html).toContain('aria-label="Status online"');
      expect(html).toContain('overflow-visible');
    }
  );

  it.each(ALL_DECORATION_IDS)(
    'respects static non-animated mode cleanly without rendering particle layers for %s',
    (decId) => {
      const html = renderToStaticMarkup(
        React.createElement(AnimatedAvatarDecoration, {
          avatarUrl: null,
          decorationId: decId,
          size: 64,
          animated: false,
          centerMode: 'transparent',
        })
      );
      expect(html).toContain('fc-dec-static');
      expect(html).not.toContain('fc-dec-animated');
      expect(html).not.toContain('fc-fx-ember-1');
      expect(html).not.toContain('fc-fx-crown-shimmer');
      expect(html).not.toContain('fc-fx-icicle-cracks');
      expect(html).not.toContain('rounded-full overflow-hidden');
    }
  );

  it.each(ALL_SIZE_TOKENS)('resolves AvatarSizeToken "%s" monotonically to pixel size', (token) => {
    const px = resolveSizePx(token);
    expect(px).toBe(TOKEN_TO_PX[token]);
    expect(px).toBeGreaterThanOrEqual(28);
  });

  it('preserves thunder_soul -2.6% horizontal alignment offset and renders upgraded ambient halos', () => {
    const thunderHtml = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/u.png',
        decorationId: 'thunder_soul',
        size: 80,
        animated: true,
      })
    );
    expect(thunderHtml).toContain('translate(-2.6%, 0%)');
    expect(thunderHtml).toContain('fc-fx-thunder-halo');

    const infernoHtml = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/u.png',
        decorationId: 'inferno_aura',
        size: 80,
        animated: true,
      })
    );
    expect(infernoHtml).toContain('fc-fx-inferno-glow');
    expect(infernoHtml).toContain('fc-fx-ember-6');

    const crownHtml = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/u.png',
        decorationId: 'divine_crown',
        size: 80,
        animated: true,
      })
    );
    expect(crownHtml).toContain('fc-fx-crown-aura');
    expect(crownHtml).toContain('fc-fx-crown-shimmer');

    const dragonHtml = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/u.png',
        decorationId: 'dragon_spirit',
        size: 80,
        animated: true,
      })
    );
    expect(dragonHtml).toContain('fc-fx-dragon-chi');

    const angelHtml = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/u.png',
        decorationId: 'angel_wings',
        size: 80,
        animated: true,
      })
    );
    expect(angelHtml).toContain('fc-fx-angel-glow');
  });

  it('verifies index.css realistic multi-phase keyframes and reduced-motion safeguards', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('@keyframes fcMotionInferno');
    expect(css).toContain('@keyframes fcMotionThunder');
    expect(css).toContain('@keyframes fcMotionIcicles');
    expect(css).toContain('@keyframes fcMotionFrozenGlass');
    expect(css).toContain('@keyframes fcMotionForest');
    expect(css).toContain('.fc-fx-inferno-glow');
    expect(css).toContain('.fc-fx-thunder-halo');
    expect(css).toContain('.fc-fx-angel-glow');
    expect(css).toContain('.fc-fx-crown-aura');
    expect(css).toContain('.fc-fx-dragon-chi');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('html.reduced-motion .fc-dec-animated *');
  });

  it('verifies UI preview containers prevent avatar decoration cropping', () => {
    const shopSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ShopView.tsx'), 'utf8');
    expect(shopSrc).not.toContain('px-1.5 pt-5 pb-1.5');
    expect(shopSrc).toContain('fitWithinPx={gridMode ? 120 : 108}');
    expect(shopSrc).toContain('fitWithinPx={154}');

    const sheetSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/ChangeAvatarDecorationSheet.tsx'),
      'utf8'
    );
    expect(sheetSrc).toContain('fitWithinPx={36}');
    expect(sheetSrc).toContain('fitWithinPx={68}');

    const profileSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/ProfileView.tsx'),
      'utf8'
    );
    expect(profileSrc).toContain(
      'w-11 h-11 rounded-xl bg-[#0A0A0D] border border-[#24242C] flex items-center justify-center shrink-0 overflow-visible'
    );
    expect(profileSrc).toContain('fitWithinPx={116}');
    expect(profileSrc).toContain('fitWithinPx={148}');
  });
});
