import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCHEMA_PATH = resolve(process.cwd(), 'supabase/schema.sql');

const EXPECTED_TABLES = [
  'users',
  'profiles',
  'friendships',
  'conversations',
  'group_roles',
  'group_categories',
  'group_channels',
  'conversation_members',
  'messages',
  'message_reactions',
  'message_reads',
  'voice_room_participants',
  'notifications',
  'user_coin_balances',
  'coin_transactions',
  'reports',
  'group_security_alerts',
  'dm_message_requests',
  'channel_reads',
  'channel_threads',
  'channel_notification_prefs',
  'channel_permission_overrides',
  'group_invites',
  'group_bans',
  'group_join_requests',
  'group_audit_logs',
  'community_expressions',
  'server_templates',
  'call_sessions',
  'platform_bans',
  'platform_mutes',
];

const EXPECTED_REALTIME_TABLES = [
  'users',
  'profiles',
  'friendships',
  'conversations',
  'group_roles',
  'group_categories',
  'group_channels',
  'conversation_members',
  'messages',
  'message_reactions',
  'message_reads',
  'voice_room_participants',
  'notifications',
  'group_security_alerts',
  'dm_message_requests',
  'reports',
  'channel_permission_overrides',
  'group_invites',
  'group_bans',
  'group_join_requests',
  'community_expressions',
  'call_sessions',
];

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

describe('Complete Supabase Schema (/supabase/schema.sql)', () => {
  let db: PGlite;
  let schemaSql: string;
  let aliceId: string;
  let bobId: string;

  beforeAll(async () => {
    schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
    db = new PGlite();
    await bootstrapSupabaseEnv(db);

    // Execute twice to prove full idempotency on fresh & existing databases
    await db.exec(schemaSql);
    await db.exec(schemaSql);
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it('creates all required tables with Row Level Security enabled', async () => {
    const res = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      select c.relname, c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind = 'r'
      order by c.relname;
    `);

    const byName = new Map(res.rows.map((r) => [r.relname, r.relrowsecurity]));
    for (const table of EXPECTED_TABLES) {
      expect(byName.has(table), `Missing table public.${table}`).toBe(true);
      expect(byName.get(table), `RLS not enabled on public.${table}`).toBe(true);
    }

    // Verify public view excludes private columns
    const viewCols = await db.query<{ column_name: string }>(`
      select column_name
      from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles_public';
    `);
    const names = viewCols.rows.map((r) => r.column_name);
    expect(names).toContain('flick_id');
    expect(names).not.toContain('email');
    expect(names).not.toContain('date_of_birth');
    expect(names).not.toContain('push_token');
    expect(names).not.toContain('coins');
    expect(names).not.toContain('firebase_uid');
  });

  it('registers messaging tables in supabase_realtime with REPLICA IDENTITY FULL', async () => {
    const pubRes = await db.query<{ tablename: string }>(`
      select tablename
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public';
    `);
    const pubTables = new Set(pubRes.rows.map((r) => r.tablename));

    for (const table of EXPECTED_REALTIME_TABLES) {
      expect(pubTables.has(table), `public.${table} missing from supabase_realtime`).toBe(true);
    }

    const replicaRes = await db.query<{ relname: string; relreplident: string }>(`
      select c.relname, c.relreplident
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('messages', 'message_reactions', 'conversations', 'conversation_members', 'friendships');
    `);
    for (const row of replicaRes.rows) {
      expect(row.relreplident, `REPLICA IDENTITY FULL missing on ${row.relname}`).toBe('f');
    }
  });

  it('defaults new profiles to 0 coins and syncs public.users and user_coin_balances', async () => {
    const alice = await db.query<{ id: string; coins: number; shards: number }>(`
      insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
      values ('fb_alice', 'alice@example.com', 'alice', 'FLICK-ALICE1', 'Alice')
      returning id, coins, shards;
    `);
    const bob = await db.query<{ id: string; coins: number; shards: number }>(`
      insert into public.profiles (firebase_uid, email, username, flick_id, display_name)
      values ('fb_bob', 'bob@example.com', 'bob', 'FLICK-BOB222', 'Bob')
      returning id, coins, shards;
    `);

    aliceId = alice.rows[0].id;
    bobId = bob.rows[0].id;

    expect(alice.rows[0].coins).toBe(0);
    expect(alice.rows[0].shards).toBe(0);

    const userRow = await db.query<{ id: string; firebase_uid: string; email: string }>(
      `select id, firebase_uid, email from public.users where id = $1`,
      [aliceId]
    );
    expect(userRow.rows[0]).toEqual({
      id: aliceId,
      firebase_uid: 'fb_alice',
      email: 'alice@example.com',
    });

    const bal = await db.query<{ balance: number }>(
      `select balance from public.user_coin_balances where user_id = $1`,
      [aliceId]
    );
    expect(bal.rows[0]?.balance).toBe(0);
  });

  it('handles friendship acceptance, DM creation, group chat creation, and messaging triggers', async () => {
    // Establish accepted friendship (fires notification trigger on pending -> accepted)
    await db.query(
      `insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`,
      [aliceId, bobId]
    );
    await db.query(
      `update public.friendships set status = 'accepted' where requester_id = $1 and addressee_id = $2`,
      [aliceId, bobId]
    );

    // Impersonate Alice via Firebase JWT claims
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ role: 'authenticated', firebase_uid: 'fb_alice', sub: 'fb_alice' }),
    ]);

    const dmRes = await db.query<{ conv_id: string }>(
      `select public.create_or_get_dm($1) as conv_id`,
      [bobId]
    );
    const dmId = dmRes.rows[0].conv_id;
    expect(dmId).toBeTruthy();

    // Calling create_or_get_dm again returns the exact same DM conversation
    const dmRes2 = await db.query<{ conv_id: string }>(
      `select public.create_or_get_dm($1) as conv_id`,
      [bobId]
    );
    expect(dmRes2.rows[0].conv_id).toBe(dmId);

    // Insert text, gif, and sticker messages
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content, message_type)
       values
         ($1, $2, 'Hey Bob!', 'text'),
         ($1, $2, 'https://media.example.com/gg.gif', 'gif'),
         ($1, $2, 'stk_gg', 'sticker')`,
      [dmId, aliceId]
    );

    // Verify DM notification trigger fired for Bob
    const notifs = await db.query<{ type: string }>(
      `select type from public.notifications where user_id = $1`,
      [bobId]
    );
    expect(notifs.rows.some((r) => r.type === 'dm_message')).toBe(true);

    // Create a group chat and confirm default #general channel & owner role
    const grpRes = await db.query<{ group_id: string }>(
      `select public.create_group_chat('Alpha Squad', 'Ranked lobby', true) as group_id`
    );
    const groupId = grpRes.rows[0].group_id;
    expect(groupId).toBeTruthy();

    const chRes = await db.query<{ slug: string }>(
      `select slug from public.group_channels where conversation_id = $1`,
      [groupId]
    );
    expect(chRes.rows[0]?.slug).toBe('general');

    await db.query(`select public.invite_friend_to_group($1, $2)`, [groupId, bobId]);
    const members = await db.query<{ count: string }>(
      `select count(*) as count from public.conversation_members where conversation_id = $1`,
      [groupId]
    );
    expect(Number(members.rows[0].count)).toBe(2);
  });

  it('grants 50 daily coins once per UTC day and blocks duplicate claims', async () => {
    const first = await db.query<{
      result: { coins: number; added: number; transaction_id: string };
    }>(`select public.claim_daily_coins_for_user($1) as result`, [aliceId]);

    expect(first.rows[0].result.coins).toBe(50);
    expect(first.rows[0].result.added).toBe(50);
    expect(first.rows[0].result.transaction_id).toBeTruthy();

    // Second claim on the same UTC day must fail
    await expect(
      db.query(`select public.claim_daily_coins_for_user($1)`, [aliceId])
    ).rejects.toThrow(/already claimed/i);

    const tx = await db.query<{ amount: number; tx_type: string; source_type: string }>(
      `select amount, tx_type, source_type from public.coin_transactions where user_id = $1`,
      [aliceId]
    );
    expect(tx.rows).toHaveLength(1);
    expect(tx.rows[0]).toEqual({
      amount: 50,
      tx_type: 'daily_bonus',
      source_type: 'daily_login',
    });
  });

  it('enforces RLS isolation for authenticated users across tables', async () => {
    const claims = JSON.stringify({
      role: 'authenticated',
      firebase_uid: 'fb_alice',
      sub: 'fb_alice',
    });

    // Alice cannot directly tamper with her own coin balance
    await db.exec('begin;');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await db.exec('set local role authenticated;');
    try {
      await expect(
        db.query(`update public.profiles set coins = 999999 where id = $1`, [aliceId])
      ).rejects.toThrow(/coin and shard balances/i);
    } finally {
      await db.exec('rollback;');
    }

    // Alice cannot tamper with her own privileged/staff/moderation fields
    await db.exec('begin;');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await db.exec('set local role authenticated;');
    try {
      await expect(
        db.query(`update public.profiles set is_staff = true where id = $1`, [aliceId])
      ).rejects.toThrow(/privileged profile, role, and moderation fields/i);
    } finally {
      await db.exec('rollback;');
    }

    // Alice cannot read Bob's notifications, coin transactions, or users row, but CAN read her own
    await db.exec('begin;');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await db.exec('set local role authenticated;');
    try {
      const bobNotifs = await db.query(
        `select * from public.notifications where user_id = $1`,
        [bobId]
      );
      expect(bobNotifs.rows).toHaveLength(0);

      const bobUser = await db.query(
        `select * from public.users where id = $1`,
        [bobId]
      );
      expect(bobUser.rows).toHaveLength(0);

      const aliceUser = await db.query(
        `select id from public.users where id = $1`,
        [aliceId]
      );
      expect(aliceUser.rows).toHaveLength(1);

      // Alice CAN read her own coin transaction
      const aliceTx = await db.query(
        `select amount from public.coin_transactions where user_id = $1`,
        [aliceId]
      );
      expect(aliceTx.rows).toHaveLength(1);
    } finally {
      await db.exec('rollback;');
    }

    // Unauthenticated (anon) role cannot call protected RPCs or read users/profiles
    await db.exec('begin;');
    await db.exec('set local role anon;');
    try {
      await expect(db.query(`select public.claim_daily_coins()`)).rejects.toThrow(/permission denied/i);
    } finally {
      await db.exec('rollback;');
    }

    await db.exec('begin;');
    await db.exec('set local role anon;');
    try {
      await expect(db.query(`select * from public.users`)).rejects.toThrow(/permission denied/i);
    } finally {
      await db.exec('rollback;');
    }

    await db.exec('begin;');
    await db.exec('set local role anon;');
    try {
      await expect(db.query(`select * from public.profiles`)).rejects.toThrow(/permission denied/i);
    } finally {
      await db.exec('rollback;');
    }
  });
});
