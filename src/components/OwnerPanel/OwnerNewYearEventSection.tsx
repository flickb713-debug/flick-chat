import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Coins, Flame, Gift, RefreshCw, ShoppingBag, Sparkles, Trophy } from 'lucide-react';
import type {
  AvatarDecoration,
  NewYearFestivalConfig,
  OwnerNewYearMetrics,
  ProfileEffect,
} from '../../types/flick';
import {
  getDefaultNewYearFestivalConfig,
  NEW_YEAR_2027_DECORATIONS,
  NEW_YEAR_2027_EFFECTS,
  NEW_YEAR_2027_MISSIONS,
} from '../../data/newYear2027Catalog';

interface OwnerNewYearEventSectionProps {
  config: NewYearFestivalConfig | null;
  metrics: OwnerNewYearMetrics | null;
  migration060Applied: boolean;
  catalogDecorations?: AvatarDecoration[];
  catalogEffects?: ProfileEffect[];
  loading?: boolean;
  onRefresh: () => Promise<void>;
  onSave: (patch: Partial<NewYearFestivalConfig>) => Promise<void>;
}

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/35 p-3.5';
const INPUT_CLS =
  'min-h-[40px] px-3 rounded-[16px] bg-[#000000] border-[1.5px] border-white/55 focus:border-white text-xs text-white placeholder:text-[#BDBDBD] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[40px] px-4 rounded-[16px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45';
const BTN_OUTLINE =
  'min-h-[40px] px-4 rounded-[16px] bg-[#0B0B0B] border-[1.5px] border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45';

function toDatetimeLocalInput(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function fromDatetimeLocalUtcInput(val: string, fallbackIso: string): string {
  if (!val) return fallbackIso;
  const parsed = new Date(`${val}:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? fallbackIso : parsed.toISOString();
}

export const OwnerNewYearEventSection: React.FC<OwnerNewYearEventSectionProps> = ({
  config,
  metrics,
  migration060Applied,
  catalogDecorations,
  catalogEffects,
  loading = false,
  onRefresh,
  onSave,
}) => {
  const [draft, setDraft] = useState<NewYearFestivalConfig>(() =>
    config ? config : getDefaultNewYearFestivalConfig()
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (config) {
      setDraft(config);
    }
  }, [config]);

  const decorations = catalogDecorations?.length ? catalogDecorations : NEW_YEAR_2027_DECORATIONS;
  const effects = catalogEffects?.length ? catalogEffects : NEW_YEAR_2027_EFFECTS;

  const breakdownMap = useMemo(() => {
    const map = new Map<string, { purchasesCount: number; coinsVolume: number }>();
    for (const row of metrics?.itemBreakdown || []) {
      map.set(row.itemId, {
        purchasesCount: row.purchasesCount,
        coinsVolume: row.coinsVolume,
      });
    }
    return map;
  }, [metrics]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    const defaults = getDefaultNewYearFestivalConfig();
    setDraft(defaults);
    setSaving(true);
    try {
      await onSave(defaults);
    } finally {
      setSaving(false);
    }
  };

  const updateItemOverride = (
    itemId: string,
    patch: { priceCoins?: number; isAvailable?: boolean },
    fallbackPrice: number
  ) => {
    setDraft((prev) => {
      const current = prev.itemOverrides?.[itemId] || {
        priceCoins: fallbackPrice,
        isAvailable: true,
      };
      return {
        ...prev,
        itemOverrides: {
          ...prev.itemOverrides,
          [itemId]: {
            priceCoins:
              patch.priceCoins !== undefined
                ? Math.max(0, Math.round(patch.priceCoins))
                : current.priceCoins,
            isAvailable:
              patch.isAvailable !== undefined ? patch.isAvailable : current.isAvailable,
          },
        },
      };
    });
  };

  return (
    <div className="space-y-4">
      {!migration060Applied && (
        <div className="rounded-[20px] border border-amber-400/50 bg-amber-500/10 p-4 text-xs text-amber-200">
          Database migration <span className="font-mono font-bold">060_new_year_2027_festival.sql</span> is not
          detected yet. Festival configuration changes are saved safely in memory until the migration is applied in
          Supabase.
        </div>
      )}

      {/* Header & Metrics */}
      <div className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[14px] bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-amber-300" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold uppercase text-white">
                New Year 2027 Event Manager
              </h2>
              <p className="text-xs text-[#DADADA]">
                Control festival schedule, celebration popups, profile fireworks, mission rewards, and collection pricing.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading || saving}
            className={`${BTN_OUTLINE} flex items-center gap-1.5`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className={INNER_CARD}>
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-[#BDBDBD] font-bold">
              <ShoppingBag className="w-3.5 h-3.5 text-amber-300" />
              2027 Purchases
            </div>
            <p className="font-display text-xl font-bold tabular-nums mt-1 text-white">
              {metrics?.totalPurchases ?? 0}
            </p>
          </div>

          <div className={INNER_CARD}>
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-[#BDBDBD] font-bold">
              <Coins className="w-3.5 h-3.5 text-amber-300" />
              Coins Spent
            </div>
            <p className="font-display text-xl font-bold tabular-nums mt-1 text-white">
              {(metrics?.totalCoinsSpent ?? 0).toLocaleString()}
            </p>
          </div>

          <div className={INNER_CARD}>
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-[#BDBDBD] font-bold">
              <Flame className="w-3.5 h-3.5 text-sky-300" />
              Missions Verified
            </div>
            <p className="font-display text-xl font-bold tabular-nums mt-1 text-white">
              {metrics?.completedMissionsCount ?? 0}
            </p>
          </div>

          <div className={INNER_CARD}>
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-[#BDBDBD] font-bold">
              <Trophy className="w-3.5 h-3.5 text-emerald-300" />
              Rewards Claimed
            </div>
            <p className="font-display text-xl font-bold tabular-nums mt-1 text-white">
              {metrics?.claimedMissionsCount ?? 0}
            </p>
          </div>

          <div className={INNER_CARD}>
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-[#BDBDBD] font-bold">
              <Gift className="w-3.5 h-3.5 text-purple-300" />
              Challenge #2 Claims
            </div>
            <p className="font-display text-xl font-bold tabular-nums mt-1 text-white">
              {metrics?.dailyChallenge2Completions ?? 0}
            </p>
          </div>
        </div>
      </div>

      {/* Global Switches & Schedule */}
      <div className={`${CARD} space-y-4`}>
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-white" />
          <h3 className="font-display text-sm font-bold uppercase text-white">
            Festival Schedule &amp; Global Toggles
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[
            {
              key: 'enabled' as const,
              title: 'Festival Active',
              desc: 'Master toggle for the 6-day (Jan 1–6) festival hub, timed missions, and 2027 shop availability.',
            },
            {
              key: 'popupEnabled' as const,
              title: 'Launch New Year Popup',
              desc: 'Show the dark rounded New Year 2027 welcome modal to users on app launch.',
            },
            {
              key: 'forceShowPopup' as const,
              title: 'Force Show Launch Popup',
              desc: 'Override popup date window so testing/celebration displays regardless of date.',
            },
            {
              key: 'profileOpeningFireworksEnabled' as const,
              title: 'Profile Opening Fireworks',
              desc: 'Trigger the 3-second golden 2027 fireworks welcome when viewing another profile.',
            },
          ].map((toggle) => {
            const val = Boolean(draft[toggle.key]);
            return (
              <div key={toggle.key} className={`${INNER_CARD} flex items-center justify-between gap-3`}>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">{toggle.title}</p>
                  <p className="text-[11px] text-[#BDBDBD] mt-0.5 leading-snug">{toggle.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, [toggle.key]: !val }))}
                  className={val ? BTN_PRIMARY : BTN_OUTLINE}
                >
                  {val ? 'ON' : 'OFF'}
                </button>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase text-[#DADADA]">Event Title</label>
            <input
              type="text"
              value={draft.eventName}
              onChange={(e) => setDraft((prev) => ({ ...prev, eventName: e.target.value }))}
              className={INPUT_CLS}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase text-[#DADADA]">Daily Festival Coin Bonus</label>
            <input
              type="number"
              min={0}
              max={100000}
              value={draft.dailyBonusCoins}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  dailyBonusCoins: Math.max(0, Number(e.target.value) || 0),
                }))
              }
              className={INPUT_CLS}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase text-[#DADADA]">Festival Start (UTC)</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalInput(draft.startDate)}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  startDate: fromDatetimeLocalUtcInput(e.target.value, prev.startDate),
                }))
              }
              className={INPUT_CLS}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase text-[#DADADA]">Festival End (UTC)</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalInput(draft.endDate)}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  endDate: fromDatetimeLocalUtcInput(e.target.value, prev.endDate),
                }))
              }
              className={INPUT_CLS}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase text-[#DADADA]">Popup Start (UTC)</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalInput(draft.popupStartDate)}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  popupStartDate: fromDatetimeLocalUtcInput(e.target.value, prev.popupStartDate),
                }))
              }
              className={INPUT_CLS}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase text-[#DADADA]">Popup End (UTC)</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalInput(draft.popupEndDate)}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  popupEndDate: fromDatetimeLocalUtcInput(e.target.value, prev.popupEndDate),
                }))
              }
              className={INPUT_CLS}
            />
          </div>
        </div>
      </div>

      {/* Mission Coin Rewards */}
      <div className={`${CARD} space-y-3`}>
        <h3 className="font-display text-sm font-bold uppercase text-white">
          Daily Timed Mission Coin Rewards
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {NEW_YEAR_2027_MISSIONS.map((mission) => {
            const rewardVal =
              draft.missionRewardCoins?.[mission.day] ?? mission.defaultRewardCoins;
            return (
              <div key={mission.id} className={`${INNER_CARD} space-y-2`}>
                <p className="text-xs font-bold text-white">{mission.title}</p>
                <p className="text-[11px] text-[#BDBDBD]">Unlocks: {mission.unlockItemName}</p>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-[#DADADA]">
                    Reward Coins
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={rewardVal}
                    onChange={(e) => {
                      const coins = Math.max(0, Number(e.target.value) || 0);
                      setDraft((prev) => ({
                        ...prev,
                        missionRewardCoins: {
                          ...prev.missionRewardCoins,
                          [mission.day]: coins,
                        },
                      }));
                    }}
                    className={INPUT_CLS}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Per-Item Pricing & Availability */}
      <div className={`${CARD} space-y-4`}>
        <h3 className="font-display text-sm font-bold uppercase text-white">
          New Year 2027 Decorations &amp; Effects Pricing
        </h3>

        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase text-[#BDBDBD]">
            Profile Decorations (4)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {decorations.map((dec) => {
              const override = draft.itemOverrides?.[dec.id] || {
                priceCoins: dec.price_coins,
                isAvailable: dec.is_available,
              };
              const stats = breakdownMap.get(dec.id);
              return (
                <div key={dec.id} className={`${INNER_CARD} space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{dec.name}</p>
                      <p className="text-[10px] text-[#BDBDBD] font-mono">
                        Purchased: {stats?.purchasesCount ?? 0} · Volume: {(stats?.coinsVolume ?? 0).toLocaleString()} Coins
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateItemOverride(
                          dec.id,
                          { isAvailable: !override.isAvailable },
                          dec.price_coins
                        )
                      }
                      className={override.isAvailable ? BTN_PRIMARY : BTN_OUTLINE}
                    >
                      {override.isAvailable ? 'ACTIVE' : 'DISABLED'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#DADADA] shrink-0">Price (Coins):</span>
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      value={override.priceCoins}
                      onChange={(e) =>
                        updateItemOverride(
                          dec.id,
                          { priceCoins: Number(e.target.value) || 0 },
                          dec.price_coins
                        )
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase text-[#BDBDBD]">
            Animated Profile Effects (4)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {effects.map((fx) => {
              const override = draft.itemOverrides?.[fx.id] || {
                priceCoins: fx.price_coins,
                isAvailable: fx.is_available,
              };
              const stats = breakdownMap.get(fx.id);
              return (
                <div key={fx.id} className={`${INNER_CARD} space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{fx.name}</p>
                      <p className="text-[10px] text-[#BDBDBD] font-mono">
                        Purchased: {stats?.purchasesCount ?? 0} · Volume: {(stats?.coinsVolume ?? 0).toLocaleString()} Coins
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateItemOverride(
                          fx.id,
                          { isAvailable: !override.isAvailable },
                          fx.price_coins
                        )
                      }
                      className={override.isAvailable ? BTN_PRIMARY : BTN_OUTLINE}
                    >
                      {override.isAvailable ? 'ACTIVE' : 'DISABLED'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#DADADA] shrink-0">Price (Coins):</span>
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      value={override.priceCoins}
                      onChange={(e) =>
                        updateItemOverride(
                          fx.id,
                          { priceCoins: Number(e.target.value) || 0 },
                          fx.price_coins
                        )
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetDefaults()}
            className={BTN_OUTLINE}
          >
            Reset Defaults
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className={BTN_PRIMARY}
          >
            {saving ? 'Saving...' : 'Save Event Configuration'}
          </button>
        </div>
      </div>
    </div>
  );
};
