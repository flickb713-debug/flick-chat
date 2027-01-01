import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Ban, Check, Loader2, Lock, ShoppingBag, Sparkles, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { AvatarDecoration } from './AvatarDecoration';
import { preloadDecorationAssets } from './AnimatedAvatarDecoration';
import { NEW_YEAR_2027_DECORATIONS } from '../data/newYear2027Catalog';
import { getDecorationMeta } from '../data/shopCatalog';
import { dedupeById } from '../lib/dedupe';
import type { AvatarDecoration as AvatarDecorationType, Profile, UserDecoration } from '../types/flick';

interface ChangeAvatarDecorationSheetProps {
  open: boolean;
  profile: Profile;
  catalog: AvatarDecorationType[];
  ownedDecorationIds: string[];
  ownedRecords?: UserDecoration[];
  equippedDecorationId: string | null;
  reducedMotion: boolean;
  onClose: () => void;
  onSave: (decorationId: string | null) => Promise<void>;
  onOpenShop: () => void;
}

type PreviewVariationId = 'live' | 'ember' | 'compact' | 'paused';

const PREVIEW_VARIATIONS: Array<{
  id: PreviewVariationId;
  label: string;
  backdrop: string;
  previewSize: number;
  animated: boolean;
}> = [
  {
    id: 'live',
    label: 'Profile Live',
    backdrop: 'bg-[#09090C]',
    previewSize: 112,
    animated: true,
  },
  {
    id: 'ember',
    label: 'Studio Stage',
    backdrop: 'bg-gradient-to-b from-[#1A1A20] to-[#0A0A0D]',
    previewSize: 112,
    animated: true,
  },
  {
    id: 'compact',
    label: 'Chat View',
    backdrop: 'bg-[#121216]',
    previewSize: 80,
    animated: true,
  },
  {
    id: 'paused',
    label: 'Still Frame',
    backdrop: 'bg-[#0D0D10]',
    previewSize: 112,
    animated: false,
  },
];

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

export const ChangeAvatarDecorationSheet: React.FC<ChangeAvatarDecorationSheetProps> = ({
  open,
  profile,
  catalog,
  ownedDecorationIds,
  ownedRecords = [],
  equippedDecorationId,
  reducedMotion,
  onClose,
  onSave,
  onOpenShop,
}) => {
  const [draftDecorationId, setDraftDecorationId] = useState<string | null>(equippedDecorationId);
  const [variation, setVariation] = useState<PreviewVariationId>('live');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraftDecorationId(equippedDecorationId ?? null);
      setVariation('live');
      setError(null);
      if (ownedDecorationIds.length > 0) {
        preloadDecorationAssets(ownedDecorationIds.slice(0, 16));
      }
    }
  }, [open, equippedDecorationId, ownedDecorationIds]);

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
    const map = new Map(catalog.map((item) => [item.id, item]));
    const combined = [...catalog];
    for (const ny of NEW_YEAR_2027_DECORATIONS) {
      if (!map.has(ny.id)) combined.push(ny);
    }
    return dedupeById(combined);
  }, [catalog]);

  const ownedItems = useMemo(() => {
    const ownedSet = new Set(ownedDecorationIds);
    return dedupeById(effectiveCatalog.filter((item) => ownedSet.has(item.id)));
  }, [effectiveCatalog, ownedDecorationIds]);

  const lockedNyItems = useMemo(() => {
    const ownedSet = new Set(ownedDecorationIds);
    return NEW_YEAR_2027_DECORATIONS.filter((item) => !ownedSet.has(item.id));
  }, [ownedDecorationIds]);

  const selectedMeta = useMemo(() => {
    if (!draftDecorationId) return null;
    return (
      effectiveCatalog.find((d) => d.id === draftDecorationId) ??
      getDecorationMeta(draftDecorationId)
    );
  }, [effectiveCatalog, draftDecorationId]);

  const selectedRecord = useMemo(
    () => ownedRecords.find((r) => r.decoration_id === draftDecorationId) ?? null,
    [ownedRecords, draftDecorationId]
  );

  const acquiredLabel = formatAcquiredDate(selectedRecord?.purchased_at);
  const activeVariation =
    PREVIEW_VARIATIONS.find((v) => v.id === variation) ?? PREVIEW_VARIATIONS[0];
  const hasUnsavedChange = (draftDecorationId ?? null) !== (equippedDecorationId ?? null);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(draftDecorationId ?? null);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save avatar decoration.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="change-decoration-backdrop"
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
            aria-label="Change Avatar Decoration"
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
              <span
                aria-hidden="true"
                className="w-10 h-1 rounded-full bg-[#3F3F46]"
              />
            </div>

            {/* Header */}
            <div className="px-5 py-2.5 border-b border-[#22222B] flex items-center justify-between gap-3 shrink-0">
              <span className="w-10 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-base sm:text-lg font-bold text-white text-center truncate">
                Change Avatar Decoration
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                aria-label="Close Change Avatar Decoration"
                className="min-h-[40px] min-w-[40px] rounded-full bg-[#191920] hover:bg-[#24242E] border border-[#2D2D38] flex items-center justify-center text-[#B3B3BD] hover:text-white cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body (Preview Stage + Your Decorations Grid) */}
            <div className="flex-1 smooth-scroll-y px-5 py-4 space-y-5">
              {/* Main Preview Area */}
              <div
                className={`rounded-3xl border border-[#262630] p-5 transition-colors duration-200 ${activeVariation.backdrop}`}
              >
                <div className="flex items-center justify-center gap-4 sm:gap-6">
                  {/* Large Circular User Avatar + Selected Decoration */}
                  <div className="flex-1 flex flex-col items-center justify-center py-2">
                    <AvatarDecoration
                      avatarUrl={profile.avatar_url}
                      decorationId={draftDecorationId}
                      name={profile.display_name}
                      size={activeVariation.previewSize}
                      fitWithinPx={188}
                      animated={!reducedMotion && activeVariation.animated}
                      showStatus
                      status={profile.status}
                    />
                  </div>

                  {/* Four Small Preview Variations on the Right (when decoration selected) */}
                  {draftDecorationId && (
                    <div
                      aria-label="Preview variations"
                      className="flex flex-col gap-2 shrink-0"
                    >
                      {PREVIEW_VARIATIONS.map((variant) => {
                        const active = variation === variant.id;
                        return (
                          <button
                            key={variant.id}
                            type="button"
                            onClick={() => setVariation(variant.id)}
                            title={variant.label}
                            aria-label={`Preview mode: ${variant.label}`}
                            className={`w-11 h-11 rounded-full flex items-center justify-center border transition-all cursor-pointer press-scale ${
                              active
                                ? 'border-2 border-[#DC2626] bg-[#1E0A0D] shadow-[0_0_12px_rgba(220,38,38,0.45)]'
                                : 'border-[#2E2E39] bg-[#141419] hover:border-white/40 opacity-80 hover:opacity-100'
                            }`}
                          >
                            <AvatarDecoration
                              avatarUrl={profile.avatar_url}
                              decorationId={draftDecorationId}
                              name={profile.display_name}
                              size={24}
                              fitWithinPx={36}
                              animated={!reducedMotion && variant.animated}
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Decoration Title & Acquisition / Expiration Details */}
                <div className="mt-3 pt-3 border-t border-white/10 text-center space-y-1">
                  <p className="font-display text-base font-bold text-white">
                    {selectedMeta ? selectedMeta.name : 'None'}
                  </p>
                  {selectedMeta ? (
                    <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-[#A1A1AA]">
                      {acquiredLabel && (
                        <>
                          <span>Acquired {acquiredLabel}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>Permanent · Never expires</span>
                    </div>
                  ) : (
                    <p className="text-xs text-[#8E8E98]">
                      Display your profile avatar without a ring decoration
                    </p>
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

              {/* Your Decorations 3-Column Grid */}
              <div className="space-y-3 pb-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-white">
                    Your Decorations
                  </h3>
                  <span className="text-xs font-mono-tabular text-[#8E8E98]">
                    {ownedItems.length} owned
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                  {/* Tile 1: None */}
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    onClick={() => setDraftDecorationId(null)}
                    aria-label="None — remove avatar decoration"
                    className={`aspect-square rounded-2xl p-2.5 flex flex-col items-center justify-center gap-2 border transition-all cursor-pointer ${
                      draftDecorationId === null
                        ? 'bg-[#1D1115] border-2 border-[#DC2626] shadow-[0_0_0_2px_rgba(220,38,38,0.28)]'
                        : 'bg-[#17171C] border-[#2A2A34] hover:border-white/35'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-full bg-[#101014] border border-[#2C2C36] flex items-center justify-center text-[#A1A1AA]">
                      <Ban className="w-6 h-6" />
                    </div>
                    <span className="text-xs font-semibold text-white">None</span>
                  </motion.button>

                  {/* Tile 2: Shop (with NEW badge) */}
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    onClick={() => {
                      onClose();
                      onOpenShop();
                    }}
                    aria-label="Open Avatar Decoration Shop"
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

                  {/* Tile 3+: Owned Decorations ONLY */}
                  {ownedItems.map((dec) => {
                    const isSelected = draftDecorationId === dec.id;
                    return (
                      <motion.button
                        key={dec.id}
                        type="button"
                        whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                        onClick={() => setDraftDecorationId(dec.id)}
                        aria-label={`Select ${dec.name}`}
                        aria-pressed={isSelected}
                        className={`relative aspect-square rounded-2xl p-2 flex flex-col items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#1D0F14] border-2 border-[#DC2626] shadow-[0_0_0_2px_rgba(239,68,68,0.28)]'
                            : 'bg-[#17171C] border-[#2A2A34] hover:border-white/35'
                        }`}
                      >
                        <div className="flex-1 flex items-center justify-center bg-transparent">
                          <AvatarDecoration
                            avatarUrl={null}
                            centerMode="transparent"
                            decorationId={dec.id}
                            name={dec.name}
                            size={46}
                            fitWithinPx={68}
                            animated={!reducedMotion}
                          />
                        </div>
                        <span className="text-[11px] font-semibold text-white truncate max-w-full px-1">
                          {dec.name}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>

                {ownedItems.length === 0 && (
                  <p className="text-xs text-[#8E8E98] text-center pt-1">
                    Visit the Shop tile above to unlock animated decorations like FIRE AURA and New Year 2027 frames.
                  </p>
                )}

                {lockedNyItems.length > 0 && (
                  <div className="pt-3 border-t border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-200 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>New Year 2027 — Locked</span>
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
                      {lockedNyItems.map((dec) => (
                        <button
                          key={dec.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenShop();
                          }}
                          className="rounded-xl bg-[#131318] border border-white/10 hover:border-amber-300/45 p-2 flex flex-col items-center text-center gap-1 cursor-pointer opacity-80 hover:opacity-100 transition-opacity"
                        >
                          <div className="relative">
                            <AvatarDecoration
                              avatarUrl={null}
                              centerMode="transparent"
                              decorationId={dec.id}
                              name={dec.name}
                              size={36}
                              fitWithinPx={54}
                              animated={!reducedMotion}
                            />
                            <Lock className="w-3 h-3 text-amber-200 absolute -top-1 -right-1" />
                          </div>
                          <span className="text-[10px] font-semibold text-white/85 truncate max-w-full">
                            {dec.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Pinned Bottom Action Bar */}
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
