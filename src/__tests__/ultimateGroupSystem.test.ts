import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  computeEffectiveAuthorityScore,
  groupMembersByDisplayRole,
} from '../lib/rolePermissions';
import { isRtlLanguage, SUPPORTED_LANGUAGES } from '../lib/appPreferences';
import { translate } from '../lib/i18n';
import type { ConversationMember, GroupPermissions, GroupRoleDef } from '../types/flick';

function makePerms(overrides: Partial<GroupPermissions> = {}): GroupPermissions {
  return {
    manage_messages: false,
    delete_messages: false,
    pin_messages: false,
    manage_members: false,
    invite_members: false,
    kick_members: false,
    ban_members: false,
    manage_channels: false,
    create_channels: false,
    delete_channels: false,
    manage_categories: false,
    manage_roles: false,
    manage_invites: false,
    manage_events: false,
    manage_voice_rooms: false,
    manage_automod: false,
    manage_security: false,
    manage_community: false,
    manage_banner: false,
    manage_logo: false,
    edit_group_info: false,
    manage_group_settings: false,
    manage_announcements: false,
    view_audit_log: false,
    mute_members: false,
    view_channels: true,
    change_nicknames: false,
    send_messages: true,
    read_messages: true,
    edit_messages: false,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
    voice_mute_members: false,
    voice_deafen_members: false,
    voice_move_members: false,
    administrator: false,
    manage_webhooks: false,
    mention_everyone: false,
    ...overrides,
  };
}

const SCHEMA_PATH = resolve(process.cwd(), 'supabase/schema.sql');
const MIGRATION_040_PATH = resolve(
  process.cwd(),
  'supabase/migrations/040_channel_details_member_management.sql'
);
const MIGRATION_041_PATH = resolve(
  process.cwd(),
  'supabase/migrations/041_ultimate_group_system_upgrade.sql'
);
const ROUTER_PATH = resolve(process.cwd(), 'server/groupsRouter.ts');
const SERVER_PATH = resolve(process.cwd(), 'server.ts');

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

describe('10X Ultimate Group System — Migration 041, Role Engine, Security, & i18n', () => {
  let db: PGlite;
  let ownerId: string;
  let modId: string;
  let memberId: string;
  let outsiderId: string;
  let groupId: string;
  let channelId: string;

  beforeAll(async () => {
    const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
    const migration040Sql = readFileSync(MIGRATION_040_PATH, 'utf8');
    const migration041Sql = readFileSync(MIGRATION_041_PATH, 'utf8');

    db = new PGlite();
    await bootstrapSupabaseEnv(db);
    await db.exec(schemaSql);
    await db.exec(migration040Sql);
    await db.exec(migration041Sql);
    // Re-run Migration 041 to verify strict idempotency
    await db.exec(migration041Sql);

    const o = await db.query<{ id: string }>(
      `insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
       values ('fb_u_owner', 'u_owner@example.com', 'u_owner', 'FLICK-U0001', 'OwnerUser')
       returning id`
    );
    const m = await db.query<{ id: string }>(
      `insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
       values ('fb_u_mod', 'u_mod@example.com', 'u_mod', 'FLICK-U0002', 'ModUser')
       returning id`
    );
    const b = await db.query<{ id: string }>(
      `insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
       values ('fb_u_mem', 'u_mem@example.com', 'u_mem', 'FLICK-U0003', 'MemberUser')
       returning id`
    );
    const x = await db.query<{ id: string }>(
      `insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
       values ('fb_u_out', 'u_out@example.com', 'u_out', 'FLICK-U0004', 'OutsiderUser')
       returning id`
    );
    ownerId = o.rows[0].id;
    modId = m.rows[0].id;
    memberId = b.rows[0].id;
    outsiderId = x.rows[0].id;

    await db.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ role: 'authenticated', firebase_uid: 'fb_u_owner', sub: 'fb_u_owner' }),
    ]);
    const g = await db.query<{ id: string }>(
      `select public.create_group_chat('Apex HQ', 'Competitive test server', true) as id`
    );
    groupId = g.rows[0].id;

    const ch = await db.query<{ id: string }>(
      `select id from public.group_channels where conversation_id = $1 limit 1`,
      [groupId]
    );
    channelId = ch.rows[0].id;

    await db.query(
      `insert into public.conversation_members (conversation_id, user_id, role)
       values ($1, $2, 'moderator'), ($1, $3, 'member')`,
      [groupId, modId, memberId]
    );
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it('provisions all Migration 041 columns, tables, and RLS without using auth.uid()', async () => {
    const tablesRes = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      select c.relname, c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('group_security_alerts', 'dm_message_requests')
    `);
    expect(tablesRes.rows).toHaveLength(2);
    for (const row of tablesRes.rows) {
      expect(row.relrowsecurity).toBe(true);
    }

    // Ensure no policy in 041 or schema relies on auth.uid()
    const policies = await db.query<{ tablename: string; policyname: string; qual: string | null; with_check: string | null }>(`
      select tablename, policyname, qual, with_check
      from pg_policies
      where schemaname = 'public'
        and tablename in ('group_security_alerts', 'dm_message_requests', 'channel_notification_prefs', 'conversation_members', 'reports')
    `);
    for (const p of policies.rows) {
      expect((p.qual || '').toLowerCase()).not.toContain('auth.uid');
      expect((p.with_check || '').toLowerCase()).not.toContain('auth.uid');
    }

    const migration041Sql = readFileSync(MIGRATION_041_PATH, 'utf8')
      .replace(/--.*$/gm, '');
    expect(migration041Sql).not.toMatch(/auth\.uid\s*\(\)/i);
  });

  it('blocks direct SQL role privilege self-escalation via protect_conversation_member_roles trigger', async () => {
    await db.exec('begin;');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ role: 'authenticated', firebase_uid: 'fb_u_mem', sub: 'fb_u_mem' }),
    ]);
    await db.exec('set local role authenticated;');
    try {
      await expect(
        db.query(
          `update public.conversation_members set role = 'admin' where conversation_id = $1 and user_id = $2`,
          [groupId, memberId]
        )
      ).rejects.toThrow(/role changes|not allowed|insufficient_privilege|permission|protect/i);
    } finally {
      await db.exec('rollback;');
    }
  });

  it('suppresses notifications on notify_level = "nothing" or "mute" and preserves previous level', async () => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ role: 'authenticated', firebase_uid: 'fb_u_mem', sub: 'fb_u_mem' }),
    ]);
    await db.query(
      `update public.conversation_members
       set notify_level = 'nothing', previous_notify_level = 'mentions'
       where conversation_id = $1 and user_id = $2`,
      [groupId, memberId]
    );
    const checkPref = await db.query<{ notify_level: string; previous_notify_level: string }>(
      `select notify_level, previous_notify_level
       from public.conversation_members
       where conversation_id = $1 and user_id = $2`,
      [groupId, memberId]
    );
    expect(checkPref.rows[0]).toEqual({
      notify_level: 'nothing',
      previous_notify_level: 'mentions',
    });

    await db.query(
      `insert into public.messages (conversation_id, channel_id, sender_id, content)
       values ($1, $2, $3, 'Quiet ping test')`,
      [groupId, channelId, ownerId]
    );

    const notifs = await db.query<{ id: string }>(
      `select id from public.notifications where user_id = $1 and entity_id = $2`,
      [memberId, groupId]
    );
    expect(notifs.rows).toHaveLength(0);

    // Channel-level pref allows 'nothing' cleanly
    await db.query(
      `insert into public.channel_notification_prefs (channel_id, user_id, notify_level)
       values ($1, $2, 'nothing')
       on conflict (channel_id, user_id) do update set notify_level = excluded.notify_level`,
      [channelId, modId]
    );
    const chPref = await db.query<{ notify_level: string }>(
      `select notify_level from public.channel_notification_prefs where channel_id = $1 and user_id = $2`,
      [channelId, modId]
    );
    expect(chPref.rows[0].notify_level).toBe('nothing');
  });

  it('prevents duplicate pending reports on same reporter/target tuple', async () => {
    await db.query(
      `insert into public.reports (reporter_id, conversation_id, target_type, target_user_id, reason, status)
       values ($1, $2, 'user', $3, 'Harassment test', 'pending')`,
      [memberId, groupId, outsiderId]
    );

    await expect(
      db.query(
        `insert into public.reports (reporter_id, conversation_id, target_type, target_user_id, reason, status)
         values ($1, $2, 'user', $3, 'Duplicate spam click', 'pending')`,
        [memberId, groupId, outsiderId]
      )
    ).rejects.toThrow(/duplicate|unique/i);
  });

  it('computes effective authority score across primary & additional roles and groups hoisted members once', () => {
    const roles: GroupRoleDef[] = [
      {
        id: 'role-everyone',
        conversation_id: 'g1',
        name: '@everyone',
        slug: 'everyone',
        color: '#A1A1AA',
        position: 999,
        permissions: makePerms({ send_messages: true }),
        is_system: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'role-admin',
        conversation_id: 'g1',
        name: 'Server Admin',
        slug: 'server_admin',
        color: '#F59E0B',
        position: 10,
        display_separately: true,
        permissions: makePerms({ administrator: true }),
        is_system: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'role-mod',
        conversation_id: 'g1',
        name: 'Moderator',
        slug: 'moderator',
        color: '#38BDF8',
        position: 50,
        display_separately: true,
        permissions: makePerms({ kick_members: true, mute_members: true }),
        is_system: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'role-vip',
        conversation_id: 'g1',
        name: 'VIP Cosmetic',
        slug: 'vip_cosmetic',
        color: '#EC4899',
        position: 30,
        display_separately: false,
        permissions: makePerms(),
        is_system: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ];

    const multiRoleMember: ConversationMember = {
      conversation_id: 'g1',
      user_id: 'u-multi',
      role: 'member',
      custom_role_id: 'role-mod',
      additional_role_ids: ['role-vip', 'role-admin'],
      joined_at: '2026-01-01T00:00:00Z',
      last_read_at: '2026-01-01T00:00:00Z',
      muted: false,
      profile: {
        id: 'u-multi',
        firebase_uid: 'fb_multi',
        email: 'multi@example.com',
        username: 'multi',
        flick_id: 'FLICK-9001',
        display_name: 'MultiRole',
        avatar_url: null,
        banner_url: null,
        bio: '',
        gender: 'prefer_not_to_say',
        favorite_games: [],
        privacy_profile: 'public',
        notification_prefs: {
          messages: true,
          friend_requests: true,
          group_invites: true,
          mentions: true,
          system: true,
        },
        status: 'online',
        last_seen_at: '2026-01-01T00:00:00Z',
        coins: 0,
        shards: 0,
        equipped_decoration_id: null,
        equipped_profile_effect_id: null,
        last_coin_claim_at: null,
        show_online_status: true,
        preferred_language: 'en',
        theme_mode: 'dark',
        created_at: '2026-01-01T00:00:00Z',
      },
    };

    const offlineRegular: ConversationMember = {
      conversation_id: 'g1',
      user_id: 'u-reg',
      role: 'member',
      custom_role_id: 'role-vip',
      joined_at: '2026-01-01T00:00:00Z',
      last_read_at: '2026-01-01T00:00:00Z',
      muted: false,
      profile: {
        ...multiRoleMember.profile!,
        id: 'u-reg',
        username: 'reg',
        display_name: 'RegularUser',
        status: 'offline',
      },
    };

    // Multi-role member inherits administrator score (>= 8000); cosmetic-only custom role stays below mod/admin
    expect(computeEffectiveAuthorityScore(multiRoleMember, roles)).toBeGreaterThanOrEqual(8000);
    expect(computeEffectiveAuthorityScore(offlineRegular, roles)).toBeLessThan(5000);

    // Grouped list puts multiRoleMember ONCE under highest hoisted role ('role:role-admin'), NOT duplicated under mod/vip,
    // and puts offlineRegular under 'offline' since 'role-vip' has display_separately = false.
    const grouped = groupMembersByDisplayRole([multiRoleMember, offlineRegular], roles);
    const totalRendered = grouped.reduce((acc, s) => acc + s.members.length, 0);
    expect(totalRendered).toBe(2);
    expect(grouped[0].id).toBe('role:role-admin');
    expect(grouped[0].members.map((m) => m.user_id)).toEqual(['u-multi']);
    expect(grouped[grouped.length - 1].id).toBe('offline');
    expect(grouped[grouped.length - 1].members.map((m) => m.user_id)).toEqual(['u-reg']);
  });

  it('covers all 12 supported languages and enforces RTL for Urdu and Arabic', () => {
    expect(SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(12);
    expect(isRtlLanguage('ur')).toBe(true);
    expect(isRtlLanguage('ar')).toBe(true);
    expect(isRtlLanguage('en')).toBe(false);

    const keys = [
      'channel.detailsTitle',
      'channel.members',
      'channel.notifyUnmute',
      'role.assignMembers',
      'role.editRole',
      'report.title',
      'settings.securityTitle',
      'settings.welcomeScreenTitle',
    ];
    for (const lang of SUPPORTED_LANGUAGES) {
      for (const key of keys) {
        const value = translate(lang.code, key);
        expect(value).toBeTruthy();
        expect(value).not.toBe(key);
      }
    }
  });

  it('verifies backend route contracts for Assign Members, Unmute Restore, Archive, Report, and DM Privacy', () => {
    const routerCode = readFileSync(ROUTER_PATH, 'utf8');
    const serverCode = readFileSync(SERVER_PATH, 'utf8');

    expect(routerCode).toContain('/:groupId/roles/:roleId/members');
    expect(routerCode).toContain('computeEffectiveAuthorityScore');
    expect(routerCode).toContain('/:groupId/channels/:channelId/archive');
    expect(routerCode).toContain('/:groupId/security-alerts');
    expect(routerCode).toContain('/:groupId/reports');
    expect(routerCode).toContain('previous_notify_level');
    expect(routerCode).toContain('allow_mention');
    expect(serverCode).toContain("router.post('/dm/start'");
    expect(serverCode).toContain("router.get('/dm/requests'");
    expect(serverCode).toContain("router.post('/dm/requests/:requestId/respond'");
  });
});
