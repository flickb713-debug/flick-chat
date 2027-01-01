import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BadgeSelectorSheet } from '../components/BadgeSelectorSheet';
import { ServerInviteCard } from '../components/ServerInviteCard';
import { ServerTagBadge } from '../components/ServerTagBadge';
import {
  buildCanonicalInviteUrl,
  DEFAULT_PRODUCTION_APP_URL,
  extractInviteTokensFromText,
  isStandaloneInviteMessage,
} from '../lib/inviteLinks';
import { buildCanonicalInviteUrlForServer } from '../../server/groupsRouter';
import type { InvitePreviewPayload, ServerBadge } from '../types/flick';

describe('FLICK CHAT — Server Badge Loading Fix + Discord-Style Invite Embed System', () => {
  it('TEST 1: Server Badge uses explicit Loading / Empty / Error + Retry states in BadgeSelectorSheet', () => {
    const errorHtml = renderToStaticMarkup(
      <BadgeSelectorSheet
        open={true}
        mode="server"
        officialBadges={[]}
        serverBadges={[]}
        equippedId={null}
        loading={false}
        error="Badge request timed out."
        onClose={vi.fn()}
        onRetry={vi.fn()}
        onEquip={vi.fn()}
      />
    );
    expect(errorHtml).toContain('Badge request timed out.');
    expect(errorHtml).toContain('Retry');

    const loadedBadge: ServerBadge = {
      id: 'srv-1',
      conversation_id: 'srv-1',
      server_name: 'Alpha Squad',
      name: 'ALPHA',
      description: 'Alpha Squad tag',
      icon_key: '',
      bg_color: '#16161A',
      text_color: '#FFFFFF',
      source: 'server_tag',
      server_tag: 'ALPHA',
      server_tag_icon_url: 'https://cdn.example.com/alpha.png',
    };
    const loadedWhileRefreshingHtml = renderToStaticMarkup(
      <BadgeSelectorSheet
        open={true}
        mode="server"
        officialBadges={[]}
        serverBadges={[loadedBadge]}
        equippedId="srv-1"
        loading={true}
        error={null}
        onClose={vi.fn()}
        onRetry={vi.fn()}
        onEquip={vi.fn()}
      />
    );
    // Must NEVER block already-loaded items behind an infinite spinner
    expect(loadedWhileRefreshingHtml).not.toContain('Loading server badges…');
    expect(loadedWhileRefreshingHtml).toContain('https://cdn.example.com/alpha.png');
    expect(loadedWhileRefreshingHtml).toContain('w-12 h-12 rounded-2xl');
  });

  it('TEST 2: MediaAssetRenderer and ProfileView prevent infinite loading loops', () => {
    const mediaSrc = fs.readFileSync(path.resolve('src/components/MediaAssetRenderer.tsx'), 'utf8');
    expect(mediaSrc).toContain('window.setTimeout');
    expect(mediaSrc).toContain('setFailed(true)');

    const profileSrc = fs.readFileSync(path.resolve('src/components/ProfileView.tsx'), 'utf8');
    expect(profileSrc).toContain('AbortController');
    expect(profileSrc).toContain('badgeCacheRef');
    expect(profileSrc).toContain('badgeInFlightRef');
    expect(profileSrc).toContain('onRetry={() => void loadUserBadges(true)}');
  });

  it('TEST 3: ServerTagBadge renders enlarged md (w-5 h-5) and lg (w-7 h-7) sizes while keeping exact custom PNG icon', () => {
    const customUrl = 'https://cdn.example.com/custom-server-badge.png';
    const mdHtml = renderToStaticMarkup(
      <ServerTagBadge label="FLICK" iconUrl={customUrl} size="md" />
    );
    expect(mdHtml).toContain('data-server-badge-size="md"');
    expect(mdHtml).toContain('w-5 h-5');
    expect(mdHtml).toContain('object-contain');
    expect(mdHtml).toContain(customUrl);

    const lgHtml = renderToStaticMarkup(
      <ServerTagBadge label="FLICK" iconUrl={customUrl} size="lg" />
    );
    expect(lgHtml).toContain('data-server-badge-size="lg"');
    expect(lgHtml).toContain('w-7 h-7');
    expect(lgHtml).toContain('text-xs sm:text-sm');
  });

  it('TEST 4: Canonical invite URLs never emit temporary dev hosts and strictly parse valid FLICK invites only', () => {
    const url = buildCanonicalInviteUrl('FLICK-123456');
    expect(url).toBe(`${DEFAULT_PRODUCTION_APP_URL}/invite/FLICK-123456`);
    expect(url).not.toContain('ais-dev-');
    expect(buildCanonicalInviteUrlForServer('FLICK-999')).toContain('/invite/FLICK-999');

    // Should parse production, legacy, and dev-host invite URLs
    expect(
      extractInviteTokensFromText('https://flick-chat.ethiodeploy.app/invite/FLICK-123456')
    ).toEqual(['FLICK-123456']);
    expect(extractInviteTokensFromText('Join us: https://flick-chat.app/invite/ABC789')).toEqual([
      'ABC789',
    ]);
    expect(
      extractInviteTokensFromText(
        'https://ais-dev-to4rkbhprtekdgk4ou2wmv-402179108700.asia-northeast1.run.app/invite/DEV-42'
      )
    ).toEqual(['DEV-42']);
    expect(
      isStandaloneInviteMessage('https://flick-chat.ethiodeploy.app/invite/FLICK-123456')
    ).toBe(true);
    expect(
      isStandaloneInviteMessage('Hey join https://flick-chat.ethiodeploy.app/invite/FLICK-123456!')
    ).toBe(false);

    // Must ignore unrelated URLs
    expect(extractInviteTokensFromText('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual([]);
    expect(extractInviteTokensFromText('https://discord.gg/invite/notflick')).toEqual([]);
    expect(extractInviteTokensFromText('https://example.com/invite/random')).toEqual([]);
  });

  it('TEST 5: ServerInviteCard renders real Banner, Logo, Name, Description, Member Count & Join Now button', () => {
    const preview: InvitePreviewPayload = {
      valid: true,
      status: 'valid',
      invite: { token: 'FLICK-555', expires_at: null, max_uses: null, uses_count: 2 },
      group: {
        id: 'grp-555',
        name: 'Builders HQ',
        description: 'Official community for creators and gamers.',
        icon_url: 'https://cdn.example.com/builders-logo.png',
        banner_url: 'https://cdn.example.com/builders-banner.jpg',
        is_verified: true,
        server_tag: 'BLD',
        server_tag_icon_url: 'https://cdn.example.com/bld-tag.png',
        member_count: 42,
      },
    };

    const html = renderToStaticMarkup(
      <ServerInviteCard token="FLICK-555" initialPreview={preview} />
    );
    expect(html).toContain('data-testid="server-invite-card"');
    expect(html).toContain('https://cdn.example.com/builders-banner.jpg');
    expect(html).toContain('https://cdn.example.com/builders-logo.png');
    expect(html).toContain('Builders HQ');
    expect(html).toContain('Official community for creators and gamers.');
    expect(html).toContain('42 members');
    expect(html).toContain('Join Now');
    expect(html).toContain('BLD');
  });

  it('TEST 6: ServerInviteCard handles already_member, fallback banner/description, and expired/revoked states', () => {
    const memberHtml = renderToStaticMarkup(
      <ServerInviteCard
        token="FLICK-MEM"
        initialPreview={{
          valid: true,
          status: 'already_member',
          group: {
            id: 'grp-mem',
            name: 'Chill Zone',
            description: '',
            icon_url: null,
            banner_url: null,
            member_count: 1,
          },
        }}
      />
    );
    expect(memberHtml).toContain('Join this community on FLICK CHAT.');
    expect(memberHtml).toContain('1 member');
    expect(memberHtml).toContain('Open Server');

    const expiredHtml = renderToStaticMarkup(
      <ServerInviteCard
        token="FLICK-EXP"
        initialPreview={{
          valid: false,
          status: 'expired',
          group: {
            id: 'grp-exp',
            name: 'Old Guild',
            description: 'Expired test',
            icon_url: null,
            banner_url: null,
            member_count: 5,
          },
        }}
      />
    );
    expect(expiredHtml).toContain('Invite Expired');
    expect(expiredHtml).not.toContain('Join Now');

    const revokedHtml = renderToStaticMarkup(
      <ServerInviteCard
        token="FLICK-REV"
        initialPreview={{
          valid: false,
          status: 'revoked',
          group: {
            id: 'grp-rev',
            name: 'Locked Guild',
            description: 'Revoked test',
            icon_url: null,
            banner_url: null,
            member_count: 8,
          },
        }}
      />
    );
    expect(revokedHtml).toContain('Invite Revoked');
    expect(revokedHtml).not.toContain('Join Now');
  });

  it('TEST 7: Backend send-friend creates DM conversation & inserts real invite message; ChatThread auto-renders ServerInviteCard', () => {
    const routerSrc = fs.readFileSync(path.resolve('server/groupsRouter.ts'), 'utf8');
    // Must re-sign invite preview assets
    expect(routerSrc).toContain('groupRow.banner_url,');
    expect(routerSrc).toContain('resolveUrl(groupRow.banner_url)');
    // Must find/create DM conversation and insert real chat message
    expect(routerSrc).toContain("const pairKey = [caller.id, friendUserId].sort().join(':');");
    expect(routerSrc).toContain("content: canonicalInviteUrl,");
    expect(routerSrc).toContain('dmConversationId: dmConvId');
    // Must join strictly as member (never auto-admin)
    expect(routerSrc).toMatch(/\.from\('conversation_members'\)\.insert\(\{\s*conversation_id:\s*groupRow\.id,\s*user_id:\s*caller\.id,\s*role:\s*'member',/);

    const chatSrc = fs.readFileSync(path.resolve('src/components/ChatThread.tsx'), 'utf8');
    expect(chatSrc).toContain('extractInviteTokensFromText(msg.content)');
    expect(chatSrc).toContain('<ServerInviteCard');
    expect(chatSrc).toContain('onOpenConversation={onOpenConversation}');

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(appSrc).toMatch(/(?:await|void)\s+loadWorkspaceData\(sessionUserId\);/);
  });
});
