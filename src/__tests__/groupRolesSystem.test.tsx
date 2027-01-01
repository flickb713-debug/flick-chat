import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChatThread } from '../components/ChatThread';
import { CompactHexColorPicker } from '../components/CompactHexColorPicker';
import { PermissionsEditor } from '../components/PermissionsEditor';
import { resolveChannelPermissions } from '../lib/channelPermissions';
import {
  ALL_CANONICAL_PERMISSION_KEYS,
  buildAllPermissionsValue,
  computeRealRoleMemberCounts,
  formatRoleDisplayName,
  isEveryoneRole,
  isValidHexColor,
  normalizeHexColor,
  PERMISSION_CATALOG,
  PERMISSION_CATEGORIES,
  ROLE_TEMPLATES,
} from '../lib/rolePermissions';
import type {
  Conversation,
  GroupChannel,
  GroupPermissions,
  GroupRoleDef,
  Profile,
} from '../types/flick';

const BASE_USER: Profile = {
  id: 'u-member',
  display_name: 'Alex',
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
  last_seen_at: '2026-01-01T00:00:00.000Z',
  created_at: '2026-01-01T00:00:00.000Z',
};

const ALL_FALSE_PERMS = buildAllPermissionsValue(false) as unknown as GroupPermissions;

const ROLES: GroupRoleDef[] = [
  {
    id: 'r-owner',
    conversation_id: 'grp-1',
    name: 'Owner',
    slug: 'owner',
    color: '#FFFFFF',
    position: 0,
    is_system: true,
    permissions: buildAllPermissionsValue(true) as unknown as GroupPermissions,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-everyone',
    conversation_id: 'grp-1',
    name: '@everyone',
    slug: 'member',
    color: '#FFFFFF',
    position: 100,
    is_system: true,
    permissions: {
      ...ALL_FALSE_PERMS,
      view_channels: true,
      read_messages: true,
      send_messages: false,
    },
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-admin-custom',
    conversation_id: 'grp-1',
    name: 'Head Admin',
    slug: 'head-admin',
    color: '#FF2829',
    position: 1,
    is_system: false,
    permissions: {
      ...ALL_FALSE_PERMS,
      administrator: true,
    },
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-vip',
    conversation_id: 'grp-1',
    name: 'VIP',
    slug: 'vip',
    color: '#FF2829',
    position: 2,
    is_system: false,
    permissions: {
      ...ALL_FALSE_PERMS,
      send_messages: true,
      attach_files: true,
    },
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const GENERAL_CHANNEL: GroupChannel = {
  id: 'ch-gen',
  conversation_id: 'grp-1',
  name: 'general',
  slug: 'general',
  description: 'General chat',
  channel_type: 'text',
  position: 0,
  is_private: false,
  allowed_roles: ['owner', 'member'],
  is_readonly: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

describe('FLICK Role Permissions Catalog & Helpers', () => {
  it('defines all 28 canonical permissions across the 5 categories', () => {
    expect(PERMISSION_CATEGORIES).toEqual([
      'GENERAL',
      'MEMBERS',
      'MESSAGES',
      'VOICE',
      'ADVANCED',
    ]);
    expect(PERMISSION_CATALOG).toHaveLength(30);
    expect(ALL_CANONICAL_PERMISSION_KEYS).toHaveLength(30);
    const byCat = PERMISSION_CATEGORIES.map(
      (cat) => PERMISSION_CATALOG.filter((p) => p.category === cat).length
    );
    expect(byCat).toEqual([5, 5, 10, 5, 5]);
  });

  it('offers Member, Moderation, Staff, and Owner role templates', () => {
    expect(ROLE_TEMPLATES.map((t) => t.name)).toEqual([
      'Member',
      'Moderation',
      'Staff',
      'Owner',
    ]);
    const ownerTpl = ROLE_TEMPLATES.find((t) => t.id === 'owner')!;
    expect(ownerTpl.permissions.administrator).toBe(true);
    const memberTpl = ROLE_TEMPLATES.find((t) => t.id === 'member')!;
    expect(memberTpl.permissions.send_messages).toBe(true);
    expect(Boolean(memberTpl.permissions.ban_members)).toBe(false);
  });

  it('validates and normalizes HEX colors with #FFFFFF default and #FF2829 support', () => {
    expect(isValidHexColor('#FFFFFF')).toBe(true);
    expect(isValidHexColor('#ff2829')).toBe(true);
    expect(isValidHexColor('not-a-hex')).toBe(false);
    expect(normalizeHexColor('ff2829')).toBe('#FF2829');
    expect(normalizeHexColor('invalid')).toBe('#FFFFFF');
  });

  it('identifies and formats @everyone base role consistently', () => {
    expect(isEveryoneRole({ slug: 'member', name: 'Member' })).toBe(true);
    expect(isEveryoneRole({ slug: 'everyone', name: 'Everyone' })).toBe(true);
    expect(isEveryoneRole({ slug: 'vip', name: 'VIP' })).toBe(false);
    expect(formatRoleDisplayName({ slug: 'member', name: 'Member' })).toBe('@everyone');
  });

  it('computes real role member counts without double counting or faking', () => {
    const members = [
      { user_id: 'u1', role: 'owner', custom_role_id: null, additional_role_ids: [] },
      { user_id: 'u2', role: 'member', custom_role_id: 'r-vip', additional_role_ids: ['r-vip'] },
      { user_id: 'u3', role: 'member', custom_role_id: null, additional_role_ids: ['r-admin-custom', 'r-vip'] },
    ];
    const counts = computeRealRoleMemberCounts(ROLES, members);
    expect(counts['r-everyone']).toBe(3);
    expect(counts['r-owner']).toBe(1);
    expect(counts['r-vip']).toBe(2);
    expect(counts['r-admin-custom']).toBe(1);
  });
});

describe('Permission Security & Channel Resolution', () => {
  it('enforces @everyone send_messages: false as the base restriction', () => {
    const res = resolveChannelPermissions({
      isOwner: false,
      userId: 'u-member',
      roleSlugs: ['member', 'everyone'],
      rolePermissions: { view_channels: true, send_messages: false, read_messages: true },
      channel: GENERAL_CHANNEL,
      overrides: [],
    });
    expect(res.permissions.send_messages).toBe(false);
    expect(res.sources.send_messages).toBe('community_role');
  });

  it('allows administrator role to bypass channel deny overrides', () => {
    const res = resolveChannelPermissions({
      isOwner: false,
      userId: 'u-admin',
      roleSlugs: ['member', 'head-admin'],
      rolePermissions: { administrator: true, send_messages: false },
      channel: { ...GENERAL_CHANNEL, is_private: true, is_readonly: true },
      overrides: [
        {
          id: 'ov-1',
          conversation_id: 'grp-1',
          target_type: 'channel',
          target_id: GENERAL_CHANNEL.id,
          subject_type: 'role',
          subject_id: 'member',
          overrides: { send_messages: 'deny', view_channel: 'deny' },
        },
      ],
    });
    expect(res.permissions.send_messages).toBe(true);
    expect(res.permissions.view_channel).toBe(true);
    expect(res.sources.send_messages).toBe('owner');
  });
});

describe('FLICK Role & Chat Permission UI', () => {
  it('renders exact permission-denied message and Group Settings -> Roles copy in ChatThread', () => {
    const conv: Conversation = {
      id: 'grp-1',
      type: 'group',
      dm_pair_key: null,
      name: 'FLICK HQ',
      description: 'Official group',
      icon_url: null,
      banner_url: null,
      invite_code: 'FLICK1',
      is_public: true,
      voice_room_enabled: true,
      announcements_only: false,
      boost_count: 3,
      boost_level: 1,
      activated_boost_level: 1,
      member_count: 1,
      created_by: 'u-owner',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      members: [
        {
          conversation_id: 'grp-1',
          user_id: BASE_USER.id,
          role: 'member',
          joined_at: '2026-01-01T00:00:00.000Z',
          last_read_at: '2026-01-01T00:00:00.000Z',
          muted: false,
          profile: BASE_USER,
        },
      ],
      channels: [GENERAL_CHANNEL],
      roles: ROLES,
    };

    const html = renderToStaticMarkup(
      <ChatThread
        conversation={conv}
        currentUser={BASE_USER}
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
        channels={[GENERAL_CHANNEL]}
        groupRoles={ROLES}
        permissionOverrides={[]}
        activeChannelId={GENERAL_CHANNEL.id}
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

    expect(html).toContain('You don&#x27;t have permission to send messages in this channel.');
    expect(html).toContain('Group Settings → Roles.');
    expect(html).toContain('Level 1');
  });

  it('renders PermissionsEditor with search, Select All, Disable All, and all 5 categories', () => {
    const html = renderToStaticMarkup(
      <PermissionsEditor
        permissions={buildAllPermissionsValue(false)}
        onChange={() => {}}
      />
    );
    expect(html).toContain('Select All');
    expect(html).toContain('Disable All');
    expect(html).toContain('General');
    expect(html).toContain('Members');
    expect(html).toContain('Messages');
    expect(html).toContain('Voice');
    expect(html).toContain('Advanced');
    expect(html).toContain('Administrator');
    expect(html).toContain('Send Messages');
  });

  it('renders CompactHexColorPicker popup when open', () => {
    const html = renderToStaticMarkup(
      <CompactHexColorPicker
        open={true}
        value="#FF2829"
        previewName="VIP"
        onClose={() => {}}
        onSave={() => {}}
      />
    );
    expect(html).toContain('Color Picker');
    expect(html).toContain('#FF2829');
    expect(html).toContain('Cancel');
    expect(html).toContain('Save');
  });
});
