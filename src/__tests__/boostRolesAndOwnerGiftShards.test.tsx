// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import express from 'express';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { createGroupsRouter } from '../../server/groupsRouter';
import { createOwnerRouter } from '../../server/ownerRouter';
import {
  BOOST_LEVEL_CONFIGS,
  SERVER_TAG_BADGE_PACKS,
  computeBoostLevelFromCount,
  getEffectiveServerUploadLimitBytes,
  getServerBoostEntitlements,
} from '../lib/serverBoostConfig';
import { RoleCreationWizard } from '../components/RoleCreationWizard';
import { RoleBadge } from '../components/RoleBadge';
import { EditRoleFullScreenPage } from '../components/groupSettings/EditRoleFullScreenPage';
import { GroupSettingsModal } from '../components/GroupSettingsModal';
import { GiftShardsPlanModal } from '../components/OwnerPanel/GiftShardsPlanModal';
import { OwnerGiftHistorySection } from '../components/OwnerPanel/OwnerGiftHistorySection';
import { ShardsPlanGiftPopup } from '../components/ShardsPlanGiftPopup';
import type { Conversation, GroupRoleDef } from '../types/flick';

async function startEphemeralServer(app: express.Express) {
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as import('node:net').AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function buildGroupFixture(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'group',
    dm_pair_key: null,
    name: 'Apex Squad',
    description: 'Boosted squad hub',
    icon_url: null,
    banner_url: null,
    invite_code: 'FLK-APEX',
    is_public: true,
    voice_room_enabled: true,
    announcements_only: false,
    boost_count: 5,
    boost_level: 2,
    activated_boost_level: 2,
    created_by: '22222222-2222-4222-8222-222222222222',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    members: [
      {
        conversation_id: '11111111-1111-4111-8111-111111111111',
        user_id: '22222222-2222-4222-8222-222222222222',
        role: 'owner',
        joined_at: '2026-01-01T00:00:00.000Z',
        last_read_at: '2026-01-01T00:00:00.000Z',
        muted: false,
      },
    ],
    ...overrides,
  };
}

describe('Server Boost System, Advanced Roles + 3x Booster Role, & Owner Gift Shards Plan', () => {
  it('computes exact Level 1/2/3 thresholds (2/5/7), entitlements, upload limits, and Server Tag badge packs', () => {
    expect(BOOST_LEVEL_CONFIGS.map((l) => [l.level, l.requiredBoosts])).toEqual([
      [1, 2],
      [2, 5],
      [3, 7],
    ]);
    expect(computeBoostLevelFromCount(1)).toBe(0);
    expect(computeBoostLevelFromCount(2)).toBe(1);
    expect(computeBoostLevelFromCount(5)).toBe(2);
    expect(computeBoostLevelFromCount(7)).toBe(3);

    const lv0 = getServerBoostEntitlements(0);
    const lv1 = getServerBoostEntitlements(1);
    const lv2 = getServerBoostEntitlements(2);
    const lv3 = getServerBoostEntitlements(3);

    expect(lv0.maxEmojiSlots).toBe(20);
    expect(lv1.maxEmojiSlots).toBe(100);
    expect(lv1.maxStickerSlots).toBe(15);
    expect(lv1.maxSoundboardSlots).toBe(24);
    expect(lv1.voiceAudioBitrateKbps).toBe(128);
    expect(lv1.animatedServerIcon).toBe(true);
    expect(lv1.customInviteBanner).toBe(true);

    expect(lv2.maxEmojiSlots).toBe(150);
    expect(lv2.maxStickerSlots).toBe(30);
    expect(lv2.maxSoundboardSlots).toBe(36);
    expect(lv2.voiceAudioBitrateKbps).toBe(256);
    expect(lv2.serverBanner).toBe(true);
    expect(lv2.animatedServerBanner).toBe(true);
    expect(lv2.customRoleIcons).toBe(true);
    expect(lv2.hdStreaming).toBe(true);
    expect(lv2.maxUploadBytes).toBe(50 * 1024 * 1024);

    expect(lv3.maxEmojiSlots).toBe(250);
    expect(lv3.maxStickerSlots).toBe(60);
    expect(lv3.maxSoundboardSlots).toBe(48);
    expect(lv3.voiceAudioBitrateKbps).toBe(384);
    expect(lv3.maxUploadBytes).toBe(100 * 1024 * 1024);

    // Server upload limit respects whichever is higher between Server Boost level and Shards subscription
    expect(getEffectiveServerUploadLimitBytes(2, 'free')).toBe(50 * 1024 * 1024);
    expect(getEffectiveServerUploadLimitBytes(3, 'free')).toBe(100 * 1024 * 1024);
    expect(getEffectiveServerUploadLimitBytes(2, 'shards')).toBe(2 * 1024 * 1024 * 1024);

    expect(SERVER_TAG_BADGE_PACKS.map((p) => p.requiredLevel)).toEqual([0, 1, 2, 3]);
  });

  it('enforces sequential Level 1 -> 2 -> 3 activation on the backend and preserves Server Tag custom settings', async () => {
    let activatedLevel = 0;
    const convRow = {
      id: '11111111-1111-4111-8111-111111111111',
      type: 'group',
      name: 'Apex Squad',
      created_by: '22222222-2222-4222-8222-222222222222',
      boost_count: 7,
      boost_level: 3,
      activated_boost_level: 0,
      server_tag: 'APEX',
      server_tag_color: '#1D4ED8',
      server_tag_icon: 'bolt',
      server_tag_badge_size: 'lg',
      server_tag_badge_pack: 'classic',
    };

    const makeChain = (singleData: any, listData?: any[]) => {
      const resolvedSingle = { data: singleData, error: null };
      const resolvedList = { data: listData ?? (Array.isArray(singleData) ? singleData : singleData ? [singleData] : []), error: null };
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        neq: () => chain,
        in: () => chain,
        or: () => chain,
        filter: () => chain,
        gt: () => chain,
        gte: () => chain,
        lt: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: () => chain,
        upsert: () => chain,
        insert: () => chain,
        update: () => chain,
        delete: () => chain,
        maybeSingle: async () => resolvedSingle,
        single: async () => resolvedSingle,
        then: (resolve: (v: any) => any, reject?: (e: any) => any) =>
          Promise.resolve(resolvedList).then(resolve, reject),
      };
      return chain;
    };

    const fakeSupabase: any = {
      from(table: string) {
        if (table === 'profiles') {
          const p = {
            id: '22222222-2222-4222-8222-222222222222',
            firebase_uid: 'uid-owner',
            app_role: 'member',
            shards_tier: 'free',
            username: 'owner',
            display_name: 'Owner',
          };
          return makeChain(p, [p]);
        }
        if (table === 'conversation_members') {
          return makeChain({ role: 'owner', custom_role_id: null, additional_role_ids: [] });
        }
        if (table === 'conversations') {
          return {
            select: () => {
              const cur = { ...convRow, activated_boost_level: activatedLevel };
              return makeChain(cur, [cur]);
            },
            update: (patch: Record<string, any>) => {
              if (typeof patch.activated_boost_level === 'number') {
                activatedLevel = patch.activated_boost_level;
                convRow.activated_boost_level = activatedLevel;
              }
              Object.assign(convRow, patch);
              const cur = { ...convRow, activated_boost_level: activatedLevel };
              return makeChain(cur, [cur]);
            },
          };
        }
        if (table === 'user_boost_balances') {
          return makeChain({
            user_id: convRow.created_by,
            total_boosts: 7,
            spent_boosts: 7,
            lifetime_acquired: 7,
            shards_synced_tier: 'free',
          });
        }
        if (table === 'community_boosts') {
          return makeChain(null, [
            { id: 'b-1', conversation_id: convRow.id, quantity: 7, status: 'active', user_id: convRow.created_by, created_at: '2026-01-01T00:00:00.000Z' },
          ]);
        }
        if (table === 'group_bans') {
          return makeChain(null, []);
        }
        return makeChain(null, []);
      },
    };

    const app = express();
    app.use(express.json());
    app.use(
      '/api/groups',
      createGroupsRouter({
        authMiddleware: (req, _res, next) => {
          (req as any).firebaseUser = { uid: 'uid-owner', email: 'owner@test.com' };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
        isVerifiedPlatformAdmin: async () => false,
      })
    );

    const srv = await startEphemeralServer(app);
    try {
      // Trying to activate Level 2 directly before Level 1 returns strict warning
      const skipRes = await fetch(
        `${srv.baseUrl}/api/groups/11111111-1111-4111-8111-111111111111/boost/activate-level`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ level: 2 }),
        }
      );
      expect(skipRes.status).toBe(400);
      const skipJson = await skipRes.json();
      expect(skipJson.error).toBe('You must activate Level 1 first.');

      // Activating Level 1 succeeds and preserves existing custom Server Tag settings
      const lv1Res = await fetch(
        `${srv.baseUrl}/api/groups/11111111-1111-4111-8111-111111111111/boost/activate-level`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ level: 1 }),
        }
      );
      expect(lv1Res.status).toBe(200);
      const lv1Json = await lv1Res.json();
      expect(lv1Json.activatedLevel).toBe(1);
      expect(convRow.server_tag).toBe('APEX');
      expect(convRow.server_tag_color).toBe('#1D4ED8');
      expect(convRow.server_tag_icon).toBe('bolt');
      expect(convRow.server_tag_badge_size).toBe('lg');

      // Trying Level 3 before Level 2 fails with Level 2 warning
      const skip3Res = await fetch(
        `${srv.baseUrl}/api/groups/11111111-1111-4111-8111-111111111111/boost/activate-level`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ level: 3 }),
        }
      );
      expect(skip3Res.status).toBe(400);
      expect((await skip3Res.json()).error).toBe('You must activate Level 2 first.');
    } finally {
      await srv.close();
    }
  });

  it('enforces 3x Server Booster eligibility & blocks privileged permissions on POST /booster-role', async () => {
    let activeBoostsForUser = 2;
    const groupId = '11111111-1111-4111-8111-111111111111';
    const userId = '33333333-3333-4333-8333-333333333333';

    const makeChain = (resolved: any) => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        neq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        upsert: () => chain,
        insert: () => chain,
        update: () => chain,
        maybeSingle: async () => resolved,
        single: async () => resolved,
        then: (resolve: (v: any) => any, reject?: (e: any) => any) =>
          Promise.resolve(resolved).then(resolve, reject),
      };
      return chain;
    };

    const fakeSupabase: any = {
      from(table: string) {
        if (table === 'profiles') {
          return makeChain({
            data: { id: userId, firebase_uid: 'uid-booster', app_role: 'member' },
            error: null,
          });
        }
        if (table === 'conversation_members') {
          return {
            select: () =>
              makeChain({
                data: { role: 'member', custom_role_id: null, additional_role_ids: [] },
                error: null,
              }),
            update: () => makeChain({ error: null }),
          };
        }
        if (table === 'conversations') {
          return makeChain({
            data: { id: groupId, created_by: '22222222-2222-4222-8222-222222222222' },
            error: null,
          });
        }
        if (table === 'community_boosts') {
          return makeChain({
            data: [{ quantity: activeBoostsForUser, status: 'active' }],
            error: null,
          });
        }
        if (table === 'group_roles') {
          return {
            select: () => makeChain({ data: [], error: null }),
            insert: (row: any) =>
              makeChain({
                data: { id: '44444444-4444-4444-8444-444444444444', ...row },
                error: null,
              }),
          };
        }
        if (table === 'group_bans') {
          return makeChain({ data: null, error: null });
        }
        if (table === 'group_audit_logs') {
          return { insert: async () => ({ error: null }) };
        }
        return makeChain({ data: null, error: null });
      },
    };

    const app = express();
    app.use(express.json());
    app.use(
      '/api/groups',
      createGroupsRouter({
        authMiddleware: (req, _res, next) => {
          (req as any).firebaseUser = { uid: 'uid-booster', email: 'booster@test.com' };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
        isVerifiedPlatformAdmin: async () => false,
      })
    );

    const srv = await startEphemeralServer(app);
    try {
      // Only 2 active boosts -> 403
      const deniedRes = await fetch(`${srv.baseUrl}/api/groups/${groupId}/booster-role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Nitro VIP', color: '#A855F7', icon_emoji: '⚡' }),
      });
      expect(deniedRes.status).toBe(403);

      // With 3 boosts, attempting privileged administrator/manage_roles fails with 403
      activeBoostsForUser = 3;
      const privRes = await fetch(`${srv.baseUrl}/api/groups/${groupId}/booster-role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Hacker VIP',
          color: '#A855F7',
          permissions: { administrator: true, manage_roles: true },
        }),
      });
      expect(privRes.status).toBe(403);

      // Valid safe permissions + custom icon_url succeeds
      const okRes = await fetch(`${srv.baseUrl}/api/groups/${groupId}/booster-role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Hyper Booster',
          color: '#3B82F6',
          icon_url: 'https://cdn.flick.test/booster-icon.png',
          display_separately: true,
          allow_mention: false,
          permissions: { change_nicknames: true, use_emojis: true },
        }),
      });
      expect(okRes.status).toBe(201);
      const okJson = await okRes.json();
      expect(okJson.role.is_booster_role).toBe(true);
      expect(okJson.role.icon_url).toBe('https://cdn.flick.test/booster-icon.png');
    } finally {
      await srv.close();
    }
  });

  it('renders Create Role, Special 3x Booster Role, Full-Screen Edit Role, and Custom Role Icon beside role name', () => {
    const sampleRole: GroupRoleDef = {
      id: 'role-boost-1',
      conversation_id: 'grp-1',
      name: 'Crystal Booster',
      slug: 'booster_1',
      color: '#3B82F6',
      position: 2,
      icon_emoji: null,
      icon_url: 'https://cdn.flick.test/crystal.png',
      is_system: false,
      is_booster_role: true,
      booster_owner_id: 'owner-1',
      display_separately: true,
      allow_mention: true,
      permissions: { use_emojis: true } as any,
      created_at: '2026-01-01T00:00:00.000Z',
    };

    const roleBadgeHtml = renderToStaticMarkup(<RoleBadge role={sampleRole} />);
    expect(roleBadgeHtml).toContain('Crystal Booster');
    expect(roleBadgeHtml).toContain('https://cdn.flick.test/crystal.png');

    const boosterWizardHtml = renderToStaticMarkup(
      <RoleCreationWizard
        open={true}
        mode="booster"
        groupId="grp-1"
        onClose={() => {}}
        onSubmit={async () => {}}
      />
    );
    expect(boosterWizardHtml).toContain('CREATE CUSTOM BOOSTER ROLE');
    expect(boosterWizardHtml).toContain('EMOJI ICON');
    expect(boosterWizardHtml).toContain('CUSTOM ICON');
    expect(boosterWizardHtml).toContain('CUSTOM PERMISSIONS');

    const editRoleHtml = renderToStaticMarkup(
      <EditRoleFullScreenPage
        open={true}
        groupId="grp-1"
        currentUserId="owner-1"
        role={sampleRole}
        members={[]}
        callerPermissions={{ use_emojis: true } as any}
        isOwner={false}
        onBack={() => {}}
        onSaved={() => {}}
        onDeleted={() => {}}
      />
    );
    expect(editRoleHtml).toContain('ROLE NAME');
    expect(editRoleHtml).toContain('COLOUR');
    expect(editRoleHtml).toContain('CUSTOM PERMISSIONS');
    expect(editRoleHtml).toContain('DISPLAY SEPARATELY');
    expect(editRoleHtml).toContain('ALLOW ANYONE TO MENTION THIS ROLE');
    expect(editRoleHtml).toContain('OK');

    const settingsHtml = renderToStaticMarkup(
      <GroupSettingsModal
        open={true}
        onClose={() => {}}
        reducedMotion={true}
        group={buildGroupFixture()}
        currentUserId="22222222-2222-4222-8222-222222222222"
        initialSection="roles"
        friends={[]}
        onInviteFriend={async () => {}}
        onUpdateGroup={async () => {}}
        onChangeRole={async () => {}}
        onKickMember={async () => {}}
        onLeaveGroup={async () => {}}
      />
    );
    expect(settingsHtml).toContain('CREATE ROLE');
    expect(settingsHtml).toContain('Special 3× Server Booster Role');
  });

  it('replaces manual Add/Give Shards UI with GIFT SHARDS modal, Gift History, and Recipient Gift Popup', () => {
    const dashboardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OwnerPanel/OwnerPanelDashboard.tsx'),
      'utf8'
    );
    expect(dashboardSrc).not.toContain('+ Shards');
    expect(dashboardSrc).not.toContain('>Give Shards<');
    expect(dashboardSrc).toContain('GIFT SHARDS');
    expect(dashboardSrc).toContain('Gift History');

    const giftModalHtml = renderToStaticMarkup(
      <GiftShardsPlanModal
        open={true}
        initialUser={{
          id: '55555555-5555-4555-8555-555555555555',
          username: 'alex_pro',
          display_name: 'Alex Pro',
          avatar_url: null,
        }}
        initialPlans={[
          {
            planSource: 'subscription_plan',
            planId: 'shards_monthly',
            name: 'Shards Monthly',
            description: '1 month · 300 Shards',
            tier: 'shards',
            shardsQuantity: 300,
            durationDays: 30,
            durationLabel: '1 month',
            benefits: ['2 GB file uploads', 'HD screen sharing'],
            isActive: true,
          },
        ]}
        onClose={() => {}}
        onGifted={() => {}}
      />
    );
    expect(giftModalHtml).toContain('Gift Shards Plan');
    expect(giftModalHtml).toContain('@alex_pro');
    expect(giftModalHtml).toContain('55555555-5555-4555-8555-555555555555');
    expect(giftModalHtml).toContain('Shards Monthly');
    expect(giftModalHtml).toContain('GIFT MESSAGE');
    expect(giftModalHtml).toContain('GIFT PLAN');

    const historyHtml = renderToStaticMarkup(
      <OwnerGiftHistorySection
        onConfirmDialog={() => {}}
        onToast={() => {}}
        initialGifts={[
          {
            id: 'g-1',
            recipient_id: '55555555-5555-4555-8555-555555555555',
            recipient_username: 'alex_pro',
            gifted_by_user_id: '22222222-2222-4222-8222-222222222222',
            gifted_by_uid: 'owner-uid',
            gifted_by_username: 'Owner',
            plan_source: 'subscription_plan',
            plan_id: 'shards_monthly',
            plan_name: 'Shards Monthly',
            tier: 'shards',
            shards_quantity: 300,
            duration_days: 30,
            benefits: ['2 GB file uploads'],
            gift_message: 'GG!',
            transaction_id: 'tx-gift-991',
            status: 'active',
            expires_at: '2027-01-01T00:00:00.000Z',
            created_at: '2026-12-01T00:00:00.000Z',
          },
        ]}
      />
    );
    expect(historyHtml).toContain('Gift History');
    expect(historyHtml).toContain('@alex_pro');
    expect(historyHtml).toContain('Shards Monthly');
    expect(historyHtml).toContain('Active');
    expect(historyHtml).toContain('tx-gift-991');

    const popupHtml = renderToStaticMarkup(
      <ShardsPlanGiftPopup
        gift={{
          planName: 'Shards Monthly',
          shardsQuantity: 300,
          giftedBy: 'Owner',
          benefits: ['2 GB file uploads'],
        }}
        reducedMotion={true}
        onClose={() => {}}
      />
    );
    expect(popupHtml).toContain('SHARDS PLAN GIFTED');
    expect(popupHtml).toContain('You received a Shards Plan!');
    expect(popupHtml).toContain('Shards Monthly');
    expect(popupHtml).toContain('+300 Shards');
    expect(popupHtml).toContain('Owner');
  });

  it('rejects non-owners from POST /api/owner/shards-gifts and executes Migration 053 RPCs cleanly in PostgreSQL (PGlite)', async () => {
    // 1. Express RBAC check (non-owner -> 403)
    const ownerApp = express();
    ownerApp.use(express.json());
    ownerApp.use(
      '/api/owner',
      createOwnerRouter({
        authMiddleware: (req, _res, next) => {
          (req as any).firebaseUser = {
            uid: 'regular-user-uid',
            email: 'player@example.com',
            emailVerified: true,
          };
          next();
        },
        resolveSupabaseAdmin: () =>
          ({
            from: () => ({
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: '99999999-9999-4999-8999-999999999999', app_role: 'member' },
                    error: null,
                  }),
                }),
              }),
            }),
          }) as any,
        isVerifiedOwner: async () => false,
      })
    );
    const ownerSrv = await startEphemeralServer(ownerApp);
    try {
      const nonOwnerRes = await fetch(`${ownerSrv.baseUrl}/api/owner/shards-gifts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientUserId: '55555555-5555-4555-8555-555555555555',
          planSource: 'subscription_plan',
          planId: 'shards_monthly',
        }),
      });
      expect(nonOwnerRes.status).toBe(403);
    } finally {
      await ownerSrv.close();
    }

    // 2. Real PGlite execution of Migration 053 schema + owner_gift_shards_plan RPC + revoke RPC
    const db = new PGlite();
    try {
      await db.exec(`
        do $$ begin create role anon; exception when duplicate_object then null; end $$;
        do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
        do $$ begin create role service_role; exception when duplicate_object then null; end $$;
        create schema if not exists auth;
        create or replace function auth.uid() returns uuid language sql stable as $$ select '22222222-2222-4222-8222-222222222222'::uuid $$;
        create table public.profiles (
          id uuid primary key default gen_random_uuid(),
          firebase_uid text unique,
          username text,
          display_name text,
          shards integer not null default 0,
          shards_tier text default 'free',
          updated_at timestamptz default now()
        );
        create or replace function public.get_my_profile_id() returns uuid language sql stable as $$ select auth.uid() $$;
        create table public.conversations (
          id uuid primary key default gen_random_uuid(),
          name text,
          boost_count integer not null default 0,
          boost_level integer not null default 0,
          activated_boost_level integer not null default 0,
          server_tag_badge_pack text not null default 'classic'
        );
        create table public.conversation_members (
          conversation_id uuid not null,
          user_id uuid not null,
          role text not null default 'member',
          custom_role_id uuid,
          additional_role_ids uuid[] not null default '{}'::uuid[]
        );
        create table public.group_roles (
          id uuid primary key default gen_random_uuid(),
          conversation_id uuid not null,
          name text not null,
          slug text not null,
          color text not null default '#FFFFFF',
          icon_emoji text,
          display_separately boolean default false,
          allow_mention boolean default true
        );
        create table public.community_boosts (
          id uuid primary key default gen_random_uuid(),
          conversation_id uuid not null,
          user_id uuid not null,
          status text not null default 'active'
        );
        create table public.shards_plans (
          plan_id text primary key,
          tier text not null,
          billing_cycle text not null,
          name text not null,
          description text not null default '',
          upload_limit_bytes bigint not null default 2147483648,
          currency text not null default 'USD',
          amount_minor integer,
          regional_prices jsonb not null default '{}'::jsonb,
          provider_price_id text,
          duration_label text not null default '',
          benefits jsonb not null default '[]'::jsonb,
          is_active boolean not null default true,
          updated_at timestamptz default now()
        );
        create table public.user_subscriptions (
          id uuid primary key default gen_random_uuid(),
          user_id uuid not null unique,
          plan_id text not null,
          tier text not null,
          billing_cycle text not null,
          status text not null,
          started_at timestamptz not null default now(),
          expires_at timestamptz,
          renew_at timestamptz,
          provider text,
          gifted_by uuid,
          updated_at timestamptz default now()
        );
        create table public.shard_reward_plans (
          id uuid primary key default gen_random_uuid(),
          name text not null,
          description text not null default '',
          shards_amount integer not null,
          bonus_shards integer not null default 0,
          display_order integer not null default 0,
          is_active boolean not null default true
        );
        create table public.shard_transactions (
          id uuid primary key default gen_random_uuid(),
          user_id uuid not null,
          amount integer not null,
          balance_before integer not null,
          balance_after integer not null,
          tx_type text not null,
          source_type text not null,
          source_id text,
          plan_id uuid,
          reason text,
          admin_user_id uuid,
          admin_uid text,
          status text not null default 'completed',
          idempotency_key text unique,
          metadata jsonb not null default '{}'::jsonb,
          created_at timestamptz default now()
        );
        create table public.notifications (
          id uuid primary key default gen_random_uuid(),
          user_id uuid not null,
          actor_id uuid,
          type text not null,
          title text not null,
          body text not null,
          entity_id uuid,
          metadata jsonb not null default '{}'::jsonb,
          created_at timestamptz default now()
        );
        insert into public.shards_plans (plan_id, tier, billing_cycle, name, duration_label)
        values
          ('shards_monthly', 'shards', 'monthly', 'Shards Monthly', '1 month'),
          ('shards_yearly', 'shards', 'yearly', 'Shards Yearly', '1 year');
        insert into public.profiles (id, firebase_uid, username, display_name, shards)
        values
          ('22222222-2222-4222-8222-222222222222', 'uid-owner', 'owner', 'Owner', 1000),
          ('55555555-5555-4555-8555-555555555555', 'uid-alex', 'alex_pro', 'Alex Pro', 25);
      `);

      const migSql = fs.readFileSync(
        path.resolve(process.cwd(), 'supabase/migrations/053_roles_booster_and_shards_gifts.sql'),
        'utf8'
      );
      await db.exec(migSql);

      // Call owner_gift_shards_plan RPC
      const res1 = await db.query<{ out: any }>(
        `select public.owner_gift_shards_plan(
          '55555555-5555-4555-8555-555555555555'::uuid,
          'subscription_plan',
          'shards_monthly',
          'Enjoy your plan!',
          '22222222-2222-4222-8222-222222222222'::uuid,
          'uid-owner',
          'Owner',
          'idem_gift_001'
        ) as out`
      );
      const giftOut = res1.rows[0].out;
      expect(giftOut.alreadyProcessed).toBe(false);
      expect(giftOut.recipientShardsAfter).toBe(325);
      expect(giftOut.gift.plan_name).toBe('Shards Monthly');
      expect(giftOut.gift.status).toBe('active');

      // Duplicate idempotency key does NOT double-credit
      const res2 = await db.query<{ out: any }>(
        `select public.owner_gift_shards_plan(
          '55555555-5555-4555-8555-555555555555'::uuid,
          'subscription_plan',
          'shards_monthly',
          'Enjoy your plan!',
          '22222222-2222-4222-8222-222222222222'::uuid,
          'uid-owner',
          'Owner',
          'idem_gift_001'
        ) as out`
      );
      expect(res2.rows[0].out.alreadyProcessed).toBe(true);

      const profAfter = await db.query<{ shards: number; shards_tier: string }>(
        `select shards, shards_tier from public.profiles where id = '55555555-5555-4555-8555-555555555555'`
      );
      expect(profAfter.rows[0].shards).toBe(325);
      expect(profAfter.rows[0].shards_tier).toBe('shards');

      const notifs = await db.query<{ title: string; metadata: any }>(
        `select title, metadata from public.notifications where user_id = '55555555-5555-4555-8555-555555555555'`
      );
      expect(notifs.rows).toHaveLength(1);
      expect(notifs.rows[0].title).toBe('You received a Shards Plan!');
      expect(notifs.rows[0].metadata.gift_kind).toBe('shards_plan_gifted');

      // Revoke gift updates status and resets gifted tier
      const revRes = await db.query<{ out: any }>(
        `select public.owner_revoke_shards_plan_gift(
          $1::uuid,
          'Test revoke',
          '22222222-2222-4222-8222-222222222222'::uuid,
          'uid-owner'
        ) as out`,
        [giftOut.gift.id]
      );
      expect(revRes.rows[0].out.gift.status).toBe('revoked');

      const profRevoked = await db.query<{ shards_tier: string }>(
        `select shards_tier from public.profiles where id = '55555555-5555-4555-8555-555555555555'`
      );
      expect(profRevoked.rows[0].shards_tier).toBe('free');
    } finally {
      await db.close();
    }
  });
});
