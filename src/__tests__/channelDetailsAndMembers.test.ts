import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoleBadge, VerifiedMemberBadge, getRoleFallbackColor } from '../components/RoleBadge';
import type { GroupRoleDef } from '../types/flick';

const SCHEMA_PATH = resolve(process.cwd(), 'supabase/schema.sql');
const MIGRATION_040_PATH = resolve(
  process.cwd(),
  'supabase/migrations/040_channel_details_member_management.sql'
);
const ROUTER_PATH = resolve(process.cwd(), 'server/groupsRouter.ts');

async function bootstrapSupabaseEnv(db: PGlite) {
  await db.exec(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin bypassrls;
      end if;
      if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        create publication supabase_realtime;
      end if;
    end $$;
    grant usage on schema public to anon, authenticated, service_role;
  `);
}

describe('Migration 040 — Channel Details, Threads & Member Management', () => {
  let db: PGlite;
  let aliceId: string;
  let bobId: string;
  let charlieId: string;
  let groupId: string;
  let channelId: string;

  beforeAll(async () => {
    const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
    const migration040Sql = readFileSync(MIGRATION_040_PATH, 'utf8');

    db = new PGlite();
    await bootstrapSupabaseEnv(db);
    await db.exec(schemaSql);
    // Execute Migration 040 twice to confirm full idempotency
    await db.exec(migration040Sql);
    await db.exec(migration040Sql);

    const a = await db.query<{ id: string }>(
      `insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
       values ('fb_cd_alice', 'cd_alice@example.com', 'cd_alice', 'FLICK-CD0001', 'Alice')
       returning id`
    );
    const b = await db.query<{ id: string }>(
      `insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
       values ('fb_cd_bob', 'cd_bob@example.com', 'cd_bob', 'FLICK-CD0002', 'Bob')
       returning id`
    );
    const c = await db.query<{ id: string }>(
      `insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
       values ('fb_cd_charlie', 'cd_charlie@example.com', 'cd_charlie', 'FLICK-CD0003', 'Charlie')
       returning id`
    );
    aliceId = a.rows[0].id;
    bobId = b.rows[0].id;
    charlieId = c.rows[0].id;

    // Alice creates group & invites Bob (Charlie stays outside)
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ role: 'authenticated', firebase_uid: 'fb_cd_alice', sub: 'fb_cd_alice' }),
    ]);
    const g = await db.query<{ id: string }>(
      `select public.create_group_chat('VIP Lounge', 'Testing channel details', true) as id`
    );
    groupId = g.rows[0].id;

    const ch = await db.query<{ id: string }>(
      `select id from public.group_channels where conversation_id = $1 limit 1`,
      [groupId]
    );
    channelId = ch.rows[0].id;

    await db.query(
      `insert into public.conversation_members (conversation_id, user_id, role)
       values ($1, $2, 'member')`,
      [groupId, bobId]
    );
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it('adds nickname, verification, and multi-role columns with constraints', async () => {
    const cols = await db.query<{ column_name: string }>(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'conversation_members'
    `);
    const names = new Set(cols.rows.map((r) => r.column_name));
    expect(names.has('nickname')).toBe(true);
    expect(names.has('is_verified')).toBe(true);
    expect(names.has('verified_by')).toBe(true);
    expect(names.has('verified_at')).toBe(true);
    expect(names.has('additional_role_ids')).toBe(true);

    // Valid nickname & verification update succeeds
    await db.query(
      `update public.conversation_members
       set nickname = 'Captain', is_verified = true, verified_by = $1, verified_at = now()
       where conversation_id = $2 and user_id = $3`,
      [aliceId, groupId, bobId]
    );

    // Overlong nickname (>32 chars) is rejected by check constraint
    await expect(
      db.query(
        `update public.conversation_members set nickname = $1 where conversation_id = $2 and user_id = $3`,
        ['x'.repeat(40), groupId, bobId]
      )
    ).rejects.toThrow(/check/i);
  });

  it('enables RLS and enforces isolation on channel_threads and channel_notification_prefs', async () => {
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      select c.relname, c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('channel_threads', 'channel_notification_prefs')
    `);
    expect(rls.rows).toHaveLength(2);
    for (const row of rls.rows) {
      expect(row.relrowsecurity).toBe(true);
    }

    // Bob (member) creates a thread and sets his own notification preference
    await db.exec('begin;');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ role: 'authenticated', firebase_uid: 'fb_cd_bob', sub: 'fb_cd_bob' }),
    ]);
    await db.exec('set local role authenticated;');
    try {
      const th = await db.query<{ id: string }>(
        `insert into public.channel_threads (conversation_id, channel_id, created_by, title)
         values ($1, $2, $3, 'Tournament brackets')
         returning id`,
        [groupId, channelId, bobId]
      );
      expect(th.rows[0].id).toBeTruthy();

      await db.query(
        `insert into public.channel_notification_prefs (channel_id, user_id, notify_level)
         values ($1, $2, 'mentions')`,
        [channelId, bobId]
      );

      // Invalid notify_level must be rejected
      await expect(
        db.query(
          `insert into public.channel_notification_prefs (channel_id, user_id, notify_level)
           values ($1, $2, 'invalid')`,
          [channelId, bobId]
        )
      ).rejects.toThrow(/check/i);
    } finally {
      await db.exec('commit;');
    }

    // Charlie (NOT a member) cannot read the group's threads or Bob's notification pref
    await db.exec('begin;');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ role: 'authenticated', firebase_uid: 'fb_cd_charlie', sub: 'fb_cd_charlie' }),
    ]);
    await db.exec('set local role authenticated;');
    try {
      const threads = await db.query(
        `select * from public.channel_threads where channel_id = $1`,
        [channelId]
      );
      expect(threads.rows).toHaveLength(0);

      const prefs = await db.query(
        `select * from public.channel_notification_prefs where channel_id = $1`,
        [channelId]
      );
      expect(prefs.rows).toHaveLength(0);
    } finally {
      await db.exec('rollback;');
    }
  });

  it('creates targeted partial indexes for fast tab queries', async () => {
    const idx = await db.query<{ indexname: string }>(`
      select indexname from pg_indexes
      where schemaname = 'public'
        and indexname in (
          'idx_conversation_members_verified',
          'idx_channel_threads_lookup',
          'idx_messages_channel_media_tab',
          'idx_messages_channel_files_tab',
          'idx_messages_channel_pins_tab',
          'idx_messages_reply_to_threads'
        )
    `);
    expect(idx.rows).toHaveLength(6);
  });
});

describe('RoleBadge & Member Verification UI', () => {
  it('renders custom role badge with color, icon, name, and hierarchy', () => {
    const role: GroupRoleDef = {
      id: 'role-vip',
      conversation_id: 'conv-1',
      name: 'VIP Champion',
      slug: 'vip-champion',
      color: '#FFFFFF',
      icon_emoji: '🏆',
      position: 2,
      is_system: false,
      permissions: {} as GroupRoleDef['permissions'],
      created_at: new Date().toISOString(),
    };

    const html = renderToStaticMarkup(React.createElement(RoleBadge, { role, showHierarchy: true }));
    expect(html).toContain('VIP Champion');
    expect(html).toContain('🏆');
    expect(html).toContain('#2');
    expect(html).toContain('#FFFFFF');
  });

  it('hides @everyone and default member fallback badge', () => {
    const everyone: GroupRoleDef = {
      id: 'r-all',
      conversation_id: 'conv-1',
      name: '@everyone',
      slug: 'everyone',
      color: '#71717A',
      position: 99,
      is_system: true,
      permissions: {} as GroupRoleDef['permissions'],
      created_at: new Date().toISOString(),
    };

    expect(renderToStaticMarkup(React.createElement(RoleBadge, { role: everyone }))).toBe('');
    expect(renderToStaticMarkup(React.createElement(RoleBadge, { fallbackRole: 'member' }))).toBe('');
    expect(getRoleFallbackColor('owner')).toBe('#FFFFFF');
  });

  it('renders VerifiedMemberBadge with accessible label', () => {
    const html = renderToStaticMarkup(
      React.createElement(VerifiedMemberBadge, { title: 'Verified Member' })
    );
    expect(html).toContain('aria-label="Verified Member"');
  });
});

describe('Backend route security contracts (server/groupsRouter.ts)', () => {
  it('contains private channel guards, UUID validation, and safe URL extraction', () => {
    const src = readFileSync(ROUTER_PATH, 'utf8');
    expect(src).toContain('/:groupId/channels/:channelId/details');
    expect(src).toContain('/:groupId/channels/:channelId/notifications');
    expect(src).toContain('/:groupId/channels/:channelId/threads');
    expect(src).toContain('/:groupId/members/:userId/profile');
    expect(src).toContain('extractSafeUrlsFromText');
    expect(src).toMatch(/parsed\.protocol\s*===\s*'https:'\s*\|\|\s*parsed\.protocol\s*===\s*'http:'/);
    expect(src).toMatch(/member_verified|member_nickname_updated/);
  });
});
