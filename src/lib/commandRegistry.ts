/**
 * Single source of truth for Flick Chat commands.
 * Slash commands ("/") belong to Official Flick Chat Bot moderation/general/announcements/polls.
 * Economy commands ("?") are strictly separate and never mixed with "/".
 */

export type SlashCommandName = 'ban' | 'kick' | 'help' | 'announce' | 'poll';

export type EconomyCommandName =
  | 'balance'
  | 'daily'
  | 'weekly'
  | 'work'
  | 'beg'
  | 'deposit'
  | 'withdraw'
  | 'pay'
  | 'leaderboard'
  | 'shop'
  | 'inventory'
  | 'rob'
  | 'crime'
  | 'gamble';

export type CommandCategory =
  | 'Moderation'
  | 'General'
  | 'Announcements'
  | 'Polls'
  | 'Economy';

export interface SlashCommandDef {
  name: SlashCommandName;
  command: `/${SlashCommandName}`;
  usage: string;
  description: string;
  category: Exclude<CommandCategory, 'Economy'>;
  requiredPermissionLabel: string;
  defaultPermissionKey: string;
  botIdentity: 'FLICK CHAT OFFICIAL';
  defaultRequireConfirmation: boolean;
  opensInteractiveModal: boolean;
}

export interface EconomyCommandDef {
  name: EconomyCommandName;
  command: `?${EconomyCommandName}`;
  usage: string;
  description: string;
  category: 'Economy';
  requiredPermissionLabel: string;
}

export const SLASH_COMMAND_REGISTRY: readonly SlashCommandDef[] = [
  {
    name: 'ban',
    command: '/ban',
    usage: '/ban @user [reason]',
    description: 'Ban a member from this server with confirmation and audit log.',
    category: 'Moderation',
    requiredPermissionLabel: 'Ban Members',
    defaultPermissionKey: 'ban_members',
    botIdentity: 'FLICK CHAT OFFICIAL',
    defaultRequireConfirmation: true,
    opensInteractiveModal: true,
  },
  {
    name: 'kick',
    command: '/kick',
    usage: '/kick @user [reason]',
    description: 'Remove a member from this server with confirmation and audit log.',
    category: 'Moderation',
    requiredPermissionLabel: 'Kick Members',
    defaultPermissionKey: 'kick_members',
    botIdentity: 'FLICK CHAT OFFICIAL',
    defaultRequireConfirmation: true,
    opensInteractiveModal: true,
  },
  {
    name: 'help',
    command: '/help',
    usage: '/help',
    description: 'Browse all available bot and economy commands by category.',
    category: 'General',
    requiredPermissionLabel: 'Everyone',
    defaultPermissionKey: '',
    botIdentity: 'FLICK CHAT OFFICIAL',
    defaultRequireConfirmation: false,
    opensInteractiveModal: true,
  },
  {
    name: 'announce',
    command: '/announce',
    usage: '/announce [message]',
    description: 'Publish an official announcement with optional rich embed.',
    category: 'Announcements',
    requiredPermissionLabel: 'Manage Announcements',
    defaultPermissionKey: 'manage_announcements',
    botIdentity: 'FLICK CHAT OFFICIAL',
    defaultRequireConfirmation: false,
    opensInteractiveModal: true,
  },
  {
    name: 'poll',
    command: '/poll',
    usage: '/poll Question | Option A | Option B',
    description: 'Create a quick inline poll or launch the full Poll Creator.',
    category: 'Polls',
    requiredPermissionLabel: 'Everyone',
    defaultPermissionKey: '',
    botIdentity: 'FLICK CHAT OFFICIAL',
    defaultRequireConfirmation: false,
    opensInteractiveModal: true,
  },
] as const;

export const ECONOMY_COMMAND_REGISTRY: readonly EconomyCommandDef[] = [
  { name: 'balance', command: '?balance', usage: '?balance [@user]', description: 'Check your wallet and bank balance in this server.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'daily', command: '?daily', usage: '?daily', description: 'Claim your daily virtual credit reward.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'weekly', command: '?weekly', usage: '?weekly', description: 'Claim your weekly virtual credit reward.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'work', command: '?work', usage: '?work', description: 'Complete a quick shift to earn credits.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'beg', command: '?beg', usage: '?beg', description: 'Ask the server community for a small tip.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'deposit', command: '?deposit', usage: '?deposit <amount|all>', description: 'Move credits safely from your wallet to your bank.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'withdraw', command: '?withdraw', usage: '?withdraw <amount|all>', description: 'Withdraw credits from your bank to your wallet.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'pay', command: '?pay', usage: '?pay @user <amount>', description: 'Send virtual server credits to another member.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'leaderboard', command: '?leaderboard', usage: '?leaderboard', description: 'View the top credit holders in this server.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'shop', command: '?shop', usage: '?shop [buy <item>]', description: 'Browse or buy server items using virtual credits.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'inventory', command: '?inventory', usage: '?inventory', description: 'View server items you currently own.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'crime', command: '?crime', usage: '?crime', description: 'Attempt a risky virtual heist for bonus credits or a fine.', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'rob', command: '?rob', usage: '?rob @user', description: 'Try to steal virtual wallet credits from a member (when enabled).', category: 'Economy', requiredPermissionLabel: 'Everyone' },
  { name: 'gamble', command: '?gamble', usage: '?gamble <amount>', description: 'Coin-flip virtual server credits only (no real money).', category: 'Economy', requiredPermissionLabel: 'Everyone' },
] as const;

export const ALL_ECONOMY_COMMAND_NAMES: EconomyCommandName[] = ECONOMY_COMMAND_REGISTRY.map(
  (c) => c.name
);

export const SLASH_COMMAND_NAMES: SlashCommandName[] = SLASH_COMMAND_REGISTRY.map((c) => c.name);

export interface GroupCommandSetting {
  command_name: SlashCommandName;
  enabled: boolean;
  required_permission: string;
  allowed_role_ids: string[];
  restricted_channel_ids: string[];
  custom_response: string;
  logging_channel_id: string | null;
  require_confirmation: boolean;
  updated_at?: string;
}

export interface GroupEconomySettings {
  conversation_id: string;
  enabled: boolean;
  currency_name: string;
  currency_symbol: string;
  starting_balance: number;
  daily_reward: number;
  weekly_reward: number;
  work_reward_min: number;
  work_reward_max: number;
  beg_reward_min: number;
  beg_reward_max: number;
  crime_reward_min: number;
  crime_reward_max: number;
  daily_cooldown_seconds: number;
  weekly_cooldown_seconds: number;
  work_cooldown_seconds: number;
  beg_cooldown_seconds: number;
  rob_cooldown_seconds: number;
  crime_cooldown_seconds: number;
  gamble_cooldown_seconds: number;
  min_balance: number;
  max_balance: number;
  transfers_enabled: boolean;
  transfer_tax_percent: number;
  max_transfer_amount: number;
  shop_enabled: boolean;
  leaderboard_enabled: boolean;
  rob_enabled: boolean;
  crime_enabled: boolean;
  gamble_enabled: boolean;
  gamble_max_bet: number;
  enabled_commands: EconomyCommandName[];
  allowed_role_ids: string[];
  admin_role_ids: string[];
  restricted_channel_ids: string[];
  updated_at?: string;
}

export interface GroupEconomyShopItem {
  id: string;
  conversation_id: string;
  name: string;
  description: string;
  price: number;
  icon_emoji: string;
  stock: number | null;
  role_id: string | null;
  enabled: boolean;
  created_at?: string;
}

export interface GroupEconomyBalanceEntry {
  user_id: string;
  wallet: number;
  bank: number;
  total: number;
  username?: string;
  display_name?: string;
  avatar_url?: string | null;
}

export function buildDefaultCommandSetting(name: SlashCommandName): GroupCommandSetting {
  const def = SLASH_COMMAND_REGISTRY.find((c) => c.name === name)!;
  return {
    command_name: name,
    enabled: true,
    required_permission: def.defaultPermissionKey,
    allowed_role_ids: [],
    restricted_channel_ids: [],
    custom_response: '',
    logging_channel_id: null,
    require_confirmation: def.defaultRequireConfirmation,
  };
}

export function buildDefaultEconomySettings(conversationId: string): GroupEconomySettings {
  return {
    conversation_id: conversationId,
    enabled: false,
    currency_name: 'Credits',
    currency_symbol: '✦',
    starting_balance: 0,
    daily_reward: 250,
    weekly_reward: 1200,
    work_reward_min: 80,
    work_reward_max: 220,
    beg_reward_min: 10,
    beg_reward_max: 60,
    crime_reward_min: 120,
    crime_reward_max: 350,
    daily_cooldown_seconds: 86400,
    weekly_cooldown_seconds: 604800,
    work_cooldown_seconds: 3600,
    beg_cooldown_seconds: 900,
    rob_cooldown_seconds: 3600,
    crime_cooldown_seconds: 1800,
    gamble_cooldown_seconds: 30,
    min_balance: 0,
    max_balance: 100000000,
    transfers_enabled: true,
    transfer_tax_percent: 0,
    max_transfer_amount: 50000,
    shop_enabled: true,
    leaderboard_enabled: true,
    rob_enabled: false,
    crime_enabled: true,
    gamble_enabled: false,
    gamble_max_bet: 5000,
    enabled_commands: [...ALL_ECONOMY_COMMAND_NAMES],
    allowed_role_ids: [],
    admin_role_ids: [],
    restricted_channel_ids: [],
  };
}

/**
 * Filter ONLY when draft starts with "/". Never returns suggestions for normal messages.
 */
export function filterSlashCommands(draft: string): SlashCommandDef[] {
  if (!draft.startsWith('/')) return [];
  const firstToken = draft.slice(1).split(/\s+/)[0]?.toLowerCase() ?? '';
  // If user already typed a space after a full command name, hide the menu unless it's still partial
  if (/\s/.test(draft)) return [];
  if (!firstToken) return [...SLASH_COMMAND_REGISTRY];
  return SLASH_COMMAND_REGISTRY.filter(
    (c) =>
      c.name.startsWith(firstToken) ||
      c.command.toLowerCase().startsWith(`/${firstToken}`) ||
      c.category.toLowerCase().startsWith(firstToken)
  );
}

/**
 * Filter ONLY when draft starts with "?". Kept completely separate from "/" slash commands.
 */
export function filterEconomyCommands(
  draft: string,
  enabledCommands?: string[] | null
): EconomyCommandDef[] {
  if (!draft.startsWith('?')) return [];
  if (/\s/.test(draft)) return [];
  const firstToken = draft.slice(1).toLowerCase();
  const allowedSet = enabledCommands ? new Set(enabledCommands) : null;
  return ECONOMY_COMMAND_REGISTRY.filter((c) => {
    if (allowedSet && !allowedSet.has(c.name)) return false;
    if (!firstToken) return true;
    return c.name.startsWith(firstToken) || c.command.toLowerCase().startsWith(`?${firstToken}`);
  });
}

export function parsePollSlashSyntax(rawInput: string): {
  question: string;
  options: string[];
} | null {
  const trimmed = rawInput.trim();
  const argText = trimmed.toLowerCase().startsWith('/poll')
    ? trimmed.slice(5).trim()
    : trimmed;
  if (!argText || !argText.includes('|')) return null;
  const parts = argText
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 3) return null;
  return {
    question: parts[0].slice(0, 180),
    options: parts.slice(1, 11).map((o) => o.slice(0, 120)),
  };
}
