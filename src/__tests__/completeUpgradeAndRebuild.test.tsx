import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  calculateAppAge,
  parseDeviceFromUserAgent,
} from '../lib/appBuildInfo';
import { detectVisibleBoundingBox } from '../lib/imageProcessing';
import {
  ALLOWED_GEMINI_MODELS,
  classifyGeminiError,
  resolveConfiguredGeminiModel,
} from '../../server/geminiService';
import {
  SERVER_TAG_PRESET_ICONS,
  ServerEmojiImg,
  ServerTagBadge,
} from '../components/ServerTagBadge';
import { HelpCenterPage } from '../components/settings/HelpCenterPage';
import { AboutFlickPage, ActiveSessionsPage } from '../components/settings/ExtraSettingsPages';
import {
  normalizeNotificationPayload,
  resolveNotificationTarget,
} from '../lib/notificationDeepLink';

describe('FLICK CHAT Complete Upgrade & Advanced System Rebuild', () => {
  describe('App Age & Device Session parsing', () => {
    it('calculates exact years, months, and days from a configured launch date', () => {
      const ref = new Date('2026-12-29T00:00:00Z');
      const age = calculateAppAge('2024-06-15T00:00:00Z', ref);
      expect(age.available).toBe(true);
      expect(age.years).toBe(2);
      expect(age.months).toBe(6);
      expect(age.days).toBe(14);
      expect(age.label).toBe('2 Years, 6 Months, 14 Days');
    });

    it('returns unavailable when launch date is missing or in the future', () => {
      expect(calculateAppAge(null).available).toBe(false);
      expect(
        calculateAppAge('2099-01-01T00:00:00Z', new Date('2026-01-01T00:00:00Z')).available
      ).toBe(false);
    });

    it('parses Android APK and browser user agents without exposing tokens', () => {
      const android = parseDeviceFromUserAgent(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile'
      );
      expect(android.deviceType).toMatch(/Android/);
      const desktop = parseDeviceFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0'
      );
      expect(desktop.deviceType).toBe('Desktop');
      expect(desktop.browserOrApp).toBeTruthy();
    });
  });

  describe('Non-destructive transparent bounding-box cropping', () => {
    it('trims excess transparent padding while keeping the visible subject box', () => {
      const width = 4;
      const height = 4;
      const pixels = new Uint8ClampedArray(width * height * 4);
      const setPx = (x: number, y: number, a: number) => {
        pixels[(y * width + x) * 4 + 3] = a;
      };
      setPx(1, 1, 255);
      setPx(2, 2, 255);
      const box = detectVisibleBoundingBox(pixels, width, height);
      expect(box.trimmed).toBe(true);
      expect(box.x).toBe(1);
      expect(box.y).toBe(1);
      expect(box.w).toBe(2);
      expect(box.h).toBe(2);
    });

    it('handles completely transparent images safely without collapsing dimensions', () => {
      const pixels = new Uint8ClampedArray(4 * 4 * 4);
      const box = detectVisibleBoundingBox(pixels, 4, 4);
      expect(box.trimmed).toBe(false);
      expect(box.w).toBe(4);
      expect(box.h).toBe(4);
    });
  });

  describe('Gemini API model governance & error classification', () => {
    it('defaults to gemini-helium and falls back from deprecated models', () => {
      expect(resolveConfiguredGeminiModel(undefined).model).toBe('gemini-helium');
      expect(resolveConfiguredGeminiModel('gemini-1.5-flash')).toEqual({
        model: 'gemini-helium',
        wasFallback: true,
      });
      expect(resolveConfiguredGeminiModel('gemini-2.0-flash')).toEqual({
        model: 'gemini-helium',
        wasFallback: true,
      });
      expect(ALLOWED_GEMINI_MODELS).toContain('gemini-helium');
      expect(ALLOWED_GEMINI_MODELS).not.toContain('gemini-1.5-flash');
      expect(ALLOWED_GEMINI_MODELS).not.toContain('gemini-2.0-flash');
    });

    it('classifies upstream errors with accurate HTTP status codes', () => {
      expect(classifyGeminiError(new Error('403 API_KEY_INVALID')).status).toBe(403);
      expect(classifyGeminiError(new Error('404 NOT_FOUND')).status).toBe(404);
      expect(classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED')).status).toBe(429);
      expect(classifyGeminiError(new Error('request aborted timeout')).status).toBe(504);
    });
  });

  describe('Server Tag Badge & resilient ServerEmojiImg', () => {
    it('exposes exactly 5 predefined Server Tag icon presets', () => {
      expect(SERVER_TAG_PRESET_ICONS.map((i) => i.key)).toEqual([
        'shield',
        'crown',
        'zap',
        'flame',
        'star',
      ]);
    });

    it('renders compact ServerTagBadge and graceful ServerEmojiImg fallback', () => {
      const html = renderToStaticMarkup(
        <div>
          <ServerTagBadge label="FLICK" iconKey="crown" />
          <ServerEmojiImg src="" name="rocket" />
        </div>
      );
      expect(html).toContain('FLICK');
      expect(html).toContain(':roc:');
    });
  });

  describe('Help Center, Active Sessions, and About FLICK CHAT', () => {
    it('renders all 14 required Help Center categories', () => {
      const html = renderToStaticMarkup(<HelpCenterPage onBack={vi.fn()} />);
      const expected = [
        'Account and Login',
        'Friends',
        'Messages',
        'Voice and Video Calls',
        'Groups and Servers',
        'Media Uploads',
        'Avatar Decorations',
        'Official Badges',
        'Server Badges',
        'Coins and Shards',
        'Subscription Plans',
        'Privacy and Security',
        'Notifications',
        'Troubleshooting',
      ];
      for (const title of expected) {
        expect(html).toContain(title);
      }
    });

    it('uses Current Session terminology instead of Current Season in ActiveSessionsPage', () => {
      const html = renderToStaticMarkup(<ActiveSessionsPage onBack={vi.fn()} />);
      expect(html).not.toMatch(/Current Season/i);
    });

    it('renders all 4 verified sections inside AboutFlickPage', () => {
      const html = renderToStaticMarkup(<AboutFlickPage onBack={vi.fn()} />);
      expect(html).toContain('Application Information');
      expect(html).toContain('Developer Information');
      expect(html).toContain('Technical Information');
      expect(html).toContain('Legal Information');
    });
  });

  describe('Deep linking & SQL Migration 048 RLS safety', () => {
    it('routes tag_assigned notification payloads cleanly', () => {
      const normalized = normalizeNotificationPayload({
        type: 'tag_assigned',
        tagEventId: 'evt-123',
      });
      const target = resolveNotificationTarget(normalized);
      expect(target.kind).toBe('tag_assigned');
    });

    it('enforces public.get_my_profile_id() and avoids current_profile_id() in Migration 048', () => {
      const sqlPath = path.resolve(
        process.cwd(),
        'supabase/migrations/048_server_tags_official_tags_expressions.sql'
      );
      const sql = fs.readFileSync(sqlPath, 'utf8');
      expect(sql).toContain('public.get_my_profile_id()');
      expect(sql).not.toContain('current_profile_id()');
      expect(sql).toContain('enable row level security');
      expect(sql).toContain("notify pgrst, 'reload schema';");
    });
  });
});
