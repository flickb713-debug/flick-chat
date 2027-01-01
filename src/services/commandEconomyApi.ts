import { fetchAuthedJsonApi } from '../services/flickApi';
import type {
  GroupCommandSetting,
  GroupEconomyBalanceEntry,
  GroupEconomySettings,
  GroupEconomyShopItem,
  SlashCommandName,
} from '../lib/commandRegistry';

const CACHE_TTL_MS = 20_000;
const responseCache = new Map<string, { expiresAt: number; value: unknown }>();
const inflightRequests = new Map<string, Promise<unknown>>();

function readCache<T>(key: string): T | null {
  const hit = responseCache.get(key);
  if (!hit || hit.expiresAt < Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function writeCache<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): T {
  responseCache.set(key, { expiresAt: Date.now() + ttlMs, value });
  return value;
}

function dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflightRequests.get(key);
  if (existing) return existing as Promise<T>;
  const promise = fn().finally(() => {
    inflightRequests.delete(key);
  });
  inflightRequests.set(key, promise);
  return promise;
}

export function invalidateGroupCommandEconomyCache(groupId: string): void {
  for (const key of Array.from(responseCache.keys())) {
    if (key.includes(groupId)) responseCache.delete(key);
  }
}

export async function fetchGroupCommandSettings(
  groupId: string,
  opts?: { force?: boolean }
): Promise<{ settings: GroupCommandSetting[]; migrationApplied: boolean }> {
  const key = `cmd-settings:${groupId}`;
  if (!opts?.force) {
    const cached = readCache<{ settings: GroupCommandSetting[]; migrationApplied: boolean }>(key);
    if (cached) return cached;
  }
  return dedupe(key, async () => {
    const res = await fetchAuthedJsonApi<{
      settings: GroupCommandSetting[];
      migrationApplied: boolean;
    }>('/api/groups', `/${encodeURIComponent(groupId)}/command-settings`);
    return writeCache(key, res);
  });
}

export async function saveGroupCommandSetting(
  groupId: string,
  commandName: SlashCommandName,
  patch: Partial<Omit<GroupCommandSetting, 'command_name'>>
): Promise<GroupCommandSetting> {
  const res = await fetchAuthedJsonApi<{ setting: GroupCommandSetting }>(
    '/api/groups',
    `/${encodeURIComponent(groupId)}/command-settings/${encodeURIComponent(commandName)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }
  );
  invalidateGroupCommandEconomyCache(groupId);
  return res.setting;
}

export async function fetchGroupEconomySettings(
  groupId: string,
  opts?: { force?: boolean }
): Promise<{ settings: GroupEconomySettings; migrationApplied: boolean; canManage: boolean }> {
  const key = `econ-settings:${groupId}`;
  if (!opts?.force) {
    const cached = readCache<{
      settings: GroupEconomySettings;
      migrationApplied: boolean;
      canManage: boolean;
    }>(key);
    if (cached) return cached;
  }
  return dedupe(key, async () => {
    const res = await fetchAuthedJsonApi<{
      settings: GroupEconomySettings;
      migrationApplied: boolean;
      canManage: boolean;
    }>('/api/groups', `/${encodeURIComponent(groupId)}/economy/settings`);
    return writeCache(key, res);
  });
}

export async function saveGroupEconomySettings(
  groupId: string,
  patch: Partial<GroupEconomySettings>
): Promise<GroupEconomySettings> {
  const res = await fetchAuthedJsonApi<{ settings: GroupEconomySettings }>(
    '/api/groups',
    `/${encodeURIComponent(groupId)}/economy/settings`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }
  );
  invalidateGroupCommandEconomyCache(groupId);
  return res.settings;
}

export async function resetGroupEconomy(groupId: string): Promise<{ ok: boolean; clearedCount: number }> {
  const res = await fetchAuthedJsonApi<{ ok: boolean; clearedCount: number }>(
    '/api/groups',
    `/${encodeURIComponent(groupId)}/economy/reset`,
    { method: 'POST' }
  );
  invalidateGroupCommandEconomyCache(groupId);
  return res;
}

export async function fetchGroupEconomyShop(groupId: string): Promise<GroupEconomyShopItem[]> {
  const key = `econ-shop:${groupId}`;
  const cached = readCache<GroupEconomyShopItem[]>(key);
  if (cached) return cached;
  return dedupe(key, async () => {
    const res = await fetchAuthedJsonApi<{ items: GroupEconomyShopItem[] }>(
      '/api/groups',
      `/${encodeURIComponent(groupId)}/economy/shop`
    );
    return writeCache(key, Array.isArray(res.items) ? res.items : []);
  });
}

export async function createGroupEconomyShopItem(
  groupId: string,
  item: {
    name: string;
    description: string;
    price: number;
    icon_emoji: string;
    stock: number | null;
    role_id?: string | null;
  }
): Promise<GroupEconomyShopItem> {
  const res = await fetchAuthedJsonApi<{ item: GroupEconomyShopItem }>(
    '/api/groups',
    `/${encodeURIComponent(groupId)}/economy/shop`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    }
  );
  invalidateGroupCommandEconomyCache(groupId);
  return res.item;
}

export async function deleteGroupEconomyShopItem(groupId: string, itemId: string): Promise<void> {
  await fetchAuthedJsonApi(
    '/api/groups',
    `/${encodeURIComponent(groupId)}/economy/shop/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' }
  );
  invalidateGroupCommandEconomyCache(groupId);
}

export async function fetchGroupEconomyLeaderboard(
  groupId: string
): Promise<{ leaderboard: GroupEconomyBalanceEntry[]; currencyName: string; currencySymbol: string }> {
  const res = await fetchAuthedJsonApi<{
    leaderboard: GroupEconomyBalanceEntry[];
    currencyName: string;
    currencySymbol: string;
  }>('/api/groups', `/${encodeURIComponent(groupId)}/economy/leaderboard`);
  return res;
}

export async function executeGroupEconomyCommand(
  groupId: string,
  command: string,
  channelId?: string | null
): Promise<{
  command: string;
  message: string;
  ephemeral?: boolean;
  wallet?: number;
  bank?: number;
  currencyName?: string;
  currencySymbol?: string;
  postedMessage?: Record<string, unknown> | null;
}> {
  const res = await fetchAuthedJsonApi<{
    command: string;
    message: string;
    ephemeral?: boolean;
    wallet?: number;
    bank?: number;
    currencyName?: string;
    currencySymbol?: string;
    postedMessage?: Record<string, unknown> | null;
  }>('/api/groups', `/${encodeURIComponent(groupId)}/economy/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command, channelId: channelId ?? null }),
  });
  return res;
}

export async function publishOfficialAnnouncement(
  groupId: string,
  payload: {
    channelId: string | null;
    message: string;
    embed?: {
      enabled: boolean;
      title?: string;
      description?: string;
      color?: string;
      imageUrl?: string;
      thumbnailUrl?: string;
      footerText?: string;
      footerIconUrl?: string;
    };
  }
): Promise<{ postedMessage: Record<string, unknown> | null; message: string }> {
  return fetchAuthedJsonApi('/api/groups', `/${encodeURIComponent(groupId)}/commands/announce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
