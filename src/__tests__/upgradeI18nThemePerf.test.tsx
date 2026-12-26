import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  SUPPORTED_LANGUAGES,
  applyDocumentLanguage,
  applyDocumentTheme,
  getLanguageMeta,
  isRtlLanguage,
} from '../lib/appPreferences';
import {
  I18nProvider,
  formatLocalizedDate,
  formatLocalizedNumber,
  translate,
} from '../lib/i18n';
import {
  createDebouncedTask,
  createRequestDeduper,
  createTtlCache,
} from '../lib/perfUtils';
import { AppearancePage, LanguagePage } from '../components/settings/PersonalizationPages';
import { CoinCenterView } from '../components/CoinCenterView';
import type { CoinCenterStatePayload } from '../types/flick';

describe('i18n & RTL Language System (12 Languages)', () => {
  it('supports 12 languages including Urdu and Arabic as RTL', () => {
    expect(SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(12);
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code);
    for (const expected of ['en', 'ur', 'ar', 'hi', 'es', 'fr', 'de', 'pt', 'tr', 'id', 'zh', 'ja']) {
      expect(codes).toContain(expected);
    }
    expect(isRtlLanguage('ur')).toBe(true);
    expect(isRtlLanguage('ar')).toBe(true);
    expect(isRtlLanguage('en')).toBe(false);
    expect(isRtlLanguage('es')).toBe(false);
    expect(getLanguageMeta('ur').dir).toBe('rtl');
    expect(getLanguageMeta('ar').dir).toBe('rtl');
  });

  it('translates core UI keys across multiple languages without exposing raw missing keys', () => {
    expect(translate('nav.home', 'en')).toBe('Home');
    expect(translate('nav.home', 'ur')).not.toBe('nav.home');
    expect(translate('settings.title', 'ar')).not.toBe('settings.title');
    expect(translate('settings.appearance.title', 'es')).not.toBe('settings.appearance.title');
    expect(translate('home.foundCount', 'en', { count: 7 })).toBe('7 found');
    const fallback = translate('nonexistent.missingKey', 'en');
    expect(fallback).not.toBe('nonexistent.missingKey');
    expect(fallback.length).toBeGreaterThan(0);
  });

  it('formats numbers and dates using Intl safely', () => {
    expect(formatLocalizedNumber(2750, 'en')).toContain('2');
    const formattedDate = formatLocalizedDate('2026-12-25T10:00:00Z', 'en');
    expect(formattedDate).toBeTruthy();
    expect(formattedDate).not.toBe('Invalid Date');
  });

  it('applies document dir/lang and theme classes safely when document is unavailable', () => {
    expect(() => applyDocumentLanguage('ur')).not.toThrow();
    expect(() => applyDocumentTheme('light')).not.toThrow();
    expect(() => applyDocumentTheme('dark')).not.toThrow();
  });
});

describe('Redesigned Appearance & Language Settings Pages', () => {
  it('renders Dark Appearance and Light Appearance large cards with preview images and copy', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <AppearancePage
          userId="user-1"
          motionPrefs={{ reducedMotion: false, soundEffects: true, redGlowBorders: false }}
          onUpdateMotionPrefs={() => {}}
          onBack={() => {}}
        />
      </I18nProvider>
    );

    expect(html).toContain('Dark Appearance');
    expect(html).toContain('A comfortable dark interface.');
    expect(html).toContain('Light Appearance');
    expect(html).toContain('A clean and bright interface.');
    expect(html).toContain('appearance-card-dark');
    expect(html).toContain('appearance-card-light');
    expect(html).toContain('<img');
  });

  it('renders LanguagePage with Current Language card, search bar, and "All Languages" section', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <LanguagePage userId="user-1" onBack={() => {}} />
      </I18nProvider>
    );

    expect(html).toContain('All Languages');
    expect(html).toContain('English');
    expect(html).toContain('اردو');
    expect(html).toContain('العربية');
    expect(html).toContain('RTL');
  });
});

describe('Performance Utilities (Debounce, Dedupe, TTL Cache)', () => {
  it('deduplicates concurrent in-flight promises with the same key', async () => {
    const deduper = createRequestDeduper();
    let calls = 0;
    const task = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return 'ok';
    };
    const [a, b, c] = await Promise.all([
      deduper.run('k', task),
      deduper.run('k', task),
      deduper.run('k', task),
    ]);
    expect(a).toBe('ok');
    expect(b).toBe('ok');
    expect(c).toBe('ok');
    expect(calls).toBe(1);
  });

  it('debounces rapid calls and supports cancellation', async () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const debounced = createDebouncedTask(fn, 100);
      debounced.schedule();
      debounced.schedule();
      debounced.schedule();
      expect(fn).not.toHaveBeenCalled();
      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1);

      debounced.schedule();
      debounced.cancel();
      vi.advanceTimersByTime(150);
      expect(fn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('caches values within TTL and invalidates cleanly', () => {
    const cache = createTtlCache<number>(1000);
    cache.set('balance', 2500);
    expect(cache.get('balance')).toBe(2500);
    cache.invalidate('balance');
    expect(cache.get('balance')).toBeUndefined();
  });
});

describe('Daily Video Challenge #1 & Unity Ads Hardening', () => {
  it('renders monochrome B&W Daily Video Challenge #1 card with zero pause wording', () => {
    const payload: CoinCenterStatePayload = {
      balance: 2750,
      karachiDate: '2026-12-25',
      nextResetAt: '2026-12-26T00:00:00.000Z',
      isAccountCreationDay: false,
      dailyQuota: 10,
      tasks: [
        {
          id: 'task-1',
          user_id: 'u-1',
          task_date: '2026-12-25',
          task_index: 1,
          task_type: 'rewarded_video',
          title: 'Daily Video Challenge #1',
          description: 'Watch one complete Unity rewarded video to earn 250 Coins.',
          reward_coins: 250,
          provider: 'unity_ads',
          placement_id: 'BP_Rewarded_Android',
          status: 'pending',
          expires_at: '2026-12-26T00:00:00.000Z',
          ad_session_id: null,
          completed_at: null,
          claimed_at: null,
          created_at: '2026-12-25T00:00:00.000Z',
          updated_at: '2026-12-25T00:00:00.000Z',
        },
      ],
      claimedHistory: [],
      transactions: [],
      unityAds: {
        provider: 'unity_ads',
        androidGameId: '800554800',
        rewardedPlacementId: 'BP_Rewarded_Android',
        orgCoreId: '18968577091386',
        testMode: true,
        liveMonetizationEnabled: false,
        s2sConfigured: false,
        statsApiConfigured: false,
        supportsPause: false,
        requiresNativeAndroid: true,
      },
      migration032Applied: true,
    };

    const html = renderToStaticMarkup(
      <I18nProvider>
        <CoinCenterView
          currentBalance={2750}
          reducedMotion={false}
          initialState={payload}
          onBalanceUpdated={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>
    );

    expect(html).toContain('Daily Video Challenge #1');
    expect(html).toContain('250 Coins');
    expect(html).toContain('BP_Rewarded_Android');
    expect(html).toContain('Play Now');
    expect(html).not.toMatch(/pausing is not supported|pause ad|resume ad/i);
  });

  it('hardens UnityAdsPlugin.java with AtomicBoolean single-settlement guards', () => {
    const javaSrc = readFileSync(
      resolve(process.cwd(), 'android/app/src/main/java/com/flickchat/app/UnityAdsPlugin.java'),
      'utf8'
    );
    expect(javaSrc).toContain('AtomicBoolean');
    expect(javaSrc).toContain('800554800');
    expect(javaSrc).toContain('BP_Rewarded_Android');
    expect(javaSrc).toContain('onInitializationFailed');
    expect(javaSrc).toContain('supportsPause');
  });

  it('guards SQL migration 036 to be safe and idempotent without destructive operations', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/036_performance_i18n_theme_optimization.sql'),
      'utf8'
    );
    expect(sql).toContain('preferred_language');
    expect(sql).toContain('theme_mode');
    expect(sql).toContain('create index if not exists');
    expect(sql).toContain("notify pgrst, 'reload schema'");
    expect(sql).not.toMatch(/\bdrop\s+table\b|\bdelete\s+from\b|\bdisable\s+row\s+level\s+security\b/i);
  });
});
