import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Ban, Check, Loader2, Lock, RotateCcw, ShoppingBag, Sparkles, X } from 'lucide-react';
import { NEW_YEAR_2027_EFFECTS } from '../data/newYear2027Catalog';
import { DEFAULT_PROFILE_EFFECTS, getProfileEffectMeta } from '../data/shopCatalog';
import { dedupeById } from '../lib/dedupe';
import {
  loadProfileEffectDurationSec,
  PROFILE_EFFECT_DURATION_OPTIONS,
  saveProfileEffectDurationSec,
  type ProfileEffectDurationSec,
} from '../lib/profileEffectPrefs';
import { isSafeMediaUrl } from '../lib/validation';
import type { Profile, ProfileEffect, UserProfileEffect } from '../types/flick';
import { Avatar } from './Avatar';
import { ProfileEffectOverlay } from './ProfileEffectOverlay';

interface ChangeProfileEffectSheetProps {
  open: boolean;
  profile: Profile;
  catalog: ProfileEffect[];
  ownedEffectIds: string[];
  ownedRecords?: UserProfileEffect[];
  equippedEffectId: string | null;
  durationSec?: ProfileEffectDurationSec;
  reducedMotion: boolean;
  onClose: () => void;
  onSave: (effectId: string | null, durationSec: ProfileEffectDurationSec) => Promise<void>;
  onOpenShop: () => void;
}

function formatAcquiredDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const ChangeProfileEffectSheet: React.FC<ChangeProfileEffectSheetProps> = ({
  open,
  profile,
  catalog,
  ownedEffectIds,
  ownedRecords = [],
  equippedEffectId,
  durationSec,
  reducedMotion,
  onClose,
  onSave,
  onOpenShop,
}) => {
  const [draftEffectId, setDraftEffectId] = useState<string | null>(equippedEffectId);
  const resolvedInitialDuration = durationSec ?? loadProfileEffectDurationSec(profile.id);
  const [draftDurationSec, setDraftDurationSec] = useState<ProfileEffectDurationSec>(
    resolvedInitialDuration
  );
  const [previewReplayKey, setPreviewReplayKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraftEffectId(equippedEffectId ?? null);
      setDraftDurationSec(durationSec ?? loadProfileEffectDurationSec(profile.id));
      setPreviewReplayKey((k) => k + 1);
      setError(null);
    }
  }, [open, equippedEffectId, durationSec, profile.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  const effectiveCatalog = useMemo(() => {
    const base = catalog.length > 0 ? catalog : DEFAULT_PROFILE_EFFECTS;
    const map = new Map(base.map((item) => [item.id, item]));
    const combined = [...base];
    for (const ny of NEW_YEAR_2027_EFFECTS) {
      if (!map.has(ny.id)) combined.push(ny);
    }
    return dedupeById(combined);
  }, [catalog]);

  const ownedItems = useMemo(() => {
    const ownedSet = new Set(ownedEffectIds);
    return dedupeById(effectiveCatalog.filter((item) => ownedSet.has(item.id)));
  }, [effectiveCatalog, ownedEffectIds]);

  const lockedNyEffects = useMemo(() => {
    const ownedSet = new Set(ownedEffectIds);
    return NEW_YEAR_2027_EFFECTS.filter((item) => !ownedSet.has(item.id));
  }, [ownedEffectIds]);

  const selectedMeta = useMemo(() => {
    if (!draftEffectId) return null;
    return (
      effectiveCatalog.find((e) => e.id === draftEffectId) ??
      getProfileEffectMeta(draftEffectId)
    );
  }, [effectiveCatalog, draftEffectId]);

  const selectedRecord = useMemo(
    () => ownedRecords.find((r) => r.effect_id === draftEffectId) ?? null,
    [ownedRecords, draftEffectId]
  );

  const acquiredLabel = formatAcquiredDate(selectedRecord?.purchased_at);
  const hasUnsavedChange =
    (draftEffectId ?? null) !== (equippedEffectId ?? null) ||
    draftDurationSec !== resolvedInitialDuration;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const savedDuration = saveProfileEffectDurationSec(draftDurationSec, profile.id);
      await onSave(draftEffectId ?? null, savedDuration);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile effect.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="change-profile-effect-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.18 }}
          onClick={() => {
            if (!saving) onClose();
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Change Profile Effect"
            initial={reducedMotion ? false : { y: '100%', opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reducedMotion ? undefined : { y: '100%', opacity: 0.9 }}
            transition={{
              duration: reducedMotion ? 0 : 0.24,
              ease: [0.16, 1, 0.3, 1],
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-[28px] sm:rounded-3xl bg-[#111114] border-t sm:border border-[#2A2A34] shadow-[0_-20px_60px_rgba(0,0,0,0.9)] max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Drag Handle */}
            <div className="pt-3 pb-1 flex justify-center shrink-0">
              <span aria-hidden="true" className="w-10 h-1 rounded-full bg-[#3F3F46]" />
            </div>

            {/* Header */}
            <div className="px-5 py-2.5 border-b border-[#22222B] flex items-center justify-between gap-3 shrink-0">
              <span className="w-10 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-base sm:text-lg font-bold text-white text-center truncate">
                Change Profile Effect
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                aria-label="Close Change Profile Effect"
                className="min-h-[40px] min-w-[40px] rounded-full bg-[#191920] hover:bg-[#24242E] border border-[#2D2D38] flex items-center justify-center text-[#B3B3BD] hover:text-white cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 smooth-scroll-y px-5 py-4 space-y-5">
              {/* Full Profile Card Preview */}
              <div className="relative rounded-3xl bg-[#0B0B0F] border border-[#262630] overflow-hidden shadow-xl">
                <ProfileEffectOverlay
                  effectId={draftEffectId}
                  animated={!reducedMotion}
                  active={open}
                  playOnce={true}
                  durationSec={draftDurationSec}
                  replayKey={`${draftEffectId ?? 'none'}-${draftDurationSec}-${previewReplayKey}`}
                  className="z-[5]"
                />

                <div className="relative h-24 w-full bg-[#07070A] overflow-hidden">
                  {isSafeMediaUrl(profile.banner_url) ? (
                    <img
                      src={profile.banner_url!}
                      alt="Profile banner preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-80"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-r from-[#18181D] via-[#0E0E12] to-[#DC2626]/25" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0F] via-black/30 to-transparent" />
                </div>

                <div className="relative z-10 px-5 pb-4 flex flex-col items-center text-center">
                  <div className="-mt-10 rounded-full p-1 bg-[#0B0B0F]">
                    <Avatar
                      src={profile.avatar_url}
                      name={profile.display_name}
                      size="lg"
                      shape="circle"
                      decorationId={profile.equipped_decoration_id}
                    />
                  </div>
                  <p className="mt-2 font-display text-base font-bold text-white truncate max-w-full">
                    {selectedMeta ? selectedMeta.name : 'No Profile Effect'}
                  </p>
                  {selectedMeta ? (
                    <p className="text-[11px] text-[#A1A1AA] mt-0.5">
                      {acquiredLabel ? `Acquired ${acquiredLabel} · ` : ''}
                      {selectedMeta.rarity}
                      {' · '}
                      {draftDurationSec}s playback
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#8E8E98] mt-0.5">
                      Display your profile card cleanly without an overlay effect
                    </p>
                  )}
                </div>
              </div>

              {/* Effect Duration Selector (3s / 4s / 5s / 6s) */}
              <div className="flex items-center justify-between gap-3 px-1">
                <div className="min-w-0">
                  <p className="font-display text-xs font-bold text-white">
                    Playback Duration
                  </p>
                  <p className="text-[11px] text-[#8E8E98]">
                    Plays once each time you open your profile
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div
                    role="radiogroup"
                    aria-label="Profile effect duration"
                    className="inline-flex items-center p-1 rounded-xl bg-[#18181F] border border-[#2A2A34]"
                  >
                    {PROFILE_EFFECT_DURATION_OPTIONS.map((sec) => {
                      const activeOpt = draftDurationSec === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          role="radio"
                          aria-checked={activeOpt}
                          data-testid={`effect-duration-${sec}s`}
                          onClick={() => {
                            setDraftDurationSec(sec);
                            setPreviewReplayKey((k) => k + 1);
                          }}
                          className={`min-h-[30px] px-2.5 rounded-lg text-xs font-mono-tabular font-semibold transition-colors cursor-pointer ${
                            activeOpt
                              ? 'bg-white text-black shadow-sm'
                              : 'text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {sec}s
                        </button>
                      );
                    })}
                  </div>
                  {draftEffectId && (
                    <button
                      type="button"
                      onClick={() => setPreviewReplayKey((k) => k + 1)}
                      aria-label="Replay effect preview"
                      title="Replay preview"
                      className="min-h-[38px] min-w-[38px] rounded-xl bg-[#18181F] hover:bg-[#24242E] border border-[#2A2A34] flex items-center justify-center text-[#D4D4D8] hover:text-white cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-2xl bg-[#DC2626]/12 border border-[#DC2626]/45 text-xs text-[#FCA5A5]"
                >
                  {error}
                </div>
              )}

              {/* Your Effects Grid */}
              <div className="space-y-3 pb-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-white">Your Effects</h3>
                  <span className="text-xs font-mono-tabular text-[#8E8E98]">
                    {ownedItems.length} owned
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                  {/* None */}
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    onClick={() => setDraftEffectId(null)}
                    aria-label="None — remove profile effect"
                    className={`aspect-square rounded-2xl p-2.5 flex flex-col items-center justify-center gap-2 border transition-all cursor-pointer ${
                      draftEffectId === null
                        ? 'bg-[#1D1115] border-2 border-[#DC2626] shadow-[0_0_0_2px_rgba(220,38,38,0.28)]'
                        : 'bg-[#17171C] border-[#2A2A34] hover:border-white/35'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-full bg-[#101014] border border-[#2C2C36] flex items-center justify-center text-[#A1A1AA]">
                      <Ban className="w-6 h-6" />
                    </div>
                    <span className="text-xs font-semibold text-white">None</span>
                  </motion.button>

                  {/* Shop */}
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    onClick={() => {
                      onClose();
                      onOpenShop();
                    }}
                    aria-label="Open Profile Effects Shop"
                    className="relative aspect-square rounded-2xl p-2.5 flex flex-col items-center justify-center gap-2 bg-[#171114] border border-[#312229] hover:border-[#DC2626] transition-all cursor-pointer"
                  >
                    <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-[#DC2626] text-[10px] font-bold tracking-wide text-white leading-none">
                      NEW
                    </span>
                    <div className="w-12 h-12 rounded-full bg-[#DC2626]/15 border border-[#DC2626]/45 flex items-center justify-center text-[#EF4444]">
                      <ShoppingBag className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-semibold text-white">Shop</span>
                  </motion.button>

                  {/* Owned Effects */}
                  {ownedItems.map((eff) => {
                    const isSelected = draftEffectId === eff.id;
                    return (
                      <motion.button
                        key={eff.id}
                        type="button"
                        whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                        onClick={() => {
                          setDraftEffectId(eff.id);
                          setPreviewReplayKey((k) => k + 1);
                        }}
                        aria-label={`Select ${eff.name}`}
                        aria-pressed={isSelected}
                        className={`relative aspect-square rounded-2xl p-2 flex flex-col items-center justify-end gap-1.5 border overflow-hidden transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#1D0F14] border-2 border-[#DC2626] shadow-[0_0_0_2px_rgba(239,68,68,0.28)]'
                            : 'bg-[#121217] border-[#2A2A34] hover:border-white/35'
                        }`}
                      >
                        <ProfileEffectOverlay
                          effectId={eff.id}
                          variant="compact"
                          animated={!reducedMotion}
                        />
                        <div className="relative z-10 w-8 h-8 rounded-full bg-black/70 border border-white/15 flex items-center justify-center mb-auto mt-2">
                          <Sparkles
                            className="w-4 h-4"
                            style={{ color: eff.accent_color || '#EF4444' }}
                          />
                        </div>
                        <span className="relative z-10 text-[10px] font-semibold text-white truncate max-w-full px-1">
                          {eff.name}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>

                {ownedItems.length === 0 && (
                  <p className="text-xs text-[#8E8E98] text-center pt-1">
                    Visit the Shop tile above to unlock animated effects like New Year 2027 Fireworks, Starfall, and Neon Galaxy Aura.
                  </p>
                )}

                {lockedNyEffects.length > 0 && (
                  <div className="pt-3 border-t border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-200 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>New Year 2027 Effects — Locked</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenShop();
                        }}
                        className="text-[11px] font-semibold text-amber-200 hover:underline cursor-pointer"
                      >
                        Unlock in Shop →
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {lockedNyEffects.map((eff) => (
                        <button
                          key={eff.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenShop();
                          }}
                          className="relative rounded-xl bg-[#131318] border border-white/10 hover:border-amber-300/45 p-2 flex flex-col items-center text-center gap-1 cursor-pointer overflow-hidden opacity-85 hover:opacity-100 transition-opacity"
                        >
                          <div className="relative w-12 h-12 rounded-lg overflow-hidden bg-black/50 flex items-center justify-center">
                            <ProfileEffectOverlay
                              effectId={eff.id}
                              variant="compact"
                              animated={!reducedMotion}
                            />
                            <Lock className="relative z-10 w-3.5 h-3.5 text-amber-200" />
                          </div>
                          <span className="text-[10px] font-semibold text-white/85 truncate max-w-full">
                            {eff.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Action Bar */}
            <div className="px-5 py-3.5 bg-[#0D0D10] border-t border-[#22222B] pb-safe flex items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="min-h-[46px] px-5 rounded-2xl bg-[#191920] hover:bg-[#22222B] border border-[#2D2D38] text-sm font-semibold text-[#D4D4D8] hover:text-white cursor-pointer press-scale"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className={`flex-1 min-h-[46px] px-5 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer press-scale transition-colors disabled:opacity-50 ${
                  hasUnsavedChange
                    ? 'bg-[#DC2626] hover:bg-[#EF4444] text-white shadow-[0_8px_24px_-8px_rgba(220,38,38,0.8)]'
                    : 'bg-white hover:bg-white/90 text-black'
                }`}
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Save</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
