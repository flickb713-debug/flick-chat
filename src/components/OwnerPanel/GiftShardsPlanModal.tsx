import React, { useEffect, useMemo, useState } from 'react';
import { Check, Gem, Gift, Loader2, X } from 'lucide-react';
import * as ownerApi from '../../services/ownerApi';
import { isSafeMediaUrl } from '../../lib/validation';
import type { OwnerGiftPlanOption, ShardsPlanGiftRecord } from '../../types/flick';

export interface GiftShardsTargetUser {
  id: string;
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  shards?: number | null;
}

interface GiftShardsPlanModalProps {
  open: boolean;
  initialUser: GiftShardsTargetUser | null;
  availableUsers?: GiftShardsTargetUser[];
  initialPlans?: OwnerGiftPlanOption[];
  onClose: () => void;
  onGifted: (result: {
    gift: ShardsPlanGiftRecord;
    recipientShardsAfter?: number;
    alreadyProcessed?: boolean;
  }) => Promise<void> | void;
}

export const GiftShardsPlanModal: React.FC<GiftShardsPlanModalProps> = ({
  open,
  initialUser,
  availableUsers = [],
  initialPlans,
  onClose,
  onGifted,
}) => {
  const [recipient, setRecipient] = useState<GiftShardsTargetUser | null>(initialUser);
  const [plans, setPlans] = useState<OwnerGiftPlanOption[]>(initialPlans ?? []);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [selectedPlanKey, setSelectedPlanKey] = useState<string>('');
  const [giftMessage, setGiftMessage] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRecipient(initialUser ?? availableUsers[0] ?? null);
    setGiftMessage('');
    setConfirmOpen(false);
    setError(null);

    if (initialPlans && initialPlans.length > 0) {
      setPlans(initialPlans);
      setSelectedPlanKey(`${initialPlans[0].planSource}:${initialPlans[0].planId}`);
      return;
    }

    let cancelled = false;
    setLoadingPlans(true);
    ownerApi
      .fetchOwnerGiftShardsPlans()
      .then((res) => {
        if (cancelled) return;
        const list = res.plans ?? [];
        setPlans(list);
        if (list.length > 0) {
          setSelectedPlanKey(`${list[0].planSource}:${list[0].planId}`);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load Shards Plans.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPlans(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, initialUser?.id]);

  const selectedPlan = useMemo(
    () => plans.find((p) => `${p.planSource}:${p.planId}` === selectedPlanKey) ?? plans[0] ?? null,
    [plans, selectedPlanKey]
  );

  if (!open) return null;

  const recipientLabel = recipient?.username
    ? `@${recipient.username}`
    : recipient?.display_name || recipient?.id || 'Selected User';

  const handleConfirmGift = async () => {
    if (!recipient?.id || !selectedPlan || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const idempotencyKey = `owner_gift_${recipient.id.slice(0, 8)}_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const res = await ownerApi.giftOwnerShardsPlan({
        recipientUserId: recipient.id,
        planSource: selectedPlan.planSource,
        planId: selectedPlan.planId,
        giftMessage: giftMessage.trim(),
        idempotencyKey,
      });
      setConfirmOpen(false);
      await onGifted(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to gift Shards Plan.');
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gift Shards Plan"
      className="fixed inset-0 z-[130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white text-white flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/25 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[12px] bg-white text-black flex items-center justify-center">
              <Gift className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">Gift Shards Plan</h2>
              <p className="text-[11px] text-[#BDBDBD]">
                Deliver full plan entitlements, duration, and shards directly to a user.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Gift Shards Plan"
            className="w-9 h-9 rounded-[12px] bg-black border border-white/30 hover:border-white flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* USER */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                USER
              </label>
              {availableUsers.length > 1 && (
                <select
                  aria-label="Select recipient user"
                  value={recipient?.id || ''}
                  onChange={(e) => {
                    const next = availableUsers.find((u) => u.id === e.target.value) ?? null;
                    if (next) setRecipient(next);
                  }}
                  className="h-8 px-2.5 rounded-[10px] bg-black border border-white/40 text-xs text-white focus:outline-none focus:border-white"
                >
                  {availableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.display_name || u.username || u.id} (@{u.username || 'user'})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {recipient ? (
              <div className="rounded-[18px] bg-black border-[1.5px] border-white/45 p-3.5 flex items-center gap-3">
                {isSafeMediaUrl(recipient.avatar_url) ? (
                  <img
                    src={recipient.avatar_url!}
                    alt={recipient.display_name || recipient.username || 'User avatar'}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-[12px] object-cover border border-white/30 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-[12px] bg-[#161616] border border-white/30 flex items-center justify-center font-display font-bold text-sm text-white shrink-0">
                    {String(recipient.display_name || recipient.username || 'U')
                      .slice(0, 1)
                      .toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white truncate">
                    {recipient.display_name || recipient.username || 'User'}
                  </div>
                  <div className="text-xs text-[#DADADA] truncate">
                    @{recipient.username || 'unknown'}
                  </div>
                  <div className="text-[11px] font-mono text-[#BDBDBD] truncate">
                    ID: {recipient.id}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[18px] bg-black border border-white/25 p-3.5 text-xs text-[#BDBDBD]">
                Select a recipient user to continue.
              </div>
            )}
          </div>

          {/* SHARDS PLAN */}
          <div className="space-y-2.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
              SHARDS PLAN
            </label>

            {loadingPlans ? (
              <div className="rounded-[18px] bg-black border border-white/25 p-5 flex items-center justify-center gap-2 text-xs text-[#DADADA]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading configured Shards Plans...</span>
              </div>
            ) : plans.length === 0 ? (
              <div className="rounded-[18px] bg-black border border-white/25 p-4 text-xs text-[#BDBDBD]">
                No active Shards Plans configured yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {plans.map((plan) => {
                  const key = `${plan.planSource}:${plan.planId}`;
                  const active = `${selectedPlan?.planSource}:${selectedPlan?.planId}` === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedPlanKey(key)}
                      className={`text-left rounded-[18px] p-3.5 border-[1.5px] transition cursor-pointer ${
                        active
                          ? 'bg-white text-black border-white'
                          : 'bg-black text-white border-white/35 hover:border-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-display text-sm font-bold truncate">
                            {plan.name}
                          </div>
                          <div
                            className={`text-[11px] font-mono mt-0.5 ${
                              active ? 'text-black/75' : 'text-[#DADADA]'
                            }`}
                          >
                            {plan.shardsQuantity.toLocaleString()} Shards · {plan.durationLabel}
                          </div>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-black border-black text-white'
                              : 'border-white/40 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                      </div>

                      {plan.benefits.length > 0 && (
                        <ul
                          className={`mt-2.5 space-y-1 text-[11px] ${
                            active ? 'text-black/85' : 'text-[#BDBDBD]'
                          }`}
                        >
                          {plan.benefits.slice(0, 3).map((b, i) => (
                            <li key={i} className="truncate">
                              · {b}
                            </li>
                          ))}
                        </ul>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* GIFT MESSAGE */}
          <div className="space-y-1.5">
            <label
              htmlFor="owner-gift-message"
              className="block text-[11px] font-bold uppercase tracking-wider text-[#DADADA]"
            >
              GIFT MESSAGE
            </label>
            <textarea
              id="owner-gift-message"
              rows={2}
              maxLength={500}
              value={giftMessage}
              onChange={(e) => setGiftMessage(e.target.value)}
              placeholder="Optional personal note to include with the gift..."
              className="w-full rounded-[16px] bg-black border-[1.5px] border-white/45 focus:border-white px-3.5 py-2.5 text-xs text-white placeholder:text-[#999999] focus:outline-none resize-none"
            />
          </div>

          {error && (
            <div className="rounded-[14px] bg-black border-[1.5px] border-white px-3.5 py-2.5 text-xs text-white">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-white/25 bg-[#000000] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-[16px] bg-[#0B0B0B] border-[1.5px] border-white text-white text-xs font-semibold hover:bg-white/10 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!recipient?.id || !selectedPlan || loadingPlans || submitting}
            onClick={() => setConfirmOpen(true)}
            className="min-h-[42px] px-5 rounded-[16px] bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-[#E5E5E5] disabled:opacity-45 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Gem className="w-3.5 h-3.5" />
            <span>GIFT PLAN</span>
          </button>
        </div>
      </div>

      {/* GIFT CONFIRMATION DIALOG */}
      {confirmOpen && selectedPlan && recipient && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Gift Shards Plan?"
          className="fixed inset-0 z-[140] bg-black/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-white">Gift Shards Plan?</h3>
            <div className="rounded-[16px] bg-black border border-white/30 p-3.5 space-y-1.5 text-xs">
              <p>
                <span className="text-[#BDBDBD]">Recipient: </span>
                <span className="font-bold text-white">
                  {recipient.display_name || recipientLabel} ({recipientLabel})
                </span>
              </p>
              <p>
                <span className="text-[#BDBDBD]">Plan: </span>
                <span className="font-bold text-white">{selectedPlan.name}</span>
              </p>
              <p>
                <span className="text-[#BDBDBD]">Shards: </span>
                <span className="font-mono font-bold text-white">
                  {selectedPlan.shardsQuantity.toLocaleString()} Shards ({selectedPlan.durationLabel})
                </span>
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="min-h-[40px] px-4 rounded-[14px] bg-black border-[1.5px] border-white text-white text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-45"
              >
                CANCEL
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmGift()}
                className="min-h-[40px] px-4 rounded-[14px] bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-[#E5E5E5] cursor-pointer disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>CONFIRM GIFT</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
