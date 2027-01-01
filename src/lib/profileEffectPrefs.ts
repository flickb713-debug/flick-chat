export type ProfileEffectDurationSec = 3 | 4 | 5 | 6;

export const PROFILE_EFFECT_DURATION_OPTIONS: readonly ProfileEffectDurationSec[] = [3, 4, 5, 6] as const;

export const DEFAULT_PROFILE_EFFECT_DURATION_SEC: ProfileEffectDurationSec = 4;

const STORAGE_KEY_PREFIX = 'flick_profile_effect_duration_sec';
const DEFAULT_GLOBAL_KEY = `${STORAGE_KEY_PREFIX}:default`;

export function normalizeProfileEffectDuration(
  raw: unknown
): ProfileEffectDurationSec {
  const n = typeof raw === 'number' ? Math.round(raw) : Number(raw);
  if (n === 3 || n === 4 || n === 5 || n === 6) {
    return n;
  }
  return DEFAULT_PROFILE_EFFECT_DURATION_SEC;
}

function getStorageKey(userId?: string | null): string {
  const trimmed = (userId ?? '').trim();
  return trimmed ? `${STORAGE_KEY_PREFIX}:${trimmed}` : DEFAULT_GLOBAL_KEY;
}

export function loadProfileEffectDurationSec(userId?: string | null): ProfileEffectDurationSec {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_PROFILE_EFFECT_DURATION_SEC;
  }
  try {
    const raw =
      window.localStorage.getItem(getStorageKey(userId)) ??
      window.localStorage.getItem(DEFAULT_GLOBAL_KEY);
    if (raw === null || raw === '') return DEFAULT_PROFILE_EFFECT_DURATION_SEC;
    return normalizeProfileEffectDuration(raw);
  } catch {
    return DEFAULT_PROFILE_EFFECT_DURATION_SEC;
  }
}

export function saveProfileEffectDurationSec(
  durationSec: ProfileEffectDurationSec,
  userId?: string | null
): ProfileEffectDurationSec {
  const normalized = normalizeProfileEffectDuration(durationSec);
  if (typeof window === 'undefined' || !window.localStorage) {
    return normalized;
  }
  try {
    window.localStorage.setItem(getStorageKey(userId), String(normalized));
    window.localStorage.setItem(DEFAULT_GLOBAL_KEY, String(normalized));
  } catch {
    // ignore storage errors
  }
  return normalized;
}
