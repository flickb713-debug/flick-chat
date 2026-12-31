export type PermissionCategoryId =
  | 'GENERAL'
  | 'MEMBERS'
  | 'MESSAGES'
  | 'VOICE'
  | 'ADVANCED';

export type CanonicalPermissionKey =
  // GENERAL
  | 'view_channels'
  | 'manage_channels'
  | 'manage_group_settings'
  | 'manage_roles'
  | 'view_audit_log'
  // MEMBERS
  | 'manage_members'
  | 'kick_members'
  | 'ban_members'
  | 'mute_members'
  | 'change_nicknames'
  // MESSAGES
  | 'send_messages'
  | 'read_messages'
  | 'edit_messages'
  | 'delete_messages'
  | 'attach_files'
  | 'embed_links'
  | 'add_reactions'
  | 'use_emojis'
  | 'create_polls'
  | 'manage_polls'
  // VOICE
  | 'connect_voice'
  | 'speak_voice'
  | 'voice_mute_members'
  | 'voice_deafen_members'
  | 'voice_move_members'
  // ADVANCED
  | 'administrator'
  | 'manage_webhooks'
  | 'mention_everyone'
  | 'invite_members'
  | 'manage_events';

export interface PermissionDefinition {
  key: CanonicalPermissionKey;
  label: string;
  description: string;
  category: PermissionCategoryId;
  dangerous?: boolean;
}

export const PERMISSION_CATEGORIES: PermissionCategoryId[] = [
  'GENERAL',
  'MEMBERS',
  'MESSAGES',
  'VOICE',
  'ADVANCED',
];

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  // GENERAL
  {
    key: 'view_channels',
    label: 'View Channels',
    description: 'View text, media, and voice channels in this group.',
    category: 'GENERAL',
  },
  {
    key: 'manage_channels',
    label: 'Manage Channels',
    description: 'Create, edit, reorder, lock, and delete channels.',
    category: 'GENERAL',
  },
  {
    key: 'manage_group_settings',
    label: 'Manage Group',
    description: 'Edit group name, icon, banner, privacy, and server settings.',
    category: 'GENERAL',
  },
  {
    key: 'manage_roles',
    label: 'Manage Roles',
    description: 'Create, edit, reorder, and delete roles below your rank.',
    category: 'GENERAL',
  },
  {
    key: 'view_audit_log',
    label: 'View Audit Log',
    description: 'Review moderation actions, role changes, and system history.',
    category: 'GENERAL',
  },

  // MEMBERS
  {
    key: 'manage_members',
    label: 'Manage Members',
    description: 'Approve join requests and manage member profiles.',
    category: 'MEMBERS',
  },
  {
    key: 'kick_members',
    label: 'Kick Members',
    description: 'Remove disruptive members from the group.',
    category: 'MEMBERS',
  },
  {
    key: 'ban_members',
    label: 'Ban Members',
    description: 'Permanently ban and unban users from joining the group.',
    category: 'MEMBERS',
    dangerous: true,
  },
  {
    key: 'mute_members',
    label: 'Timeout Members',
    description: 'Temporarily mute members from sending messages.',
    category: 'MEMBERS',
  },
  {
    key: 'change_nicknames',
    label: 'Change Nicknames',
    description: 'Update member nicknames shown inside this group.',
    category: 'MEMBERS',
  },

  // MESSAGES
  {
    key: 'send_messages',
    label: 'Send Messages',
    description: 'Post text messages inside unlocked channels.',
    category: 'MESSAGES',
  },
  {
    key: 'read_messages',
    label: 'Read Messages',
    description: 'Read current and previous message history in channels.',
    category: 'MESSAGES',
  },
  {
    key: 'edit_messages',
    label: 'Edit Messages',
    description: 'Edit your own sent messages in channels.',
    category: 'MESSAGES',
  },
  {
    key: 'delete_messages',
    label: 'Delete Messages',
    description: 'Delete messages posted by other members.',
    category: 'MESSAGES',
  },
  {
    key: 'attach_files',
    label: 'Attach Files',
    description: 'Upload photos, videos, documents, and voice notes.',
    category: 'MESSAGES',
  },
  {
    key: 'embed_links',
    label: 'Embed Links',
    description: 'Share clickable links and rich web previews.',
    category: 'MESSAGES',
  },
  {
    key: 'add_reactions',
    label: 'Add Reactions',
    description: 'React to messages with emoji reactions.',
    category: 'MESSAGES',
  },
  {
    key: 'use_emojis',
    label: 'Use Emojis',
    description: 'Use standard emojis, custom group emojis, and stickers.',
    category: 'MESSAGES',
  },
  {
    key: 'create_polls',
    label: 'Create Polls',
    description: 'Create and publish interactive polls inside server channels.',
    category: 'MESSAGES',
  },
  {
    key: 'manage_polls',
    label: 'Manage Polls',
    description: 'Close or delete polls posted by other members.',
    category: 'MESSAGES',
  },

  // VOICE
  {
    key: 'connect_voice',
    label: 'Connect',
    description: 'Join active voice channels and group voice rooms.',
    category: 'VOICE',
  },
  {
    key: 'speak_voice',
    label: 'Speak',
    description: 'Use your microphone and talk inside voice channels.',
    category: 'VOICE',
  },
  {
    key: 'voice_mute_members',
    label: 'Mute Members',
    description: 'Server-mute members inside voice rooms.',
    category: 'VOICE',
  },
  {
    key: 'voice_deafen_members',
    label: 'Deafen Members',
    description: 'Server-deafen members inside voice rooms.',
    category: 'VOICE',
  },
  {
    key: 'voice_move_members',
    label: 'Move Members',
    description: 'Move connected members between voice channels.',
    category: 'VOICE',
  },

  // ADVANCED
  {
    key: 'administrator',
    label: 'Administrator',
    description: 'Grants all permissions and bypasses channel restrictions.',
    category: 'ADVANCED',
    dangerous: true,
  },
  {
    key: 'manage_webhooks',
    label: 'Manage Webhooks',
    description: 'Create and manage external integrations and webhooks.',
    category: 'ADVANCED',
  },
  {
    key: 'mention_everyone',
    label: 'Mention Everyone',
    description: 'Use @everyone to notify all members in a channel.',
    category: 'ADVANCED',
  },
  {
    key: 'invite_members',
    label: 'Create Invites',
    description: 'Generate invite links to bring new members into the group.',
    category: 'ADVANCED',
  },
  {
    key: 'manage_events',
    label: 'Manage Events',
    description: 'Create, update, and host group community events.',
    category: 'ADVANCED',
  },
];

export const ALL_CANONICAL_PERMISSION_KEYS: CanonicalPermissionKey[] = PERMISSION_CATALOG.map(
  (p) => p.key
);

export type RoleTemplateId = 'member' | 'moderation' | 'staff' | 'owner';

export interface RoleTemplateDef {
  id: RoleTemplateId;
  name: string;
  tagline: string;
  defaultColor: string;
  permissions: Partial<Record<CanonicalPermissionKey, boolean>>;
}

export const ROLE_TEMPLATES: RoleTemplateDef[] = [
  {
    id: 'member',
    name: 'Member',
    tagline: 'Standard participation with chat, reactions, and voice access.',
    defaultColor: '#A3A3A3',
    permissions: {
      view_channels: true,
      send_messages: true,
      read_messages: true,
      edit_messages: true,
      attach_files: true,
      embed_links: true,
      add_reactions: true,
      use_emojis: true,
      create_polls: true,
      connect_voice: true,
      speak_voice: true,
      invite_members: true,
    },
  },
  {
    id: 'moderation',
    name: 'Moderation',
    tagline: 'Keep channels clean with message deletion, timeouts, kicks, and audit logs.',
    defaultColor: '#FFFFFF',
    permissions: {
      view_channels: true,
      view_audit_log: true,
      manage_members: true,
      kick_members: true,
      ban_members: true,
      mute_members: true,
      change_nicknames: true,
      send_messages: true,
      read_messages: true,
      edit_messages: true,
      delete_messages: true,
      attach_files: true,
      embed_links: true,
      add_reactions: true,
      use_emojis: true,
      create_polls: true,
      manage_polls: true,
      connect_voice: true,
      speak_voice: true,
      voice_mute_members: true,
      voice_deafen_members: true,
      voice_move_members: true,
      invite_members: true,
      mention_everyone: true,
    },
  },
  {
    id: 'staff',
    name: 'Staff',
    tagline: 'Coordinate community events, channels, invites, and announcements.',
    defaultColor: '#E5E5E5',
    permissions: {
      view_channels: true,
      manage_channels: true,
      view_audit_log: true,
      manage_members: true,
      mute_members: true,
      change_nicknames: true,
      send_messages: true,
      read_messages: true,
      edit_messages: true,
      delete_messages: true,
      attach_files: true,
      embed_links: true,
      add_reactions: true,
      use_emojis: true,
      create_polls: true,
      manage_polls: true,
      connect_voice: true,
      speak_voice: true,
      voice_mute_members: true,
      mention_everyone: true,
      invite_members: true,
      manage_events: true,
    },
  },
  {
    id: 'owner',
    name: 'Owner',
    tagline: 'Full group control across settings, roles, channels, and administration.',
    defaultColor: '#FFFFFF',
    permissions: Object.fromEntries(
      ALL_CANONICAL_PERMISSION_KEYS.map((k) => [k, true])
    ) as Record<CanonicalPermissionKey, boolean>,
  },
];

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(hex.trim());
}

export function normalizeHexColor(hex: string, fallback = '#FFFFFF'): string {
  const cleaned = hex.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  if (/^[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return fallback;
}

export function isEveryoneRole(role?: { slug?: string | null; name?: string | null } | null): boolean {
  if (!role) return false;
  const slug = String(role.slug ?? '').trim().toLowerCase();
  const name = String(role.name ?? '').trim().toLowerCase();
  return slug === 'member' || slug === 'everyone' || slug === '@everyone' || name === '@everyone';
}

export function formatRoleDisplayName(role?: { slug?: string | null; name?: string | null } | null): string {
  if (!role) return '@everyone';
  if (isEveryoneRole(role)) return '@everyone';
  return role.name || role.slug || 'Role';
}

export function buildAllPermissionsValue(enabled: boolean): Record<CanonicalPermissionKey, boolean> {
  return Object.fromEntries(
    ALL_CANONICAL_PERMISSION_KEYS.map((k) => [k, enabled])
  ) as Record<CanonicalPermissionKey, boolean>;
}

/**
 * Counts how many members hold a given role accurately from real conversation_members rows.
 * - @everyone ('member' / 'everyone') counts ALL members in the group.
 * - System roles ('owner', 'admin', 'moderator', 'staff') count matching member.role rows.
 * - Custom roles count matching custom_role_id OR additional_role_ids entries.
 */
export function computeRealRoleMemberCounts(
  roles: Array<{ id: string; slug: string; name: string; is_system?: boolean }>,
  members: Array<{
    user_id: string;
    role: string;
    custom_role_id?: string | null;
    additional_role_ids?: string[] | null;
  }>
): Record<string, number> {
  const counts: Record<string, number> = {};
  const totalMembers = members.length;

  for (const r of roles) {
    if (isEveryoneRole(r)) {
      counts[r.id] = totalMembers;
      continue;
    }
    const slugLower = String(r.slug ?? '').toLowerCase();
    let count = 0;
    for (const m of members) {
      const mRole = String(m.role ?? '').toLowerCase();
      const hasPrimaryCustom = m.custom_role_id === r.id;
      const hasAdditional =
        Array.isArray(m.additional_role_ids) && m.additional_role_ids.includes(r.id);
      const hasSystemMatch = Boolean(r.is_system && mRole === slugLower);
      if (hasSystemMatch || hasPrimaryCustom || hasAdditional) {
        count += 1;
      }
    }
    counts[r.id] = count;
  }

  return counts;
}

const BASE_ROLE_AUTHORITY: Record<string, number> = {
  owner: 10000,
  admin: 8000,
  moderator: 6000,
  staff: 4000,
  member: 100,
};

/**
 * Computes effective numeric authority rank for a member across BOTH base roles
 * (`conversation_members.role`) AND assigned custom roles (`custom_role_id`, `additional_role_ids`),
 * ensuring moderators/managers assigned via custom roles properly outrank regular members.
 */
export function computeEffectiveAuthorityScore(
  member: {
    user_id?: string | null;
    role?: string | null;
    custom_role_id?: string | null;
    additional_role_ids?: string[] | null;
  },
  roles: Array<{
    id: string;
    slug?: string | null;
    name?: string | null;
    position?: number;
    permissions?: Record<string, boolean> | null;
  }>,
  groupCreatedBy?: string | null
): number {
  if (groupCreatedBy && member.user_id && member.user_id === groupCreatedBy) {
    return 10000;
  }
  const baseRole = String(member.role ?? 'member').toLowerCase().trim();
  if (baseRole === 'owner') {
    return 10000;
  }
  let score = BASE_ROLE_AUTHORITY[baseRole] ?? 100;

  const assignedIds = new Set<string>();
  if (member.custom_role_id) assignedIds.add(member.custom_role_id);
  if (Array.isArray(member.additional_role_ids)) {
    for (const rid of member.additional_role_ids) {
      if (rid) assignedIds.add(rid);
    }
  }

  for (const r of roles) {
    const isMatch = assignedIds.has(r.id) || (r.slug && r.slug.toLowerCase() === baseRole);
    if (!isMatch || isEveryoneRole(r)) continue;
    const perms = (r.permissions || {}) as Record<string, boolean>;
    if (perms.administrator) {
      score = Math.max(score, 8000);
    }
    const pos = typeof r.position === 'number' ? r.position : 50;
    const customBonus = 2000 + Math.max(0, 1000 - pos);
    score = Math.max(score, customBonus);
    if (perms.ban_members || perms.kick_members || perms.manage_roles || perms.manage_members) {
      score = Math.max(score, 5500 + Math.max(0, 500 - pos));
    }
  }

  return score;
}

export interface GroupedMemberBucket<TMember> {
  id: string;
  label: string;
  color: string;
  iconEmoji?: string | null;
  isHoistedRole: boolean;
  members: TMember[];
}

/**
 * Groups members by `display_separately = true` roles (hoisted roles, sorted by position),
 * followed by "Online Members" and "Members" / "Offline".
 */
export function groupMembersByDisplayRole<
  TMember extends {
    user_id: string;
    role?: string | null;
    custom_role_id?: string | null;
    additional_role_ids?: string[] | null;
    assigned_roles?: Array<{
      id: string;
      name: string;
      slug: string;
      color: string;
      icon_emoji?: string | null;
      display_separately?: boolean;
      position?: number;
    }>;
    profile?: { status?: string | null; display_name?: string | null } | null;
  },
  TRole extends {
    id: string;
    name: string;
    slug: string;
    color: string;
    icon_emoji?: string | null;
    display_separately?: boolean;
    position?: number;
  }
>(members: TMember[], roles: TRole[]): Array<GroupedMemberBucket<TMember>> {
  const hoistedRoles = [...roles]
    .filter((r) => Boolean(r.display_separately) && !isEveryoneRole(r))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  const assignedToHoist = new Set<string>();
  const buckets: Array<GroupedMemberBucket<TMember>> = [];

  for (const hr of hoistedRoles) {
    const matched = members.filter((m) => {
      if (assignedToHoist.has(m.user_id)) return false;
      const baseMatch = String(m.role ?? '').toLowerCase() === String(hr.slug ?? '').toLowerCase();
      const primaryMatch = m.custom_role_id === hr.id;
      const additionalMatch =
        Array.isArray(m.additional_role_ids) && m.additional_role_ids.includes(hr.id);
      const assignedMatch =
        Array.isArray(m.assigned_roles) && m.assigned_roles.some((ar) => ar.id === hr.id);
      return baseMatch || primaryMatch || additionalMatch || assignedMatch;
    });

    if (matched.length > 0) {
      matched.forEach((m) => assignedToHoist.add(m.user_id));
      buckets.push({
        id: `role:${hr.id}`,
        label: hr.name,
        color: hr.color || '#FFFFFF',
        iconEmoji: hr.icon_emoji || null,
        isHoistedRole: true,
        members: matched,
      });
    }
  }

  const remaining = members.filter((m) => !assignedToHoist.has(m.user_id));
  const onlineRemaining = remaining.filter((m) => m.profile?.status !== 'offline');
  const offlineRemaining = remaining.filter((m) => m.profile?.status === 'offline');

  if (onlineRemaining.length > 0) {
    buckets.push({
      id: 'online',
      label: 'Online',
      color: '#22C55E',
      isHoistedRole: false,
      members: onlineRemaining,
    });
  }

  if (offlineRemaining.length > 0) {
    buckets.push({
      id: 'offline',
      label: 'Members / Offline',
      color: '#737373',
      isHoistedRole: false,
      members: offlineRemaining,
    });
  }

  return buckets;
}

