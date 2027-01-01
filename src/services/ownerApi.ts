import { apiFetchWithRetry } from '../lib/apiConfig';
import { getFreshFirebaseIdToken } from '../lib/supabase';

export interface OwnerAccessInfo {
  isOwner: boolean;
  isPanelAdmin: boolean;
  profileId: string | null;
  permissions: Record<string, boolean>;
  permittedModules: string[];
  roles: Array<{ id: string; name: string; slug: string }>;
  panels: Array<{
    id: string;
    name: string;
    slug: string;
    description: string;
    permitted_modules: string[];
  }>;
  permissionCatalog?: Record<string, string[]>;
  ownerEmailHint?: string;
}

export class OwnerApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'OwnerApiError';
    this.status = status;
  }
}

async function ownerRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getFreshFirebaseIdToken(false);
  if (!token) {
    throw new OwnerApiError('Authentication required.', 401);
  }
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', 'application/json');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await apiFetchWithRetry(
    `/api/owner${path}`,
    { ...options, headers },
    { retries: options.method && options.method !== 'GET' ? 0 : 1, timeoutMs: 12_000, contextLabel: 'Owner Panel API' }
  );

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new OwnerApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export function fetchOwnerAccess(): Promise<OwnerAccessInfo> {
  return ownerRequest<OwnerAccessInfo>('/access');
}

export function fetchOwnerDashboard(): Promise<any> {
  return ownerRequest('/dashboard');
}

export interface OwnerUserQueryParams {
  q?: string;
  status?: 'all' | 'active' | 'restricted' | 'suspended';
  page?: number;
  limit?: number;
}

export function fetchOwnerUsers(
  qOrParams: string | OwnerUserQueryParams = '',
  limit = 20
): Promise<any> {
  const qs = new URLSearchParams();
  if (typeof qOrParams === 'string') {
    if (qOrParams.trim()) qs.set('q', qOrParams.trim());
    qs.set('limit', String(limit));
  } else {
    if (qOrParams.q?.trim()) qs.set('q', qOrParams.q.trim());
    if (qOrParams.status && qOrParams.status !== 'all') qs.set('status', qOrParams.status);
    qs.set('page', String(qOrParams.page || 1));
    qs.set('limit', String(qOrParams.limit || limit));
  }
  return ownerRequest(`/users?${qs.toString()}`);
}

export function fetchOwnerUserDetail(userId: string): Promise<any> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}`);
}

export function moderateOwnerUser(
  userId: string,
  action: 'suspend' | 'restore' | 'restrict',
  payload: { reason?: string; restrictions?: Record<string, boolean> } = {}
): Promise<any> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/${action}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchOwnerRoles(q = ''): Promise<any> {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return ownerRequest(`/roles${qs}`);
}

export function createOwnerRole(payload: {
  name: string;
  description: string;
  permissions: Record<string, boolean>;
  color?: string;
  isStaffRole?: boolean;
  badgeLabel?: string | null;
}): Promise<any> {
  return ownerRequest('/roles', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateOwnerRole(
  roleId: string,
  payload: {
    name?: string;
    description?: string;
    permissions?: Record<string, boolean>;
    color?: string;
    isStaffRole?: boolean;
    badgeLabel?: string | null;
  }
): Promise<any> {
  return ownerRequest(`/roles/${encodeURIComponent(roleId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function duplicateOwnerRole(roleId: string): Promise<{ role: any }> {
  return ownerRequest(`/roles/${encodeURIComponent(roleId)}/duplicate`, {
    method: 'POST',
  });
}

export function deleteOwnerRole(roleId: string): Promise<any> {
  return ownerRequest(`/roles/${encodeURIComponent(roleId)}`, { method: 'DELETE' });
}

export function assignOwnerRole(roleId: string, userId: string): Promise<any> {
  return ownerRequest(`/roles/${encodeURIComponent(roleId)}/assign`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

export function unassignOwnerRole(roleId: string, userId: string): Promise<any> {
  return ownerRequest(`/roles/${encodeURIComponent(roleId)}/assign/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function fetchOwnerPanels(): Promise<any> {
  return ownerRequest('/panels');
}

export function createOwnerPanel(payload: {
  name: string;
  description: string;
  roleId?: string | null;
  permittedModules: string[];
  isEnabled?: boolean;
}): Promise<any> {
  return ownerRequest('/panels', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateOwnerPanel(
  panelId: string,
  payload: { name?: string; description?: string; roleId?: string | null; permittedModules?: string[]; isEnabled?: boolean }
): Promise<any> {
  return ownerRequest(`/panels/${encodeURIComponent(panelId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteOwnerPanel(panelId: string): Promise<any> {
  return ownerRequest(`/panels/${encodeURIComponent(panelId)}`, { method: 'DELETE' });
}

export function fetchAppConfig(): Promise<any> {
  return ownerRequest('/config');
}

export function updateAppConfig(payload: Record<string, unknown>): Promise<any> {
  return ownerRequest('/config', { method: 'PATCH', body: JSON.stringify(payload) });
}

export function fetchOwnerGroups(): Promise<any> {
  return ownerRequest('/groups');
}

export function updateOwnerGroup(groupId: string, payload: { name?: string; is_public?: boolean }): Promise<any> {
  return ownerRequest(`/groups/${encodeURIComponent(groupId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function fetchOwnerReports(): Promise<any> {
  return ownerRequest('/reports');
}

export function updateOwnerReport(reportId: string, kind: 'group' | 'support', status: string): Promise<any> {
  return ownerRequest(`/reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ kind, status }),
  });
}

export function fetchOwnerShop(): Promise<any> {
  return ownerRequest('/shop');
}

export function fetchOwnerEconomy(): Promise<any> {
  return ownerRequest('/economy');
}

export function grantOwnerCoins(payload: {
  userId: string;
  amount: number;
  reason?: string;
  idempotencyKey: string;
}): Promise<any> {
  return ownerRequest('/economy/coins/grant', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deductOwnerCoins(payload: {
  userId: string;
  amount: number;
  reason: string;
  idempotencyKey: string;
}): Promise<any> {
  return ownerRequest('/economy/coins/deduct', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchOwnerCoinReport(): Promise<{
  report: import('../types/flick').CoinReportSummary;
  recentTransactions: Array<Record<string, any>>;
}> {
  return ownerRequest('/economy/coins/report');
}

export function grantOwnerShards(payload: {
  userId: string;
  amount: number;
  reason?: string;
  idempotencyKey: string;
}): Promise<any> {
  return ownerRequest('/economy/shards/grant', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface ShardRewardPlan {
  id: string;
  name: string;
  description: string;
  shards_amount: number;
  bonus_shards: number;
  display_order: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export function fetchOwnerShardPlans(): Promise<{ plans: ShardRewardPlan[]; migration038Applied: boolean }> {
  return ownerRequest('/shard-plans');
}

export function createOwnerShardPlan(payload: {
  name: string;
  description?: string;
  shards_amount: number;
  bonus_shards?: number;
  display_order?: number;
  is_active?: boolean;
}): Promise<{ plan: ShardRewardPlan }> {
  return ownerRequest('/shard-plans', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateOwnerShardPlan(
  planId: string,
  payload: Partial<{
    name: string;
    description: string;
    shards_amount: number;
    bonus_shards: number;
    display_order: number;
    is_active: boolean;
  }>
): Promise<{ plan: ShardRewardPlan }> {
  return ownerRequest(`/shard-plans/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteOwnerShardPlan(planId: string): Promise<{ ok: boolean }> {
  return ownerRequest(`/shard-plans/${encodeURIComponent(planId)}`, {
    method: 'DELETE',
  });
}

export function assignOwnerShardPlan(
  planId: string,
  payload: { userId: string; reason?: string; idempotencyKey: string }
): Promise<any> {
  return ownerRequest(`/shard-plans/${encodeURIComponent(planId)}/assign`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchOwnerTransactions(params: {
  type?: 'all' | 'coins' | 'shards';
  user?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}): Promise<any> {
  const qs = new URLSearchParams();
  if (params.type && params.type !== 'all') qs.set('type', params.type);
  if (params.user?.trim()) qs.set('user', params.user.trim());
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  qs.set('page', String(params.page || 1));
  qs.set('limit', String(params.limit || 25));
  return ownerRequest(`/transactions?${qs.toString()}`);
}

export function fetchOwnerSubscriptions(): Promise<any> {
  return ownerRequest('/subscriptions');
}

export function fetchOwnerAnnouncements(): Promise<{
  announcements: import('../lib/announcementUrl').AnnouncementRecord[];
  history?: Array<{
    id: string;
    announcement_id: string;
    action: string;
    title?: string | null;
    version?: string | null;
    notifications_sent?: number | null;
    created_at?: string;
  }>;
  migration033Applied?: boolean;
  migration045Applied?: boolean;
}> {
  return ownerRequest('/announcements');
}

export function createOwnerAnnouncement(payload: {
  title: string;
  body?: string;
  description?: string;
  version?: string;
  downloadUrl?: string;
  category: string;
}): Promise<{ announcement: import('../lib/announcementUrl').AnnouncementRecord }> {
  return ownerRequest('/announcements', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateOwnerAnnouncement(
  id: string,
  payload: {
    title?: string;
    description?: string;
    version?: string;
    downloadUrl?: string;
    category?: string;
  }
): Promise<{ announcement: import('../lib/announcementUrl').AnnouncementRecord }> {
  return ownerRequest(`/announcements/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function publishOwnerAnnouncement(
  id: string
): Promise<{
  ok: boolean;
  announcement: import('../lib/announcementUrl').AnnouncementRecord;
  sent: number;
  alreadySent?: boolean;
}> {
  return ownerRequest(`/announcements/${encodeURIComponent(id)}/publish`, {
    method: 'POST',
  });
}

export function resendOwnerAnnouncement(
  id: string
): Promise<{
  ok: boolean;
  announcement: import('../lib/announcementUrl').AnnouncementRecord;
  sent: number;
}> {
  return ownerRequest(`/announcements/${encodeURIComponent(id)}/resend`, {
    method: 'POST',
  });
}

export function deleteOwnerAnnouncement(id: string): Promise<any> {
  return ownerRequest(`/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function sendOwnerBroadcast(payload: { title: string; body: string }): Promise<any> {
  return ownerRequest('/notifications/broadcast', { method: 'POST', body: JSON.stringify(payload) });
}

export function fetchOwnerAppLogs(params: {
  severity?: string;
  q?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}): Promise<any> {
  const qs = new URLSearchParams();
  if (params.severity && params.severity !== 'all') qs.set('severity', params.severity);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  qs.set('page', String(params.page || 1));
  qs.set('limit', String(params.limit || 25));
  return ownerRequest(`/logs/app?${qs.toString()}`);
}

export async function exportOwnerAppLogs(format: 'csv' | 'json'): Promise<string> {
  const token = await getFreshFirebaseIdToken(false);
  if (!token) throw new OwnerApiError('Authentication required.', 401);
  const res = await apiFetchWithRetry(
    `/api/owner/logs/app/export?format=${format}`,
    { headers: { Authorization: `Bearer ${token}` } },
    { retries: 0, timeoutMs: 12_000 }
  );
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    throw new OwnerApiError(d.error || `Export failed (${res.status})`, res.status);
  }
  return res.text();
}

export function fetchOwnerSecurityLogs(): Promise<any> {
  return ownerRequest('/logs/security');
}

export function fetchOwnerAuditLogs(): Promise<any> {
  return ownerRequest('/logs/audit');
}

export function fetchOwnerHealth(): Promise<any> {
  return ownerRequest('/health');
}

export function fetchOwnerIntegrations(): Promise<any> {
  return ownerRequest('/integrations');
}

export function fetchOwnerDatabase(): Promise<any> {
  return ownerRequest('/database');
}

export function fetchOwnerBackups(): Promise<any> {
  return ownerRequest('/backups');
}

export function recordBackupSnapshot(): Promise<any> {
  return ownerRequest('/backups/snapshot', { method: 'POST' });
}

export function fetchOwnerSettings(): Promise<any> {
  return ownerRequest('/settings');
}

// ── OWNER EXTENSION APIs (RBAC, STAFF BADGES, BANS/MUTES, MODERATION, 13-CAT SETTINGS, ANALYTICS) ──

export function updateUserRoles(
  userId: string,
  payload: { roleIds: string[]; preserveExplicitStaff?: boolean }
): Promise<{ ok: boolean; userId: string; roles: any[]; is_staff: boolean; staff_badge_label: string | null }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/roles`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function toggleUserStaffBadge(
  userId: string,
  payload: { isStaff: boolean; badgeLabel?: string }
): Promise<{ ok: boolean; userId: string; is_staff: boolean; staff_badge_label: string | null }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/staff`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function banUser(
  userId: string,
  payload: {
    banType: 'permanent' | 'temporary';
    reason?: string;
    durationMinutes?: number;
    expiresAt?: string;
  }
): Promise<{ ok: boolean; ban: any }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/ban`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function unbanUser(
  userId: string,
  payload: { reason?: string } = {}
): Promise<{ ok: boolean; userId: string }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/unban`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function muteUser(
  userId: string,
  payload: {
    muteType: 'permanent' | 'temporary';
    reason?: string;
    durationMinutes?: number;
    expiresAt?: string;
  }
): Promise<{ ok: boolean; mute: any }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/mute`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function unmuteUser(
  userId: string,
  payload: { reason?: string } = {}
): Promise<{ ok: boolean; userId: string }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/unmute`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchBans(activeOnly = false): Promise<{ bans: any[] }> {
  const qs = activeOnly ? '?active=true' : '';
  return ownerRequest(`/bans${qs}`);
}

export function fetchMutes(activeOnly = false): Promise<{ mutes: any[] }> {
  const qs = activeOnly ? '?active=true' : '';
  return ownerRequest(`/mutes${qs}`);
}

export function fetchStaffList(): Promise<{ staff: any[] }> {
  return ownerRequest('/staff');
}

export function fetchChatsAdmin(params: { q?: string; type?: 'all' | 'dm' | 'group' } = {}): Promise<{ chats: any[] }> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.type && params.type !== 'all') qs.set('type', params.type);
  const s = qs.toString();
  return ownerRequest(`/chats${s ? `?${s}` : ''}`);
}

export function fetchMessagesAdmin(params: { q?: string; conversationId?: string } = {}): Promise<{ messages: any[] }> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.conversationId?.trim()) qs.set('conversationId', params.conversationId.trim());
  const s = qs.toString();
  return ownerRequest(`/messages${s ? `?${s}` : ''}`);
}

export function deleteMessageAdmin(messageId: string, reason?: string): Promise<{ deleted: boolean; messageId: string }> {
  return ownerRequest(`/messages/${encodeURIComponent(messageId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ reason: reason || 'Removed by moderation' }),
  });
}

export function fetchFriendsAdmin(status?: 'all' | 'accepted' | 'pending' | 'blocked'): Promise<{ friendships: any[] }> {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  return ownerRequest(`/friends${qs}`);
}

export function deleteFriendshipAdmin(friendshipId: string): Promise<{ deleted: boolean }> {
  return ownerRequest(`/friends/${encodeURIComponent(friendshipId)}`, {
    method: 'DELETE',
  });
}

export function fetchMediaAdmin(): Promise<{ customMedia: any[]; chatAttachments: any[] }> {
  return ownerRequest('/media');
}

export function deleteMediaAdmin(source: 'custom' | 'message', id: string): Promise<{ deleted: boolean; source: string; id: string }> {
  return ownerRequest(`/media/${encodeURIComponent(source)}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchPlatformOwnerSettings(): Promise<{
  settings: import('../lib/ownerSettingsSchema').PlatformOwnerSettings;
  version: number;
  updatedAt: string | null;
}> {
  return ownerRequest('/owner-settings');
}

export function updatePlatformOwnerSettings(
  settings: Partial<import('../lib/ownerSettingsSchema').PlatformOwnerSettings>
): Promise<{
  settings: import('../lib/ownerSettingsSchema').PlatformOwnerSettings;
  version: number;
  updatedAt: string | null;
}> {
  return ownerRequest('/owner-settings', {
    method: 'PATCH',
    body: JSON.stringify({ settings }),
  });
}

export function resetPlatformOwnerSettings(): Promise<{
  settings: import('../lib/ownerSettingsSchema').PlatformOwnerSettings;
  version: number;
  updatedAt: string | null;
}> {
  return ownerRequest('/owner-settings/reset-defaults', {
    method: 'POST',
  });
}

export function fetchActivityLogs(): Promise<{ entries: any[] }> {
  return ownerRequest('/activity-logs');
}

export function fetchPerformanceMetrics(): Promise<{
  runtime: any;
  dbLatencyMs: number | null;
  memoryMb: { rss: number; heapUsed: number; heapTotal: number };
  checkedAt: string;
}> {
  return ownerRequest('/performance');
}

export function fetchAnalyticsSummary(): Promise<{
  summary: {
    usersTotal: number;
    newUsers24h: number;
    newUsers7d: number;
    messagesTotal: number;
    messages24h: number;
    groupsTotal: number;
    activeBans: number;
    activeMutes: number;
    openReports: number;
  } | null;
  generatedAt: string;
}> {
  return ownerRequest('/analytics');
}

export function fetchOwnerCustomTags(): Promise<{
  customTags: import('../types/flick').CustomTagPreset[];
  builtInTags: Array<{ slug: string; label: string; defaultBg: string; defaultText: string; defaultIcon: string | null }>;
}> {
  return ownerRequest('/tags');
}

export function createOwnerCustomTag(payload: {
  name: string;
  bgColor: string;
  iconKey?: string | null;
  showIcon?: boolean;
}): Promise<{ tag: import('../types/flick').CustomTagPreset }> {
  return ownerRequest('/tags', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateOwnerCustomTag(
  tagId: string,
  payload: {
    name?: string;
    bgColor?: string;
    iconKey?: string | null;
    showIcon?: boolean;
  }
): Promise<{ tag: import('../types/flick').CustomTagPreset }> {
  return ownerRequest(`/tags/${encodeURIComponent(tagId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteOwnerCustomTag(tagId: string): Promise<{ deleted: boolean }> {
  return ownerRequest(`/tags/${encodeURIComponent(tagId)}`, {
    method: 'DELETE',
  });
}

export function assignUserDisplayTag(
  userId: string,
  payload: {
    type: import('../types/flick').BuiltInTagSlug;
    label?: string | null;
    bgColor?: string | null;
    textColor?: string | null;
    iconKey?: string | null;
    showIcon?: boolean;
    colorMode?: 'default' | 'custom';
    presetId?: string | null;
  }
): Promise<{
  ok: boolean;
  userId: string;
  notificationSent?: boolean;
  displayTag: {
    display_tag_type: import('../types/flick').BuiltInTagSlug;
    display_tag_label: string | null;
    display_tag_bg: string | null;
    display_tag_color: string | null;
    display_tag_icon: string | null;
    display_tag_show_icon: boolean;
    display_tag_color_mode?: 'default' | 'custom';
    display_tag_preset_id?: string | null;
    display_tag_custom_bg?: string | null;
    display_tag_custom_text?: string | null;
  };
}> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/display-tag`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function fetchOwnerOfficialBadges(): Promise<{
  badges: import('../types/flick').OfficialBadge[];
}> {
  return ownerRequest('/official-badges');
}

export function assignOwnerOfficialBadge(
  userId: string,
  badgeId: string
): Promise<{ ok: boolean }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/official-badges`, {
    method: 'POST',
    body: JSON.stringify({ badgeId }),
  });
}

export function revokeOwnerOfficialBadge(
  userId: string,
  badgeId: string
): Promise<{ ok: boolean }> {
  return ownerRequest(
    `/users/${encodeURIComponent(userId)}/official-badges/${encodeURIComponent(badgeId)}`,
    { method: 'DELETE' }
  );
}

export function fetchUserEffectivePermissions(userId: string): Promise<{
  userId: string;
  isProtectedOwner: boolean;
  isStaff: boolean;
  roles: Array<{ id: string; name: string; slug: string; color?: string; permissions: Record<string, boolean> }>;
  effectivePermissions: string[];
  displayTag: {
    display_tag_type: import('../types/flick').BuiltInTagSlug;
    display_tag_label: string | null;
    display_tag_bg: string | null;
    display_tag_color: string | null;
    display_tag_icon: string | null;
    display_tag_show_icon: boolean;
  };
}> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/permissions`);
}

export function fetchOwnerSettingsHistory(): Promise<{
  history: import('../types/flick').OwnerSettingsHistoryEntry[];
}> {
  return ownerRequest('/owner-settings/history');
}

// ── OWNER GIFT SHARDS PLAN APIs ──

export function fetchOwnerGiftShardsPlans(): Promise<{
  plans: import('../types/flick').OwnerGiftPlanOption[];
}> {
  return ownerRequest('/shards-gift-plans');
}

export function giftOwnerShardsPlan(payload: {
  recipientUserId: string;
  planSource: 'subscription_plan' | 'reward_plan';
  planId: string;
  giftMessage?: string;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  alreadyProcessed?: boolean;
  gift: import('../types/flick').ShardsPlanGiftRecord;
  recipientShardsAfter?: number;
}> {
  const idempotencyKey =
    payload.idempotencyKey ||
    `owner_gift_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return ownerRequest('/shards-gifts', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      idempotencyKey,
    }),
  });
}

export function fetchOwnerShardsGiftHistory(params?: {
  status?: string;
  q?: string;
  limit?: number;
}): Promise<{
  gifts: import('../types/flick').ShardsPlanGiftRecord[];
}> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return ownerRequest(`/shards-gifts/history${suffix}`);
}

export function revokeOwnerShardsGift(
  giftId: string,
  reason?: string
): Promise<{
  ok: boolean;
  gift: import('../types/flick').ShardsPlanGiftRecord;
}> {
  return ownerRequest(`/shards-gifts/${encodeURIComponent(giftId)}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason || 'Revoked by Owner' }),
  });
}

export interface OwnerBoostsOverviewPayload {
  metrics: {
    totalBoosts: number;
    activeAllocatedBoosts: number;
    totalPurchasedBoosts: number;
    freePlanBoostsGranted: number;
    annualMonthlyBoostsGranted: number;
    failedTransactions: number;
    standardCoinPrice: number;
  };
  servers: Array<{
    id: string;
    name: string;
    icon_url: string | null;
    boost_count: number;
    eligible_level: number;
    activated_level: number;
  }>;
  recentTransactions: Array<Record<string, any>>;
  monthlyGrants: Array<Record<string, any>>;
  migration056Applied: boolean;
}

export function fetchOwnerBoostsOverview(): Promise<OwnerBoostsOverviewPayload> {
  return ownerRequest<OwnerBoostsOverviewPayload>('/boosts/overview');
}

// ── Official FLICK CHAT Bot Activity Logs ─────────────────────────────────────

export function fetchOwnerBotEvents(params?: {
  eventType?: string;
  groupId?: string;
  limit?: number;
  offset?: number;
}): Promise<{ events: any[]; total: number; migration058Applied: boolean }> {
  const qs = new URLSearchParams();
  if (params?.eventType && params.eventType !== 'all') qs.set('eventType', params.eventType);
  if (params?.groupId && params.groupId !== 'all') qs.set('groupId', params.groupId);
  if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));
  if (typeof params?.offset === 'number') qs.set('offset', String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return ownerRequest(`/bot/events${suffix}`);
}

export function fetchOwnerBotDeliveries(params?: {
  eventType?: string;
  groupId?: string;
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<{ deliveries: any[]; total: number; migration058Applied: boolean }> {
  const qs = new URLSearchParams();
  if (params?.eventType && params.eventType !== 'all') qs.set('eventType', params.eventType);
  if (params?.groupId && params.groupId !== 'all') qs.set('groupId', params.groupId);
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));
  if (typeof params?.offset === 'number') qs.set('offset', String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return ownerRequest(`/bot/deliveries${suffix}`);
}

export function retryOwnerBotDelivery(
  deliveryId: string
): Promise<{ ok: boolean; delivery: any }> {
  return ownerRequest(`/bot/deliveries/${encodeURIComponent(deliveryId)}/retry`, {
    method: 'POST',
  });
}

// ── Account-Scoped Shard Restrictions ─────────────────────────────────────────

export function fetchOwnerShardRestrictions(
  activeOnly = true
): Promise<{ restrictions: any[]; migration058Applied: boolean }> {
  return ownerRequest(`/shard-restrictions?activeOnly=${activeOnly ? 'true' : 'false'}`);
}

export function shardBanUser(
  userId: string,
  payload: { reason?: string; durationMinutes?: number; expiresAt?: string } = {}
): Promise<{ ok: boolean; restriction: any }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/shard-ban`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function shardUnbanUser(
  userId: string,
  payload: { reason?: string } = {}
): Promise<{ ok: boolean; revokedCount: number }> {
  return ownerRequest(`/users/${encodeURIComponent(userId)}/shard-unban`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ── New Year 2027 Festival Owner Event Management ─────────────────────────────

async function festivalAdminRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getFreshFirebaseIdToken(false);
  if (!token) {
    throw new OwnerApiError('Authentication required.', 401);
  }
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', 'application/json');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await apiFetchWithRetry(
    `/api/festival/admin${path}`,
    { ...options, headers },
    { retries: options.method && options.method !== 'GET' ? 0 : 1, timeoutMs: 12_000, contextLabel: 'New Year Event Admin API' }
  );
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new OwnerApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export function fetchOwnerNewYearConfig(): Promise<{
  config: import('../types/flick').NewYearFestivalConfig;
  metrics: import('../types/flick').OwnerNewYearMetrics;
  migration060Applied: boolean;
  catalogDecorations: import('../types/flick').AvatarDecoration[];
  catalogEffects: import('../types/flick').ProfileEffect[];
}> {
  return festivalAdminRequest('/config');
}

export function updateOwnerNewYearConfig(
  patch: Partial<import('../types/flick').NewYearFestivalConfig>
): Promise<{
  ok: boolean;
  config: import('../types/flick').NewYearFestivalConfig;
  metrics: import('../types/flick').OwnerNewYearMetrics;
  migration060Applied: boolean;
}> {
  return festivalAdminRequest('/config', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function fetchOwnerNewYearMetrics(): Promise<{
  metrics: import('../types/flick').OwnerNewYearMetrics;
}> {
  return festivalAdminRequest('/metrics');
}

// ── FLICK CHAT Official Board Management ─────────────────────────────────────

export async function fetchPublicOfficialBoard(): Promise<{
  config: import('../lib/officialBoard').OfficialBoardConfig | null;
}> {
  const token = await getFreshFirebaseIdToken(false).catch(() => null);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await apiFetchWithRetry(
    '/api/official-board',
    { headers },
    { retries: 1, timeoutMs: 8_000, contextLabel: 'Official Board API' }
  );
  if (!res.ok) {
    return { config: null };
  }
  const data = (await res.json().catch(() => ({ config: null }))) as {
    config: import('../lib/officialBoard').OfficialBoardConfig | null;
  };
  return data;
}

export function fetchOwnerOfficialBoard(): Promise<
  import('../lib/officialBoard').OfficialBoardState
> {
  return ownerRequest('/official-board');
}

export function saveOwnerOfficialBoard(
  patch: Partial<import('../lib/officialBoard').OfficialBoardConfig>
): Promise<
  { ok: boolean; savedToDb: boolean } & import('../lib/officialBoard').OfficialBoardState
> {
  return ownerRequest('/official-board', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function publishOwnerOfficialBoard(
  patch?: Partial<import('../lib/officialBoard').OfficialBoardConfig>
): Promise<
  { ok: boolean; savedToDb: boolean } & import('../lib/officialBoard').OfficialBoardState
> {
  return ownerRequest('/official-board/publish', {
    method: 'POST',
    body: JSON.stringify(patch ?? {}),
  });
}

export function unpublishOwnerOfficialBoard(): Promise<
  { ok: boolean; savedToDb: boolean } & import('../lib/officialBoard').OfficialBoardState
> {
  return ownerRequest('/official-board/unpublish', {
    method: 'POST',
  });
}

export function restoreOwnerOfficialBoard(): Promise<
  { ok: boolean; savedToDb: boolean } & import('../lib/officialBoard').OfficialBoardState
> {
  return ownerRequest('/official-board/restore', {
    method: 'POST',
  });
}

export function uploadOwnerOfficialBoardImage(payload: {
  kind: 'logo' | 'banner' | 'profile';
  dataUrl: string;
  fileName: string;
}): Promise<{ ok: boolean; url: string; kind: 'logo' | 'banner' | 'profile' }> {
  return ownerRequest('/official-board/upload-image', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
