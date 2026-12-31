import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ANNUAL_MONTHLY_BOOST_CREDITS,
  BOOST_ACQUIRE_COIN_COST,
  SHARDS_BONUS_BOOSTS,
  computeBoostLevelFromCount,
  computeNextMonthlyRenewalIso,
  getBillingMonthKey,
  getServerBoostEntitlements,
} from '../lib/serverBoostConfig';
import { resolveServerActivatedBoostLevel } from '../../server/groupsRouter';
import { isSafePollIconUrl, normalizePollOptionsInput } from '../../server/pollsRouter';
import { CreatePollModal } from '../components/polls/CreatePollModal';
import { PollIconDisplay } from '../components/polls/PollIconDisplay';
import { PollCard } from '../components/polls/PollCard';
import {
  ButtonLoader,
  EmojiPickerLoader,
  FullPageLoader,
  InlineRetryError,
  PollCardSkeleton,
  ServerLogoLoader,
} from '../components/PremiumLoader';

describe('Boost Economy Rebuild (10,000 Coins / Shards 2 Free / Annual 2 Monthly)', () => {
  it('sets standard boost price to 10,000 coins', () => {
    expect(BOOST_ACQUIRE_COIN_COST).toBe(10000);
  });

  it('grants 2 free boost credits for Shards/Basic plans and 0 for free', () => {
    expect(SHARDS_BONUS_BOOSTS.free).toBe(0);
    expect(SHARDS_BONUS_BOOSTS.basic).toBe(2);
    expect(SHARDS_BONUS_BOOSTS.shards).toBe(2);
  });

  it('grants 2 monthly credits for Annual Subscriptions (never 24 upfront)', () => {
    expect(ANNUAL_MONTHLY_BOOST_CREDITS).toBe(2);
    const key = getBillingMonthKey(new Date('2026-12-15T10:00:00Z'));
    expect(key).toBe('2026-12');
    const nextIso = computeNextMonthlyRenewalIso(
      '2026-01-10T00:00:00Z',
      '2027-01-10T00:00:00Z',
      new Date('2026-12-15T10:00:00Z')
    );
    expect(nextIso).toBeTruthy();
    expect(nextIso!.startsWith('2027-01-')).toBe(true);
  });

  it('strictly enforces activated_boost_level = 0 when missing or null', () => {
    expect(resolveServerActivatedBoostLevel({ boost_count: 10, activated_boost_level: null })).toBe(0);
    expect(resolveServerActivatedBoostLevel({ boost_count: 10, activated_boost_level: undefined })).toBe(0);
    expect(resolveServerActivatedBoostLevel({ boost_count: 10, activated_boost_level: 2 })).toBe(2);
    expect(resolveServerActivatedBoostLevel({ boost_count: 1, activated_boost_level: 3 })).toBe(0);
    expect(resolveServerActivatedBoostLevel({ boost_count: 5, activated_boost_level: 3 })).toBe(2);

    expect(computeBoostLevelFromCount(0)).toBe(0);
    expect(computeBoostLevelFromCount(2)).toBe(1);
    expect(computeBoostLevelFromCount(5)).toBe(2);
    expect(computeBoostLevelFromCount(7)).toBe(3);

    const lvl0 = getServerBoostEntitlements(0);
    expect(lvl0.animatedServerIcon).toBe(false);
    expect(lvl0.customInviteBanner).toBe(false);
    expect(lvl0.customInviteLink).toBe(false);
  });
});

describe('Poll Icon Validation & Horizontal Options UI', () => {
  it('blocks unsafe blob/data/javascript icon URLs and accepts https URLs', () => {
    expect(isSafePollIconUrl('blob:https://example.com/123')).toBeNull();
    expect(isSafePollIconUrl('data:image/png;base64,abc')).toBeNull();
    expect(isSafePollIconUrl('javascript:alert(1)')).toBeNull();
    expect(isSafePollIconUrl('https://cdn.example.com/icon.png')).toBe('https://cdn.example.com/icon.png');
  });

  it('preserves per-option icons while remaining compatible with string arrays', () => {
    const legacy = normalizePollOptionsInput(['Alpha', 'Beta']);
    expect(legacy.error).toBeUndefined();
    expect(legacy.options).toEqual(['Alpha', 'Beta']);
    expect(legacy.optionItems[0].iconKind).toBeNull();

    const rich = normalizePollOptionsInput([
      {
        label: 'Option One',
        iconEmoji: '🔥',
        iconKind: 'basic',
      },
      {
        label: 'Option Two',
        iconUrl: 'https://cdn.example.com/custom.webp',
        iconKind: 'server_emoji',
        iconServerId: '11111111-1111-4111-8111-111111111111',
      },
    ]);
    expect(rich.error).toBeUndefined();
    expect(rich.optionItems[0].iconEmoji).toBe('🔥');
    expect(rich.optionItems[0].iconKind).toBe('emoji');
    expect(rich.optionItems[1].iconKind).toBe('server_emoji');
    expect(rich.optionItems[1].iconUrl).toBe('https://cdn.example.com/custom.webp');
    expect(rich.optionItems[1].iconServerId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('renders CreatePollModal with horizontal option rows, POLL OPTIONS (2/10), and delete buttons', () => {
    const html = renderToStaticMarkup(
      <CreatePollModal
        isOpen
        conversationId="conv-1"
        contextLabel="#general"
        isGroup
        joinedServers={[{ id: 'srv-1', name: 'Flick HQ', icon_url: null }]}
        onClose={() => undefined}
        onCreated={() => undefined}
      />
    );
    expect(html).toContain('POLL OPTIONS (2/10)');
    expect(html).toContain('Poll option 1');
    expect(html).toContain('Poll option 2');
    expect(html).toContain('Choose icon for poll option 1');
    expect(html).toContain('Delete poll option 1');
  });

  it('renders PollIconDisplay & PollCard with option icons', () => {
    const iconHtml = renderToStaticMarkup(
      <PollIconDisplay
        iconUrl="https://cdn.example.com/badge.png"
        iconEmoji="📊"
        iconKind="custom"
        alt="Custom Poll Icon"
      />
    );
    expect(iconHtml).toContain('https://cdn.example.com/badge.png');

    const cardHtml = renderToStaticMarkup(
      <PollCard
        initialPoll={{
          id: 'poll-1',
          source_type: 'server',
          scope: 'server',
          conversation_id: 'conv-1',
          channel_id: null,
          message_id: null,
          creator_id: 'u-1',
          title: 'Game Night',
          description: 'Pick a game',
          icon_emoji: '🎮',
          icon_url: 'https://cdn.example.com/game.png',
          icon_kind: 'custom',
          allow_multiple_choice: false,
          is_anonymous: false,
          status: 'active',
          expires_at: null,
          total_votes: 5,
          published_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          options: [
            {
              id: 'o-1',
              poll_id: 'poll-1',
              label: 'Valorant',
              position: 0,
              vote_count: 3,
              icon_emoji: '🔥',
              icon_kind: 'emoji',
            },
            {
              id: 'o-2',
              poll_id: 'poll-1',
              label: 'Minecraft',
              position: 1,
              vote_count: 2,
              icon_url: 'https://cdn.example.com/mc.webp',
              icon_kind: 'server_emoji',
            },
          ],
          my_option_ids: [],
          has_voted: false,
        }}
      />
    );
    expect(cardHtml).toContain('https://cdn.example.com/game.png');
    expect(cardHtml).toContain('https://cdn.example.com/mc.webp');
    expect(cardHtml).toContain('🔥');
  });

  it('renders unified monochrome PremiumLoader primitives cleanly', () => {
    expect(renderToStaticMarkup(<ButtonLoader label="Saving" />)).toContain('Saving');
    expect(renderToStaticMarkup(<PollCardSkeleton />)).toContain('animate-pulse');
    expect(renderToStaticMarkup(<ServerLogoLoader />)).toContain('animate-pulse');
    expect(renderToStaticMarkup(<EmojiPickerLoader />)).toContain('animate-pulse');
    expect(renderToStaticMarkup(<FullPageLoader label="Loading" />)).toContain('Loading');
    expect(
      renderToStaticMarkup(<InlineRetryError message="Network failed" onRetry={() => undefined} />)
    ).toContain('Retry');
  });
});

describe('Migration 056 SQL Safety & Economy Integrity', () => {
  it('defines idempotent poll icon columns, boost_credit_grants, 10000 default price, and get_my_profile_id RLS', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/056_poll_icons_and_boost_economy_rebuild.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain('icon_url');
    expect(sql).toContain('icon_server_id');
    expect(sql).toContain('boost_credit_grants');
    expect(sql).toContain('UNIQUE (user_id, source_ref)');
    expect(sql).toContain('10000');
    expect(sql).toContain('boost_grant_entitlement_credits');
    expect(sql).toContain('public.get_my_profile_id()');
    expect(sql).not.toMatch(/auth\.uid\(\)/i);
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
  });
});
