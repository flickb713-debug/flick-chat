import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it, vi } from 'vitest';
import { createCallsRouter } from '../../server/callsRouter.ts';
import { LoadingSpinner, AsyncStateView } from '../components/LoadingSpinner.tsx';
import { CategoryChannelsView } from '../components/CategoryChannelsView.tsx';
import { CategoryManagementPage } from '../components/CategoryManagementPage.tsx';
import { VoiceRoomView } from '../components/VoiceRoomView.tsx';
import { NotificationsView } from '../components/NotificationsView.tsx';
import { ChatThread } from '../components/ChatThread.tsx';
import type {
  AppNotification,
  Conversation,
  GroupCategory,
  GroupChannel,
  Profile,
} from '../types/flick.ts';

function buildProfile(overrides: Partial<Profile> = {}): Profile {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: '11111111-1111-4111-8111-111111111111',
    firebase_uid: 'fb_1',
    display_name: 'Blaze',
    username: 'blaze',
    email: 'blaze@flick.chat',
    avatar_url: null,
    banner_url: null,
    bio: '',
    gender: 'prefer_not_to_say',
    status: 'online',
    favorite_games: [],
    privacy_profile: 'public',
    show_online_status: true,
    notification_prefs: {
      messages: true,
      friend_requests: true,
      group_invites: true,
      mentions: true,
      system: true,
    },
    last_seen_at: now,
    created_at: now,
    ...overrides,
  };
}

function buildFakeCallsSupabase(seed: {
  profiles: Array<Record<string, unknown>>;
  callSessions?: Array<Record<string, unknown>>;
  callHistory?: Array<Record<string, unknown>>;
  friendships?: Array<Record<string, unknown>>;
}) {
    const db: Record<string, Array<Record<string, any>>> = {
    profiles: seed.profiles.map((p) => ({ ...p })),
    call_sessions: (seed.callSessions ?? []).map((c) => ({ ...c })),
    call_history: (seed.callHistory ?? []).map((h) => ({ ...h })),
    friendships: (seed.friendships ?? []).map((f) => ({ ...f })),
    blocked_users: [],
  };

  function makeBuilder(table: string) {
    const filters: Array<(row: Record<string, any>) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitNum: number | null = null;
    let insertData: any = null;
    let updateData: any = null;

    const builder: any = {
      select: () => builder,
      insert: (payload: any) => {
        insertData = payload;
        return builder;
      },
      update: (payload: any) => {
        updateData = payload;
        return builder;
      },
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq: (col: string, val: any) => {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      gt: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? '') > String(val));
        return builder;
      },
      gte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? '') >= String(val));
        return builder;
      },
      lt: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? '') < String(val));
        return builder;
      },
      lte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? '') <= String(val));
        return builder;
      },
      or: (expr: string) => {
        // Basic support for two equality clauses joined by comma
        const parts = expr.split(',').map((p) => p.trim());
        filters.push((r) =>
          parts.some((p) => {
            const m = p.match(/^([a-z0-9_]+)\.eq\.(.+)$/i);
            return m ? String(r[m[1]]) === m[2] : true;
          })
        );
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit: (n: number) => {
        limitNum = n;
        return builder;
      },
      maybeSingle: async () => {
        const res = execute(true);
        return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: res.error };
      },
      single: async () => {
        const res = execute(true);
        const item = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
        return item
          ? { data: item, error: null }
          : { data: null, error: { code: 'PGRST116', message: 'Not found' } };
      },
      then: (resolve: (v: any) => void, reject: (e: any) => void) => {
        Promise.resolve(execute(false)).then(resolve, reject);
      },
    };

    const execute = (single: boolean) => {
      const rows = db[table] ?? [];
      if (insertData !== null) {
        const arr = Array.isArray(insertData) ? insertData : [insertData];
        const inserted = arr.map((item) => {
          const row = {
            id: item.id || `${table}-${db[table].length + 1}`,
            created_at: new Date().toISOString(),
            ...item,
          };
          db[table].push(row);
          return row;
        });
        return { data: Array.isArray(insertData) || !single ? inserted : inserted[0], error: null };
      }
      if (updateData !== null) {
        const updated: any[] = [];
        for (const r of rows) {
          if (filters.every((fn) => fn(r))) {
            Object.assign(r, updateData);
            updated.push({ ...r });
          }
        }
        return { data: single ? updated[0] ?? null : updated, error: null };
      }
      let out = rows.filter((r) => filters.every((fn) => fn(r)));
      if (orderCol) {
        out = out.slice().sort((a, b) => {
          const av = String(a[orderCol!] ?? '');
          const bv = String(b[orderCol!] ?? '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (limitNum !== null) out = out.slice(0, limitNum);
      return { data: out, error: null };
    };

    return builder;
  }

  return {
    db,
    from: (table: string) => makeBuilder(table),
  };
}

async function withServer(app: express.Express, fn: (baseUrl: string) => Promise<void>) {
  const srv = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = srv.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

describe('FLICK CHAT Phases 01-12 Stabilization', () => {
  it('executes migration 037 cleanly and idempotently in PGlite with call_sessions & notification metadata', async () => {
    const db = new PGlite();
    await db.exec(`
      do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
      do $$ begin create role service_role; exception when duplicate_object then null; end $$;
      create schema if not exists auth;
      create table if not exists public.profiles (
        id uuid primary key,
        firebase_uid text unique,
        display_name text not null default 'User',
        created_at timestamptz not null default now()
      );
      create table if not exists public.conversations (
        id uuid primary key default gen_random_uuid(),
        type text not null default 'group'
      );
      create table if not exists public.notifications (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null,
        type text not null,
        entity_id text,
        title text not null default '',
        body text not null default '',
        created_at timestamptz not null default now()
      );
      create table if not exists public.group_invites (
        id uuid primary key default gen_random_uuid(),
        conversation_id uuid not null,
        token text not null unique check (char_length(token) between 6 and 24),
        created_by uuid not null
      );
      create or replace function public.current_user_uuid() returns uuid language sql as $$ select null::uuid; $$;
      create or replace function public.get_my_profile_id() returns uuid language sql as $$ select null::uuid; $$;
    `);

    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/037_calls_invites_notifications_stabilization.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8')
      .replace(/create extension if not exists[^;]+;/gi, '')
      .replace(/alter publication supabase_realtime add table[^;]+;/gi, '')
      .replace(/notify pgrst[^;]*;/gi, '');

    await db.exec(sql);
    // Verify idempotency (second run succeeds cleanly)
    await db.exec(sql);

    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema='public' and table_name='notifications'`
    );
    expect(cols.rows.map((r) => r.column_name)).toContain('metadata');

    const callSessionCols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema='public' and table_name='call_sessions'`
    );
    expect(callSessionCols.rows.map((r) => r.column_name)).toEqual(
      expect.arrayContaining(['id', 'caller_id', 'callee_id', 'call_type', 'status', 'created_at', 'metadata'])
    );
  });

  it('enforces auth, busy checks, ringing recovery, accept & end transitions in /api/calls', async () => {
    const callerId = '11111111-1111-4111-8111-111111111111';
    const calleeId = '22222222-2222-4222-8222-222222222222';
    const strangerId = '33333333-3333-4333-8333-333333333333';

    const fakeSupa = buildFakeCallsSupabase({
      profiles: [
        { id: callerId, firebase_uid: 'fb_caller', display_name: 'Blaze', username: 'blaze', avatar_url: null, push_token: null },
        { id: calleeId, firebase_uid: 'fb_callee', display_name: 'Nova', username: 'nova', avatar_url: null, push_token: null },
        { id: strangerId, firebase_uid: 'fb_stranger', display_name: 'Ghost', username: 'ghost', avatar_url: null, push_token: null },
      ],
    });

    let activeActorUid = 'fb_caller';
    const app = express();
    app.use(express.json());
    app.use(
      '/api/calls',
      createCallsRouter({
        resolveSupabaseAdmin: () => fakeSupa as any,
        authMiddleware: (req: any, _res: express.Response, next: express.NextFunction) => {
          req.firebaseUser = {
            uid: activeActorUid,
            email: null,
            emailVerified: true,
            name: null,
            picture: null,
          };
          next();
        },
        hasFirebaseAdminCredential: () => false,
      })
    );

    const callId1 = 'aaaaaaaa-1111-4111-8111-111111111111';
    const callId2 = 'bbbbbbbb-2222-4222-8222-222222222222';

    await withServer(app, async (baseUrl) => {
      // Self call blocked
      const selfRes = await fetch(`${baseUrl}/api/calls/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calleeId: callerId, callType: 'voice' }),
      });
      expect(selfRes.status).toBe(400);

      // Valid call creation persists ringing session
      const createRes = await fetch(`${baseUrl}/api/calls/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callId: callId1, calleeId, callType: 'video' }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as any;
      expect(created.call.id).toBe(callId1);
      expect(created.call.status).toBe('ringing');

      // Concurrent busy call blocked (409)
      activeActorUid = 'fb_stranger';
      const busyRes = await fetch(`${baseUrl}/api/calls/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callId: callId2, calleeId, callType: 'voice' }),
      });
      expect(busyRes.status).toBe(409);

      // Callee recovers ringing incoming call via /pending
      activeActorUid = 'fb_callee';
      const pendingRes = await fetch(`${baseUrl}/api/calls/pending`);
      expect(pendingRes.status).toBe(200);
      const pendingJson = (await pendingRes.json()) as any;
      expect(pendingJson.calls).toHaveLength(1);
      expect(pendingJson.calls[0].id).toBe(callId1);

      // Stranger cannot accept callee's call
      activeActorUid = 'fb_stranger';
      const strangerAccept = await fetch(`${baseUrl}/api/calls/${callId1}/accept`, { method: 'POST' });
      expect(strangerAccept.status).toBe(403);

      // Callee accepts call -> accepted
      activeActorUid = 'fb_callee';
      const acceptRes = await fetch(`${baseUrl}/api/calls/${callId1}/accept`, { method: 'POST' });
      expect(acceptRes.status).toBe(200);
      const acceptJson = (await acceptRes.json()) as any;
      expect(acceptJson.call.status).toBe('accepted');

      // End call logs call_history
      const endRes = await fetch(`${baseUrl}/api/calls/${callId1}/end`, { method: 'POST' });
      expect(endRes.status).toBe(200);
      expect(fakeSupa.db.call_sessions[0].status).toBe('ended');
      expect(fakeSupa.db.call_history.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders global LoadingSpinner and AsyncStateView states accurately', () => {
    const spinnerHtml = renderToStaticMarkup(
      <LoadingSpinner fullScreen size="lg" label="Loading FLICK CHAT" />
    );
    expect(spinnerHtml).toContain('role="status"');
    expect(spinnerHtml).toContain('aria-label="Loading FLICK CHAT"');
    expect(spinnerHtml).toContain('animate-spin');
    expect(spinnerHtml).toContain('bg-[#050505]');

    const errorHtml = renderToStaticMarkup(
      <AsyncStateView
        kind="error"
        title="Unable to sync"
        message="Network timeout"
        onRetry={() => {}}
      />
    );
    expect(errorHtml).toContain('Unable to sync');
    expect(errorHtml).toContain('Network timeout');
    expect(errorHtml).toContain('Retry');

    const deniedHtml = renderToStaticMarkup(
      <AsyncStateView kind="permission_denied" title="Access restricted" />
    );
    expect(deniedHtml).toContain('Access restricted');
  });

  it('enforces read-only CategoryChannelsView vs role-gated CategoryManagementPage', () => {
    const category: GroupCategory = {
      id: 'cat-1',
      conversation_id: 'grp-1',
      name: 'TEXT CHANNELS',
      position: 0,
      is_private: false,
      is_collapsed_default: false,
      description: 'Main lobby',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    };
    const channels: GroupChannel[] = [
      {
        id: 'ch-1',
        conversation_id: 'grp-1',
        category_id: 'cat-1',
        name: 'general',
        slug: 'general',
        description: 'Hangout chat',
        channel_type: 'text',
        position: 0,
        is_readonly: false,
        is_private: false,
        allowed_roles: [],
        slowmode_seconds: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ];

    // Phase 03: Single tap opens read-only CategoryChannelsView with NO admin management buttons
    const readOnlyHtml = renderToStaticMarkup(
      <CategoryChannelsView
        category={category}
        channels={channels}
        reducedMotion={true}
        onBack={() => {}}
        onSelectChannel={() => {}}
      />
    );
    expect(readOnlyHtml).toContain('TEXT CHANNELS');
    expect(readOnlyHtml).toContain('general');
    expect(readOnlyHtml).not.toContain('Delete Category');
    expect(readOnlyHtml).not.toContain('Edit Category');

    // Phase 04: Unauthorized role opening CategoryManagementPage gets blocked cleanly
    const unauthorizedHtml = renderToStaticMarkup(
      <CategoryManagementPage
        groupId="grp-1"
        category={category}
        channels={channels}
        permissionOverrides={[]}
        canManage={false}
        reducedMotion={true}
        onBack={() => {}}
        onOpenChannel={() => {}}
      />
    );
    expect(unauthorizedHtml).toContain('Permission Required');
    expect(unauthorizedHtml).not.toContain('Delete Category');

    // Phase 04: Authorized role sees the 4 focused management actions
    const authorizedHtml = renderToStaticMarkup(
      <CategoryManagementPage
        groupId="grp-1"
        category={category}
        channels={channels}
        permissionOverrides={[]}
        canManage={true}
        reducedMotion={true}
        onBack={() => {}}
        onOpenChannel={() => {}}
      />
    );
    expect(authorizedHtml).toContain('Add Channel');
    expect(authorizedHtml).toContain('Edit Category');
    expect(authorizedHtml).toContain('Permissions');
    expect(authorizedHtml).toContain('Delete Category');
  });

  it('renders dedicated VoiceRoomView pre-join preview and active Chat switch controls', () => {
    const user = buildProfile();
    const voiceChannel: GroupChannel = {
      id: 'vc-1',
      conversation_id: 'grp-1',
      category_id: null,
      name: 'Squad Lounge',
      slug: 'squad-lounge',
      description: 'Voice lounge',
      channel_type: 'voice',
      position: 0,
      is_readonly: false,
      is_private: false,
      allowed_roles: [],
      slowmode_seconds: 0,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    };

    const previewHtml = renderToStaticMarkup(
      <VoiceRoomView
        channel={voiceChannel}
        groupName="Apex Club"
        currentUser={user}
        participants={[]}
        isJoined={false}
        isMuted={false}
        isDeafened={false}
        isSpeaking={false}
        onBack={() => {}}
        onJoinVoice={() => {}}
        onLeaveVoice={() => {}}
        onToggleMute={() => {}}
        onToggleDeafen={() => {}}
        onToggleScreenShare={() => {}}
        onOpenChannelChat={() => {}}
        onOpenInvite={() => {}}
      />
    );
    expect(previewHtml).toContain('Squad Lounge');
    expect(previewHtml).toContain('Join VC');
    expect(previewHtml).toContain('Invite');

    const activeHtml = renderToStaticMarkup(
      <VoiceRoomView
        channel={voiceChannel}
        groupName="Apex Club"
        currentUser={user}
        participants={[{ user_id: user.id, conversation_id: 'grp-1', is_muted: false, is_deafened: false, is_speaking: true, joined_at: '2026-01-01T00:00:00.000Z', profile: user }]}
        isJoined={true}
        isMuted={false}
        isDeafened={false}
        isSpeaking={true}
        onBack={() => {}}
        onJoinVoice={() => {}}
        onLeaveVoice={() => {}}
        onToggleMute={() => {}}
        onToggleDeafen={() => {}}
        onToggleScreenShare={() => {}}
        onOpenChannelChat={() => {}}
        onOpenInvite={() => {}}
      />
    );
    expect(activeHtml).toContain('Chat');
    expect(activeHtml).toContain('Share');
    expect(activeHtml).toContain('Leave');
  });

  it('renders rich group_invite cards in NotificationsView with Accept, Decline & Open controls', () => {
    const inviteNotif: AppNotification = {
      id: 'notif-inv-1',
      user_id: 'u1',
      type: 'group_invite',
      actor_id: 'u2',
      entity_id: 'grp-99',
      title: 'Blaze invited you to Apex Club',
      body: 'Tap Accept to join Apex Club. [code:FLK-ABCD1234]',
      is_read: false,
      created_at: new Date().toISOString(),
      metadata: {
        invite_token: 'FLK-ABCD1234',
        group_id: 'grp-99',
        group_name: 'Apex Club',
        inviter_name: 'Blaze',
        group_icon_url: null,
      },
    };

    const html = renderToStaticMarkup(
      <NotificationsView
        notifications={[inviteNotif]}
        reducedMotion={true}
        onMarkRead={async () => {}}
        onMarkAllRead={async () => {}}
        onClearAll={async () => {}}
        onOpenEntity={() => {}}
        onOpenPreferences={() => {}}
        onAcceptFriendFromNotif={async () => {}}
        onDeclineFriendFromNotif={async () => {}}
        onAcceptGroupInvite={async () => {}}
        onDeclineGroupInvite={async () => {}}
      />
    );

    expect(html).toContain('Apex Club');
    expect(html).toContain('Accept');
    expect(html).toContain('Decline');
    expect(html).toContain('Open');
  });

  it('removes DM BottomNav composer spacing inside ChatThread Group System footer', () => {
    const user = buildProfile();
    const groupConv: Conversation = {
      id: 'grp-1',
      type: 'group',
      name: 'Apex Club',
      dm_pair_key: null,
      description: 'Pro gaming hub',
      icon_url: null,
      banner_url: null,
      invite_code: 'FLK-APEX123',
      is_public: true,
      voice_room_enabled: true,
      announcements_only: false,
      created_by: user.id,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      members: [
        {
          conversation_id: 'grp-1',
          user_id: user.id,
          role: 'owner',
          joined_at: '2026-01-01T00:00:00.000Z',
          last_read_at: '2026-01-01T00:00:00.000Z',
          muted: false,
          profile: user,
        },
      ],
      channels: [
        {
          id: 'ch-gen',
          conversation_id: 'grp-1',
          category_id: 'cat-1',
          name: 'GENERAL',
          slug: 'general',
          description: '',
          channel_type: 'text',
          position: 0,
          is_readonly: false,
          is_private: false,
          allowed_roles: [],
          slowmode_seconds: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      categories: [
        {
          id: 'cat-1',
          conversation_id: 'grp-1',
          name: 'TEXT CHANNELS',
          position: 0,
          is_private: false,
          is_collapsed_default: false,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      unread_count: 0,
      last_message: null,
    };

    const html = renderToStaticMarkup(
      <ChatThread
        conversation={groupConv}
        currentUser={user}
        messages={[]}
        loadingMessages={false}
        hasMoreMessages={false}
        typingUsers={[]}
        voiceParticipants={[]}
        inVoiceRoom={false}
        isMuted={false}
        isDeafened={false}
        isSpeaking={false}
        reducedMotion={true}
        channels={groupConv.channels}
        categories={groupConv.categories}
        canManageSettings={true}
        onLoadOlder={async () => {}}
        onSendMessage={async () => {}}
        onEditMessage={async () => {}}
        onDeleteMessage={async () => {}}
        onToggleReaction={async () => {}}
        onTypingSignal={() => {}}
        onOpenProfile={() => {}}
        onOpenGroupSettings={() => {}}
        onJoinVoice={async () => {}}
        onLeaveVoice={async () => {}}
        onToggleMute={() => {}}
        onToggleDeafen={() => {}}
        onPreviewMedia={() => {}}
      />
    );

    expect(html).toContain('pb-[max(0.75rem,env(safe-area-inset-bottom))]');
    expect(html).not.toContain('pb-[max(5.25rem,calc(4.75rem+env(safe-area-inset-bottom)))]');
  });
});
