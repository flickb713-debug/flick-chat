import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createMediaRouter } from '../../server/mediaRouter.ts';
import { ChatMediaPicker } from '../components/ChatMediaPicker.tsx';

function createFakeSupabaseForMedia(opts: {
  simulateMissingProfileCols?: string[];
  simulateMissingMediaTable?: boolean;
  subscriptions?: Record<string, any>[];
  customMedia?: Record<string, any>[];
}) {
  const uploadedPaths: string[] = [];
  const removedPaths: string[] = [];
  const missingCols = new Set(opts.simulateMissingProfileCols ?? []);

  const db: Record<string, Record<string, any>[]> = {
    profiles: [
      { id: 'u_free', firebase_uid: 'fb_free', display_name: 'Free User' },
      { id: 'u_shards', firebase_uid: 'fb_shards', display_name: 'Shards User' },
    ],
    user_subscriptions: (opts.subscriptions ?? []).map((s) => ({ ...s })),
    custom_media_items: (opts.customMedia ?? []).map((m) => ({ ...m })),
  };

  function makeQuery(table: string) {
    const filters: Array<(r: Record<string, any>) => boolean> = [];
    let selectedCols = '*';
    let pendingInsert: Record<string, any> | null = null;
    let pendingDelete = false;

    const execute = () => {
      if (table === 'custom_media_items' && opts.simulateMissingMediaTable) {
        return {
          data: null,
          error: {
            code: '42P01',
            message: 'relation "public.custom_media_items" does not exist',
          },
        };
      }
      if (table === 'profiles') {
        const reqCols = selectedCols.split(',').map((s) => s.trim()).filter(Boolean);
        for (const c of reqCols) {
          if (missingCols.has(c)) {
            return {
              data: null,
              error: { code: '42703', message: `column profiles.${c} does not exist` },
            };
          }
        }
      }
      if (pendingInsert !== null) {
        if (table === 'custom_media_items' && !(Number(pendingInsert.file_size) > 0)) {
          return {
            data: null,
            error: { code: '23514', message: 'check constraint file_size > 0 violated' },
          };
        }
        const rec = { id: `m_${Date.now()}_${Math.random()}`, ...pendingInsert };
        db[table].push(rec);
        return { data: rec, error: null };
      }
      const matched = (db[table] ?? []).filter((r) => filters.every((fn) => fn(r)));
      if (pendingDelete) {
        db[table] = (db[table] ?? []).filter((r) => !filters.every((fn) => fn(r)));
        return { data: matched, error: null };
      }
      return { data: matched, error: null };
    };

    const builder: any = {
      select: (cols = '*') => {
        selectedCols = cols;
        return builder;
      },
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      or: (expr: string) => {
        const parts = expr.split(',').map((p) => p.trim());
        filters.push((r) =>
          parts.some((p) => {
            const m = p.match(/^([a-z0-9_]+)\.eq\.(.+)$/i);
            if (m) return String(r[m[1]]) === m[2];
            return true;
          })
        );
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      insert: (payload: any) => {
        pendingInsert = payload;
        return builder;
      },
      delete: () => {
        pendingDelete = true;
        return builder;
      },
      maybeSingle: async () => {
        const res = execute();
        if (res.error) return res;
        return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: null };
      },
      single: async () => {
        const res = execute();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? res.data[0] : res.data;
        return first
          ? { data: first, error: null }
          : { data: null, error: { code: 'PGRST116', message: 'not found' } };
      },
      then: (resolve: any, reject: any) => Promise.resolve(execute()).then(resolve, reject),
    };
    return builder;
  }

  return {
    db,
    uploadedPaths,
    removedPaths,
    client: {
      from: (t: string) => makeQuery(t),
      storage: {
        from: () => ({
          upload: async (objectPath: string) => {
            uploadedPaths.push(objectPath);
            return { data: { path: objectPath }, error: null };
          },
          remove: async (paths: string[]) => {
            removedPaths.push(...paths);
            return { data: paths, error: null };
          },
          createSignedUrl: async (objectPath: string) => ({
            data: { signedUrl: `https://signed.example.com/${objectPath}?token=ok` },
            error: null,
          }),
          getPublicUrl: (objectPath: string) => ({
            data: { publicUrl: `https://pub.example.com/${objectPath}` },
          }),
        }),
      },
    } as any,
  };
}

async function withMediaServer(
  supabaseAdmin: any,
  getFbUid: () => string,
  fn: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api/media',
    createMediaRouter({
      authMiddleware: (req, _res, next) => {
        (req as any).firebaseUser = {
          uid: getFbUid(),
          email: 'user@test.com',
          emailVerified: true,
          name: 'User',
          picture: null,
        };
        next();
      },
      resolveSupabaseAdmin: () => supabaseAdmin,
    })
  );
  const server = app.listen(0);
  const addr = server.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

describe('Strict Black & White side-by-side GIF & STICKER picker UI', () => {
  it('contains zero blue/sky/cyan/indigo utility classes in ChatMediaPicker.tsx', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/components/ChatMediaPicker.tsx'),
      'utf8'
    );
    expect(src).not.toMatch(/\b(bg|text|border|ring|from|to|via)-(sky|blue|cyan|indigo)-/);
    expect(src).not.toContain('#04121F');
    expect(src).not.toContain('#141824');
  });

  it('renders both GIF and STICKER panels side by side on mobile with independent searches and monochrome lock for Free users', () => {
    const freeHtml = renderToStaticMarkup(
      <ChatMediaPicker
        open
        initialTab="gif"
        userId="u_free"
        canUploadCustom={false}
        onClose={() => {}}
        onInsertEmoji={() => {}}
        onSendMedia={async () => {}}
      />
    );
    expect(freeHtml).toContain('grid-cols-2');
    expect(freeHtml).toContain('aria-label="GIF panel"');
    expect(freeHtml).toContain('aria-label="STICKER panel"');
    expect(freeHtml).toContain('placeholder="Search GIFs"');
    expect(freeHtml).toContain('placeholder="Search Stickers"');
    expect(freeHtml).toContain('Custom GIF');
    expect(freeHtml).toContain('Custom Sticker');
    expect(freeHtml).toContain('GIF Categories');
    expect(freeHtml).toContain('Sticker Categories');
    expect(freeHtml).toContain('Trending GIFs');
    expect(freeHtml).toContain('Trending Stickers');
    expect(freeHtml).toContain('Custom GIF locked for Free plan');
    expect(freeHtml).toContain('Custom sticker locked for Free plan');
    expect(freeHtml).not.toMatch(/(bg|text|border|ring)-(sky|blue|cyan|indigo)-/);

    const shardsHtml = renderToStaticMarkup(
      <ChatMediaPicker
        open
        initialTab="sticker"
        userId="u_shards"
        canUploadCustom
        onClose={() => {}}
        onInsertEmoji={() => {}}
        onSendMedia={async () => {}}
      />
    );
    expect(shardsHtml).toContain('aria-label="Add custom GIF"');
    expect(shardsHtml).toContain('aria-label="Add custom sticker"');
  });
});

describe('GIF & Sticker backend fixes (KLIPY API v1, schema resilience, signed storage URLs, binary upload)', () => {
  it('loads GIFs and stickers cleanly even when profiles.username/email are missing and signs storage:// URLs', async () => {
    delete process.env.KLIPY_API_KEY;

    const fake = createFakeSupabaseForMedia({
      simulateMissingProfileCols: ['username', 'email'],
      customMedia: [
        {
          id: 'g1',
          owner_id: 'u_shards',
          kind: 'gif',
          title: 'Victory Dance',
          category: 'Custom',
          pack_name: 'Custom GIFs',
          url: 'storage://chat-media/custom-media/u_shards/gif-1.gif',
          mime_type: 'image/gif',
          file_size: 1024,
          is_public: false,
          created_at: new Date().toISOString(),
        },
        {
          id: 's1',
          owner_id: 'u_shards',
          kind: 'sticker',
          title: 'GG Crown',
          category: 'Gaming',
          pack_name: 'Squad Pack',
          url: 'storage://chat-media/custom-media/u_shards/sticker-1.webp',
          mime_type: 'image/webp',
          file_size: 2048,
          is_public: true,
          created_at: new Date().toISOString(),
        },
      ],
    });

    await withMediaServer(
      fake.client,
      () => 'fb_shards',
      async (baseUrl) => {
        const gifRes = await fetch(`${baseUrl}/api/media/gifs`);
        expect(gifRes.status).toBe(200);
        const gifData = await gifRes.json();
        expect(gifData.providerConfigured).toBe(false);
        expect(gifData.providerName).toBeNull();
        expect(gifData.custom.length).toBe(1);
        expect(gifData.custom[0].url).toContain('https://signed.example.com/');

        const stickerRes = await fetch(`${baseUrl}/api/media/stickers`);
        expect(stickerRes.status).toBe(200);
        const stickerData = await stickerRes.json();
        expect(stickerData.providerConfigured).toBe(false);
        expect(stickerData.stickers.length).toBe(1);
        expect(stickerData.trending.length).toBe(1);
        expect(stickerData.packs).toContain('Squad Pack');
        expect(stickerData.stickers[0].url).toContain('https://signed.example.com/');
      }
    );
  });

  it('calls official KLIPY v1 endpoints for GIF/Sticker trending, search, and categories and never leaks KLIPY_API_KEY', async () => {
    const { parseKlipyMediaResponse, parseKlipyCategoriesResponse } = await import(
      '../../server/mediaRouter.ts'
    );
    const nativeGifPayload = {
      result: true,
      data: {
        current_page: 1,
        data: [
          {
            id: 2525964843568523,
            slug: 'shaqs-excited-dance',
            title: 'Excited Dance',
            file: {
              hd: {
                gif: { url: 'https://static.klipy.com/ii/hd.gif', width: 498, height: 281 },
              },
              sm: {
                gif: { url: 'https://static.klipy.com/ii/sm.gif', width: 220, height: 124 },
              },
            },
          },
        ],
      },
    };
    const nativeStickerPayload = {
      result: true,
      data: {
        data: [
          {
            id: 8041071659142944,
            slug: 'gg-sticker',
            title: 'GG Sticker',
            file: {
              hd: {
                webp: { url: 'https://static.klipy.com/ii/hd.webp', width: 512, height: 512 },
              },
              sm: {
                webp: { url: 'https://static.klipy.com/ii/sm.webp', width: 256, height: 256 },
              },
            },
          },
        ],
      },
    };
    const nativeCategoriesPayload = {
      result: true,
      data: {
        locale: 'en_US',
        categories: [
          {
            category: 'smile',
            query: 'smile',
            preview_url: 'https://static.klipy.com/ii/smile.gif',
          },
        ],
      },
    };

    expect(parseKlipyMediaResponse(nativeGifPayload, 'gif', 'Trending')).toEqual([
      {
        id: 'klipy_gif_2525964843568523',
        slug: 'shaqs-excited-dance',
        title: 'Excited Dance',
        url: 'https://static.klipy.com/ii/hd.gif',
        previewUrl: 'https://static.klipy.com/ii/sm.gif',
        category: 'Trending',
        source: 'klipy',
      },
    ]);
    expect(parseKlipyMediaResponse(nativeStickerPayload, 'sticker', 'Trending')).toEqual([
      {
        id: 'klipy_sticker_8041071659142944',
        slug: 'gg-sticker',
        title: 'GG Sticker',
        url: 'https://static.klipy.com/ii/hd.webp',
        previewUrl: 'https://static.klipy.com/ii/sm.webp',
        category: 'Trending',
        source: 'klipy',
      },
    ]);
    expect(parseKlipyCategoriesResponse(nativeCategoriesPayload)).toEqual([
      {
        category: 'smile',
        query: 'smile',
        previewUrl: 'https://static.klipy.com/ii/smile.gif',
      },
    ]);

    // Mock global fetch to verify real backend request routing & secret redaction
    const originalFetch = globalThis.fetch;
    const calledUrls: string[] = [];
    const secretKey = 'klipy_super_secret_test_key';
    process.env.KLIPY_API_KEY = secretKey;

    const fake = createFakeSupabaseForMedia({ simulateMissingMediaTable: false });

    await withMediaServer(
      fake.client,
      () => 'fb_free',
      async (baseUrl) => {
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
          const urlStr = typeof input === 'string' ? input : input.toString();
          if (urlStr.startsWith(baseUrl)) {
            return originalFetch(input, init);
          }
          calledUrls.push(urlStr);
          if (urlStr.includes('/gifs/categories')) {
            return new Response(JSON.stringify(nativeCategoriesPayload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.includes('/stickers/categories')) {
            return new Response(JSON.stringify(nativeCategoriesPayload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.includes('/gifs/search')) {
            return new Response(JSON.stringify(nativeGifPayload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (urlStr.includes('/stickers/trending')) {
            return new Response(JSON.stringify(nativeStickerPayload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          throw new Error(`Boom referencing ${secretKey}`);
        }) as typeof fetch;

        try {
          const gifData = await fetch(`${baseUrl}/api/media/gifs?q=dance`).then((r) => r.json());
          expect(gifData.providerConfigured).toBe(true);
          expect(gifData.providerName).toBe('KLIPY');
          expect(gifData.trending.length).toBe(1);
          expect(gifData.klipyCategories[0].category).toBe('smile');
          expect(JSON.stringify(gifData)).not.toContain(secretKey);

          const stickerData = await fetch(`${baseUrl}/api/media/stickers`).then((r) => r.json());
          expect(stickerData.providerConfigured).toBe(true);
          expect(stickerData.providerName).toBe('KLIPY');
          expect(stickerData.externalTrending.length).toBe(1);
          expect(stickerData.klipyCategories[0].category).toBe('smile');
          expect(JSON.stringify(stickerData)).not.toContain(secretKey);

          // Simulate upstream failure echoing the secret key -> must redact key
          const errData = await fetch(`${baseUrl}/api/media/stickers?q=boom`).then((r) => r.json());
          expect(errData.providerError).toContain('[REDACTED]');
          expect(errData.providerError).not.toContain(secretKey);

          expect(calledUrls.some((u) => u.includes('/api/v1/') && u.includes('/gifs/search'))).toBe(true);
          expect(calledUrls.some((u) => u.includes('/api/v1/') && u.includes('/stickers/trending'))).toBe(true);
        } finally {
          globalThis.fetch = originalFetch;
          delete process.env.KLIPY_API_KEY;
        }
      }
    );
  });

  it('enforces Shards restriction on POST /api/media/upload-file and stores real binary in Supabase Storage', async () => {
    const fake = createFakeSupabaseForMedia({
      subscriptions: [
        {
          id: 'sub_s1',
          user_id: 'u_shards',
          plan_id: 'shards_monthly',
          tier: 'shards',
          status: 'active',
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        },
      ],
    });
    let uid = 'fb_free';

    await withMediaServer(
      fake.client,
      () => uid,
      async (baseUrl) => {
        // Free user blocked 403
        const freeRes = await fetch(`${baseUrl}/api/media/upload-file`, {
          method: 'POST',
          headers: {
            'Content-Type': 'image/gif',
            'X-Media-Kind': 'gif',
            'X-Media-Title': encodeURIComponent('My GIF'),
            'X-Media-File-Name': 'test.gif',
          },
          body: Buffer.from('GIF89a'),
        });
        expect(freeRes.status).toBe(403);
        expect(fake.uploadedPaths.length).toBe(0);

        // Shards user uploads sticker successfully
        uid = 'fb_shards';
        const okRes = await fetch(`${baseUrl}/api/media/upload-file`, {
          method: 'POST',
          headers: {
            'Content-Type': 'image/webp',
            'X-Media-Kind': 'sticker',
            'X-Media-Title': encodeURIComponent('Crown Sticker'),
            'X-Media-Pack': encodeURIComponent('Royalty'),
            'X-Media-File-Name': 'crown.webp',
          },
          body: Buffer.from('RIFFWEBP1234'),
        });
        expect(okRes.status).toBe(201);
        const okData = await okRes.json();
        expect(fake.uploadedPaths.length).toBe(1);
        expect(fake.uploadedPaths[0]).toMatch(/^custom-media\/u_shards\/sticker-/);
        expect(okData.item.url).toContain('https://signed.example.com/');
        expect(okData.item.file_size).toBeGreaterThan(0);
      }
    );
  });

  it('cleans up uploaded storage object if custom_media_items table is missing (Migration 023/025 guard)', async () => {
    const fake = createFakeSupabaseForMedia({
      simulateMissingMediaTable: true,
      subscriptions: [
        {
          id: 'sub_s2',
          user_id: 'u_shards',
          plan_id: 'shards_monthly',
          tier: 'shards',
          status: 'active',
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        },
      ],
    });

    await withMediaServer(
      fake.client,
      () => 'fb_shards',
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/media/upload-file`, {
          method: 'POST',
          headers: {
            'Content-Type': 'image/gif',
            'X-Media-Kind': 'gif',
            'X-Media-Title': 'Test',
            'X-Media-File-Name': 'test.gif',
          },
          body: Buffer.from('GIF89a'),
        });
        expect(res.status).toBe(503);
        expect((await res.json()).code).toBe('MIGRATION_023_REQUIRED');
        expect(fake.uploadedPaths.length).toBe(1);
        expect(fake.removedPaths.length).toBe(1);

        const stickerRes = await fetch(`${baseUrl}/api/media/stickers`);
        expect(stickerRes.status).toBe(200);
        expect((await stickerRes.json()).migration023Applied).toBe(false);
      }
    );
  });
});

describe('Sending GIFs and stickers (Migration 026 & sendMessage resilience)', () => {
  it('Migration 026 allows gif and sticker while preserving all existing message types', () => {
    const sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/026_allow_gif_sticker_message_types.sql'),
      'utf8'
    );
    expect(sql).toContain('drop constraint if exists');
    expect(sql).toContain('messages_message_type_check');
    for (const t of ['text', 'image', 'video', 'voice', 'file', 'gif', 'sticker', 'announcement', 'system']) {
      expect(sql).toContain(`'${t}'`);
    }
  });

  it('sendMessage retries gif/sticker as image on Postgres 23514, rejects empty mediaUrl, and wraps plain Supabase errors as Error', async () => {
    const insertedPayloads: Record<string, unknown>[] = [];
    let nextMode: 'check_violation_then_ok' | 'always_rls_error' = 'check_violation_then_ok';

    const fakeClient = {
      from: () => ({
        insert: (payload: Record<string, unknown>) => {
          insertedPayloads.push({ ...payload });
          return {
            select: () => ({
              single: async () => {
                if (nextMode === 'always_rls_error') {
                  return {
                    data: null,
                    error: {
                      code: '42501',
                      message: 'new row violates row-level security policy for table "messages"',
                    },
                  };
                }
                if (payload.message_type === 'gif' || payload.message_type === 'sticker') {
                  return {
                    data: null,
                    error: {
                      code: '23514',
                      message:
                        'new row for relation "messages" violates check constraint "messages_message_type_check"',
                    },
                  };
                }
                return {
                  data: {
                    id: `msg_${insertedPayloads.length}`,
                    ...payload,
                    created_at: new Date().toISOString(),
                  },
                  error: null,
                };
              },
            }),
          };
        },
      }),
      storage: {
        from: () => ({
          createSignedUrl: async (objectPath: string) => ({
            data: { signedUrl: `https://signed.example.com/${objectPath}` },
            error: null,
          }),
        }),
      },
    };

    vi.resetModules();
    vi.doMock('../lib/supabase', () => ({
      supabase: fakeClient,
      isConfiguredSupabaseClient: () => true,
      hasSupabaseConfig: () => true,
    }));

    try {
      const { sendMessage } = await import('../services/flickApi.ts');

      // 1. Empty mediaUrl rejected cleanly
      await expect(
        sendMessage({
          conversationId: 'conv_1',
          senderId: 'u_1',
          content: '',
          messageType: 'gif',
          mediaUrl: '   ',
        })
      ).rejects.toThrow(/URL is missing/i);

      // 2. GIF falls back to image preserving attachment_mime: 'image/gif'
      insertedPayloads.length = 0;
      const gifMsg = await sendMessage({
        conversationId: 'conv_1',
        senderId: 'u_1',
        content: '',
        messageType: 'gif',
        mediaUrl: 'https://static.klipy.com/ii/hd.gif',
        mediaTitle: 'Excited Dance',
      });
      expect(insertedPayloads.length).toBe(2);
      expect(insertedPayloads[0].message_type).toBe('gif');
      expect(insertedPayloads[1].message_type).toBe('image');
      expect(insertedPayloads[1].attachment_mime).toBe('image/gif');
      expect(insertedPayloads[1].attachment_url).toBe('https://static.klipy.com/ii/hd.gif');
      expect(gifMsg.message_type).toBe('image');

      // 3. Sticker falls back to image preserving attachment_mime: 'image/webp'
      insertedPayloads.length = 0;
      await sendMessage({
        conversationId: 'conv_1',
        senderId: 'u_1',
        content: '',
        messageType: 'sticker',
        mediaUrl: 'https://static.klipy.com/ii/hd.webp',
        mediaTitle: 'GG Sticker',
      });
      expect(insertedPayloads.length).toBe(2);
      expect(insertedPayloads[0].message_type).toBe('sticker');
      expect(insertedPayloads[1].message_type).toBe('image');
      expect(insertedPayloads[1].attachment_mime).toBe('image/webp');

      // 4. Plain-object Supabase errors are wrapped in real Error instances
      nextMode = 'always_rls_error';
      await expect(
        sendMessage({
          conversationId: 'conv_1',
          senderId: 'u_1',
          content: '',
          messageType: 'gif',
          mediaUrl: 'https://static.klipy.com/ii/hd.gif',
        })
      ).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof Error &&
          err.message.includes('row-level security policy for table "messages"')
      );
    } finally {
      vi.doUnmock('../lib/supabase');
      vi.resetModules();
    }
  });
});

