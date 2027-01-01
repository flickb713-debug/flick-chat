import type { SupabaseClient } from '@supabase/supabase-js';

export interface ActiveBanState {
  isBanned: boolean;
  banId: string | null;
  banType: 'permanent' | 'temporary' | null;
  reason: string;
  expiresAt: string | null;
  bannedAt: string | null;
  bannedBy: string | null;
  accountStatus: string;
}

export interface ActiveMuteState {
  isMuted: boolean;
  muteId: string | null;
  muteType: 'permanent' | 'temporary' | null;
  reason: string;
  expiresAt: string | null;
  mutedAt: string | null;
  mutedBy: string | null;
}

export interface ModerationLockSnapshot {
  ban: ActiveBanState;
  mute: ActiveMuteState;
}

function isMissingModerationTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

export function isFutureIsoTimestamp(iso: string | null | undefined, nowMs = Date.now()): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > nowMs;
}

export function computeExpiryFromMinutes(minutes: unknown): { valid: boolean; expiresAt: string | null; error?: string } {
  if (minutes === undefined || minutes === null || minutes === '') {
    return { valid: true, expiresAt: null };
  }
  const num = Number(minutes);
  if (!Number.isFinite(num) || num <= 0 || num > 525_600 * 10) {
    return { valid: false, expiresAt: null, error: 'Duration must be a positive number of minutes (up to 10 years).' };
  }
  return { valid: true, expiresAt: new Date(Date.now() + num * 60_000).toISOString() };
}

/**
 * Resolves a user's active ban and mute state from both `platform_bans`/`platform_mutes`
 * and legacy `profiles.account_status`/`suspended_at`/`ban_expires_at`/`muted_until`.
 * Automatically clears expired temporary bans & mutes atomically so restored users
 * immediately regain access without manual intervention.
 */
export async function resolveAndEnforceUserModerationState(
  supabase: SupabaseClient,
  profileRow: Record<string, unknown>,
  nowMs = Date.now()
): Promise<ModerationLockSnapshot> {
  const userId = String(profileRow.id || '');
  const nowIso = new Date(nowMs).toISOString();
  const accountStatus = typeof profileRow.account_status === 'string' ? profileRow.account_status : 'active';

  let ban: ActiveBanState = {
    isBanned: false,
    banId: null,
    banType: null,
    reason: '',
    expiresAt: null,
    bannedAt: null,
    bannedBy: null,
    accountStatus,
  };

  let mute: ActiveMuteState = {
    isMuted: false,
    muteId: null,
    muteType: null,
    reason: '',
    expiresAt: null,
    mutedAt: null,
    mutedBy: null,
  };

  if (!userId) {
    return { ban, mute };
  }

  let banClearedByExpiry = false;

  // 1. Check dedicated platform_bans table first (authoritative when Migration 043 applied)
  try {
    const { data: activeBanRow, error: banErr } = await supabase
      .from('platform_bans')
      .select('id, ban_type, reason, expires_at, created_at, banned_by, is_active')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!banErr && activeBanRow) {
      const banType = activeBanRow.ban_type === 'temporary' ? 'temporary' : 'permanent';
      const expiresAt = typeof activeBanRow.expires_at === 'string' ? activeBanRow.expires_at : null;
      const expired = banType === 'temporary' && expiresAt !== null && !isFutureIsoTimestamp(expiresAt, nowMs);

      if (expired) {
        // Auto-expire temporary ban atomically
        await Promise.all([
          supabase
            .from('platform_bans')
            .update({
              is_active: false,
              revoked_at: nowIso,
              revoke_reason: 'Temporary ban expired automatically',
              updated_at: nowIso,
            })
            .eq('id', activeBanRow.id),
          supabase
            .from('profiles')
            .update({
              account_status: 'active',
              ban_type: null,
              ban_reason: null,
              ban_expires_at: null,
              suspended_at: null,
              suspended_reason: null,
            })
            .eq('id', userId),
        ]);
        ban.accountStatus = 'active';
        banClearedByExpiry = true;
      } else {
        ban = {
          isBanned: true,
          banId: String(activeBanRow.id),
          banType,
          reason: typeof activeBanRow.reason === 'string' ? activeBanRow.reason : '',
          expiresAt,
          bannedAt: typeof activeBanRow.created_at === 'string' ? activeBanRow.created_at : null,
          bannedBy: typeof activeBanRow.banned_by === 'string' ? activeBanRow.banned_by : null,
          accountStatus: 'banned',
        };
      }
    } else if (banErr && !isMissingModerationTableError(banErr)) {
      console.warn('[BanLock] platform_bans lookup warning:', banErr.message);
    }
  } catch (err) {
    console.warn('[BanLock] platform_bans error:', err instanceof Error ? err.message : String(err));
  }

  // Fallback to profiles columns when no platform_bans row matched (e.g. legacy suspension)
  if (!ban.isBanned && !banClearedByExpiry && (accountStatus === 'suspended' || accountStatus === 'banned')) {
    const profileBanType = profileRow.ban_type === 'temporary' ? 'temporary' : 'permanent';
    const profileExpires = typeof profileRow.ban_expires_at === 'string' ? profileRow.ban_expires_at : null;
    const expired =
      profileBanType === 'temporary' && profileExpires !== null && !isFutureIsoTimestamp(profileExpires, nowMs);

    if (expired) {
      await supabase
        .from('profiles')
        .update({
          account_status: 'active',
          ban_type: null,
          ban_reason: null,
          ban_expires_at: null,
          suspended_at: null,
          suspended_reason: null,
        })
        .eq('id', userId);
      ban.accountStatus = 'active';
    } else {
      ban = {
        isBanned: true,
        banId: null,
        banType: profileBanType,
        reason:
          (typeof profileRow.ban_reason === 'string' && profileRow.ban_reason) ||
          (typeof profileRow.suspended_reason === 'string' && profileRow.suspended_reason) ||
          'Account suspended by platform administrator.',
        expiresAt: profileExpires,
        bannedAt: typeof profileRow.suspended_at === 'string' ? profileRow.suspended_at : null,
        bannedBy: null,
        accountStatus,
      };
    }
  }

  // 2. Check dedicated platform_mutes table
  try {
    const { data: activeMuteRow, error: muteErr } = await supabase
      .from('platform_mutes')
      .select('id, mute_type, reason, expires_at, created_at, muted_by, is_active')
      .eq('user_id', userId)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!muteErr && activeMuteRow) {
      const muteType = activeMuteRow.mute_type === 'permanent' ? 'permanent' : 'temporary';
      const expiresAt = typeof activeMuteRow.expires_at === 'string' ? activeMuteRow.expires_at : null;
      const expired = muteType === 'temporary' && expiresAt !== null && !isFutureIsoTimestamp(expiresAt, nowMs);

      if (expired) {
        await Promise.all([
          supabase
            .from('platform_mutes')
            .update({
              is_active: false,
              revoked_at: nowIso,
              revoke_reason: 'Temporary mute expired automatically',
              updated_at: nowIso,
            })
            .eq('id', activeMuteRow.id),
          supabase
            .from('profiles')
            .update({ muted_until: null, muted_reason: null })
            .eq('id', userId),
        ]);
      } else {
        mute = {
          isMuted: true,
          muteId: String(activeMuteRow.id),
          muteType,
          reason: typeof activeMuteRow.reason === 'string' ? activeMuteRow.reason : '',
          expiresAt,
          mutedAt: typeof activeMuteRow.created_at === 'string' ? activeMuteRow.created_at : null,
          mutedBy: typeof activeMuteRow.muted_by === 'string' ? activeMuteRow.muted_by : null,
        };
      }
    } else if (muteErr && !isMissingModerationTableError(muteErr)) {
      console.warn('[BanLock] platform_mutes lookup warning:', muteErr.message);
    }
  } catch (err) {
    console.warn('[BanLock] platform_mutes error:', err instanceof Error ? err.message : String(err));
  }

  // Fallback to profiles.muted_until
  if (!mute.isMuted && typeof profileRow.muted_until === 'string' && profileRow.muted_until) {
    if (isFutureIsoTimestamp(profileRow.muted_until, nowMs)) {
      mute = {
        isMuted: true,
        muteId: null,
        muteType: 'temporary',
        reason: typeof profileRow.muted_reason === 'string' ? profileRow.muted_reason : 'Muted by moderation',
        expiresAt: profileRow.muted_until,
        mutedAt: null,
        mutedBy: null,
      };
    } else {
      await supabase
        .from('profiles')
        .update({ muted_until: null, muted_reason: null })
        .eq('id', userId);
    }
  }

  return { ban, mute };
}

export async function issuePlatformBan(
  supabase: SupabaseClient,
  params: {
    targetUserId: string;
    actorUserId: string;
    banType: 'permanent' | 'temporary';
    reason: string;
    expiresAt: string | null;
    isProtectedTarget: boolean;
  }
): Promise<{ ok: boolean; error?: string; statusCode?: number; ban?: ActiveBanState }> {
  if (params.targetUserId === params.actorUserId) {
    return { ok: false, statusCode: 400, error: 'Self-ban is not allowed.' };
  }
  if (params.isProtectedTarget) {
    return { ok: false, statusCode: 403, error: 'Cannot ban a verified application owner account.' };
  }
  if (params.banType === 'temporary' && (!params.expiresAt || !isFutureIsoTimestamp(params.expiresAt))) {
    return { ok: false, statusCode: 400, error: 'Temporary ban requires a future expiration time.' };
  }

  const nowIso = new Date().toISOString();
  const cleanReason = params.reason.trim().slice(0, 400) || 'Banned by platform moderation.';

  // Check if an active permanent ban already exists to report conflicts clearly
  const existing = await supabase
    .from('platform_bans')
    .select('id, ban_type, reason, expires_at')
    .eq('user_id', params.targetUserId)
    .eq('is_active', true)
    .maybeSingle();

  if (!existing.error && existing.data) {
    // Supersede cleanly by deactivating previous row so unique index on (user_id) where is_active = true is respected
    await supabase
      .from('platform_bans')
      .update({
        is_active: false,
        revoked_at: nowIso,
        revoked_by: params.actorUserId,
        revoke_reason: 'Superseded by updated ban',
        updated_at: nowIso,
      })
      .eq('id', existing.data.id);
  }

  const expiresAt = params.banType === 'permanent' ? null : params.expiresAt;

  const insertRes = await supabase
    .from('platform_bans')
    .insert({
      user_id: params.targetUserId,
      banned_by: params.actorUserId,
      ban_type: params.banType,
      reason: cleanReason,
      expires_at: expiresAt,
      is_active: true,
    })
    .select('*')
    .maybeSingle();

  if (insertRes.error && !isMissingModerationTableError(insertRes.error)) {
    return { ok: false, statusCode: 400, error: insertRes.error.message };
  }

  // Update profiles mirror columns atomically (safe fallback if Migration 043 cols absent -> falls back to suspended)
  let profileUpdate = await supabase
    .from('profiles')
    .update({
      account_status: 'banned',
      ban_type: params.banType,
      ban_reason: cleanReason,
      ban_expires_at: expiresAt,
      suspended_at: nowIso,
      suspended_reason: cleanReason,
    })
    .eq('id', params.targetUserId);

  if (profileUpdate.error && isMissingModerationTableError(profileUpdate.error)) {
    profileUpdate = await supabase
      .from('profiles')
      .update({
        account_status: 'suspended',
        suspended_at: nowIso,
        suspended_reason: cleanReason,
      })
      .eq('id', params.targetUserId);
  }

  if (profileUpdate.error) {
    return { ok: false, statusCode: 400, error: profileUpdate.error.message };
  }

  return {
    ok: true,
    ban: {
      isBanned: true,
      banId: insertRes.data?.id ? String(insertRes.data.id) : null,
      banType: params.banType,
      reason: cleanReason,
      expiresAt,
      bannedAt: nowIso,
      bannedBy: params.actorUserId,
      accountStatus: 'banned',
    },
  };
}

export async function revokePlatformBan(
  supabase: SupabaseClient,
  params: { targetUserId: string; actorUserId: string; reason?: string }
): Promise<{ ok: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  const revokeReason = (params.reason || 'Unbanned by administrator').trim().slice(0, 300);

  await supabase
    .from('platform_bans')
    .update({
      is_active: false,
      revoked_by: params.actorUserId,
      revoked_at: nowIso,
      revoke_reason: revokeReason,
      updated_at: nowIso,
    })
    .eq('user_id', params.targetUserId)
    .eq('is_active', true);

  let updateRes = await supabase
    .from('profiles')
    .update({
      account_status: 'active',
      ban_type: null,
      ban_reason: null,
      ban_expires_at: null,
      suspended_at: null,
      suspended_reason: null,
    })
    .eq('id', params.targetUserId);

  if (updateRes.error && isMissingModerationTableError(updateRes.error)) {
    updateRes = await supabase
      .from('profiles')
      .update({
        account_status: 'active',
        suspended_at: null,
        suspended_reason: null,
      })
      .eq('id', params.targetUserId);
  }

  if (updateRes.error) {
    return { ok: false, error: updateRes.error.message };
  }
  return { ok: true };
}

export async function issuePlatformMute(
  supabase: SupabaseClient,
  params: {
    targetUserId: string;
    actorUserId: string;
    muteType: 'permanent' | 'temporary';
    reason: string;
    expiresAt: string | null;
    isProtectedTarget: boolean;
  }
): Promise<{ ok: boolean; error?: string; statusCode?: number; mute?: ActiveMuteState }> {
  if (params.targetUserId === params.actorUserId) {
    return { ok: false, statusCode: 400, error: 'Self-mute is not allowed.' };
  }
  if (params.isProtectedTarget) {
    return { ok: false, statusCode: 403, error: 'Cannot mute a verified application owner account.' };
  }
  if (params.muteType === 'temporary' && (!params.expiresAt || !isFutureIsoTimestamp(params.expiresAt))) {
    return { ok: false, statusCode: 400, error: 'Temporary mute requires a future expiration time.' };
  }

  const nowIso = new Date().toISOString();
  const cleanReason = params.reason.trim().slice(0, 400) || 'Muted by platform moderation.';
  const expiresAt = params.muteType === 'permanent' ? null : params.expiresAt;

  await supabase
    .from('platform_mutes')
    .update({
      is_active: false,
      revoked_at: nowIso,
      revoked_by: params.actorUserId,
      revoke_reason: 'Superseded by updated mute',
      updated_at: nowIso,
    })
    .eq('user_id', params.targetUserId)
    .eq('is_active', true);

  const insertRes = await supabase
    .from('platform_mutes')
    .insert({
      user_id: params.targetUserId,
      muted_by: params.actorUserId,
      mute_type: params.muteType,
      reason: cleanReason,
      expires_at: expiresAt,
      is_active: true,
    })
    .select('*')
    .maybeSingle();

  if (insertRes.error && !isMissingModerationTableError(insertRes.error)) {
    return { ok: false, statusCode: 400, error: insertRes.error.message };
  }

  await supabase
    .from('profiles')
    .update({
      muted_until: expiresAt ?? '2099-12-31T23:59:59.000Z',
      muted_reason: cleanReason,
    })
    .eq('id', params.targetUserId);

  return {
    ok: true,
    mute: {
      isMuted: true,
      muteId: insertRes.data?.id ? String(insertRes.data.id) : null,
      muteType: params.muteType,
      reason: cleanReason,
      expiresAt,
      mutedAt: nowIso,
      mutedBy: params.actorUserId,
    },
  };
}

export async function revokePlatformMute(
  supabase: SupabaseClient,
  params: { targetUserId: string; actorUserId: string; reason?: string }
): Promise<{ ok: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  await supabase
    .from('platform_mutes')
    .update({
      is_active: false,
      revoked_by: params.actorUserId,
      revoked_at: nowIso,
      revoke_reason: (params.reason || 'Unmuted by administrator').trim().slice(0, 300),
      updated_at: nowIso,
    })
    .eq('user_id', params.targetUserId)
    .eq('is_active', true);

  await supabase
    .from('profiles')
    .update({ muted_until: null, muted_reason: null })
    .eq('id', params.targetUserId);

  return { ok: true };
}
export interface AccountShardRestrictionState {
  isRestricted: boolean;
  restrictionId: string | null;
  scope: 'account';
  reason: string;
  expiresAt: string | null;
  issuedAt: string | null;
  issuedBy: string | null;
}

/**
 * Checks whether ONE exact user account UUID has an active account-level Shard restriction.
 * Never checks IP, email, device ID, or any linked accounts — strictly scoped to `user_id`.
 */
export async function checkAccountShardRestriction(
  supabase: SupabaseClient,
  userId: string,
  nowMs = Date.now()
): Promise<AccountShardRestrictionState> {
  const cleanUserId = String(userId || '').trim();
  const base: AccountShardRestrictionState = {
    isRestricted: false,
    restrictionId: null,
    scope: 'account',
    reason: '',
    expiresAt: null,
    issuedAt: null,
    issuedBy: null,
  };
  if (!cleanUserId) return base;

  try {
    const { data, error } = await supabase
      .from('account_shard_restrictions')
      .select('id, user_id, scope, reason, expires_at, issued_by, is_active, created_at')
      .eq('user_id', cleanUserId)
      .eq('is_active', true)
      .eq('scope', 'account')
      .maybeSingle();

    if (error || !data) return base;

    const expiresAt = typeof data.expires_at === 'string' ? data.expires_at : null;
    if (expiresAt && !isFutureIsoTimestamp(expiresAt, nowMs)) {
      const nowIso = new Date(nowMs).toISOString();
      await supabase
        .from('account_shard_restrictions')
        .update({
          is_active: false,
          revoked_at: nowIso,
          revoke_reason: 'Temporary shard restriction expired automatically',
          updated_at: nowIso,
        })
        .eq('id', data.id)
        .eq('user_id', cleanUserId);
      return base;
    }

    return {
      isRestricted: true,
      restrictionId: String(data.id),
      scope: 'account',
      reason: typeof data.reason === 'string' ? data.reason : '',
      expiresAt,
      issuedAt: typeof data.created_at === 'string' ? data.created_at : null,
      issuedBy: typeof data.issued_by === 'string' ? data.issued_by : null,
    };
  } catch {
    return base;
  }
}

export async function issueAccountShardRestriction(
  supabase: SupabaseClient,
  params: {
    targetUserId: string;
    actorUserId: string | null;
    reason?: string;
    expiresAt?: string | null;
    isProtectedTarget?: boolean;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; restriction?: any }> {
  const targetUserId = String(params.targetUserId || '').trim();
  if (!targetUserId) {
    return { ok: false, statusCode: 400, error: 'Target account ID is required.' };
  }
  if (params.actorUserId && params.actorUserId === targetUserId) {
    return { ok: false, statusCode: 400, error: 'You cannot shard-ban your own account.' };
  }
  if (params.isProtectedTarget) {
    return { ok: false, statusCode: 403, error: 'Protected owner accounts cannot be shard-banned.' };
  }

  const nowIso = new Date().toISOString();
  const reason = (params.reason || '').trim().slice(0, 500) || 'Shard access restricted by owner.';

  // Verify target account exists cleanly
  const { data: targetProf, error: profErr } = await supabase
    .from('profiles')
    .select('id, username, display_name')
    .eq('id', targetUserId)
    .maybeSingle();

  if (profErr || !targetProf) {
    return { ok: false, statusCode: 404, error: 'Target user account not found.' };
  }

  // Deactivate any previous active shard restriction for this EXACT user_id only
  const prevRes = await supabase
    .from('account_shard_restrictions')
    .update({
      is_active: false,
      revoked_at: nowIso,
      revoked_by: params.actorUserId,
      revoke_reason: 'Superseded by updated shard restriction',
      updated_at: nowIso,
    })
    .eq('user_id', targetUserId)
    .eq('is_active', true);

  if (prevRes.error && isMissingModerationTableError(prevRes.error)) {
    return {
      ok: false,
      statusCode: 503,
      error: 'Apply supabase/migrations/058_official_bot_and_shard_ban_scope.sql first.',
    };
  }

  const { data, error } = await supabase
    .from('account_shard_restrictions')
    .insert({
      user_id: targetUserId,
      scope: 'account',
      reason,
      issued_by: params.actorUserId,
      is_active: true,
      expires_at: params.expiresAt ?? null,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single();

  if (error) {
    if (isMissingModerationTableError(error)) {
      return {
        ok: false,
        statusCode: 503,
        error: 'Apply supabase/migrations/058_official_bot_and_shard_ban_scope.sql first.',
      };
    }
    return { ok: false, statusCode: 400, error: error.message };
  }

  return {
    ok: true,
    restriction: {
      ...data,
      target: targetProf,
    },
  };
}

export async function revokeAccountShardRestriction(
  supabase: SupabaseClient,
  params: {
    targetUserId: string;
    actorUserId: string | null;
    reason?: string;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; revokedCount: number }> {
  const targetUserId = String(params.targetUserId || '').trim();
  if (!targetUserId) {
    return { ok: false, statusCode: 400, error: 'Target account ID is required.', revokedCount: 0 };
  }
  const nowIso = new Date().toISOString();
  const revokeReason = (params.reason || '').trim().slice(0, 500) || 'Revoked by owner';

  const { data, error } = await supabase
    .from('account_shard_restrictions')
    .update({
      is_active: false,
      revoked_by: params.actorUserId,
      revoked_at: nowIso,
      revoke_reason: revokeReason,
      updated_at: nowIso,
    })
    .eq('user_id', targetUserId)
    .eq('is_active', true)
    .select('id');

  if (error) {
    if (isMissingModerationTableError(error)) {
      return {
        ok: false,
        statusCode: 503,
        error: 'Apply supabase/migrations/058_official_bot_and_shard_ban_scope.sql first.',
        revokedCount: 0,
      };
    }
    return { ok: false, statusCode: 400, error: error.message, revokedCount: 0 };
  }

  return { ok: true, revokedCount: Array.isArray(data) ? data.length : 0 };
}

export async function listAccountShardRestrictions(
  supabase: SupabaseClient,
  activeOnly = true
): Promise<{ restrictions: any[]; migration058Applied: boolean; error?: string }> {
  let query = supabase
    .from('account_shard_restrictions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (activeOnly) {
    query = query.eq('is_active', true);
  }

  const res = await query;
  if (res.error) {
    if (isMissingModerationTableError(res.error)) {
      return { restrictions: [], migration058Applied: false };
    }
    return { restrictions: [], migration058Applied: true, error: res.error.message };
  }

  const rows = res.data ?? [];
  const userIds = Array.from(new Set(rows.map((r: any) => String(r.user_id || '')).filter(Boolean)));
  const profileMap = new Map<string, any>();
  if (userIds.length > 0) {
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .in('id', userIds);
    for (const p of profs ?? []) {
      profileMap.set(String((p as any).id), p);
    }
  }

  return {
    restrictions: rows.map((r: any) => ({
      ...r,
      target: profileMap.get(String(r.user_id)) ?? null,
    })),
    migration058Applied: true,
  };
}
