import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { createGroupsRouter, type GroupsAuthenticatedRequest } from '../../server/groupsRouter';

function stripSqlComments(sql: string) {
  return sql.replace(/--.*$/gm, '');
}

async function runRequest(
  app: express.Express,
  method: string,
  urlPath: string,
  headers: Record<string, string>,
  body?: unknown
): Promise<{ status: number; json: Record<string, any> }> {
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json()) as Record<string, any>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Group Permissions & sb_secret_ Service-Role Fix', () => {
  it('patches Migration 009 and adds Migration 030 with sb_secret_-safe triggers and owner/admin guards', () => {
    for (const filename of [
      '009_discord_community_upgrade.sql',
      '030_group_permissions_and_sb_secret_fix.sql',
    ]) {
      const sql = stripSqlComments(
        fs.readFileSync(path.join(process.cwd(), 'supabase/migrations', filename), 'utf8')
      );
      expect(sql).toContain("coalesce(nullif(jwt_role, ''), 'service_role') = 'service_role'");
      expect(sql).not.toContain("and jwt_role = 'service_role'");
      expect(sql).toContain('old.created_by = me');
      expect(sql).toContain('administrator');
      expect(sql).toContain('additional_role_ids');
      expect(sql.toLowerCase()).toContain('security invoker');
      expect(sql.toLowerCase()).not.toContain('auth.uid()');
      expect(sql.toLowerCase()).not.toContain('alter table storage.objects');
    }
  });

  it('allows owner and administrator role to update group settings, blocks regular members, and explains 42501 trigger mismatch', async () => {
    const groupId = '11111111-1111-4111-8111-111111111111';
    const ownerId = '22222222-2222-4222-8222-222222222222';
    const adminRoleUserId = '33333333-3333-4333-8333-333333333333';
    const memberId = '44444444-4444-4444-8444-444444444444';
    const customAdminRoleId = '55555555-5555-4555-8555-555555555555';

    let simulateTriggerError = false;
    const groupState: Record<string, any> = {
      id: groupId,
      type: 'group',
      name: 'FLICK Squad',
      description: 'Original',
      created_by: ownerId,
      is_public: true,
    };

    const members = [
      { conversation_id: groupId, user_id: ownerId, role: 'owner', can_post_announcements: true },
      {
        conversation_id: groupId,
        user_id: adminRoleUserId,
        role: 'member',
        custom_role_id: customAdminRoleId,
        can_post_announcements: false,
      },
      { conversation_id: groupId, user_id: memberId, role: 'member', can_post_announcements: false },
    ];

    const roles = [
      {
        id: customAdminRoleId,
        conversation_id: groupId,
        name: 'Co-Lead',
        slug: 'co-lead',
        color: '#FFFFFF',
        position: 2,
        is_system: false,
        permissions: { administrator: true },
      },
    ];

    const profiles = [
      { id: ownerId, firebase_uid: 'fb-owner', display_name: 'Owner' },
      { id: adminRoleUserId, firebase_uid: 'fb-admin-role', display_name: 'AdminRole' },
      { id: memberId, firebase_uid: 'fb-member', display_name: 'Member' },
    ];

    const fakeSupabase = {
      from: (table: string) => {
        let action: 'select' | 'update' | 'insert' | 'upsert' = 'select';
        let payload: Record<string, any> = {};
        const eqFilters: Record<string, any> = {};
        const chain: Record<string, any> = {
          select: () => chain,
          insert: (p: Record<string, any>) => {
            action = 'insert';
            payload = p;
            return chain;
          },
          upsert: (p: Record<string, any>) => {
            action = 'upsert';
            payload = p;
            return chain;
          },
          update: (p: Record<string, any>) => {
            action = 'update';
            payload = p;
            return chain;
          },
          eq: (col: string, val: any) => {
            eqFilters[col] = val;
            return chain;
          },
          ilike: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => {
            if (table === 'profiles') {
              return { data: profiles.find((p) => p.firebase_uid === eqFilters.firebase_uid) ?? null, error: null };
            }
            if (table === 'conversations') {
              return { data: { ...groupState }, error: null };
            }
            if (table === 'conversation_members') {
              return { data: members.find((m) => m.user_id === eqFilters.user_id) ?? null, error: null };
            }
            return { data: null, error: null };
          },
          single: async () => {
            if (table === 'conversations' && action === 'update') {
              if (simulateTriggerError) {
                return {
                  data: null,
                  error: { code: '42501', message: 'Permission denied: insufficient group permissions' },
                };
              }
              Object.assign(groupState, payload);
              return { data: { ...groupState }, error: null };
            }
            return { data: null, error: null };
          },
          then: (resolve: (val: { data: any; error: any }) => void) => {
            if (table === 'group_roles') {
              return Promise.resolve({ data: roles, error: null }).then(resolve);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve);
          },
        };
        return chain;
      },
    } as any;

    const app = express();
    app.use(express.json());
    app.use(
      '/api/groups',
      createGroupsRouter({
        authMiddleware: (req: GroupsAuthenticatedRequest, _res, next) => {
          const uid = String(req.headers['x-test-uid'] || 'fb-owner');
          req.firebaseUser = { uid, email: `${uid}@flick.gg`, emailVerified: true, name: uid, picture: null };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
        isVerifiedPlatformAdmin: async () => false,
      })
    );

    const ownerRes = await runRequest(
      app,
      'PATCH',
      `/api/groups/${groupId}/settings`,
      { 'x-test-uid': 'fb-owner' },
      { name: 'FLICK Elite' }
    );
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.json.group.name).toBe('FLICK Elite');

    const adminRes = await runRequest(
      app,
      'PATCH',
      `/api/groups/${groupId}/settings`,
      { 'x-test-uid': 'fb-admin-role' },
      { description: 'Updated by admin role' }
    );
    expect(adminRes.status).toBe(200);
    expect(adminRes.json.group.description).toBe('Updated by admin role');

    const memberRes = await runRequest(
      app,
      'PATCH',
      `/api/groups/${groupId}/settings`,
      { 'x-test-uid': 'fb-member' },
      { name: 'Blocked Edit' }
    );
    expect(memberRes.status).toBe(403);

    simulateTriggerError = true;
    const triggerErrRes = await runRequest(
      app,
      'PATCH',
      `/api/groups/${groupId}/settings`,
      { 'x-test-uid': 'fb-owner' },
      { name: 'Trigger Test' }
    );
    expect(triggerErrRes.status).toBe(403);
    expect(String(triggerErrRes.json.error)).toContain('030_group_permissions_and_sb_secret_fix.sql');
  });
});
