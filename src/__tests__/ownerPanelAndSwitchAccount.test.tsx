import fs from 'fs';
import path from 'path';
import React from 'react';
import express from 'express';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createOwnerRouter,
  sanitizeDiagnosticText,
  type OwnerAuthenticatedRequest,
  type OwnerVerifiedUser,
} from '../../server/ownerRouter';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog';
import { AnimatedAvatarDecoration } from '../components/AnimatedAvatarDecoration';
import { SettingsSystem } from '../components/settings/SettingsSystem';
import {
  SwitchAccountModal,
  getSavedAccounts,
  removeAccountFromStorage,
  saveAccountToStorage,
} from '../components/SwitchAccountModal';
import type { MotionPreferences, Profile } from '../types/flick';

const BASE_PROFILE: Profile = {
  id: '00000000-0000-4000-8000-000000000099',
  firebase_uid: 'uid-normal-user',
  email: 'player@example.com',
  username: 'playerone',
  display_name: 'Player One',
  bio: '',
  gender: 'prefer_not_to_say',
  avatar_url: null,
  banner_url: null,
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
  coins: 0,
  last_seen_at: new Date().toISOString(),
  created_at: '2026-01-01T00:00:00.000Z',
};

const MOTION: MotionPreferences = {
  reducedMotion: false,
  redGlowBorders: false,
  soundEffects: true,
};

function makeFakeSupabase() {
  const tableData: Record<string, Array<Record<string, unknown>>> = {
    profiles: [
      { id: 'u1', username: 'alpha', display_name: 'Alpha', status: 'online', app_role: 'user', account_status: 'active', updated_at: new Date().toISOString(), created_at: '2026-01-01T00:00:00Z' },
      { id: 'u2', username: 'owner', display_name: 'Owner', status: 'offline', app_role: 'admin', account_status: 'active', updated_at: new Date().toISOString(), created_at: '2026-01-01T00:00:00Z' },
    ],
    conversations: [{ id: 'c1', type: 'group', name: 'Core' }],
    messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }],
    admin_roles: [{ id: 'r1', key: 'owner', name: 'Owner', slug: 'owner', is_protected: true, permissions: {} }],
    admin_role_assignments: [],
    admin_panels: [],
    admin_audit_logs: [],
    app_logs: [],
    app_announcements: [],
    backup_records: [],
    app_config: [{ id: 'global', maintenance_mode: false, announcement_enabled: false, announcement_banner: null, feature_flags: {} }],
  };

  function makeChain(table: string) {
    const rows = tableData[table] ?? [];
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      neq: () => chain,
      in: () => chain,
      ilike: () => chain,
      or: () => chain,
      gte: () => chain,
      lte: () => chain,
      order: () => chain,
      range: () => Promise.resolve({ data: rows, count: rows.length, error: null }),
      limit: () => Promise.resolve({ data: rows, count: rows.length, error: null }),
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: () => Promise.resolve({ data: { id: 'new-1', ...payload }, error: null }),
        }),
        then: (resolve: (v: unknown) => unknown) => resolve({ error: null }),
      }),
      update: () => chain,
      delete: () => chain,
      upsert: () => chain,
      then: (resolve: (v: unknown) => unknown) =>
        resolve({ data: rows, count: rows.length, error: null }),
    };
    return chain;
  }

  return {
    from: (table: string) => makeChain(table),
  };
}

function createTestOwnerApp(opts: {
  authedUser?: OwnerVerifiedUser | null;
  verifiedOwnerFn?: (u: OwnerVerifiedUser) => Promise<boolean>;
}) {
  const app = express();
  app.use(express.json());
  const supabaseAdmin = makeFakeSupabase();

  const authMiddleware = (
    req: OwnerAuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (!opts.authedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    req.firebaseUser = opts.authedUser;
    next();
  };

  app.use(
    '/api/owner',
    createOwnerRouter({
      authMiddleware,
      resolveSupabaseAdmin: () => supabaseAdmin as never,
      hasFirebaseAdminCredential: () => true,
      isVerifiedOwner: async (fbUser) =>
        opts.verifiedOwnerFn ? opts.verifiedOwnerFn(fbUser) : false,
    })
  );
  return app;
}

describe('Owner Panel Security, Account Switcher & Transparent Decoration Verification', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    });
  });

  it('returns 401 when unauthenticated and 403 for normal users even with spoofed headers/body', async () => {
    const unauthApp = createTestOwnerApp({ authedUser: null });
    const s1 = unauthApp.listen(0);
    try {
      const addr = s1.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/owner/dashboard`);
      expect(res.status).toBe(401);
    } finally {
      s1.close();
    }

    const userApp = createTestOwnerApp({
      authedUser: {
        uid: 'uid-normal',
        email: 'spoof@example.com',
        emailVerified: true,
        name: 'Spoof User',
        picture: null,
      },
      verifiedOwnerFn: async () => false,
    });
    const s2 = userApp.listen(0);
    try {
      const addr = s2.address() as { port: number };
      const endpoints = ['/dashboard', '/users', '/roles', '/panels', '/logs/app', '/logs/audit', '/database', '/backups'];
      for (const ep of endpoints) {
        const res = await fetch(`http://127.0.0.1:${addr.port}/api/owner${ep}`, {
          headers: {
            'x-user-role': 'owner',
            'x-owner-email': 'flickblaze7@gmail.com',
          },
        });
        expect(res.status).toBe(403);
      }
      const accessRes = await fetch(`http://127.0.0.1:${addr.port}/api/owner/access`);
      expect(accessRes.status).toBe(200);
      const accessJson = (await accessRes.json()) as { isOwner: boolean; isPanelAdmin: boolean };
      expect(accessJson.isOwner).toBe(false);
      expect(accessJson.isPanelAdmin).toBe(false);
    } finally {
      s2.close();
    }
  });

  it('grants access to verified owner email flickblaze7@gmail.com and returns real counts', async () => {
    const ownerApp = createTestOwnerApp({
      authedUser: {
        uid: 'uid-owner',
        email: 'flickblaze7@gmail.com',
        emailVerified: true,
        name: 'Owner',
        picture: null,
      },
      verifiedOwnerFn: async (u) => u.email === 'flickblaze7@gmail.com' && Boolean(u.emailVerified),
    });
    const server = ownerApp.listen(0);
    try {
      const addr = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/owner/dashboard`);
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        metrics: { totalUsers: number; totalGroups: number; totalMessages: number };
      };
      expect(json.metrics.totalUsers).toBe(2);
      expect(json.metrics.totalGroups).toBe(1);
      expect(json.metrics.totalMessages).toBe(3);
    } finally {
      server.close();
    }
  });

  it('redacts sensitive tokens, passwords, and secrets from diagnostic text', () => {
    const raw =
      'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.abc123 password=MySecretPass123 apiKey=AIzaSySecretKeyHere';
    const clean = sanitizeDiagnosticText(raw);
    expect(clean).not.toContain('MySecretPass123');
    expect(clean).not.toContain('AIzaSySecretKeyHere');
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
    expect(clean).toContain('[REDACTED]');
  });

  it('keeps Switch Account metadata strictly password-free and enforces monochrome ordering in Settings', () => {
    saveAccountToStorage({
      id: 'acc-1',
      email: 'alice@example.com',
      displayName: 'Alice',
      username: 'alice',
      avatarUrl: null,
      ...({ password: 'SHOULD_NEVER_BE_STORED', token: 'secret-token' } as Record<string, unknown>),
    });
    const stored = getSavedAccounts();
    expect(stored).toHaveLength(1);
    expect(Object.keys(stored[0])).not.toContain('password');
    expect(Object.keys(stored[0])).not.toContain('token');

    const modalHtml = renderToStaticMarkup(
      <SwitchAccountModal
        open={true}
        currentUserId="acc-1"
        onClose={vi.fn()}
        onSwitchAccount={vi.fn()}
        onAddAccount={vi.fn()}
      />
    );
    expect(modalHtml).toContain('Switch Account');
    expect(modalHtml).toContain('Alice');
    expect(modalHtml).toContain('@alice');
    expect(modalHtml).toContain('Active');
    expect(modalHtml).toContain('Add Account');
    expect(modalHtml).toContain('rounded-[24px]');

    removeAccountFromStorage('acc-1');
    expect(getSavedAccounts()).toHaveLength(0);

    // Without server verification, Owner Panel row MUST stay hidden
    const hiddenHtml = renderToStaticMarkup(
      <SettingsSystem
        profile={BASE_PROFILE}
        blockedFriendships={[]}
        motionPrefs={MOTION}
        onClose={vi.fn()}
        onProfileUpdated={vi.fn()}
        onUpdateMotionPrefs={vi.fn()}
        onSaveCountry={async () => {}}
        onSavePrivacy={async () => {}}
        onSaveNotificationPrefs={async () => {}}
        onSavePushToken={async () => {}}
        onChangePassword={async () => {}}
        onUnblockUser={async () => {}}
        onOpenOwnerPanel={vi.fn()}
        onOpenSwitchAccount={vi.fn()}
        onRequestLogout={vi.fn()}
        onDeleteAccount={async () => {}}
      />
    );
    expect(hiddenHtml).not.toContain('Owner Panel');
    expect(hiddenHtml).toContain('Switch Account');
    expect(hiddenHtml).toContain('Log Out');
    expect(hiddenHtml.indexOf('Switch Account')).toBeLessThan(hiddenHtml.indexOf('Log Out'));

    // With verified owner access, order is strictly Owner Panel -> Switch Account -> Log Out
    const ownerHtml = renderToStaticMarkup(
      <SettingsSystem
        profile={BASE_PROFILE}
        blockedFriendships={[]}
        motionPrefs={MOTION}
        canOpenOwnerPanel={true}
        onClose={vi.fn()}
        onProfileUpdated={vi.fn()}
        onUpdateMotionPrefs={vi.fn()}
        onSaveCountry={async () => {}}
        onSavePrivacy={async () => {}}
        onSaveNotificationPrefs={async () => {}}
        onSavePushToken={async () => {}}
        onChangePassword={async () => {}}
        onUnblockUser={async () => {}}
        onOpenOwnerPanel={vi.fn()}
        onOpenSwitchAccount={vi.fn()}
        onRequestLogout={vi.fn()}
        onDeleteAccount={async () => {}}
      />
    );
    expect(ownerHtml).toContain('Owner Panel');
    expect(ownerHtml).not.toContain('text-amber-400');
    expect(ownerHtml.indexOf('Owner Panel')).toBeLessThan(ownerHtml.indexOf('Switch Account'));
    expect(ownerHtml.indexOf('Switch Account')).toBeLessThan(ownerHtml.indexOf('Log Out'));
  });

  it('verifies all 16 avatar decorations are genuine RGBA PNGs with zero duplicate keys or warnings', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(DEFAULT_AVATAR_DECORATIONS).toHaveLength(16);
      const ids = new Set(DEFAULT_AVATAR_DECORATIONS.map((d) => d.id));
      expect(ids.size).toBe(16);

      for (const dec of DEFAULT_AVATAR_DECORATIONS) {
        expect(dec.image_url).toBe(`/assets/decorations/${dec.id}.png`);
        const fullPath = path.join(process.cwd(), 'public', dec.image_url!.replace(/^\//, ''));
        expect(fs.existsSync(fullPath)).toBe(true);
        const header = fs.readFileSync(fullPath).subarray(0, 26);
        expect(header[0]).toBe(0x89);
        expect(header[1]).toBe(0x50);
        expect(header[2]).toBe(0x4e);
        expect(header[3]).toBe(0x47);
        expect(header[25]).toBe(6); // RGBA with alpha channel

        const html = renderToStaticMarkup(
          <AnimatedAvatarDecoration
            avatarUrl="https://cdn.example.com/avatar.png"
            decorationId={dec.id}
            size={80}
            animated={true}
            name={dec.name}
          />
        );
        const renderedPath =
          dec.id === 'christmas_wreath'
            ? dec.image_url!
            : dec.image_url!.replace(/\.png$/, '.webp');
        expect(html).toContain(renderedPath);
        expect(html).toContain('fc-dec-animated');
      }

      const dupKeyWarnings = errorSpy.mock.calls.filter((args) =>
        args.some((a) => String(a).includes('same key'))
      );
      expect(dupKeyWarnings).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
