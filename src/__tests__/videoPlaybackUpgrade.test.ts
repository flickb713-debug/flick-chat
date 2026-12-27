import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  cacheSignedUrl,
  clearVideoMediaCacheForTests,
  getCachedSignedUrl,
  invalidateCachedSignedUrl,
  isSignedUrlLikelyExpired,
  lookupStorageRefForUrl,
  parseStorageRef,
  resolveStorageRefsBatch,
  type MinimalStorageClient,
} from '../lib/videoMediaCache';
import { shareVideoMedia } from '../lib/videoActions';
import { ChatVideoMessage } from '../components/ChatVideoMessage';
import { FullscreenVideoPlayer } from '../components/FullscreenVideoPlayer';
import { createMediaRouter } from '../../server/mediaRouter';
import type { Message } from '../types/flick';

function makeFakeJwt(expEpochSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ exp: expEpochSeconds })).toString('base64url');
  return `${header}.${payload}.sig`;
}

function makeVideoMessage(overrides?: Partial<Message>): Message {
  return {
    id: 'msg-vid-1',
    conversation_id: '11111111-1111-4111-8111-111111111111',
    sender_id: 'user-1',
    content: 'Check this clip',
    message_type: 'video',
    attachment_url: 'https://cdn.example.com/signed/clip.mp4?token=abc',
    attachment_storage_ref: 'storage://chat-media/11111111-1111-4111-8111-111111111111/clip.mp4',
    attachment_name: 'clutch-clip.mp4',
    attachment_mime: 'video/mp4',
    attachment_size: 4_200_000,
    duration_seconds: 18,
    reply_to_id: null,
    edited_at: null,
    deleted_at: null,
    created_at: new Date().toISOString(),
    sender: {
      id: 'user-1',
      firebase_uid: 'fb-1',
      display_name: 'Blaze',
      username: 'blaze',
      avatar_url: null,
      banner_url: null,
      bio: null,
      gender: 'prefer_not_to_say',
      favorite_games: [],
      privacy_profile: 'everyone',
      show_online_status: true,
      allow_friend_requests: true,
      allow_dm_from: 'everyone',
      status: 'online',
      custom_status: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as unknown as Message['sender'],
    ...overrides,
  };
}

describe('videoMediaCache', () => {
  beforeEach(() => {
    clearVideoMediaCacheForTests();
  });

  it('parses valid storage refs and rejects traversal or external URLs', () => {
    expect(parseStorageRef('storage://chat-media/conv-1/file.mp4')).toEqual({
      bucket: 'chat-media',
      objectPath: 'conv-1/file.mp4',
      rawRef: 'storage://chat-media/conv-1/file.mp4',
    });
    expect(parseStorageRef('storage://voice-messages/conv-1/note.webm')?.bucket).toBe(
      'voice-messages'
    );
    expect(parseStorageRef('storage://chat-media/../secret/file.mp4')).toBeNull();
    expect(parseStorageRef('https://example.com/video.mp4')).toBeNull();
  });

  it('caches signed URLs, respects safety buffer, and maintains reverse lookup', () => {
    const ref = 'storage://chat-media/conv-1/video.mp4';
    const url = 'https://storage.example.com/signed/video.mp4?token=1';
    const now = 1_700_000_000_000;

    cacheSignedUrl(ref, url, 3600, now);
    expect(getCachedSignedUrl(ref, now + 60_000)).toBe(url);
    expect(lookupStorageRefForUrl(url)).toBe(ref);

    // Within 5-minute safety buffer before expiry -> treated as expired
    expect(getCachedSignedUrl(ref, now + 3400_000)).toBeNull();

    cacheSignedUrl(ref, url, 3600, now);
    invalidateCachedSignedUrl(url);
    expect(getCachedSignedUrl(ref, now)).toBeNull();
    expect(lookupStorageRefForUrl(url)).toBeNull();
  });

  it('batches uncached refs via createSignedUrls and deduplicates concurrent requests', async () => {
    const createSignedUrls = vi.fn(async (paths: string[]) => ({
      data: paths.map((p) => ({
        path: p,
        signedUrl: `https://cdn.example.com/${p}?token=batched`,
      })),
    }));
    const createSignedUrl = vi.fn(async (path: string) => ({
      data: { signedUrl: `https://cdn.example.com/${path}?token=single` },
    }));

    const client: MinimalStorageClient = {
      storage: {
        from: () => ({ createSignedUrl, createSignedUrls }),
      },
    };

    const refA = 'storage://chat-media/conv-1/a.mp4';
    const refB = 'storage://chat-media/conv-1/b.mp4';

    const [first, second] = await Promise.all([
      resolveStorageRefsBatch(client, [refA, refB]),
      resolveStorageRefsBatch(client, [refA, refB]),
    ]);

    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrl).toHaveBeenCalledTimes(0);
    expect(first.get(refA)).toBe('https://cdn.example.com/conv-1/a.mp4?token=batched');
    expect(second.get(refB)).toBe('https://cdn.example.com/conv-1/b.mp4?token=batched');

    // Subsequent fetch hits cache completely
    const third = await resolveStorageRefsBatch(client, [refA, refB]);
    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(third.get(refA)).toBe('https://cdn.example.com/conv-1/a.mp4?token=batched');
  });

  it('falls back to individual createSignedUrl when batch API is unavailable', async () => {
    const createSignedUrl = vi.fn(async (path: string) => ({
      data: { signedUrl: `https://cdn.example.com/${path}?token=single` },
    }));
    const client: MinimalStorageClient = {
      storage: {
        from: () => ({ createSignedUrl }),
      },
    };
    const ref = 'storage://chat-media/conv-1/solo.mp4';
    const res = await resolveStorageRefsBatch(client, [ref]);
    expect(createSignedUrl).toHaveBeenCalledTimes(1);
    expect(res.get(ref)).toBe('https://cdn.example.com/conv-1/solo.mp4?token=single');
  });

  it('detects expired vs valid signed JWT tokens', () => {
    const now = Date.now();
    const expiredUrl = `https://supabase.co/storage/v1/object/sign/chat-media/a.mp4?token=${makeFakeJwt(Math.floor(now / 1000) - 10)}`;
    const validUrl = `https://supabase.co/storage/v1/object/sign/chat-media/a.mp4?token=${makeFakeJwt(Math.floor(now / 1000) + 3600)}`;
    expect(isSignedUrlLikelyExpired(expiredUrl, now)).toBe(true);
    expect(isSignedUrlLikelyExpired(validUrl, now)).toBe(false);
  });
});

describe('GET /api/media/stream HTTP Range proxy', () => {
  let server: http.Server | null = null;
  let baseUrl = '';
  const origFetch = globalThis.fetch;

  afterEach(async () => {
    globalThis.fetch = origFetch;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  function startTestApp(isMember: boolean) {
    const app = express();
    const mockSupabase = {
      from: (table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: 'profile-1' }, error: null }),
              }),
            }),
          };
        }
        if (table === 'conversation_members') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: isMember ? { user_id: 'profile-1' } : null,
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      },
      storage: {
        from: () => ({
          createSignedUrl: async (objectPath: string) => ({
            data: { signedUrl: `https://upstream.example.com/${objectPath}?token=srv` },
            error: null,
          }),
        }),
      },
    };

    app.use(
      '/api/media',
      createMediaRouter({
        authMiddleware: (req, _res, next) => {
          (req as { firebaseUser?: { uid: string } }).firebaseUser = { uid: 'fb-1' };
          next();
        },
        resolveSupabaseAdmin: () => mockSupabase as never,
      })
    );

    return new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server!.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  }

  it('rejects path traversal and non-member access', async () => {
    await startTestApp(false);

    const badRef = await origFetch(
      `${baseUrl}/api/media/stream?ref=storage://chat-media/../secret.mp4`
    );
    expect(badRef.status).toBe(400);

    const forbidden = await origFetch(
      `${baseUrl}/api/media/stream?ref=storage://chat-media/conv-999/clip.mp4`
    );
    expect(forbidden.status).toBe(403);
  });

  it('forwards Range header and returns 206 Partial Content with Accept-Ranges', async () => {
    await startTestApp(true);
    let capturedRange: string | undefined;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://upstream.example.com/')) {
        const hdrs = (init?.headers ?? {}) as Record<string, string>;
        capturedRange = hdrs.Range;
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 206,
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Range': 'bytes 0-3/100',
            'Content-Length': '4',
          },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    const res = await origFetch(
      `${baseUrl}/api/media/stream?ref=storage://chat-media/conv-1/clip.mp4`,
      { headers: { Range: 'bytes=0-3' } }
    );
    expect(res.status).toBe(206);
    expect(capturedRange).toBe('bytes=0-3');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-range')).toBe('bytes 0-3/100');
    expect(res.headers.get('cache-control')).toContain('private');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(body)).toEqual([1, 2, 3, 4]);
  });

  it('sets sanitized Content-Disposition attachment header when download=1', async () => {
    await startTestApp(true);
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('https://upstream.example.com/')) {
        return new Response(new Uint8Array([9, 8]), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4', 'Content-Length': '2' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    const res = await origFetch(
      `${baseUrl}/api/media/stream?ref=storage://chat-media/conv-1/clip.mp4&download=1&name=my%20clip%3F!.mp4`
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="my_clip_.mp4"');
  });
});

describe('shareVideoMedia', () => {
  const origNav = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true });
  });

  it('uses native navigator.share and treats AbortError as clean cancel', async () => {
    const shareSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, 'navigator', {
      value: { share: shareSpy },
      configurable: true,
    });

    const ok = await shareVideoMedia({
      url: 'https://cdn.example.com/clip.mp4',
      title: 'Clip',
    });
    expect(ok.ok).toBe(true);
    expect(shareSpy).toHaveBeenCalledTimes(1);

    shareSpy.mockRejectedValueOnce(Object.assign(new Error('Cancelled'), { name: 'AbortError' }));
    const cancelled = await shareVideoMedia({
      url: 'https://cdn.example.com/clip.mp4',
      title: 'Clip',
    });
    expect(cancelled.cancelled).toBe(true);
  });

  it('falls back to clipboard when native share is unavailable and rejects storage:// refs', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { writeText } },
      configurable: true,
    });

    const bad = await shareVideoMedia({ url: 'storage://chat-media/conv-1/clip.mp4' });
    expect(bad.ok).toBe(false);

    const copied = await shareVideoMedia({ url: 'https://cdn.example.com/clip.mp4' });
    expect(copied.ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://cdn.example.com/clip.mp4');
  });
});

describe('ChatVideoMessage & FullscreenVideoPlayer SSR/Contract checks', () => {
  it('renders lazy ChatVideoMessage bubble with duration, size, fullscreen & 3-dot buttons without eager <video> tag', () => {
    const msg = makeVideoMessage();
    const html = renderToStaticMarkup(
      React.createElement(ChatVideoMessage, {
        message: msg,
        src: msg.attachment_url!,
        reducedMotion: true,
        onOpenFullscreen: () => {},
        onForwardMessage: () => {},
      })
    );

    expect(html).toContain('aria-label="clutch-clip.mp4"');
    expect(html).toContain('aria-label="Open video fullscreen"');
    expect(html).toContain('aria-label="Video options"');
    expect(html).toContain('0:18');
    expect(html).toContain('Double-tap');
    // Must NOT eagerly mount a <video> element before user activates or scrolls/plays
    expect(html).not.toContain('<video');
  });

  it('renders FullscreenVideoPlayer black modal with metadata-first <video playsInline>, seek bar, controls, and 3-dot menu trigger', () => {
    const msg = makeVideoMessage();
    const html = renderToStaticMarkup(
      React.createElement(FullscreenVideoPlayer, {
        session: {
          message: msg,
          url: msg.attachment_url!,
          storageRef: msg.attachment_storage_ref,
          startTime: 5,
          autoPlay: false,
        },
        reducedMotion: true,
        onClose: () => {},
        onForward: () => {},
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('bg-black');
    expect(html).toContain('preload="metadata"');
    expect(html).toContain('playsInline');
    expect(html).toContain('object-contain');
    expect(html).toContain('aria-label="Close video player"');
    expect(html).toContain('aria-label="Seek video"');
    expect(html).toContain('aria-label="More video options"');
    expect(html).toContain('clutch-clip.mp4');
  });

  it('keeps 3-dot menu isolated from fullscreen launch and wires Forward to existing ForwardMessageModal', () => {
    const bubbleSrc = fs.readFileSync(
      path.resolve('src/components/ChatVideoMessage.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    const threadSrc = fs.readFileSync(path.resolve('src/components/ChatThread.tsx'), 'utf8');
    const detailsSrc = fs.readFileSync(
      path.resolve('src/components/ChannelDetailsPage.tsx'),
      'utf8'
    );

    expect(bubbleSrc).toContain('data-video-action="true"');
    expect(bubbleSrc).toContain('setMenuOpen(true)');
    expect(bubbleSrc).toContain('Share');
    expect(bubbleSrc).toContain('Save Video');
    expect(bubbleSrc).toContain('Forward');

    expect(appSrc).toContain('<FullscreenVideoPlayer');
    expect(appSrc).toContain('onForward={(msg) => setForwardingMessage(msg)}');
    expect(appSrc).toContain('videoBackHandlerRef');

    expect(threadSrc).toContain('<ChatVideoMessage');
    expect(detailsSrc).toContain('ChannelVideoGridThumb');
    expect(detailsSrc).toContain('onOpenFullscreenVideo');
  });
});
