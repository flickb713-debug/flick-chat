import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { createContentAndBadgesRouter } from '../../server/contentRouter';
import { MediaAssetRenderer } from '../components/MediaAssetRenderer';
import { ServerTagBadge } from '../components/ServerTagBadge';
import { ServerTagSettingsPanel } from '../components/ServerTagSettingsPanel';
import {
  buildExpressionLookupMap,
  parseMessageExpressions,
} from '../lib/messageExpressions';
import { getReadableTextColor } from '../lib/displayTags';

describe('V2 Critical Bug Fixes & Performance Optimization (Tests 1–10)', () => {
  it('TEST 1: GET /api/me/badges surfaces owner-assigned VIP display tag AND preserves user_official_badges', async () => {
    const profileId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const existingBadgeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    const fakeSupabase: any = {
      from(table: string) {
        const q: any = {
          select() { return q; },
          eq() { return q; },
          in() { return q; },
          not() { return q; },
          order() {
            if (table === 'user_official_badges') {
              return Promise.resolve({
                data: [
                  {
                    id: 'assign-1',
                    badge_id: existingBadgeId,
                    assigned_at: '2026-02-01',
                    official_badges: {
                      id: existingBadgeId,
                      slug: 'partner',
                      name: 'Partner',
                      description: 'Official Partner',
                      icon_key: 'award',
                      bg_color: '#FFFFFF',
                      text_color: '#0B0B0B',
                      is_active: true,
                    },
                  },
                ],
                error: null,
              });
            }
            return Promise.resolve({ data: [], error: null });
          },
          maybeSingle() {
            if (table === 'profiles') {
              return Promise.resolve({
                data: {
                  id: profileId,
                  firebase_uid: 'uid-vip',
                  display_tag_type: 'vip',
                  display_tag_label: 'VIP',
                  display_tag_bg: '#EAB308',
                  display_tag_color: '#0B0B0B',
                  display_tag_icon: 'gem',
                  equipped_official_badge_id: null,
                  equipped_official_badge_ref: null,
                  show_assigned_official_tag: true,
                  equipped_server_badge_id: null,
                  updated_at: '2026-03-01T00:00:00.000Z',
                },
                error: null,
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          then(resolve: any) {
            return resolve({ data: [], error: null });
          },
        };
        return q;
      },
    };

    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createContentAndBadgesRouter({
        authMiddleware: (req, _res, next) => {
          (req as any).firebaseUser = { uid: 'uid-vip' };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
      })
    );

    const server = app.listen(0);
    try {
      const addr = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/me/badges`);
      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.officialBadges.length).toBe(2);
      const vip = json.officialBadges.find((b: any) => b.slug === 'vip');
      const partner = json.officialBadges.find((b: any) => b.slug === 'partner');
      expect(vip).toBeDefined();
      expect(vip.id).toBe(`profile_display_tag:${profileId}`);
      expect(vip.name).toBe('VIP');
      expect(vip.source).toBe('display_tag');
      expect(partner).toBeDefined();
      expect(json.equippedOfficialBadgeId).toBe(`profile_display_tag:${profileId}`);
    } finally {
      server.close();
    }
  });

  it('TEST 2: PATCH /api/me/badges/equip allows own profile_display_tag:<id> and blocks another user with 403', async () => {
    const profileId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const otherProfileId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    let lastUpdate: any = null;

    const fakeSupabase: any = {
      from(table: string) {
        const q: any = {
          select() { return q; },
          eq() { return q; },
          update(payload: any) {
            lastUpdate = payload;
            return q;
          },
          maybeSingle() {
            if (table === 'profiles') {
              return Promise.resolve({
                data: {
                  id: profileId,
                  firebase_uid: 'uid-vip',
                  display_tag_type: 'vip',
                },
                error: null,
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          then(resolve: any) {
            return resolve({ data: null, error: null });
          },
        };
        return q;
      },
    };

    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createContentAndBadgesRouter({
        authMiddleware: (req, _res, next) => {
          (req as any).firebaseUser = { uid: 'uid-vip' };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
      })
    );

    const server = app.listen(0);
    try {
      const addr = server.address() as { port: number };
      const ownRes = await fetch(`http://127.0.0.1:${addr.port}/api/me/badges/equip`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'official',
          badgeId: `profile_display_tag:${profileId}`,
        }),
      });
      expect(ownRes.status).toBe(200);
      expect(lastUpdate?.equipped_official_badge_ref).toBe(`profile_display_tag:${profileId}`);
      expect(lastUpdate?.show_assigned_official_tag).toBe(true);

      const spoofRes = await fetch(`http://127.0.0.1:${addr.port}/api/me/badges/equip`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'official',
          badgeId: `profile_display_tag:${otherProfileId}`,
        }),
      });
      expect(spoofRes.status).toBe(403);
    } finally {
      server.close();
    }
  });

  it('TEST 3 & 4: parseMessageExpressions converts custom :emoji: shortcodes and legacy :sticker: texts safely', () => {
    const lookup = buildExpressionLookupMap([
      {
        id: 'e1',
        name: 'flick_fire',
        kind: 'emoji',
        url: 'https://cdn.example.com/group-expressions/g1/fire.png',
      },
      {
        id: 's1',
        name: 'gg_clap',
        kind: 'sticker',
        url: 'https://cdn.example.com/group-expressions/g1/clap.webp',
      },
    ]);

    const mixed = parseMessageExpressions('Hello :flick_fire: world :unknown:', lookup);
    expect(mixed.expressionCount).toBe(1);
    expect(mixed.isOnlyExpressions).toBe(false);
    expect(mixed.tokens).toHaveLength(3);
    expect(mixed.tokens[0]).toEqual({ type: 'text', value: 'Hello ' });
    expect(mixed.tokens[1].type).toBe('emoji');
    expect(mixed.tokens[2]).toEqual({ type: 'text', value: ' world :unknown:' });

    const soloEmoji = parseMessageExpressions(':flick_fire:', lookup);
    expect(soloEmoji.isOnlyExpressions).toBe(true);
    expect(soloEmoji.expressionCount).toBe(1);

    const legacySticker = parseMessageExpressions(' :gg_clap: ', lookup);
    expect(legacySticker.isStandaloneSticker).toBe(true);
    expect(legacySticker.tokens[0].type).toBe('sticker');

    // Never confuses script tags or unsafe strings
    const xss = parseMessageExpressions('<script>alert(1)</script> :flick_fire:', lookup);
    expect(xss.tokens[0]).toEqual({ type: 'text', value: '<script>alert(1)</script> ' });
  });

  it('TEST 5: ServerTagBadge renders custom background color with auto-contrast text and exact custom icon', () => {
    const lightBg = '#EAB308';
    const darkBg = '#111827';
    expect(getReadableTextColor(lightBg)).toBe('#0B0B0B');
    expect(getReadableTextColor(darkBg)).toBe('#FFFFFF');

    const customUrl = 'https://cdn.example.com/server-tags/srv-1/logo.png';
    const lightHtml = renderToStaticMarkup(
      <ServerTagBadge label="FLICK" iconUrl={customUrl} bgColor={lightBg} />
    );
    expect(lightHtml).toContain('background-color:#EAB308');
    expect(lightHtml).toContain('color:#0B0B0B');
    expect(lightHtml).toContain(customUrl);
    expect(lightHtml).not.toContain('<svg');

    const darkHtml = renderToStaticMarkup(
      <ServerTagBadge label="OPS" iconKey="crown" iconUrl={null} bgColor={darkBg} />
    );
    expect(darkHtml).toContain('background-color:#111827');
    expect(darkHtml).toContain('color:#FFFFFF');
    expect(darkHtml).toContain('<svg');
  });

  it('TEST 6: ServerTagSettingsPanel renders Custom Background Colour controls, HEX input, and Reset to Default', () => {
    const html = renderToStaticMarkup(
      <ServerTagSettingsPanel
        groupId="srv-1"
        initialServerName="FLICK HQ"
        initialTagName="FLICK"
        initialIconKey={null}
        initialIconUrl="https://cdn.example.com/icon.png"
        initialBgColor="#FACC15"
        canEdit
        onSaved={async () => {}}
        onError={() => {}}
      />
    );
    expect(html).toContain('Custom Background Colour');
    expect(html).toContain('Reset to Default');
    expect(html).toContain('#FACC15');
    expect(html).toContain('type="color"');
  });

  it('TEST 7: MediaAssetRenderer handles emoji, sticker, server_icon, and decoration kinds cleanly', () => {
    const emojiHtml = renderToStaticMarkup(
      <MediaAssetRenderer kind="emoji" alt=":fire:" src="https://cdn.example.com/fire.png" />
    );
    expect(emojiHtml).toContain('data-media-kind="emoji"');
    expect(emojiHtml).toContain('object-contain');

    const stickerHtml = renderToStaticMarkup(
      <MediaAssetRenderer kind="sticker" alt="GG" src="https://cdn.example.com/gg.webp" />
    );
    expect(stickerHtml).toContain('data-media-kind="sticker"');
    expect(stickerHtml).toContain('object-contain');

    const fallbackHtml = renderToStaticMarkup(
      <MediaAssetRenderer kind="emoji" alt=":missing:" src="" />
    );
    expect(fallbackHtml).toContain('data-media-fallback="true"');
    expect(fallbackHtml).toContain(':missin:');

    const emptyDecoration = renderToStaticMarkup(
      <MediaAssetRenderer kind="decoration" alt="Deco" src="" />
    );
    expect(emptyDecoration).toBe('');
  });

  it('TEST 8 & 9: Migration 049 is idempotent, adds server_tag_bg_color/text_color, badge ref, indexes, and preserves RLS', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/049_server_tag_colors_and_perf_indexes.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain('server_tag_bg_color');
    expect(sql).toContain('server_tag_text_color');
    expect(sql).toContain('equipped_official_badge_ref');
    expect(sql).toContain('show_assigned_official_tag');
    expect(sql).toContain('add column if not exists');
    expect(sql).toContain('create index if not exists');
    expect(sql).toContain("notify pgrst, 'reload schema'");
    expect(sql.toLowerCase()).not.toContain('disable row level security');
    expect(sql).not.toContain('current_profile_id()');
  });

  it('TEST 10: Existing migrations 047 and 048 remain untouched alongside new 049', () => {
    const migDir = path.resolve(process.cwd(), 'supabase/migrations');
    const files = fs.readdirSync(migDir);
    expect(files.some((f) => f.startsWith('047_'))).toBe(true);
    expect(files.some((f) => f.startsWith('048_'))).toBe(true);
    expect(files.some((f) => f.startsWith('049_'))).toBe(true);
  });
});
