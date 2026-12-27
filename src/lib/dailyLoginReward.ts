export const INITIAL_STARTER_COINS = 0;
export const DAILY_LOGIN_REWARD_COINS = 50;

/**
 * Returns the UTC calendar date key (YYYY-MM-DD) for a given timestamp.
 */
export function getUtcDateKey(input: Date | string | number = Date.now()): string {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the ISO timestamp for the next 00:00:00.000Z UTC reset boundary.
 */
export function getNextUtcMidnightIso(nowMs: number = Date.now()): string {
  const now = new Date(nowMs);
  const nextMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
    0
  );
  return new Date(nextMidnightMs).toISOString();
}

/**
 * Builds the deterministic idempotency key for a user's daily login claim on a UTC date.
 */
export function buildDailyLoginIdempotencyKey(userId: string, utcDate: string): string {
  return `daily_login:${userId}:${utcDate}`;
}

export interface DailyLoginStatus {
  rewardCoins: number;
  utcDate: string;
  lastClaimAt: string | null;
  claimedToday: boolean;
  canClaim: boolean;
  nextClaimAt: string;
  remainingMs: number;
}

/**
 * Evaluates daily login reward eligibility using 00:00 UTC calendar day boundaries.
 */
export function evaluateDailyLoginStatus(
  lastClaimAt: string | null | undefined,
  nowMs: number = Date.now()
): DailyLoginStatus {
  const utcDate = getUtcDateKey(nowMs);
  const nextClaimAt = getNextUtcMidnightIso(nowMs);
  const cleanLastClaim =
    typeof lastClaimAt === 'string' && lastClaimAt.trim() ? lastClaimAt.trim() : null;

  let claimedToday = false;
  if (cleanLastClaim) {
    const parsedMs = Date.parse(cleanLastClaim);
    if (Number.isFinite(parsedMs)) {
      const claimUtcDate = getUtcDateKey(parsedMs);
      claimedToday = claimUtcDate >= utcDate;
    }
  }

  const remainingMs = claimedToday ? Math.max(0, Date.parse(nextClaimAt) - nowMs) : 0;

  return {
    rewardCoins: DAILY_LOGIN_REWARD_COINS,
    utcDate,
    lastClaimAt: cleanLastClaim,
    claimedToday,
    canClaim: !claimedToday,
    nextClaimAt,
    remainingMs,
  };
}
