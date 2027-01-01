import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MESSAGE_LIMITS,
  createDefaultEmbed,
  createDefaultEventConfig,
  createDefaultImageDesign,
  formatEventMessageForDelivery,
  mergeEventMessageSettings,
  normalizeGroupMessageSettings,
  resolveMessageVariables,
  resolveRenderableImageUrl,
  sanitizeMessageSettingsPatch,
  validateConfigurableUrl,
  type GroupMessageSettings,
} from '../lib/messageSettings';
import { DiscordEmbedPreview } from '../components/groupSettings/DiscordEmbedPreview';
import { GroupMessageSettingsPanel } from '../components/groupSettings/GroupMessageSettingsPanel';
import type { Conversation, GroupChannel } from '../types/flick';

describe('messageSettings library', () => {
  it('validates safe URLs and blocks dangerous schemes', () => {
    expect(validateConfigurableUrl('https://cdn.example.com/banner.png').ok).toBe(true);
    expect(validateConfigurableUrl('{user.avatar}', { allowVariables: true }).ok).toBe(true);
    expect(validateConfigurableUrl('{server.icon}', { allowVariables: true }).ok).toBe(true);
    expect(validateConfigurableUrl('{user.avatar}', { allowVariables: false }).ok).toBe(false);
    expect(validateConfigurableUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateConfigurableUrl('data:image/svg+xml,<svg/>').ok).toBe(false);
    expect(validateConfigurableUrl('not-a-url').ok).toBe(false);
  });

  it('keeps all 4 events strictly isolated when normalizing and merging', () => {
    const initial: GroupMessageSettings = {
      welcome: {
        ...createDefaultEventConfig('welcome', 'ch-welcome'),
        enabled: true,
        normalMessage: 'Welcome {user.mention}',
        embeds: [
          {
            ...createDefaultEmbed('welcome', 'em-welcome'),
            title: 'Welcome Title',
            imageUrl: 'https://cdn.example.com/welcome.png',
          },
        ],
      },
      leave: {
        ...createDefaultEventConfig('leave', 'ch-leave'),
        enabled: true,
        normalMessage: 'Goodbye {user.name}',
        embeds: [{ ...createDefaultEmbed('leave', 'em-leave'), title: 'Leave Title' }],
      },
      ban: {
        ...createDefaultEventConfig('ban', 'ch-mod'),
        enabled: true,
        normalMessage: 'Banned {user.name}: {ban.reason}',
        embeds: [{ ...createDefaultEmbed('ban', 'em-ban'), title: 'Ban Title' }],
      },
      boost: {
        ...createDefaultEventConfig('boost', 'ch-boost'),
        enabled: true,
        normalMessage: 'Boosted by {user.mention}!',
        embeds: [{ ...createDefaultEmbed('boost', 'em-boost'), title: 'Boost Title' }],
      },
    };

    // Patching ONLY welcome must preserve leave, ban, and boost untouched
    const patchCheck = sanitizeMessageSettingsPatch({
      welcome: {
        ...initial.welcome!,
        normalMessage: 'Updated welcome {user.name}',
      },
    });
    expect(patchCheck.ok).toBe(true);
    if (!patchCheck.ok) return;

    const merged = mergeEventMessageSettings(initial, patchCheck.patch);
    const normalized = normalizeGroupMessageSettings(merged);

    expect(normalized.welcome.normalMessage).toBe('Updated welcome {user.name}');
    expect(normalized.welcome.embeds[0]?.imageUrl).toBe('https://cdn.example.com/welcome.png');
    expect(normalized.leave.normalMessage).toBe('Goodbye {user.name}');
    expect(normalized.leave.embeds[0]?.title).toBe('Leave Title');
    expect(normalized.ban.normalMessage).toBe('Banned {user.name}: {ban.reason}');
    expect(normalized.ban.embeds[0]?.title).toBe('Ban Title');
    expect(normalized.boost.normalMessage).toBe('Boosted by {user.mention}!');
    expect(normalized.boost.embeds[0]?.title).toBe('Boost Title');
  });

  it('rejects invalid URLs, bad HEX colors, and oversized embed arrays', () => {
    const badColor = sanitizeMessageSettingsPatch({
      welcome: {
        ...createDefaultEventConfig('welcome'),
        embeds: [{ ...createDefaultEmbed('welcome'), color: 'not-a-color' }],
      },
    });
    expect(badColor.ok).toBe(false);

    const badUrl = sanitizeMessageSettingsPatch({
      boost: {
        ...createDefaultEventConfig('boost'),
        embeds: [{ ...createDefaultEmbed('boost'), footerIcon: 'javascript:alert(1)' }],
      },
    });
    expect(badUrl.ok).toBe(false);

    const tooManyEmbeds = sanitizeMessageSettingsPatch({
      ban: {
        ...createDefaultEventConfig('ban'),
        embeds: Array.from({ length: MESSAGE_LIMITS.maxEmbeds + 1 }, (_, i) =>
          createDefaultEmbed('ban', `e-${i}`)
        ),
      },
    });
    expect(tooManyEmbeds.ok).toBe(false);
  });

  it('resolves variables using real context without fake demo images', () => {
    const ctx = {
      userName: 'Maya Lin',
      userUsername: 'mayalin',
      userId: 'user-42',
      userAvatar: 'https://cdn.example.com/maya.png',
      serverName: 'Design Crew',
      serverId: 'srv-9',
      serverIcon: '',
      serverMemberCount: 87,
      boostLevel: 2,
      boostCount: 7,
      banReason: 'Spam links',
    };

    const resolved = resolveMessageVariables(
      '{user.mention} ({user.name}) joined {server.name} #{server.membercount} · L{boost.level} ({boost.count}) · {ban.reason}',
      ctx
    );
    expect(resolved).toBe('@mayalin (Maya Lin) joined Design Crew #87 · L2 (7) · Spam links');

    const avatarCheck = resolveRenderableImageUrl('{user.avatar}', ctx);
    expect(avatarCheck.valid).toBe(true);
    expect(avatarCheck.resolvedUrl).toBe('https://cdn.example.com/maya.png');

    // Missing server icon must return empty/neutral state rather than a fake cartoon URL
    const iconCheck = resolveRenderableImageUrl('{server.icon}', ctx);
    expect(iconCheck.valid).toBe(false);
    expect(iconCheck.isEmpty).toBe(true);
    expect(iconCheck.resolvedUrl).toBe('');
    expect(iconCheck.error).toContain('no icon image');

    const delivered = formatEventMessageForDelivery(
      {
        ...createDefaultEventConfig('welcome'),
        normalMessage: 'Hey {user.mention}, welcome to {server.name}!',
      },
      ctx
    );
    expect(delivered).toBe('Hey @mayalin, welcome to Design Crew!');
  });
});

describe('DiscordEmbedPreview rendering', () => {
  it('renders author icon, upper-right thumbnail, below-fields banner, footer icon, action rows, and image card without demo placeholders', () => {
    const html = renderToStaticMarkup(
      <DiscordEmbedPreview
        normalMessage="{user.mention} boosted {server.name}!"
        embeds={[
          {
            id: 'em-1',
            color: '#d946ef',
            authorName: '{user.username}',
            authorIcon: '{user.avatar}',
            authorUrl: 'https://example.com/profile',
            title: 'Thank You!',
            titleUrl: 'https://example.com/boost',
            description: '**Awesome** support for `{server.name}`.',
            fields: [
              { id: 'f1', name: 'Level', value: 'Level {boost.level}', inline: true },
              { id: 'f2', name: 'Boosts', value: '{boost.count}', inline: true },
            ],
            imageUrl: 'https://cdn.example.com/banner-wide.png',
            thumbnailUrl: 'https://cdn.example.com/thumb-square.png',
            footerText: 'Server Boost • Thanks!',
            footerIcon: '{server.icon}',
            timestamp: 'now',
          },
        ]}
        actionRows={[
          {
            id: 'r1',
            components: [
              {
                id: 'b1',
                type: 'button',
                label: 'View Perks',
                emoji: '💎',
                style: 'link',
                action: 'url',
                url: 'https://example.com/perks',
                disabled: false,
              },
            ],
          },
        ]}
        imageDesign={{
          ...createDefaultImageDesign('boost'),
          enabled: true,
          layout: 'left',
          textOnImage: 'BOOSTED',
        }}
        variableContext={{
          userName: 'Maya Lin',
          userUsername: 'mayalin',
          userAvatar: 'https://cdn.example.com/maya.png',
          serverName: 'Design Crew',
          serverIcon: 'https://cdn.example.com/server-icon.png',
          serverMemberCount: 87,
          boostLevel: 2,
          boostCount: 7,
        }}
      />
    );

    // Real resolved assets & zero cartoon/demo URLs
    expect(html).not.toContain('dicebear.com');
    expect(html).toContain('https://cdn.example.com/maya.png');
    expect(html).toContain('https://cdn.example.com/server-icon.png');
    expect(html).toContain('https://cdn.example.com/banner-wide.png');
    expect(html).toContain('https://cdn.example.com/thumb-square.png');

    // Correct structural order: author -> title -> description -> fields -> thumbnail -> main image -> footer
    const authorIdx = html.indexOf('data-testid="embed-author-0"');
    const titleIdx = html.indexOf('data-testid="embed-title-0"');
    const descIdx = html.indexOf('data-testid="embed-description-0"');
    const fieldsIdx = html.indexOf('data-testid="embed-fields-0"');
    const thumbIdx = html.indexOf('data-testid="embed-thumbnail-0"');
    const imageIdx = html.indexOf('data-testid="embed-image-0"');
    const footerIdx = html.indexOf('data-testid="embed-footer-0"');

    expect(authorIdx).toBeGreaterThan(-1);
    expect(titleIdx).toBeGreaterThan(authorIdx);
    expect(descIdx).toBeGreaterThan(titleIdx);
    expect(fieldsIdx).toBeGreaterThan(descIdx);
    expect(thumbIdx).toBeGreaterThan(fieldsIdx);
    expect(imageIdx).toBeGreaterThan(thumbIdx);
    expect(footerIdx).toBeGreaterThan(imageIdx);

    // Action row button & image card preview
    expect(html).toContain('View Perks');
    expect(html).toContain('https://example.com/perks');
    expect(html).toContain('BOOSTED');
  });

  it('shows neutral empty-state banner placeholder when no image URL is configured', () => {
    const html = renderToStaticMarkup(
      <DiscordEmbedPreview
        normalMessage=""
        embeds={[createDefaultEmbed('welcome', 'em-empty')]}
        actionRows={[]}
        imageDesign={createDefaultImageDesign('welcome')}
        variableContext={{ serverName: 'Design Crew', userUsername: 'mayalin' }}
        showEmptyBannerPlaceholder
      />
    );
    expect(html).toContain('No banner image set');
    expect(html).not.toContain('dicebear.com');
  });
});

describe('GroupMessageSettingsPanel dashboard', () => {
  it('renders all 4 independent event cards with saved counts and honest scope notice', () => {
    const channels: GroupChannel[] = [
      {
        id: 'ch-1',
        conversation_id: 'grp-1',
        category_id: null,
        name: 'welcome',
        slug: 'welcome',
        description: '',
        channel_type: 'text',
        position: 0,
        is_private: false,
        allowed_roles: [],
        is_readonly: false,
        created_at: '',
        updated_at: '',
      },
      {
        id: 'ch-2',
        conversation_id: 'grp-1',
        category_id: null,
        name: 'mod-logs',
        slug: 'mod-logs',
        description: '',
        channel_type: 'text',
        position: 1,
        is_private: false,
        allowed_roles: [],
        is_readonly: false,
        created_at: '',
        updated_at: '',
      },
    ];

    const group: Conversation = {
      id: 'grp-1',
      type: 'group',
      dm_pair_key: null,
      name: 'Design Crew',
      description: '',
      icon_url: null,
      banner_url: null,
      invite_code: null,
      is_public: false,
      voice_room_enabled: false,
      announcements_only: false,
      created_by: 'u-1',
      created_at: '',
      updated_at: '',
      message_settings: {
        welcome: {
          ...createDefaultEventConfig('welcome', 'ch-1'),
          enabled: true,
          embeds: [createDefaultEmbed('welcome', 'w1')],
        },
        leave: {
          ...createDefaultEventConfig('leave', 'ch-1'),
          enabled: false,
          embeds: [],
        },
        ban: {
          ...createDefaultEventConfig('ban', 'ch-2'),
          enabled: true,
          embeds: [createDefaultEmbed('ban', 'b1'), createDefaultEmbed('ban', 'b2')],
        },
        boost: {
          ...createDefaultEventConfig('boost', 'ch-1'),
          enabled: true,
          embeds: [createDefaultEmbed('boost', 'bo1')],
          imageDesign: { ...createDefaultImageDesign('boost'), enabled: true },
        },
      },
    };

    const html = renderToStaticMarkup(
      <GroupMessageSettingsPanel
        groupId={group.id}
        group={group}
        channels={channels}
        canManage
        onNotice={() => undefined}
        onError={() => undefined}
        onWorkspaceUpdated={async () => undefined}
      />
    );

    expect(html).toContain('data-testid="message-event-card-welcome"');
    expect(html).toContain('data-testid="message-event-card-leave"');
    expect(html).toContain('data-testid="message-event-card-ban"');
    expect(html).toContain('data-testid="message-event-card-boost"');
    expect(html).toContain('2 embeds');
    expect(html).toContain('#mod-logs');
    expect(html).toContain('Image card on');
    expect(html).toContain('External Discord server delivery is not configured');
    expect(html).not.toContain('dicebear.com');
  });
});
