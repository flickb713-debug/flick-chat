export type ChannelPermissionKey =
  | 'view_channel'
  | 'send_messages'
  | 'read_message_history'
  | 'attach_files'
  | 'send_gifs'
  | 'use_stickers'
  | 'manage_messages'
  | 'create_threads'
  | 'create_polls'
  | 'manage_channel'
  | 'connect_voice'
  | 'speak_voice'
  | 'manage_permissions';

export type PermissionOverrideState = 'allow' | 'deny' | 'inherit';

export type ChannelPermissionOverridesMap = Partial<
  Record<ChannelPermissionKey, PermissionOverrideState>
>;

export interface ChannelPermissionOverrideRecord {
  id: string;
  conversation_id: string;
  target_type: 'category' | 'channel';
  target_id: string;
  subject_type: 'role' | 'member';
  subject_id: string;
  overrides: ChannelPermissionOverridesMap;
  created_at?: string;
  updated_at?: string;
}

export const ALL_CHANNEL_PERMISSION_KEYS: ChannelPermissionKey[] = [
  'view_channel',
  'send_messages',
  'read_message_history',
  'attach_files',
  'send_gifs',
  'use_stickers',
  'manage_messages',
  'create_threads',
  'create_polls',
  'manage_channel',
  'connect_voice',
  'speak_voice',
  'manage_permissions',
];

export const CHANNEL_PERMISSION_META: Array<{
  key: ChannelPermissionKey;
  label: string;
  description: string;
  group: 'General' | 'Messaging' | 'Voice' | 'Management';
}> = [
  {
    key: 'view_channel',
    label: 'View Channel',
    description: 'See this channel in the community sidebar.',
    group: 'General',
  },
  {
    key: 'read_message_history',
    label: 'Read Message History',
    description: 'Scroll back through earlier messages.',
    group: 'General',
  },
  {
    key: 'send_messages',
    label: 'Send Messages',
    description: 'Post text messages in this channel.',
    group: 'Messaging',
  },
  {
    key: 'attach_files',
    label: 'Attach Files',
    description: 'Upload images, videos, and documents.',
    group: 'Messaging',
  },
  {
    key: 'send_gifs',
    label: 'Send GIFs',
    description: 'Share GIFs from the picker.',
    group: 'Messaging',
  },
  {
    key: 'use_stickers',
    label: 'Use Stickers',
    description: 'Send stickers in this channel.',
    group: 'Messaging',
  },
  {
    key: 'create_threads',
    label: 'Create Threads',
    description: 'Start focused discussion threads.',
    group: 'Messaging',
  },
  {
    key: 'create_polls',
    label: 'Create Polls',
    description: 'Create and post polls in this channel.',
    group: 'Messaging',
  },
  {
    key: 'connect_voice',
    label: 'Connect to Voice',
    description: 'Join voice rooms in this category or channel.',
    group: 'Voice',
  },
  {
    key: 'speak_voice',
    label: 'Speak in Voice',
    description: 'Transmit audio inside voice rooms.',
    group: 'Voice',
  },
  {
    key: 'manage_messages',
    label: 'Manage Messages',
    description: 'Delete or pin messages from other members.',
    group: 'Management',
  },
  {
    key: 'manage_channel',
    label: 'Manage Channel',
    description: 'Edit name, topic, slowmode, or delete channel.',
    group: 'Management',
  },
  {
    key: 'manage_permissions',
    label: 'Manage Permissions',
    description: 'Configure role and member overrides.',
    group: 'Management',
  },
];

export type EffectivePermissionSource =
  | 'owner'
  | 'member_override'
  | 'channel_role_override'
  | 'category_override'
  | 'community_role'
  | 'default';

export interface EvaluatedChannelPermissions {
  permissions: Record<ChannelPermissionKey, boolean>;
  sources: Record<ChannelPermissionKey, EffectivePermissionSource>;
}

/**
 * Predictable Discord-style permission resolution with Owner bypass and
 * explicit Deny precedence over conflicting role grants at the same tier:
 *   1. Owner bypass (always true for every permission)
 *   2. Default baseline (respects private channel/category view_channel = false)
 *   3. Community role permissions
 *   4. Category role overrides (denies win over conflicting grants)
 *   5. Channel role overrides (denies win over conflicting grants)
 *   6. Member-specific overrides (category first, then channel)
 */
export function resolveChannelPermissions(params: {
  isOwner: boolean;
  userId: string;
  roleSlugs: string[];
  rolePermissions?: Partial<Record<string, boolean>> | null;
  channel?: {
    id: string;
    category_id?: string | null;
    is_private?: boolean;
    is_readonly?: boolean;
  } | null;
  category?: {
    id: string;
    is_private?: boolean;
  } | null;
  overrides: ChannelPermissionOverrideRecord[];
}): EvaluatedChannelPermissions {
  const permissions = {} as Record<ChannelPermissionKey, boolean>;
  const sources = {} as Record<ChannelPermissionKey, EffectivePermissionSource>;

  // 1. Owner bypass (and Administrator bypasses channel restrictions)
  const isAdministrator = Boolean(params.rolePermissions?.administrator);
  if (params.isOwner || isAdministrator) {
    for (const key of ALL_CHANNEL_PERMISSION_KEYS) {
      permissions[key] = true;
      sources[key] = 'owner';
    }
    return { permissions, sources };
  }

  const isPrivateTarget = Boolean(params.channel?.is_private || params.category?.is_private);
  const isReadonlyTarget = Boolean(params.channel?.is_readonly);

  // 2. Default baseline
  for (const key of ALL_CHANNEL_PERMISSION_KEYS) {
    if (key === 'manage_messages' || key === 'manage_channel' || key === 'manage_permissions') {
      permissions[key] = false;
    } else if (key === 'view_channel' && isPrivateTarget) {
      permissions[key] = false;
    } else if ((key === 'send_messages' || key === 'create_polls') && isReadonlyTarget) {
      permissions[key] = false;
    } else {
      permissions[key] = true;
    }
    sources[key] = 'default';
  }

  // 3. Community role permissions (respects explicit false values from @everyone/combined roles)
  const rp = params.rolePermissions ?? {};
  if (rp.view_channels === false && !isPrivateTarget) {
    permissions.view_channel = false;
    sources.view_channel = 'community_role';
  }
  if (rp.send_messages === false) {
    permissions.send_messages = false;
    sources.send_messages = 'community_role';
  }
  if (rp.read_messages === false) {
    permissions.read_message_history = false;
    sources.read_message_history = 'community_role';
  }
  if (rp.attach_files === false) {
    permissions.attach_files = false;
    sources.attach_files = 'community_role';
  }
  if (rp.use_emojis === false) {
    permissions.use_stickers = false;
    sources.use_stickers = 'community_role';
  }
  if (rp.create_polls === false) {
    permissions.create_polls = false;
    sources.create_polls = 'community_role';
  } else if (rp.create_polls === true && !isReadonlyTarget) {
    permissions.create_polls = true;
    sources.create_polls = 'community_role';
  }
  if (rp.connect_voice === false) {
    permissions.connect_voice = false;
    sources.connect_voice = 'community_role';
  }
  if (rp.speak_voice === false) {
    permissions.speak_voice = false;
    sources.speak_voice = 'community_role';
  }
  if (rp.manage_messages || rp.delete_messages) {
    permissions.manage_messages = true;
    sources.manage_messages = 'community_role';
  }
  if (rp.manage_channels) {
    permissions.manage_channel = true;
    sources.manage_channel = 'community_role';
  }
  if (rp.manage_roles || rp.manage_group_settings) {
    permissions.manage_permissions = true;
    sources.manage_permissions = 'community_role';
  }
  if (rp.manage_announcements && isReadonlyTarget) {
    permissions.send_messages = true;
    sources.send_messages = 'community_role';
  }
  if (
    isPrivateTarget &&
    (rp.manage_channels ||
      rp.manage_categories ||
      params.roleSlugs.includes('admin') ||
      params.roleSlugs.includes('moderator'))
  ) {
    permissions.view_channel = true;
    sources.view_channel = 'community_role';
  }

  // Helper: applies a set of matching role overrides where explicit DENY wins over ALLOW
  const applyRoleOverrides = (
    rows: ChannelPermissionOverrideRecord[],
    sourceLabel: EffectivePermissionSource
  ) => {
    for (const key of ALL_CHANNEL_PERMISSION_KEYS) {
      let hasAllow = false;
      let hasDeny = false;
      for (const row of rows) {
        const state = row.overrides?.[key];
        if (state === 'deny') hasDeny = true;
        else if (state === 'allow') hasAllow = true;
      }
      if (hasDeny) {
        permissions[key] = false;
        sources[key] = sourceLabel;
      } else if (hasAllow) {
        permissions[key] = true;
        sources[key] = sourceLabel;
      }
    }
  };

  // Helper: applies member-specific override (explicit deny or allow)
  const applyMemberOverrides = (rows: ChannelPermissionOverrideRecord[]) => {
    for (const row of rows) {
      for (const key of ALL_CHANNEL_PERMISSION_KEYS) {
        const state = row.overrides?.[key];
        if (state === 'deny') {
          permissions[key] = false;
          sources[key] = 'member_override';
        } else if (state === 'allow') {
          permissions[key] = true;
          sources[key] = 'member_override';
        }
      }
    }
  };

  const roleSet = new Set(params.roleSlugs.map((r) => r.toLowerCase()));
  const catId = params.category?.id ?? params.channel?.category_id ?? null;
  const chId = params.channel?.id ?? null;

  // 4. Category role overrides
  if (catId) {
    const catRoleRows = params.overrides.filter(
      (o) =>
        o.target_type === 'category' &&
        o.target_id === catId &&
        o.subject_type === 'role' &&
        roleSet.has(o.subject_id.toLowerCase())
    );
    applyRoleOverrides(catRoleRows, 'category_override');
  }

  // 5. Channel role overrides
  if (chId) {
    const chRoleRows = params.overrides.filter(
      (o) =>
        o.target_type === 'channel' &&
        o.target_id === chId &&
        o.subject_type === 'role' &&
        roleSet.has(o.subject_id.toLowerCase())
    );
    applyRoleOverrides(chRoleRows, 'channel_role_override');
  }

  // 6. Member-specific overrides (category first, then channel so channel member override wins)
  if (catId) {
    const catMemRows = params.overrides.filter(
      (o) =>
        o.target_type === 'category' &&
        o.target_id === catId &&
        o.subject_type === 'member' &&
        o.subject_id === params.userId
    );
    applyMemberOverrides(catMemRows);
  }
  if (chId) {
    const chMemRows = params.overrides.filter(
      (o) =>
        o.target_type === 'channel' &&
        o.target_id === chId &&
        o.subject_type === 'member' &&
        o.subject_id === params.userId
    );
    applyMemberOverrides(chMemRows);
  }

  return { permissions, sources };
}

export function sanitizeOverrideMap(
  input: unknown
): ChannelPermissionOverridesMap {
  const clean: ChannelPermissionOverridesMap = {};
  if (!input || typeof input !== 'object') return clean;
  const obj = input as Record<string, unknown>;
  for (const key of ALL_CHANNEL_PERMISSION_KEYS) {
    const val = obj[key];
    if (val === 'allow' || val === 'deny') {
      clean[key] = val;
    }
  }
  return clean;
}
