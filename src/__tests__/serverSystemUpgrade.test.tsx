import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ServerIcon } from '../components/ServerIcon';
import { ServerTagBadge } from '../components/ServerTagBadge';
import { CommunitySetupPanel } from '../components/groupSettings/CommunitySetupPanel';
import { ServerTemplatesPanel } from '../components/groupSettings/ServerTemplatesPanel';
import { MultiFileUploadManager } from '../lib/multiFileUpload';
import {
  extractChatMediaObjectPath,
  resolveChatMediaAssetUrl,
} from '../../server/mediaUrlHelper';
import {
  extractTemplateCodeFromInput,
  isValidTemplateStructure,
} from '../../server/serverTemplatesRouter';
import type { Conversation, GroupChannel } from '../types/flick';

describe('FLICK CHAT — Server System, Community, Templates & High-Speed Media Upgrade', () => {
  it('TEST 1: ServerIcon renders exact custom URL and never substitutes a preset icon when custom URL is valid', () => {
    const customUrl = 'https://onsfbntpcbqfnergcrjs.supabase.co/storage/v1/object/sign/chat-media/icons/srv-1.png?token=abc';
    const html = renderToStaticMarkup(
      <ServerIcon
        serverId="srv-1"
        serverName="Alpha"
        customIconUrl={customUrl}
        presetIconKey="shield"
      />
    );
    expect(html).toContain(customUrl.replace(/&/g, '&amp;'));
    expect(html).toContain('object-contain');
    expect(html).not.toContain('data-server-icon-preset');
  });

  it('TEST 2: ServerIcon renders predefined preset only when no custom URL is configured', () => {
    const html = renderToStaticMarkup(
      <ServerIcon
        serverId="srv-2"
        serverName="Beta"
        customIconUrl={null}
        presetIconKey="crown"
      />
    );
    expect(html).toContain('data-server-icon-preset="crown"');
  });

  it('TEST 3: ServerTagBadge delegates icon rendering to ServerIcon and preserves exact custom icon URL', () => {
    const customUrl = 'https://example.com/custom-clan.webp';
    const html = renderToStaticMarkup(
      <ServerTagBadge
        serverId="srv-3"
        serverName="Clan"
        label="CLAN"
        iconKey="shield"
        iconUrl={customUrl}
        bgColor="#FFFFFF"
      />
    );
    expect(html).toContain(customUrl);
    expect(html).toContain('CLAN');
    expect(html).not.toContain('data-server-icon-preset');
  });

  it('TEST 4: extractChatMediaObjectPath handles storage://, public, sign, and authenticated URLs', () => {
    expect(extractChatMediaObjectPath('storage://chat-media/grp1/emoji.png')).toBe(
      'grp1/emoji.png'
    );
    expect(
      extractChatMediaObjectPath(
        'https://proj.supabase.co/storage/v1/object/public/chat-media/icons/srv.webp'
      )
    ).toBe('icons/srv.webp');
    expect(
      extractChatMediaObjectPath(
        'https://proj.supabase.co/storage/v1/object/sign/chat-media/stickers/gg.gif?token=xyz'
      )
    ).toBe('stickers/gg.gif');
    expect(
      extractChatMediaObjectPath(
        'https://proj.supabase.co/storage/v1/object/authenticated/chat-media/a/b.png'
      )
    ).toBe('a/b.png');
    expect(extractChatMediaObjectPath('https://cdn.example.com/other.png')).toBeNull();
    expect(extractChatMediaObjectPath('storage://chat-media/../secret.png')).toBeNull();
  });

  it('TEST 5: resolveChatMediaAssetUrl signs private chat-media objects and caches the signed URL', async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://signed.example.com/test.png?token=ok' },
      error: null,
    });
    const fakeSupabase = {
      storage: {
        from: vi.fn().mockReturnValue({ createSignedUrl }),
      },
    } as any;

    const raw = 'https://proj.supabase.co/storage/v1/object/public/chat-media/unit-test/cached-icon.png';
    const first = await resolveChatMediaAssetUrl(fakeSupabase, raw);
    const second = await resolveChatMediaAssetUrl(fakeSupabase, raw);

    expect(first).toBe('https://signed.example.com/test.png?token=ok');
    expect(second).toBe(first);
    expect(createSignedUrl).toHaveBeenCalledTimes(1);
    expect(createSignedUrl).toHaveBeenCalledWith('unit-test/cached-icon.png', expect.any(Number));
  });

  it('TEST 6: ChatThread renders ServerTagBadge strictly beside server name, never beside activeChannel.name', () => {
    const src = fs.readFileSync(path.resolve('src/components/ChatThread.tsx'), 'utf8');
    // Header ServerTagBadge must be gated by !activeChannel
    expect(src).toMatch(/isGroup\s*&&\s*!activeChannel\s*&&\s*conversation\.server_tag/);
    // Subtitle ServerTagBadge sits inside the server identity span alongside {title}
    expect(src).toContain('<span className="truncate">{title}</span>');
    expect(src).toMatch(/activeChannel\s*&&\s*conversation\.server_tag/);
    // Live expressions refresh listener must be wired
    expect(src).toContain('APP_EVENTS.expressionsUpdated');
  });

  it('TEST 7: ExpressionsPanel dispatches APP_EVENTS.expressionsUpdated after mutations', () => {
    const src = fs.readFileSync(
      path.resolve('src/components/groupSettings/ExpressionsPanel.tsx'),
      'utf8'
    );
    expect(src).toContain('APP_EVENTS.expressionsUpdated');
    expect(src).toContain('notifyExpressionsUpdated(groupId)');
  });

  it('TEST 8: CommunitySetupPanel renders rules/announcements selectors, auto-create option, and Enable Community action', () => {
    const group: Conversation = {
      id: 'grp-comm-1',
      type: 'group',
      dm_pair_key: null,
      name: 'Builders Hub',
      description: '',
      icon_url: null,
      banner_url: null,
      is_public: false,
      voice_room_enabled: false,
      announcements_only: false,
      invite_code: null,
      community_enabled: false,
      created_by: 'u1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const channels: GroupChannel[] = [
      {
        id: 'ch-1',
        conversation_id: 'grp-comm-1',
        name: 'general',
        slug: 'general',
        description: '',
        channel_type: 'general',
        position: 0,
        is_private: false,
        allowed_roles: ['member'],
        is_readonly: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 'ch-2',
        conversation_id: 'grp-comm-1',
        name: 'announcements',
        slug: 'announcements',
        description: '',
        channel_type: 'announcement',
        position: 1,
        is_private: false,
        allowed_roles: ['member'],
        is_readonly: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];
    const html = renderToStaticMarkup(
      <CommunitySetupPanel
        group={group}
        channels={channels}
        canManage={true}
        onActivated={vi.fn()}
        onError={vi.fn()}
      />
    );
    expect(html).toContain('Rules &amp; Guidelines Channel');
    expect(html).toContain('Announcements Channel');
    expect(html).toContain('Automatically create missing #rules or #announcements');
    expect(html).toContain('Enable Community');
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:blue|sky|cyan|indigo)-/);
  });

  it('TEST 9: ServerTemplatesPanel home view renders EXACTLY two main choice cards in monochrome B&W', () => {
    const html = renderToStaticMarkup(
      <ServerTemplatesPanel
        groupId="grp-tpl-1"
        serverName="Test Guild"
        canManage={true}
        onApplied={vi.fn()}
        onError={vi.fn()}
      />
    );
    expect(html).toContain('Create My Server Template');
    expect(html).toContain('Load Another Server&#x27;s Template');
    const choicesBlock = html.split('data-testid="server-templates-choices"')[1] || '';
    const cardsInChoiceGrid = (choicesBlock.split('Your Saved Templates')[0] || '').match(
      /<button\b/g
    );
    expect(cardsInChoiceGrid?.length).toBe(2);
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:blue|sky|cyan|indigo)-/);
  });

  it('TEST 10: extractTemplateCodeFromInput & isValidTemplateStructure validate share URLs and structures safely', () => {
    expect(
      extractTemplateCodeFromInput('https://flick-chat.ethiodeploy.app/template/AbCd1234Ef')
    ).toBe('AbCd1234Ef');
    expect(
      extractTemplateCodeFromInput('https://flick-chat.ethiodeploy.app/?template=XyZ987654')
    ).toBe('XyZ987654');
    expect(extractTemplateCodeFromInput('TPL_CODE_123')).toBe('TPL_CODE_123');
    expect(extractTemplateCodeFromInput('bad')).toBeNull();

    expect(
      isValidTemplateStructure({
        version: 1,
        categories: [],
        channels: [],
        roles: [],
        overrides: [],
        serverConfig: {},
      })
    ).toBe(true);
    expect(isValidTemplateStructure({ categories: 'nope' })).toBe(false);
    expect(isValidTemplateStructure(null)).toBe(false);
  });

  it('TEST 11: MultiFileUploadManager supports concurrency 4 with independent failure handling', async () => {
    const manager = new MultiFileUploadManager();
    const files = [1, 2, 3, 4, 5].map(
      (n) => new File([new Uint8Array(64)], `clip-${n}.png`, { type: 'image/png' })
    );
    const res = manager.addFiles(files);
    expect(res.added).toBe(5);

    let inFlight = 0;
    let maxInFlight = 0;
    await manager.startQueue(async (item, onProgress) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      onProgress(50);
      await new Promise((r) => setTimeout(r, 25));
      inFlight -= 1;
      if (item.fileName === 'clip-3.png') {
        throw new Error('File exceeds plan limit');
      }
      onProgress(100);
    });

    expect(maxInFlight).toBeGreaterThanOrEqual(3);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    const snap = manager.getSnapshot();
    expect(snap.completedCount).toBe(4);
    expect(snap.failedCount).toBe(1);
    expect(snap.items.find((i) => i.fileName === 'clip-3.png')?.status).toBe('failed');
  });

  it('TEST 12: Migration 050 enables RLS, uses public.get_my_profile_id(), and is idempotent', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/050_server_templates_and_community_setup.sql'),
      'utf8'
    );
    expect(sql).toContain('alter table public.server_templates enable row level security');
    expect(sql).toContain('public.get_my_profile_id()');
    expect(sql).not.toContain('current_profile_id()');
    expect(sql).not.toContain('auth.uid()');
    expect(sql).toContain('add column if not exists rules_channel_id');
    expect(sql).toContain('add column if not exists announcements_channel_id');
    expect(sql).toContain('create table if not exists public.server_templates');
    expect(sql).toContain("notify pgrst, 'reload schema'");
  });
});
