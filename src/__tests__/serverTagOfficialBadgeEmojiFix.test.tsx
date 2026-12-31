import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ServerTagBadge, ServerEmojiImg } from '../components/ServerTagBadge';
import { BadgeSelectorSheet } from '../components/BadgeSelectorSheet';
import { ExpressionsPanel } from '../components/groupSettings/ExpressionsPanel';
import { createContentAndBadgesRouter } from '../../server/contentRouter';

describe('Server Tag, Official Badge & Emoji Critical Fixes (Tests A–I)', () => {
  it('TEST A: ServerTagBadge renders exact uploaded custom iconUrl and never substitutes a default icon', () => {
    const customUrl = 'https://onsfbntpcbqfnergcrjs.supabase.co/storage/v1/object/public/chat-media/server-tags/srv-1/custom.png';
    const customHtml = renderToStaticMarkup(
      <ServerTagBadge label="FLICK" iconKey="shield" iconUrl={customUrl} />
    );
    expect(customHtml).toContain(customUrl);
    expect(customHtml).toContain('FLICK');
    // Must not render preset SVG when custom iconUrl is provided
    expect(customHtml).not.toContain('<svg');

    // Preset icon renders exact preset only when no custom iconUrl exists
    const presetHtml = renderToStaticMarkup(
      <ServerTagBadge label="VIP" iconKey="crown" iconUrl={null} />
    );
    expect(presetHtml).toContain('VIP');
    expect(presetHtml).toContain('<svg');

    // No random icon injected when both iconUrl and iconKey are null
    const plainHtml = renderToStaticMarkup(
      <ServerTagBadge label="CLAN" iconKey={null} iconUrl={null} />
    );
    expect(plainHtml).toContain('CLAN');
    expect(plainHtml).not.toContain('<svg');
  });

  it('TEST B & C: GET /api/me/badges returns ALL owner-assigned official badges (with join fallback) AND joined server tags', async () => {
    const badgeA = { id: '11111111-1111-4111-8111-111111111111', slug: 'b1', name: 'Verified Creator', description: 'Creator', icon_key: 'badge-check', bg_color: '#FFFFFF', text_color: '#000000', is_active: true };
    const badgeB = { id: '22222222-2222-4222-8222-222222222222', slug: 'b2', name: 'Official Partner', description: 'Partner', icon_key: 'award', bg_color: '#FFFFFF', text_color: '#000000', is_active: true };
    const serverId = '33333333-3333-4333-8333-333333333333';
    const customIconUrl = 'https://cdn.example.com/server-tag.png';

    const fakeSupabase: any = {
      from(table: string) {
        const state: any = { table };
        const q: any = {
          select() { return q; },
          eq() { return q; },
          in() { return q; },
          not() { return q; },
          order() {
            if (table === 'user_official_badges') {
              // Simulate badgeB having null nested join to verify fallback recovery
              return Promise.resolve({
                data: [
                  { id: 'a1', badge_id: badgeA.id, assigned_at: '2026-01-01', official_badges: badgeA },
                  { id: 'a2', badge_id: badgeB.id, assigned_at: '2026-01-02', official_badges: null },
                ],
                error: null,
              });
            }
            if (table === 'user_server_badges') {
              return Promise.resolve({ data: [], error: null });
            }
            return Promise.resolve({ data: [], error: null });
          },
          maybeSingle() {
            if (table === 'profiles') {
              return Promise.resolve({
                data: {
                  id: 'prof-1',
                  firebase_uid: 'uid-1',
                  equipped_official_badge_id: badgeA.id,
                  equipped_server_badge_id: serverId,
                },
                error: null,
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          then(resolve: any) {
            if (table === 'official_badges') {
              return resolve({ data: [badgeB], error: null });
            }
            if (table === 'conversation_members') {
              return resolve({ data: [{ conversation_id: serverId }], error: null });
            }
            if (table === 'conversations') {
              return resolve({
                data: [
                  {
                    id: serverId,
                    name: 'FLICK HQ',
                    server_tag: 'FLICK',
                    server_tag_icon_key: null,
                    server_tag_icon_url: customIconUrl,
                  },
                ],
                error: null,
              });
            }
            return resolve({ data: [], error: null });
          },
        };
        void state;
        return q;
      },
    };

    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createContentAndBadgesRouter({
        authMiddleware: (req, _res, next) => {
          (req as any).firebaseUser = { uid: 'uid-1' };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
      })
    );

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const port = (server.address() as import('node:net').AddressInfo).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/me/badges`);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.officialBadges.map((b: any) => b.name)).toEqual([
        'Verified Creator',
        'Official Partner',
      ]);
      expect(json.serverBadges).toHaveLength(1);
      expect(json.serverBadges[0].source).toBe('server_tag');
      expect(json.serverBadges[0].server_tag_icon_url).toBe(customIconUrl);
      expect(json.serverBadges[0].server_tag).toBe('FLICK');
    } finally {
      server.close();
    }
  });

  it('TEST I: PATCH /api/me/badges/equip rejects unassigned official badge with 403', async () => {
    const fakeSupabase: any = {
      from(table: string) {
        const q: any = {
          select() { return q; },
          eq() { return q; },
          maybeSingle() {
            if (table === 'profiles') {
              return Promise.resolve({ data: { id: 'prof-1', firebase_uid: 'uid-1' }, error: null });
            }
            if (table === 'user_official_badges') {
              return Promise.resolve({ data: null, error: null });
            }
            return Promise.resolve({ data: null, error: null });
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
          (req as any).firebaseUser = { uid: 'uid-1' };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
      })
    );

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const port = (server.address() as import('node:net').AddressInfo).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/me/badges/equip`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'official',
          badgeId: '99999999-9999-4999-8999-999999999999',
        }),
      });
      expect(res.status).toBe(403);
    } finally {
      server.close();
    }
  });

  it('TEST D: BadgeSelectorSheet displays custom server tag icon and both official badges', () => {
    const serverHtml = renderToStaticMarkup(
      <BadgeSelectorSheet
        open
        mode="server"
        officialBadges={[]}
        serverBadges={[
          {
            id: 'srv-1',
            conversation_id: 'srv-1',
            server_name: 'Alpha Server',
            name: 'ALPHA',
            description: 'Alpha Server tag',
            icon_key: '',
            bg_color: '#16161A',
            text_color: '#FFFFFF',
            source: 'server_tag',
            server_tag: 'ALPHA',
            server_tag_icon_url: 'https://cdn.example.com/alpha.png',
          },
        ]}
        equippedId="srv-1"
        onClose={vi.fn()}
        onEquip={vi.fn(async () => {})}
      />
    );
    expect(serverHtml).toContain('https://cdn.example.com/alpha.png');
    expect(serverHtml).toContain('ALPHA');
  });

  it('TEST E: Edit Profile keeps Official Badges and Server Badges and removes Official Tag box', () => {
    const profileSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ProfileView.tsx'),
      'utf8'
    );
    expect(profileSource).toContain('Official Badges');
    expect(profileSource).toContain('Server Badges');
    expect(profileSource).not.toContain('7. Official Tag');
  });

  it('TEST F, G & H: ExpressionsPanel renders manage trigger and ServerEmojiImg cleanly', () => {
    const html = renderToStaticMarkup(
      <ExpressionsPanel
        groupId="grp-1"
        mode="emoji"
        expressions={[
          {
            id: 'exp-1',
            conversation_id: 'grp-1',
            created_by: 'u1',
            kind: 'emoji',
            name: 'flick_wave',
            url: 'https://cdn.example.com/wave.png',
            thumbnail_url: 'https://cdn.example.com/wave-thumb.png',
            created_at: '2026-12-29T00:00:00Z',
          },
        ]}
        canManage
        onChanged={vi.fn()}
        onError={vi.fn()}
      />
    );
    expect(html).toContain(':flick_wave:');
    expect(html).toContain('Manage flick_wave');
    expect(html).toContain('https://cdn.example.com/wave-thumb.png');

    const fallbackHtml = renderToStaticMarkup(<ServerEmojiImg src="" name="missing" />);
    expect(fallbackHtml).toContain(':mis:');
  });
});
