export type PermissionCategoryCode =
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | '11'
  | '12'
  | '13'
  | '14'
  | '15'
  | '16'
  | '17'
  | '18'
  | '19'
  | '20';

export interface PermissionDefinition {
  key: string;
  label: string;
  description: string;
  category: string;
  categoryCode: PermissionCategoryCode;
}

export const ROLE_PERMISSION_CATEGORIES: Array<{
  code: PermissionCategoryCode;
  name: string;
  description: string;
}> = [
  {
    code: '1',
    name: '1. User Management',
    description: 'View user accounts, restrict/suspend users, issue bans/mutes, and manage account states.',
  },
  {
    code: '2',
    name: '2. Chat Management',
    description: 'View direct conversations, freeze threads, and enforce chat messaging policies.',
  },
  {
    code: '3',
    name: '3. Group Management',
    description: 'Inspect groups, edit group settings, moderate group bans, and manage communities.',
  },
  {
    code: '4',
    name: '4. Channel Management',
    description: 'Create, edit, archive, and set permissions or slowmode for group channels.',
  },
  {
    code: '5',
    name: '5. Message Moderation',
    description: 'Review flagged messages, remove policy violations, and configure auto-moderation.',
  },
  {
    code: '6',
    name: '6. Friend Management',
    description: 'Inspect friendships, resolve abusive friend requests, and reset pending requests.',
  },
  {
    code: '7',
    name: '7. Coin Management',
    description: 'View balances/ledgers, give or deduct coins, manage shop items, and view coin reports.',
  },
  {
    code: '8',
    name: '8. Media Management',
    description: 'Inspect uploaded media inventory, delete violating media, and adjust media rules.',
  },
  {
    code: '9',
    name: '9. File Management',
    description: 'Inspect file attachments, purge unsafe files, and adjust upload size/extension limits.',
  },
  {
    code: '10',
    name: '10. Role Management',
    description: 'View, create, duplicate, edit, delete, and assign RBAC permission roles.',
  },
  {
    code: '11',
    name: '11. Staff Management',
    description: 'Grant or revoke verified Staff Team badges and manage staff directory access.',
  },
  {
    code: '12',
    name: '12. Custom Tag Management',
    description: 'Create custom decorative tags and assign built-in or custom display tags to users.',
  },
  {
    code: '13',
    name: '13. Owner Panel Access',
    description: 'Access Owner Control Panel dashboard and manage delegated custom admin panels.',
  },
  {
    code: '14',
    name: '14. Application Settings',
    description: 'Manage global Owner Settings, app identity, registration, discovery, and feature flags.',
  },
  {
    code: '15',
    name: '15. Security Management',
    description: 'Inspect security logs and configure ban locks, rate limits, and email verification.',
  },
  {
    code: '16',
    name: '16. System Monitoring',
    description: 'Monitor system health, latency, database tables, integrations, and activity logs.',
  },
  {
    code: '17',
    name: '17. Analytics',
    description: 'View user growth, active conversations, retention, and coin circulation analytics.',
  },
  {
    code: '18',
    name: '18. Reports',
    description: 'View, investigate, resolve, and export user, message, and group safety reports.',
  },
  {
    code: '19',
    name: '19. Maintenance',
    description: 'Toggle maintenance mode, read-only lockdown, and view or trigger metadata backups.',
  },
  {
    code: '20',
    name: '20. Notification Management',
    description: 'Publish announcements, manage push settings, and send targeted/global notifications.',
  },
];

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  // 1. User Management
  { key: 'users.view', label: 'View Users', description: 'List and search FLICK CHAT user accounts and status.', category: '1. User Management', categoryCode: '1' },
  { key: 'users.moderate', label: 'Moderate Users', description: 'Restrict or restore ordinary user capabilities.', category: '1. User Management', categoryCode: '1' },
  { key: 'users.suspend', label: 'Suspend Accounts', description: 'Suspend and restore user accounts.', category: '1. User Management', categoryCode: '1' },
  { key: 'users.ban', label: 'Ban / Unban Users', description: 'Issue permanent or temporary platform bans and lift bans.', category: '1. User Management', categoryCode: '1' },
  { key: 'users.mute', label: 'Mute / Unmute Users', description: 'Issue temporary or permanent messaging mutes.', category: '1. User Management', categoryCode: '1' },

  // 2. Chat Management
  { key: 'chats.view', label: 'View Chats', description: 'View DM and conversation metadata and safety state.', category: '2. Chat Management', categoryCode: '2' },
  { key: 'chats.manage', label: 'Manage Chats', description: 'Lock, freeze, or archive abusive conversation threads.', category: '2. Chat Management', categoryCode: '2' },

  // 3. Group Management
  { key: 'groups.view', label: 'View Groups', description: 'Inspect group servers, member counts, and metadata.', category: '3. Group Management', categoryCode: '3' },
  { key: 'groups.manage', label: 'Manage Groups', description: 'Edit group status, moderation lock, or ownership transfer.', category: '3. Group Management', categoryCode: '3' },
  { key: 'groups.moderate', label: 'Moderate Group Bans', description: 'Review and clear group-level bans or abuse incidents.', category: '3. Group Management', categoryCode: '3' },

  // 4. Channel Management
  { key: 'channels.view', label: 'View Channels', description: 'Inspect group channels, slowmode, and access restrictions.', category: '4. Channel Management', categoryCode: '4' },
  { key: 'channels.manage', label: 'Manage Channels', description: 'Create, archive, lock, or reconfigure group channels.', category: '4. Channel Management', categoryCode: '4' },

  // 5. Message Moderation
  { key: 'messages.moderate', label: 'Moderate Messages', description: 'Review flagged messages and inspect moderation queues.', category: '5. Message Moderation', categoryCode: '5' },
  { key: 'messages.delete', label: 'Delete Messages', description: 'Remove or tombstone violating messages across conversations.', category: '5. Message Moderation', categoryCode: '5' },

  // 6. Friend Management
  { key: 'friends.view', label: 'View Friendships', description: 'Inspect friendship links and pending friend requests.', category: '6. Friend Management', categoryCode: '6' },
  { key: 'friends.manage', label: 'Manage Friendships', description: 'Clear stale requests, reset blocks, and resolve friend abuse.', category: '6. Friend Management', categoryCode: '6' },

  // 7. Coin Management
  { key: 'economy.view', label: 'View Coin Economy', description: 'Inspect user coin & shard balances and ledgers.', category: '7. Coin Management', categoryCode: '7' },
  { key: 'economy.grant', label: 'Give & Deduct Coins / Shards', description: 'Credit or deduct user coins and grant Shards safely.', category: '7. Coin Management', categoryCode: '7' },
  { key: 'transactions.view', label: 'View Coin Transactions', description: 'Inspect immutable coin/shard transaction history & reports.', category: '7. Coin Management', categoryCode: '7' },
  { key: 'shop.view', label: 'View Shop Catalog', description: 'Inspect decorations, effects, and pricing catalog.', category: '7. Coin Management', categoryCode: '7' },
  { key: 'shop.manage', label: 'Manage Shop Catalog', description: 'Create, edit, or toggle shop catalog items.', category: '7. Coin Management', categoryCode: '7' },
  { key: 'shard_plans.manage', label: 'Manage Shard Plans', description: 'Update regional shard subscription pricing.', category: '7. Coin Management', categoryCode: '7' },
  { key: 'subscriptions.view', label: 'View Subscriptions', description: 'Inspect active Shard memberships.', category: '7. Coin Management', categoryCode: '7' },

  // 8. Media Management
  { key: 'media.view', label: 'View Media Inventory', description: 'Inspect uploaded media metadata, storage paths, and sizes.', category: '8. Media Management', categoryCode: '8' },
  { key: 'media.delete', label: 'Delete Abusive Media', description: 'Purge violating media objects and detach expired links.', category: '8. Media Management', categoryCode: '8' },
  { key: 'media.manage', label: 'Manage Media Policies', description: 'Configure allowed media formats and video caching policies.', category: '8. Media Management', categoryCode: '8' },

  // 9. File Management
  { key: 'files.view', label: 'View Uploaded Files', description: 'Inspect document/archive attachments and quota usage.', category: '9. File Management', categoryCode: '9' },
  { key: 'files.manage', label: 'Manage File Policies & Purge', description: 'Configure max file sizes, blocked extensions, and purge files.', category: '9. File Management', categoryCode: '9' },

  // 10. Role Management
  { key: 'roles.view', label: 'View Roles', description: 'Inspect RBAC roles and full 20-category permission matrices.', category: '10. Role Management', categoryCode: '10' },
  { key: 'roles.manage', label: 'Manage Roles', description: 'Create, edit, duplicate, and delete non-protected roles.', category: '10. Role Management', categoryCode: '10' },
  { key: 'users.assign_roles', label: 'Assign User Roles', description: 'Assign, modify, or remove RBAC roles on user accounts.', category: '10. Role Management', categoryCode: '10' },

  // 11. Staff Management
  { key: 'staff.view', label: 'View Staff Directory', description: 'Inspect verified Staff Team roster and assigned staff roles.', category: '11. Staff Management', categoryCode: '11' },
  { key: 'users.staff_badge', label: 'Manage Staff Team Badge', description: 'Grant or revoke verified Staff Team status and badge.', category: '11. Staff Management', categoryCode: '11' },

  // 12. Custom Tag Management
  { key: 'tags.view', label: 'View Custom & Built-in Tags', description: 'Inspect saved custom tags and user decorative display tags.', category: '12. Custom Tag Management', categoryCode: '12' },
  { key: 'tags.manage', label: 'Create & Assign Custom Tags', description: 'Create, customize, delete, and assign decorative tags to users.', category: '12. Custom Tag Management', categoryCode: '12' },

  // 13. Owner Panel Access
  { key: 'dashboard.view', label: 'Access Owner Dashboard', description: 'Access live Owner Control Panel overview & key metrics.', category: '13. Owner Panel Access', categoryCode: '13' },
  { key: 'panels.view', label: 'View Admin Panels', description: 'Inspect scoped custom admin panels.', category: '13. Owner Panel Access', categoryCode: '13' },
  { key: 'panels.manage', label: 'Manage Admin Panels', description: 'Create and update custom admin panels.', category: '13. Owner Panel Access', categoryCode: '13' },

  // 14. Application Settings
  { key: 'app_mgmt.view', label: 'View App Configuration', description: 'View application settings, registration, and feature flags.', category: '14. Application Settings', categoryCode: '14' },
  { key: 'app_mgmt.manage', label: 'Manage App Configuration', description: 'Toggle registration, discovery, and core app behavior.', category: '14. Application Settings', categoryCode: '14' },
  { key: 'owner_settings.manage', label: 'Manage Owner Settings & History', description: 'Edit all Owner Settings sections, restore defaults, and view change history.', category: '14. Application Settings', categoryCode: '14' },
  { key: 'feature_flags.manage', label: 'Manage Feature Flags', description: 'Enable or disable live application feature flags.', category: '14. Application Settings', categoryCode: '14' },

  // 15. Security Management
  { key: 'security_logs.view', label: 'View Security Logs', description: 'Inspect RBAC denials, ban locks, and security alerts.', category: '15. Security Management', categoryCode: '15' },
  { key: 'security_settings.manage', label: 'Manage Security Settings', description: 'Configure ban locks, verification rules, and rate limits.', category: '15. Security Management', categoryCode: '15' },
  { key: 'audit.view', label: 'View Audit Trail', description: 'Inspect immutable append-only admin audit records.', category: '15. Security Management', categoryCode: '15' },

  // 16. System Monitoring
  { key: 'health.view', label: 'View System Health', description: 'Monitor backend uptime, memory, and database latency.', category: '16. System Monitoring', categoryCode: '16' },
  { key: 'performance.view', label: 'View Performance Metrics', description: 'Monitor API response latency, error rate, and realtime load.', category: '16. System Monitoring', categoryCode: '16' },
  { key: 'integrations.view', label: 'View Integrations', description: 'Inspect Firebase, Supabase, Agora, and Unity statuses.', category: '16. System Monitoring', categoryCode: '16' },
  { key: 'database.view', label: 'View Database Status', description: 'Inspect table availability and approximate row counts.', category: '16. System Monitoring', categoryCode: '16' },
  { key: 'logs.view', label: 'View Activity & App Logs', description: 'Inspect sanitized operational activity and server logs.', category: '16. System Monitoring', categoryCode: '16' },
  { key: 'logs.export', label: 'Export Logs', description: 'Download sanitized CSV log archives.', category: '16. System Monitoring', categoryCode: '16' },

  // 17. Analytics
  { key: 'analytics.view', label: 'View Analytics Dashboard', description: 'Access live growth, messaging volume, and coin economy metrics.', category: '17. Analytics', categoryCode: '17' },
  { key: 'analytics.export', label: 'Export Analytics Summaries', description: 'Export non-sensitive platform growth and engagement reports.', category: '17. Analytics', categoryCode: '17' },

  // 18. Reports
  { key: 'reports.view', label: 'View Reports', description: 'Inspect user, message, and group abuse reports.', category: '18. Reports', categoryCode: '18' },
  { key: 'reports.manage', label: 'Resolve Reports', description: 'Dismiss, escalate, or action reported content and accounts.', category: '18. Reports', categoryCode: '18' },

  // 19. Maintenance
  { key: 'maintenance.manage', label: 'Manage Maintenance Mode', description: 'Enable/disable maintenance mode, read-only mode, and emergency lockdown.', category: '19. Maintenance', categoryCode: '19' },
  { key: 'backups.view', label: 'View & Trigger Backups', description: 'View and create metadata backup snapshots.', category: '19. Maintenance', categoryCode: '19' },

  // 20. Notification Management
  { key: 'announcements.view', label: 'View Announcements', description: 'View global announcements.', category: '20. Notification Management', categoryCode: '20' },
  { key: 'announcements.manage', label: 'Manage Announcements', description: 'Publish, toggle, or remove global announcements.', category: '20. Notification Management', categoryCode: '20' },
  { key: 'notifications.send', label: 'Send Notifications', description: 'Dispatch platform-wide or targeted system alerts.', category: '20. Notification Management', categoryCode: '20' },
];

export const PERMISSION_CATALOG_BY_CATEGORY: Record<string, string[]> = PERMISSION_DEFINITIONS.reduce<
  Record<string, string[]>
>((acc, def) => {
  if (!acc[def.category]) acc[def.category] = [];
  acc[def.category].push(def.key);
  return acc;
}, {});

export interface PlatformOwnerSettings {
  application: {
    appName: string;
    registrationEnabled: boolean;
    maintenanceMode: boolean;
    maintenanceMessage: string;
    announcementEnabled: boolean;
    announcementBanner: string;
    publicDiscoveryEnabled: boolean;
  };
  chat: {
    slowModeSeconds: number;
    maxMessageLength: number;
    readReceiptsEnabled: boolean;
    typingIndicatorsEnabled: boolean;
    messageEditsEnabled: boolean;
    voiceMessagesEnabled: boolean;
    imageAttachmentsEnabled: boolean;
    videoAttachmentsEnabled: boolean;
    documentAttachmentsEnabled: boolean;
  };
  messageModeration: {
    autoModerationEnabled: boolean;
    profanityFilterEnabled: boolean;
    linkFilteringEnabled: boolean;
    maxMentionsPerMessage: number;
    reportAutoHideThreshold: number;
  };
  uploadLimits: {
    freeMaxMb: number;
    basicMaxMb: number;
    shardsMaxMb: number;
    maxFilesPerBatch: number;
    blockedExtensions: string;
  };
  media: {
    mediaPickerEnabled: boolean;
    autoPlayVideos: boolean;
    videoThumbnailsEnabled: boolean;
    externalEmbedsEnabled: boolean;
    allowCustomGifs: boolean;
    maxConcurrentUploads: number;
  };
  friendRequests: {
    friendRequestsEnabled: boolean;
    maxPendingOutgoing: number;
    autoBlockSpamRequests: boolean;
    requireUsernameSearch: boolean;
  };
  group: {
    groupCreationEnabled: boolean;
    maxGroupsPerUser: number;
    defaultMemberLimit: number;
    groupInviteLinksEnabled: boolean;
    groupDiscoveryEnabled: boolean;
  };
  coins: {
    coinsEnabled: boolean;
    dailyClaimEnabled: boolean;
    dailyLoginBonusAmount: number;
    dailyTaskRewardAmount: number;
    maxAdminGrantAmount: number;
    maxAdminDeductAmount: number;
    allowNegativeBalance: boolean;
    leaderboardEnabled: boolean;
    showCoinBalanceInHeader: boolean;
    requireReasonForAdjustment: boolean;
  };
  staff: {
    staffBadgeEnabled: boolean;
    staffBadgeLabel: string;
    staffCanModerateChats: boolean;
    staffCanIssueMutes: boolean;
    staffCanIssueTempBans: boolean;
  };
  role: {
    customRolesEnabled: boolean;
    maxRolesCount: number;
    requireConfirmOnRoleChange: boolean;
    strictHierarchyCheck: boolean;
  };
  security: {
    enforceGlobalBanLock: boolean;
    requireVerifiedEmailForAdmin: boolean;
    sessionTimeoutMinutes: number;
    rateLimitRequestsPerMinute: number;
    logSecurityEvents: boolean;
  };
  notifications: {
    pushNotificationsEnabled: boolean;
    dmPushEnabled: boolean;
    groupMentionPushEnabled: boolean;
    announcementPushEnabled: boolean;
  };
  maintenance: {
    readOnlyMode: boolean;
    disableNewUploadsDuringMaintenance: boolean;
    disableCallsDuringMaintenance: boolean;
    emergencyLockdown: boolean;
  };
  performance: {
    monitoringEnabled: boolean;
    realtimePresenceBroadcast: boolean;
    queryCacheTtlSeconds: number;
    messagePageSize: number;
  };
}

export const DEFAULT_PLATFORM_OWNER_SETTINGS: PlatformOwnerSettings = {
  application: {
    appName: 'FLICK CHAT',
    registrationEnabled: true,
    maintenanceMode: false,
    maintenanceMessage: 'FLICK CHAT is undergoing scheduled maintenance.',
    announcementEnabled: false,
    announcementBanner: '',
    publicDiscoveryEnabled: true,
  },
  chat: {
    slowModeSeconds: 0,
    maxMessageLength: 4000,
    readReceiptsEnabled: true,
    typingIndicatorsEnabled: true,
    messageEditsEnabled: true,
    voiceMessagesEnabled: true,
    imageAttachmentsEnabled: true,
    videoAttachmentsEnabled: true,
    documentAttachmentsEnabled: true,
  },
  messageModeration: {
    autoModerationEnabled: true,
    profanityFilterEnabled: false,
    linkFilteringEnabled: false,
    maxMentionsPerMessage: 15,
    reportAutoHideThreshold: 5,
  },
  uploadLimits: {
    freeMaxMb: 100,
    basicMaxMb: 550,
    shardsMaxMb: 2048,
    maxFilesPerBatch: 10,
    blockedExtensions: '.exe,.bat,.cmd,.msi,.scr,.ps1,.sh',
  },
  media: {
    mediaPickerEnabled: true,
    autoPlayVideos: true,
    videoThumbnailsEnabled: true,
    externalEmbedsEnabled: true,
    allowCustomGifs: true,
    maxConcurrentUploads: 3,
  },
  friendRequests: {
    friendRequestsEnabled: true,
    maxPendingOutgoing: 50,
    autoBlockSpamRequests: true,
    requireUsernameSearch: false,
  },
  group: {
    groupCreationEnabled: true,
    maxGroupsPerUser: 50,
    defaultMemberLimit: 250,
    groupInviteLinksEnabled: true,
    groupDiscoveryEnabled: true,
  },
  coins: {
    coinsEnabled: true,
    dailyClaimEnabled: true,
    dailyLoginBonusAmount: 100,
    dailyTaskRewardAmount: 250,
    maxAdminGrantAmount: 100000,
    maxAdminDeductAmount: 100000,
    allowNegativeBalance: false,
    leaderboardEnabled: true,
    showCoinBalanceInHeader: true,
    requireReasonForAdjustment: true,
  },
  staff: {
    staffBadgeEnabled: true,
    staffBadgeLabel: 'STAFF TEAM',
    staffCanModerateChats: true,
    staffCanIssueMutes: true,
    staffCanIssueTempBans: false,
  },
  role: {
    customRolesEnabled: true,
    maxRolesCount: 50,
    requireConfirmOnRoleChange: true,
    strictHierarchyCheck: true,
  },
  security: {
    enforceGlobalBanLock: true,
    requireVerifiedEmailForAdmin: true,
    sessionTimeoutMinutes: 1440,
    rateLimitRequestsPerMinute: 120,
    logSecurityEvents: true,
  },
  notifications: {
    pushNotificationsEnabled: true,
    dmPushEnabled: true,
    groupMentionPushEnabled: true,
    announcementPushEnabled: true,
  },
  maintenance: {
    readOnlyMode: false,
    disableNewUploadsDuringMaintenance: true,
    disableCallsDuringMaintenance: false,
    emergencyLockdown: false,
  },
  performance: {
    monitoringEnabled: true,
    realtimePresenceBroadcast: true,
    queryCacheTtlSeconds: 60,
    messagePageSize: 40,
  },
};

export function mergePlatformOwnerSettings(
  raw: unknown,
  fallback: PlatformOwnerSettings = DEFAULT_PLATFORM_OWNER_SETTINGS
): PlatformOwnerSettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const result = {} as PlatformOwnerSettings;
  for (const section of Object.keys(fallback) as Array<keyof PlatformOwnerSettings>) {
    const defSection = fallback[section] as Record<string, unknown>;
    const rawSection =
      src[section] && typeof src[section] === 'object'
        ? (src[section] as Record<string, unknown>)
        : {};
    const mergedSection: Record<string, unknown> = {};
    for (const [key, defVal] of Object.entries(defSection)) {
      const candidate = rawSection[key];
      if (typeof defVal === 'boolean') {
        mergedSection[key] = typeof candidate === 'boolean' ? candidate : defVal;
      } else if (typeof defVal === 'number') {
        mergedSection[key] =
          typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0
            ? Math.min(candidate, 10_000_000)
            : defVal;
      } else if (typeof defVal === 'string') {
        mergedSection[key] = typeof candidate === 'string' ? candidate.slice(0, 500) : defVal;
      }
    }
    (result as any)[section] = mergedSection;
  }
  return result;
}
