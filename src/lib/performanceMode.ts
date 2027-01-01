/**
 * Adaptive Low-FPS Performance Engine for FLICK CHAT.
 * Detects weak/low-RAM devices and low frame-rate rendering (10–25 FPS) using
 * hardware hints plus a bounded startup probe (no continuous background loop).
 */

export type PerformanceTier = 'high' | 'balanced' | 'low';
export type PerformancePreference = 'auto' | PerformanceTier;

const PERF_PREF_KEY = 'flick_perf_mode_pref_v1';

let currentTier: PerformanceTier = 'high';
let initialized = false;
let probeStarted = false;
const listeners = new Set<(tier: PerformanceTier) => void>();

function readPreference(): PerformancePreference {
  try {
    if (typeof localStorage === 'undefined') return 'auto';
    const raw = localStorage.getItem(PERF_PREF_KEY);
    if (raw === 'low' || raw === 'balanced' || raw === 'high' || raw === 'auto') {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'auto';
}

function applyTierToDom(tier: PerformanceTier): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.perfMode = tier;
  root.classList.toggle('low-perf', tier === 'low');
  root.classList.toggle('balanced-perf', tier === 'balanced');
}

function detectHardwareTier(): PerformanceTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'high';
  }

  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return 'low';
    }
  } catch {
    // Ignore matchMedia errors
  }

  const nav = navigator as Navigator & {
    deviceMemory?: number;
    hardwareConcurrency?: number;
    connection?: { saveData?: boolean; effectiveType?: string };
  };

  const memory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null;
  const saveData = Boolean(nav.connection?.saveData);
  const netType = nav.connection?.effectiveType ?? '';

  if (
    saveData ||
    netType === 'slow-2g' ||
    netType === '2g' ||
    (memory !== null && memory <= 2) ||
    (cores !== null && cores <= 2)
  ) {
    return 'low';
  }

  if (
    (memory !== null && memory <= 4) ||
    (cores !== null && cores <= 4) ||
    netType === '3g'
  ) {
    return 'balanced';
  }

  return 'high';
}

function notifyTier(next: PerformanceTier): void {
  if (next === currentTier && initialized) return;
  currentTier = next;
  applyTierToDom(next);
  for (const listener of listeners) {
    try {
      listener(next);
    } catch {
      // Ignore subscriber errors
    }
  }
}

/**
 * Runs a single bounded ~24-frame rAF probe once per session to downgrade
 * devices rendering below ~28 FPS automatically, then stops completely.
 */
function runBoundedFpsProbe(): void {
  if (probeStarted || typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') {
    return;
  }
  if (readPreference() !== 'auto') return;
  probeStarted = true;

  let frames = 0;
  let last = performance.now();
  let totalDelta = 0;
  const MAX_FRAMES = 24;

  const sample = (now: number) => {
    if (typeof document !== 'undefined' && document.hidden) {
      // Do not falsely downgrade because the tab was backgrounded
      return;
    }
    const delta = now - last;
    last = now;

    // Ignore extreme tab-switch pauses (>250ms)
    if (delta > 0 && delta < 250) {
      totalDelta += delta;
      frames += 1;
    }

    if (frames < MAX_FRAMES) {
      window.requestAnimationFrame(sample);
      return;
    }

    const avgFrameMs = totalDelta / frames;
    if (avgFrameMs >= 42) {
      // ~23 FPS or lower
      notifyTier('low');
    } else if (avgFrameMs >= 26 && currentTier === 'high') {
      // ~24–38 FPS
      notifyTier('balanced');
    }
  };

  window.requestAnimationFrame(sample);
}

export function initPerformanceMode(): PerformanceTier {
  if (initialized) return currentTier;
  const pref = readPreference();
  const tier = pref === 'auto' ? detectHardwareTier() : pref;
  currentTier = tier;
  initialized = true;
  applyTierToDom(tier);

  if (pref === 'auto' && tier !== 'low' && typeof window !== 'undefined') {
    // Delay probe slightly so startup hydration does not skew frame timing
    window.setTimeout(() => {
      runBoundedFpsProbe();
    }, 1800);
  }

  return tier;
}

export function getPerformanceTier(): PerformanceTier {
  if (!initialized) {
    return initPerformanceMode();
  }
  return currentTier;
}

export function getPerformancePreference(): PerformancePreference {
  return readPreference();
}

export function setManualPerformanceMode(pref: PerformancePreference): PerformanceTier {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PERF_PREF_KEY, pref);
    }
  } catch {
    // Ignore storage errors
  }
  const next = pref === 'auto' ? detectHardwareTier() : pref;
  initialized = true;
  notifyTier(next);
  return next;
}

export function subscribePerformanceTier(listener: (tier: PerformanceTier) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Adaptive canvas DPR & particle-budget helper so VFX stay responsive on weak GPUs.
 */
export function getAdaptiveCanvasBudget(baseDprMax = 2): {
  tier: PerformanceTier;
  dpr: number;
  particleScale: number;
  minFrameMs: number;
} {
  const tier = getPerformanceTier();
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (tier === 'low') {
    return {
      tier,
      dpr: 1,
      particleScale: 0.4,
      minFrameMs: 66, // ~15 FPS cap to keep chat/buttons responsive
    };
  }
  if (tier === 'balanced') {
    return {
      tier,
      dpr: Math.min(1.25, rawDpr, baseDprMax),
      particleScale: 0.7,
      minFrameMs: 33, // ~30 FPS cap
    };
  }
  return {
    tier,
    dpr: Math.min(baseDprMax, rawDpr),
    particleScale: 1,
    minFrameMs: 0,
  };
}
