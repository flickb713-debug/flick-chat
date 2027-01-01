import React from 'react';
import express from 'express';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  createOwnerRouter,
  type OwnerAuthenticatedRequest,
  type OwnerVerifiedUser,
} from '../../server/ownerRouter';
import {
  computeExpiryFromMinutes,
  issuePlatformBan,
  issuePlatformMute,
  resolveAndEnforceUserModerationState,
  revokePlatformBan,
} from '../../server/banLock';
import {
  DEFAULT_PLATFORM_OWNER_SETTINGS,
  PERMISSION_DEFINITIONS,
  ROLE_PERMISSION_CATEGORIES,
  mergePlatformOwnerSettings,
} from '../lib/ownerSettingsSchema';
import {
  OfflineSendQueue,
  buildOptimisticMessage,
  deriveMessageDeliveryStatus,
  mergeMessageRealtime,
  mergeMessagesGapRecovery,
} from '../lib/realtimeMessaging';
import { MultiFileUploadManager } from '../lib/multiFileUpload';
import { StaffTeamBadge } from '../components/RoleBadge';
import { BanLockOverlay } from '../components/BanLockOverlay';
import { OwnerRolesPermissionsSection } from '../components/OwnerPanel/OwnerRolesPermissionsSection';
import {
  OwnerAnalyticsSection,
  OwnerBansSection,
  OwnerMediaSection,
  OwnerMutesSection,
  OwnerPerformanceSection,
  OwnerStaffSection,
} from '../components/OwnerPanel/OwnerModerationSections';
import { OwnerAdvancedSettingsSection } from '../components/OwnerPanel/OwnerAdvancedSettingsSection';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const STAFF_USER = '33333333-3333-4333-8333-333333333333';
const ROLE_STAFF_ID = '44444444-4444-4444-8444-444444444444';
const ROLE_BAN_ONLY_ID = '55555555-5555-4555-8555-555555555555';

function makeStatefulSupabase() {
  const db: Record<string, Array<Record<string, any>>> = {
    profiles: [
      {
        id: USER_A,
        firebase_uid: 'uid-owner',
        username: 'flickowner',
        display_name: 'Owner',
        app_role: 'admin',
        account_status: 'active',
        is_staff: true,
        staff_badge_label: 'STAFF TEAM',
        coins: 100,
        shards: 50,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: USER_B,
        firebase_uid: 'uid-player-b',
        username: 'playerb',
        display_name: 'Player B',
        app_role: 'user',
        account_status: 'active',
        is_staff: false,
        staff_badge_label: null,
        coins: 10,
        shards: 0,
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
      {
        id: STAFF_USER,
        firebase_uid: 'uid-staff',
        username: 'staffmod',
        display_name: 'Staff Mod',
        app_role: 'user',
        account_status: 'active',
        is_staff: false,
        staff_badge_label: null,
        coins: 0,
        shards: 0,
        created_at: '2026-01-03T00:00:00.000Z',
        updated_at: '2026-01-03T00:00:00.000Z',
      },
    ],
    admin_roles: [
      {
        id: ROLE_STAFF_ID,
        name: 'Staff Team',
        slug: 'staff_team',
        description: 'Official staff role',
        is_protected: true,
        is_staff_role: true,
        badge_label: 'STAFF TEAM',
        color: '#22C55E',
        permissions: { 'users.view': true, 'messages.moderate': true },
      },
      {
        id: ROLE_BAN_ONLY_ID,
        name: 'Ban Moderator',
        slug: 'ban_mod',
        description: 'Can view and ban users only',
        is_protected: false,
        is_staff_role: false,
        color: '#FFFFFF',
        permissions: { 'users.view': true, 'users.ban': true },
      },
    ],
    admin_role_assignments: [
      { id: 'assign-1', user_id: STAFF_USER, role_id: ROLE_BAN_ONLY_ID },
    ],
    admin_panels: [],
    admin_audit_logs: [],
    user_moderation_events: [],
    platform_bans: [],
    platform_mutes: [],
    platform_owner_settings: [
      { id: 'global', settings: DEFAULT_PLATFORM_OWNER_SETTINGS, version: 1, updated_at: '2026-01-01T00:00:00.000Z' },
    ],
    app_config: [{ id: 'global', maintenance_mode: false, registration_enabled: true }],
    conversations: [{ id: 'conv-1', type: 'dm', name: null, is_public: false, updated_at: '2026-01-01T00:00:00.000Z' }],
    messages: [{ id: 'msg-1', conversation_id: 'conv-1', sender_id: USER_B, content: 'Hello', message_type: 'text', created_at: '2026-01-01T00:00:00.000Z' }],
    friendships: [],
    custom_media_items: [],
    reports: [],
    app_logs: [],
  };

  function makeChain(table: string) {
    let filters: Array<(row: Record<string, any>) => boolean> = [];
    let pendingUpdate: Record<string, any> | null = null;
    let pendingDelete = false;
    let pendingInsert: Array<Record<string, any>> | null = null;
    let pendingUpsert: Record<string, any> | null = null;
    let limitN: number | null = null;

    const getMatches = () => {
      const rows = db[table] ?? [];
      return rows.filter((row) => filters.every((fn) => fn(row)));
    };

    const exec = () => {
      if (!db[table]) db[table] = [];
      if (pendingInsert) {
        const created = pendingInsert.map((item, idx) => ({
          id: item.id || `${table}-${Date.now()}-${idx}`,
          created_at: new Date().toISOString(),
          ...item,
        }));
        db[table].push(...created);
        return { data: created, count: created.length, error: null };
      }
      if (pendingUpsert) {
        const idx = db[table].findIndex((r) => r.id === pendingUpsert!.id);
        if (idx >= 0) {
          db[table][idx] = { ...db[table][idx], ...pendingUpsert };
          return { data: [db[table][idx]], count: 1, error: null };
        }
        const row = { id: pendingUpsert.id || `${table}-${Date.now()}`, ...pendingUpsert };
        db[table].push(row);
        return { data: [row], count: 1, error: null };
      }
      if (pendingUpdate) {
        const matched = getMatches();
        for (const r of matched) {
          Object.assign(r, pendingUpdate);
        }
        return { data: matched, count: matched.length, error: null };
      }
      if (pendingDelete) {
        const toDelete = new Set(getMatches());
        db[table] = db[table].filter((r) => !toDelete.has(r));
        return { data: [], count: toDelete.size, error: null };
      }
      const matched = getMatches();
      const sliced = limitN ? matched.slice(0, limitN) : matched;
      // Attach helpful joins for admin_role_assignments
      const enriched =
        table === 'admin_role_assignments'
          ? sliced.map((a) => ({
              ...a,
              admin_roles: db.admin_roles.find((r) => r.id === a.role_id) ?? null,
            }))
          : sliced;
      return { data: enriched, count: matched.length, error: null };
    };

    const chain: Record<string, any> = {
      select: () => chain,
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      neq: (col: string, val: any) => {
        filters.push((r) => r[col] !== val);
        return chain;
      },
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return chain;
      },
      not: () => chain,
      gte: () => chain,
      ilike: () => chain,
      or: () => chain,
      order: () => chain,
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      range: () => Promise.resolve(exec()),
      maybeSingle: () => {
        const res = exec();
        return Promise.resolve({ data: res.data[0] ?? null, error: null });
      },
      single: () => {
        const res = exec();
        return Promise.resolve({ data: res.data[0] ?? null, error: null });
      },
      insert: (payload: Record<string, any> | Array<Record<string, any>>) => {
        pendingInsert = Array.isArray(payload) ? payload : [payload];
        return chain;
      },
      upsert: (payload: Record<string, any>) => {
        pendingUpsert = payload;
        return chain;
      },
      update: (payload: Record<string, any>) => {
        pendingUpdate = payload;
        return chain;
      },
      delete: () => {
        pendingDelete = true;
        return chain;
      },
      then: (resolve: (v: any) => any) => Promise.resolve(exec()).then(resolve),
    };
    return chain;
  }

  return {
    db,
    from: (table: string) => makeChain(table),
    storage: { from: () => ({ remove: async () => ({}) }) },
  };
}

function buildTestApp(supabase: ReturnType<typeof makeStatefulSupabase>, authedUser: OwnerVerifiedUser | null, isOwner = false) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api/owner',
    createOwnerRouter({
      authMiddleware: (req: OwnerAuthenticatedRequest, res, next) => {
        if (!authedUser) {
          res.status(401).json({ error: 'Auth required' });
          return;
        }
        req.firebaseUser = authedUser;
        next();
      },
      resolveSupabaseAdmin: () => supabase as never,
      hasFirebaseAdminCredential: () => true,
      isVerifiedOwner: async () => isOwner,
    })
  );
  return app;
}

describe('FLICK CHAT Complete Upgrade Verification Suite', () => {
  it('enforces self-ban/owner protection, temporary ban auto-expiry, and platform mutes in banLock.ts', async () => {
    const supabase = makeStatefulSupabase();

    // Prevent self-ban
    const selfBan = await issuePlatformBan(supabase as never, {
      targetUserId: USER_B,
      actorUserId: USER_B,
      banType: 'permanent',
      reason: 'self',
      expiresAt: null,
      isProtectedTarget: false,
    });
    expect(selfBan.ok).toBe(false);
    expect(selfBan.statusCode).toBe(400);

    // Prevent banning protected owner
    const ownerBan = await issuePlatformBan(supabase as never, {
      targetUserId: USER_A,
      actorUserId: USER_B,
      banType: 'permanent',
      reason: 'attack',
      expiresAt: null,
      isProtectedTarget: true,
    });
    expect(ownerBan.ok).toBe(false);
    expect(ownerBan.statusCode).toBe(403);

    // Issue valid temporary ban expiring in 60 minutes
    const exp = computeExpiryFromMinutes(60);
    expect(exp.valid).toBe(true);
    const issued = await issuePlatformBan(supabase as never, {
      targetUserId: USER_B,
      actorUserId: USER_A,
      banType: 'temporary',
      reason: 'Spam burst',
      expiresAt: exp.expiresAt,
      isProtectedTarget: false,
    });
    expect(issued.ok).toBe(true);
    expect(issued.ban?.banType).toBe('temporary');

    // Enforce while active
    const targetProfile = supabase.db.profiles.find((p) => p.id === USER_B)!;
    const locked = await resolveAndEnforceUserModerationState(supabase as never, targetProfile);
    expect(locked.ban.isBanned).toBe(true);
    expect(locked.ban.reason).toBe('Spam burst');

    // Auto-expire when current time advances past expiresAt
    const futureMs = Date.parse(exp.expiresAt!) + 10_000;
    const unlocked = await resolveAndEnforceUserModerationState(supabase as never, targetProfile, futureMs);
    expect(unlocked.ban.isBanned).toBe(false);
    expect(unlocked.ban.accountStatus).toBe('active');

    // Issue & revoke mute
    const muteRes = await issuePlatformMute(supabase as never, {
      targetUserId: USER_B,
      actorUserId: USER_A,
      muteType: 'temporary',
      reason: 'Cooldown',
      expiresAt: exp.expiresAt,
      isProtectedTarget: false,
    });
    expect(muteRes.ok).toBe(true);
    const mutedState = await resolveAndEnforceUserModerationState(supabase as never, targetProfile);
    expect(mutedState.mute.isMuted).toBe(true);

    await revokePlatformBan(supabase as never, { targetUserId: USER_B, actorUserId: USER_A });
  });

  it('enforces 20-category RBAC and serves all Owner Control Panel extension endpoints safely', async () => {
    expect(ROLE_PERMISSION_CATEGORIES).toHaveLength(20);
    expect(PERMISSION_DEFINITIONS.length).toBeGreaterThanOrEqual(40);

    const supabase = makeStatefulSupabase();

    // Delegated Ban Moderator (uid-staff -> STAFF_USER) can ban, CANNOT modify owner settings or duplicate roles
    const modApp = buildTestApp(
      supabase,
      { uid: 'uid-staff', email: 'mod@example.com', emailVerified: true, name: 'Mod', picture: null },
      false
    );
    const modSrv = modApp.listen(0);
    try {
      const port = (modSrv.address() as { port: number }).port;
      const banRes = await fetch(`http://127.0.0.1:${port}/api/owner/users/${USER_B}/ban`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ banType: 'permanent', reason: 'Moderator ban' }),
      });
      expect(banRes.status).toBe(200);

      const settingsDenied = await fetch(`http://127.0.0.1:${port}/api/owner/owner-settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: { application: { appName: 'HACKED' } } }),
      });
      expect(settingsDenied.status).toBe(403);
    } finally {
      modSrv.close();
    }

    // Verified owner full workflows
    const ownerApp = buildTestApp(
      supabase,
      { uid: 'uid-owner', email: 'flickblaze7@gmail.com', emailVerified: true, name: 'Owner', picture: null },
      true
    );
    const ownerSrv = ownerApp.listen(0);
    try {
      const port = (ownerSrv.address() as { port: number }).port;

      // Grant Staff badge & verify profile reflects it
      const staffRes = await fetch(`http://127.0.0.1:${port}/api/owner/users/${STAFF_USER}/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isStaff: true, badgeLabel: 'STAFF TEAM' }),
      });
      expect(staffRes.status).toBe(200);
      const staffJson = (await staffRes.json()) as { is_staff: boolean; staff_badge_label: string };
      expect(staffJson.is_staff).toBe(true);
      expect(staffJson.staff_badge_label).toBe('STAFF TEAM');

      // Update 13-category settings & bump version
      const patchRes = await fetch(`http://127.0.0.1:${port}/api/owner/owner-settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: { chat: { slowModeSeconds: 5 } } }),
      });
      expect(patchRes.status).toBe(200);
      const patchJson = (await patchRes.json()) as { settings: typeof DEFAULT_PLATFORM_OWNER_SETTINGS; version: number };
      expect(patchJson.settings.chat.slowModeSeconds).toBe(5);
      expect(patchJson.version).toBe(2);

      // Duplicate role cleanly
      const dupRes = await fetch(`http://127.0.0.1:${port}/api/owner/roles/${ROLE_BAN_ONLY_ID}/duplicate`, {
        method: 'POST',
      });
      expect(dupRes.status).toBe(201);
      const dupJson = (await dupRes.json()) as { role: { name: string } };
      expect(dupJson.role.name).toContain('Ban Moderator Copy');

      // Analytics & performance endpoints
      const [analyticsRes, perfRes, staffListRes] = await Promise.all([
        fetch(`http://127.0.0.1:${port}/api/owner/analytics`),
        fetch(`http://127.0.0.1:${port}/api/owner/performance`),
        fetch(`http://127.0.0.1:${port}/api/owner/staff`),
      ]);
      expect(analyticsRes.status).toBe(200);
      expect(perfRes.status).toBe(200);
      expect(staffListRes.status).toBe(200);
    } finally {
      ownerSrv.close();
    }
  });

  it('merges optimistic messages cleanly without duplication and tracks delivery states + offline queue', async () => {
    const optimistic = buildOptimisticMessage({
      conversationId: 'conv-1',
      senderId: 'user-1',
      content: 'Instant message',
      messageType: 'text',
      clientNonce: 'nonce_test_123',
    });
    expect(optimistic.id).toBe('optimistic:nonce_test_123');
    expect(deriveMessageDeliveryStatus(optimistic, 'user-1')).toBe('sending');

    let list = mergeMessageRealtime([], optimistic, 'user-1');
    expect(list).toHaveLength(1);

    // Server insert confirmation arrives via HTTP AND Realtime with same clientNonce -> 1 deduplicated item
    const serverMsg = {
      ...optimistic,
      id: 'srv-msg-1',
      client_nonce: 'nonce_test_123',
      deliveryStatus: 'sent' as const,
      reads: [],
    };
    list = mergeMessageRealtime(list, serverMsg, 'user-1');
    list = mergeMessageRealtime(list, serverMsg, 'user-1');
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('srv-msg-1');
    expect(deriveMessageDeliveryStatus(list[0], 'user-1')).toBe('delivered');

    // Read receipt upgrades status to 'read'
    const readMsg = {
      ...list[0],
      reads: [{ id: 'r1', message_id: 'srv-msg-1', user_id: 'user-2', read_at: new Date().toISOString() }],
    };
    list = mergeMessagesGapRecovery(list, [readMsg], 'user-1');
    expect(deriveMessageDeliveryStatus(list[0], 'user-1')).toBe('read');

    // Offline queue flushes pending items and removes sent tasks
    const queue = new OfflineSendQueue();
    queue.enqueue({
      nonce: 'n1',
      conversationId: 'conv-1',
      content: 'Queued msg',
      messageType: 'text',
      createdAt: Date.now(),
    });
    expect(queue.size).toBe(1);
    const flushed = await queue.flush(async () => true);
    expect(flushed).toBe(1);
    expect(queue.size).toBe(0);
  });

  it('validates MultiFileUploadManager batch queues, duplicate/extension blocking, cancellation, and progress', async () => {
    const mgr = new MultiFileUploadManager();
    mgr.configure({ maxFilesPerBatch: 3, maxUploadBytes: 5 * 1024 * 1024 });

    const goodFile = new File(['hello world'], 'photo.png', { type: 'image/png', lastModified: 100 });
    const dupFile = new File(['hello world'], 'photo.png', { type: 'image/png', lastModified: 100 });
    const blockedFile = new File(['MZ'], 'payload.exe', { type: 'application/x-msdownload', lastModified: 200 });
    const secondGood = new File(['video bytes'], 'clip.mp4', { type: 'video/mp4', lastModified: 300 });

    const res = mgr.addFiles([goodFile, dupFile, blockedFile, secondGood]);
    expect(res.added).toBe(2);
    expect(res.rejected.some((r) => r.reason.toLowerCase().includes('duplicate'))).toBe(true);
    expect(res.rejected.some((r) => r.reason.toLowerCase().includes('blocked'))).toBe(true);

    const firstId = mgr.getSnapshot().items[0].id;
    mgr.cancelItem(firstId);
    expect(mgr.getSnapshot().items[0].status).toBe('cancelled');

    await mgr.startQueue(async (_item, onProgress) => {
      onProgress(50);
    });
    const snap = mgr.getSnapshot();
    expect(snap.completedCount).toBe(1);
    expect(snap.totalProgress).toBe(100);
  });

  it('renders green Verified Staff Team badge, BanLockOverlay, and all Discord Owner Control Panel modules cleanly', () => {
    expect(renderToStaticMarkup(<StaffTeamBadge isStaff={false} />)).toBe('');
    const badgeHtml = renderToStaticMarkup(<StaffTeamBadge isStaff={true} label="STAFF TEAM" />);
    expect(badgeHtml).toContain('bg-[#16A34A]');
    expect(badgeHtml).toContain('STAFF TEAM');

    const banHtml = renderToStaticMarkup(
      <BanLockOverlay
        ban={{
          isBanned: true,
          banId: 'ban-1',
          banType: 'temporary',
          reason: 'Abuse',
          expiresAt: '2027-01-01T00:00:00.000Z',
          bannedAt: '2026-06-01T00:00:00.000Z',
          accountStatus: 'banned',
        }}
        onSignOut={vi.fn()}
      />
    );
    expect(banHtml).toContain('Temporary Account Suspension');
    expect(banHtml).toContain('Abuse');
    expect(banHtml).toContain('Sign Out');

    const rolesHtml = renderToStaticMarkup(
      <OwnerRolesPermissionsSection
        mode="permissions"
        roles={[{ id: 'r1', name: 'Moderator', slug: 'mod', color: '#22C55E', permissions: { 'users.ban': true } }]}
        roleAssignments={[]}
        roleSearch=""
        onRoleSearchChange={vi.fn()}
        loading={false}
        canManageRoles={true}
        onReload={async () => {}}
        onToast={vi.fn()}
        onError={vi.fn()}
        onConfirmDialog={vi.fn()}
      />
    );
    expect(rolesHtml).toContain('1. User Management');
    expect(rolesHtml).toContain('20. Notification Management');

    const advHtml = renderToStaticMarkup(
      <OwnerAdvancedSettingsSection
        focusMode="all"
        initialSettings={mergePlatformOwnerSettings({}, DEFAULT_PLATFORM_OWNER_SETTINGS)}
        version={3}
        updatedAt="2026-06-01T00:00:00.000Z"
        activeProfileId={USER_A}
        onSave={async () => {}}
        onResetDefaults={async () => {}}
        onConfirmDialog={vi.fn()}
      />
    );
    expect(advHtml).toContain('Owner Settings (14 Categories)');
    expect(advHtml).toContain('1. Application Settings');
    expect(advHtml).toContain('14. Performance Settings');

    const extraHtml = renderToStaticMarkup(
      <div>
        <OwnerStaffSection
          staff={[{ id: USER_A, username: 'owner', display_name: 'Owner', is_staff: true, staff_badge_label: 'STAFF TEAM', roles: [] }]}
          canManageStaff={true}
          onReload={async () => {}}
          onToast={vi.fn()}
          onError={vi.fn()}
        />
        <OwnerBansSection bans={[]} activeOnly={true} onToggleActiveOnly={vi.fn()} onUnban={async () => {}} />
        <OwnerMutesSection mutes={[]} activeOnly={true} onToggleActiveOnly={vi.fn()} onUnmute={async () => {}} />
        <OwnerMediaSection customMedia={[]} chatAttachments={[]} onDeleteMedia={async () => {}} onConfirmDialog={vi.fn()} />
        <OwnerPerformanceSection data={{ dbLatencyMs: 12, memoryMb: { rss: 90, heapUsed: 40 }, runtime: { routes: [] } }} />
        <OwnerAnalyticsSection summary={{ usersTotal: 10, newUsers24h: 2, newUsers7d: 5, messagesTotal: 50, messages24h: 8, groupsTotal: 3, activeBans: 1, activeMutes: 0, openReports: 0 }} />
      </div>
    );
    expect(extraHtml).toContain('Staff Team Management');
    expect(extraHtml).toContain('Global Platform Bans');
    expect(extraHtml).toContain('Mute Management');
    expect(extraHtml).toContain('Media Management');
    expect(extraHtml).toContain('Performance Monitoring');
    expect(extraHtml).toContain('Analytics Dashboard');
  });
});
