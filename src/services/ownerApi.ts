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
}): Promise<any> {
  return ownerRequest('/roles', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateOwnerRole(
  roleId: string,
  payload: { name?: string; description?: string; permissions?: Record<string, boolean> }
): Promise<any> {
  return ownerRequest(`/roles/${encodeURIComponent(roleId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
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

export function fetchOwnerAnnouncements(): Promise<any> {
  return ownerRequest('/announcements');
}

export function createOwnerAnnouncement(payload: { title: string; body: string; category: string }): Promise<any> {
  return ownerRequest('/announcements', { method: 'POST', body: JSON.stringify(payload) });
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
