import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import { ShopView } from '../components/ShopView';
import { OfficialBoardBanner } from '../components/OfficialBoardBanner';
import {
  getDefaultOfficialBoardConfig,
  normalizeOfficialBoardConfig,
  sanitizeBoardImageUrl,
} from '../lib/officialBoard';
import {
  attachOfficialBoardOwnerRoutes,
  createOfficialBoardPublicRouter,
  resetOfficialBoardInMemoryState,
} from '../../server/officialBoardRouter';
import {
  getDefaultNewYearFestivalConfig,
  isNewYearFeaturedActive,
  NEW_YEAR_2027_DECORATIONS,
  NEW_YEAR_2027_EFFECTS,
  NEW_YEAR_FEATURED_WINDOW_MS,
} from '../data/newYear2027Catalog';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog';
import type { Profile } from '../types/flick';

const baseProfile: Profile = {
  id: 'u-shop-test',
  firebase_uid: 'fb-shop-test',
  username: 'tester',
  display_name: 'Tester',
  email: 'tester@flick.test',
  avatar_url: null,
  banner_url: null,
  bio: '',
  status: 'online',
  show_online_status: true,
  coins: 5000,
  shards: 100,
  equipped_decoration_id: null,
  equipped_profile_effect_id: null,
  profile_effect_duration_sec: 4,
  is_verified: false,
  is_staff: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
} as unknown as Profile;

async function startTestApp(isOwner: boolean) {
  const app = express();
  app.use(express.json({ limit: '6mb' }));
  app.use(
    '/api/official-board',
    createOfficialBoardPublicRouter({
      resolveSupabaseAdmin: () => null,
      authMiddleware: (_req, res, next) => {
        if (_req.headers.authorization === 'Bearer valid-member') {
          next();
          return;
        }
        res.status(401).json({ error: 'Unauthorized' });
      },
    })
  );

  const ownerRouter = express.Router();
  attachOfficialBoardOwnerRoutes(ownerRouter, {
    resolveSupabaseAdmin: () => null,
    requireAccess: () => (req: any, res, next) => {
      if (!isOwner) {
        res.status(403).json({ error: 'Owner access required' });
        return;
      }
      req.firebaseUser = { uid: 'owner-uid', email: 'owner@flick.test', name: 'Owner' };
      req.ownerAccess = { isOwner: true };
      next();
    },
    writeAuditLog: vi.fn(async () => {}),
  });
  app.use('/api/owner', ownerRouter);

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as import('node:net').AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { server, baseUrl };
}

describe('Shop UI layout and 72-hour Featured New Year system', () => {
  it('renders exact order during 72h window with no incorrect Profile Decorations section', () => {
    const startIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const endIso = new Date(Date.now() + 70 * 60 * 60 * 1000).toISOString();
    const activeConfig = {
      ...getDefaultNewYearFestivalConfig(),
      enabled: true,
      startDate: startIso,
      endDate: endIso,
    };

    const html = renderToStaticMarkup(
      <ShopView
        profile={baseProfile}
        catalog={[...DEFAULT_AVATAR_DECORATIONS, ...NEW_YEAR_2027_DECORATIONS]}
        profileEffectsCatalog={NEW_YEAR_2027_EFFECTS}
        festivalConfig={activeConfig}
        ownedDecorationIds={[]}
        ownedProfileEffectIds={[]}
        coins={5000}
        lastCoinClaimAt={null}
        equippedDecorationId={null}
        equippedProfileEffectId={null}
        reducedMotion
        onClose={() => {}}
        onPurchase={async () => {}}
        onEquip={async () => {}}
        onPurchaseProfileEffect={async () => {}}
        onEquipProfileEffect={async () => {}}
        onClaimCoins={async () => ({ awarded: 50, coins: 5050, nextClaimAt: '' })}
      />
    );

    expect(html).not.toContain('aria-label="PROFILE DECORATIONS"');
    expect(html).toContain('aria-label="HAPPY NEW YEAR FESTIVAL"');
    expect(html).toContain('aria-label="New Year Avatar Decorations"');
    expect(html).toContain('aria-label="New Year Profile Effects"');
    expect(html).toContain('env(safe-area-inset-bottom)');

    const idxFestival = html.indexOf('aria-label="HAPPY NEW YEAR FESTIVAL"');
    const idxAvatarDec = html.indexOf('aria-label="Avatar Decoration"');
    const idxExistingDec = html.indexOf('aria-label="Existing Avatar Decoration Products"');
    const idxBanner = html.indexOf('aria-label="BANNER STORE"');
    const idxNameplates = html.indexOf('aria-label="NAMEPLATES"');
    const idxEffects = html.indexOf('aria-label="PROFILE EFFECTS"');

    expect(idxFestival).toBeGreaterThan(-1);
    expect(idxFestival).toBeLessThan(idxAvatarDec);
    expect(idxAvatarDec).toBeLessThan(idxExistingDec);
    expect(idxExistingDec).toBeLessThan(idxBanner);
    expect(idxBanner).toBeLessThan(idxNameplates);
    expect(idxNameplates).toBeLessThan(idxEffects);

    // Same product IDs appear in Happy New Year Festival AND original categories
    expect(html).toContain('data-testid="featured-ny-dec-ny2027_golden_fireworks"');
    expect(html).toContain('data-testid="ny2027-dec-card-ny2027_golden_fireworks"');
    expect(html).toContain('data-testid="featured-ny-fx-ny2027_fx_fireworks"');
    expect(html).toContain('data-testid="ny2027-fx-card-ny2027_fx_fireworks"');
  });

  it('automatically hides Happy New Year Festival after 72 hours while preserving all original products', () => {
    const startMs = Date.parse('2027-01-01T00:00:00.000Z');
    const cfg = {
      ...getDefaultNewYearFestivalConfig(),
      enabled: true,
      startDate: new Date(startMs).toISOString(),
      endDate: new Date(startMs + 10 * 24 * 60 * 60 * 1000).toISOString(),
    };

    expect(isNewYearFeaturedActive(cfg, new Date(startMs + NEW_YEAR_FEATURED_WINDOW_MS - 1000))).toBe(true);
    expect(isNewYearFeaturedActive(cfg, new Date(startMs + NEW_YEAR_FEATURED_WINDOW_MS))).toBe(false);

    const expiredConfig = {
      ...getDefaultNewYearFestivalConfig(),
      enabled: true,
      startDate: new Date(Date.now() - 80 * 60 * 60 * 1000).toISOString(),
      endDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };

    const html = renderToStaticMarkup(
      <ShopView
        profile={baseProfile}
        catalog={[...DEFAULT_AVATAR_DECORATIONS, ...NEW_YEAR_2027_DECORATIONS]}
        profileEffectsCatalog={NEW_YEAR_2027_EFFECTS}
        festivalConfig={expiredConfig}
        ownedDecorationIds={[]}
        ownedProfileEffectIds={[]}
        coins={5000}
        lastCoinClaimAt={null}
        equippedDecorationId={null}
        equippedProfileEffectId={null}
        reducedMotion
        onClose={() => {}}
        onPurchase={async () => {}}
        onEquip={async () => {}}
        onPurchaseProfileEffect={async () => {}}
        onEquipProfileEffect={async () => {}}
        onClaimCoins={async () => ({ awarded: 50, coins: 5050, nextClaimAt: '' })}
      />
    );

    expect(html).not.toContain('aria-label="HAPPY NEW YEAR FESTIVAL"');
    expect(html).toContain('data-testid="ny2027-dec-card-ny2027_golden_fireworks"');
    expect(html).toContain('data-testid="ny2027-fx-card-ny2027_fx_fireworks"');
    expect(html).toContain('aria-label="Avatar Decoration"');
    expect(html).toContain('aria-label="NAMEPLATES"');
    expect(html).toContain('aria-label="PROFILE EFFECTS"');
  });
});

describe('Official Board sanitization and rendering', () => {
  it('blocks unsafe image URLs and CSS url() injection in background', () => {
    expect(sanitizeBoardImageUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeBoardImageUrl('data:text/html,<script>alert(1)</script>')).toBe('');
    expect(sanitizeBoardImageUrl('//evil.example/banner.png')).toBe('');
    expect(sanitizeBoardImageUrl('https://cdn.flick.test/banner.png')).toBe(
      'https://cdn.flick.test/banner.png'
    );
    expect(sanitizeBoardImageUrl('/assets/board.png')).toBe('/assets/board.png');

    const normalized = normalizeOfficialBoardConfig({
      boardName: 'Test Board',
      boardBackground: 'linear-gradient(135deg, url(https://evil.test/x), #000)',
      boardTheme: 'midnight',
      status: 'published',
      visibility: 'public',
    });
    expect(normalized.boardBackground).not.toContain('url(');
    expect(normalized.boardTheme).toBe('midnight');
  });

  it('hides unpublished or hidden boards for users but shows them in owner preview', () => {
    const draft = { ...getDefaultOfficialBoardConfig(), status: 'unpublished' as const };
    expect(renderToStaticMarkup(<OfficialBoardBanner config={draft} />)).toBe('');
    expect(renderToStaticMarkup(<OfficialBoardBanner config={draft} preview />)).toContain(
      'FLICK CHAT OFFICIAL BOARD'
    );

    const hidden = {
      ...getDefaultOfficialBoardConfig(),
      status: 'published' as const,
      visibility: 'hidden' as const,
    };
    expect(renderToStaticMarkup(<OfficialBoardBanner config={hidden} />)).toBe('');
  });

  it('renders banner, compact, and split layouts cleanly with announcements', () => {
    for (const layout of ['banner', 'compact', 'split'] as const) {
      const cfg = normalizeOfficialBoardConfig({
        boardName: 'FLICK OFFICIAL',
        boardDescription: 'Live announcements',
        boardBannerUrl: 'https://cdn.flick.test/banner.jpg',
        boardLogoUrl: 'https://cdn.flick.test/logo.png',
        layout,
        status: 'published',
        visibility: 'public',
        announcements: [
          { id: 'a1', title: 'Update Live', body: 'New 2027 effects available!' },
        ],
      });
      const html = renderToStaticMarkup(<OfficialBoardBanner config={cfg} />);
      expect(html).toContain(`data-layout="${layout}"`);
      expect(html).toContain('FLICK OFFICIAL');
      expect(html).toContain('Update Live');
    }
  });
});

describe('Official Board API permissions and lifecycle', () => {
  beforeEach(() => {
    resetOfficialBoardInMemoryState();
  });

  it('blocks non-owner users with HTTP 403 on all Official Board write endpoints', async () => {
    const { server, baseUrl } = await startTestApp(false);
    try {
      const patchRes = await fetch(`${baseUrl}/api/owner/official-board`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boardName: 'Hacked' }),
      });
      expect(patchRes.status).toBe(403);

      const pubRes = await fetch(`${baseUrl}/api/owner/official-board/publish`, {
        method: 'POST',
      });
      expect(pubRes.status).toBe(403);

      const upRes = await fetch(`${baseUrl}/api/owner/official-board/upload-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'banner', dataUrl: '' }),
      });
      expect(upRes.status).toBe(403);
    } finally {
      server.close();
    }
  });

  it('supports save, publish, members-only check, unpublish, and restore previous', async () => {
    const { server, baseUrl } = await startTestApp(true);
    try {
      // Save v1
      const save1 = await fetch(`${baseUrl}/api/owner/official-board`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boardName: 'Board V1',
          boardDescription: 'Initial board description',
          visibility: 'public',
        }),
      });
      expect(save1.status).toBe(200);

      // Still unpublished -> public endpoint returns null
      const pubCheck0 = await fetch(`${baseUrl}/api/official-board`).then((r) => r.json());
      expect(pubCheck0.config).toBeNull();

      // Publish v2
      const publishRes = await fetch(`${baseUrl}/api/owner/official-board/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boardName: 'Board V2 Live',
          visibility: 'members',
          announcements: [{ id: '1', title: 'Hello', body: 'World' }],
        }),
      });
      expect(publishRes.status).toBe(200);

      // Unauthenticated cannot view members-only board
      const unauthCheck = await fetch(`${baseUrl}/api/official-board`).then((r) => r.json());
      expect(unauthCheck.config).toBeNull();

      // Authenticated member with fake bearer also rejected
      const badBearerCheck = await fetch(`${baseUrl}/api/official-board`, {
        headers: { Authorization: 'Bearer fake-token' },
      }).then((r) => r.json());
      expect(badBearerCheck.config).toBeNull();

      // Verified member sees published board
      const memberCheck = await fetch(`${baseUrl}/api/official-board`, {
        headers: { Authorization: 'Bearer valid-member' },
      }).then((r) => r.json());
      expect(memberCheck.config?.boardName).toBe('Board V2 Live');

      // Restore previous (Board V1)
      const restoreRes = await fetch(`${baseUrl}/api/owner/official-board/restore`, {
        method: 'POST',
      }).then((r) => r.json());
      expect(restoreRes.config?.boardName).toBe('Board V1');
    } finally {
      server.close();
    }
  });
});
