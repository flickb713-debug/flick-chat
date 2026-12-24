import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Crown,
  Gem,
  Gift,
  Minus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import perkBannerImg from '../assets/images/perk_profile_banner_1797700039494.jpg';
import perkEmojiImg from '../assets/images/perk_custom_emoji_1797700041572.jpg';
import perkScreenShareImg from '../assets/images/perk_hd_screenshare_1797700041053.jpg';
import perkReactionsImg from '../assets/images/perk_super_reactions_1797700040659.jpg';
import { findCountryByCode } from '../data/countries';
import { dedupeByKey } from '../lib/dedupe';
import {
  DEFAULT_COUNTRY_SHARDS_PRICING,
  detectClientRegion,
  formatRegionalPrice,
  PICK_YOUR_PLAN_ROWS,
  SHARDS_PLAN_DEFINITIONS,
} from '../lib/shardsConfig';
import {
  fetchShardsConfig,
  restoreShardsPurchase,
  startShardsCheckout,
} from '../services/flickApi';
import { GiftModal } from './GiftModal';
import type {
  Profile,
  ShardsConfigPayload,
  ShardsPlanPricing,
  ShardsStatePayload,
} from '../types/flick';

const FAVORITE_PERKS = [
  {
    id: 'perk_banner',
    title: 'Premium Profile Banner',
    description: 'Stand out across DMs, groups, and friends lists with rich obsidian & sky accents.',
    image: perkBannerImg,
  },
  {
    id: 'perk_emoji',
    title: 'Custom Emoji',
    description: 'Use your favorite custom squad emojis across every conversation and group.',
    image: perkEmojiImg,
  },
  {
    id: 'perk_screenshare',
    title: 'HD Screen Sharing',
    description: 'Share crisp high-definition gameplay and streams with your voice squad.',
    image: perkScreenShareImg,
  },
  {
    id: 'perk_reactions',
    title: 'Premium Reactions',
    description: 'Unlock unlimited animated Super Reactions for clutch moments in chat.',
    image: perkReactionsImg,
  },
];

interface ShardsViewProps {
  profile: Profile;
  shardsState: ShardsStatePayload | null;
  reducedMotion: boolean;
  onClose: () => void;
  onRefreshState: () => Promise<void>;
}

export const ShardsView: React.FC<ShardsViewProps> = ({
  profile,
  shardsState,
  reducedMotion,
  onClose,
  onRefreshState,
}) => {
  const fallbackRegion = useMemo(() => detectClientRegion(), []);
  const savedCountryInfo = useMemo(
    () => findCountryByCode(profile.country_code),
    [profile.country_code]
  );
  const activeCountryCode = savedCountryInfo?.code || fallbackRegion.country;
  const activeCountryInfo = useMemo(
    () => findCountryByCode(activeCountryCode),
    [activeCountryCode]
  );

  const [config, setConfig] = useState<ShardsConfigPayload | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('shards_monthly');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error' | 'success'; text: string } | null>(
    null
  );
  const [giftPlan, setGiftPlan] = useState<ShardsPlanPricing | null>(null);

  useEffect(() => {
    let active = true;
    fetchShardsConfig(activeCountryCode)
      .then((data) => {
        if (active) setConfig(data);
      })
      .catch(() => {
        // Leave config null — fallback still shows only verified PK/IN defaults or "Price unavailable".
      });
    return () => {
      active = false;
    };
  }, [activeCountryCode]);

  const plans: ShardsPlanPricing[] = useMemo(() => {
    if (config?.plans && config.plans.length > 0 && config.country === activeCountryCode) {
      return config.plans;
    }
    return SHARDS_PLAN_DEFINITIONS.map((def) => {
      const builtIn = DEFAULT_COUNTRY_SHARDS_PRICING[activeCountryCode]?.[def.planId] ?? null;
      return {
        planId: def.planId,
        tier: def.tier,
        billingCycle: def.billingCycle,
        name: def.name,
        durationLabel: def.durationLabel,
        uploadLimitBytes: def.tier === 'shards' ? 2 * 1024 ** 3 : 550 * 1024 ** 2,
        benefits: def.benefits,
        currency: builtIn?.currency || activeCountryInfo?.currency || 'USD',
        countryCode: activeCountryCode,
        amountMinor: builtIn?.amountMinor ?? null,
        pricingConfigured: Boolean(builtIn && builtIn.amountMinor > 0),
        providerPriceId: null,
      };
    });
  }, [config, activeCountryCode, activeCountryInfo]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.planId === selectedPlanId) ?? plans[0],
    [plans, selectedPlanId]
  );

  const effectiveTier = shardsState?.effectiveTier ?? 'free';
  const activeSub = shardsState?.subscription ?? null;
  const displayCurrency = plans[0]?.currency || config?.currency || activeCountryInfo?.currency || 'USD';
  const countryLabel = activeCountryInfo
    ? `${activeCountryInfo.flag} ${activeCountryInfo.name} (${activeCountryInfo.code})`
    : activeCountryCode;

  const formatPlanPrice = (plan: ShardsPlanPricing) => {
    const formatted = formatRegionalPrice(plan.amountMinor, plan.currency, fallbackRegion.locale);
    if (!formatted) return 'Price unavailable';
    return `${formatted} / ${plan.billingCycle === 'yearly' ? 'yr' : 'mo'}`;
  };

  const handleSubscribe = async (plan: ShardsPlanPricing) => {
    if (!plan.pricingConfigured || !plan.amountMinor) {
      setNotice({
        kind: 'info',
        text: `Price unavailable for ${countryLabel}. Please wait for an administrator to configure pricing for this country.`,
      });
      return;
    }
    setBusyAction(`sub_${plan.planId}`);
    setNotice(null);
    try {
      const result = await startShardsCheckout({
        planId: plan.planId,
        countryCode: activeCountryCode,
      });
      if (result.checkoutUrl && typeof window !== 'undefined') {
        window.location.href = result.checkoutUrl;
        return;
      }
      setNotice({
        kind: 'info',
        text: result.message || 'Checkout initiated. Complete payment with the provider.',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Real payment billing is not configured on this server yet.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestore = async () => {
    setBusyAction('restore');
    setNotice(null);
    try {
      const res = await restoreShardsPurchase();
      await onRefreshState();
      setNotice({
        kind: res.restored ? 'success' : 'info',
        text: res.message,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to restore purchases right now.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const renderCell = (value: boolean | string) => {
    if (value === true) {
      return (
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-sky-500/20 text-sky-400">
          <Check className="w-3.5 h-3.5 stroke-[2.8]" />
        </span>
      );
    }
    if (value === false) {
      return <Minus className="w-4 h-4 text-[#525A6B] mx-auto" />;
    }
    return <span className="text-xs font-semibold text-white">{value}</span>;
  };

  return (
    <div className="relative h-full w-full overflow-y-auto bg-[#050608] text-white pb-24 lg:pb-12">
      {/* Subtle animated ambient sky-blue gradient backdrop */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 opacity-60 ${
          reducedMotion ? '' : 'animate-pulse'
        }`}
        style={{
          animationDuration: '9s',
          background:
            'radial-gradient(circle at 18% 12%, rgba(56, 189, 248, 0.16), transparent 42%), radial-gradient(circle at 82% 28%, rgba(14, 165, 233, 0.12), transparent 45%), radial-gradient(circle at 50% 90%, rgba(255, 255, 255, 0.04), transparent 50%)',
        }}
      />

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#050608]/85 backdrop-blur-xl flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back from Shards"
            className="min-h-[42px] min-w-[42px] rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-400 shrink-0">
              <Gem className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white truncate">
                Shards
              </h1>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={busyAction === 'restore'}
          onClick={() => void handleRestore()}
          className="min-h-[40px] px-3.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/12 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer press-scale shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'restore' ? 'animate-spin' : ''}`} />
          <span>Restore Purchase</span>
        </button>
      </header>

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-8">
        {/* Hero */}
        <section className="rounded-[28px] border border-white/12 bg-white/[0.03] backdrop-blur-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-3 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider uppercase text-sky-400">
              <Sparkles className="w-3.5 h-3.5" />
              <span>FLICK CHAT Premium</span>
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white leading-[1.08]">
              Unlock bigger uploads, custom media &amp; squad perks
            </h2>
            <p className="text-sm text-[#A5AEC0] leading-relaxed">
              Upgrade your FLICK CHAT experience with up to 2 GB file sharing, custom emojis, Super Reactions, HD screen sharing, and verified profile customization.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3 text-xs text-[#C7CDD9]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sky-400" />
                <span>
                  Current Plan:{' '}
                  <strong className="text-white">
                    {effectiveTier === 'shards'
                      ? 'Shards'
                      : effectiveTier === 'basic'
                      ? 'Shards Basic'
                      : 'Free'}
                  </strong>
                </span>
              </span>
              {activeSub?.expires_at && effectiveTier !== 'free' && (
                <>
                  <span aria-hidden="true" className="text-white/25">
                    ·
                  </span>
                  <span>
                    {activeSub.status === 'gifted' ? 'Expires' : 'Renews'}{' '}
                    {new Date(activeSub.expires_at).toLocaleDateString()}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-white/25">
                ·
              </span>
              <span className="text-[#9EA6B8]">Region: {countryLabel}</span>
            </div>
          </div>

          <div className="flex sm:flex-col items-center sm:items-end gap-3 shrink-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-gradient-to-br from-sky-400/25 via-sky-500/10 to-white/5 border border-sky-400/40 flex items-center justify-center shadow-[0_0_40px_-8px_rgba(56,189,248,0.5)]">
              <Crown className="w-8 h-8 sm:w-10 sm:h-10 text-sky-300" />
            </div>
            {selectedPlan && (
              <button
                type="button"
                onClick={() => setGiftPlan(selectedPlan)}
                className="min-h-[42px] px-4 rounded-2xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/45 text-sky-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer press-scale"
              >
                <Gift className="w-4 h-4 text-sky-300" />
                <span>Gift Subscription</span>
              </button>
            )}
          </div>
        </section>

        {notice && (
          <div
            role="status"
            className={`rounded-2xl px-4 py-3 text-xs sm:text-sm border ${
              notice.kind === 'error'
                ? 'bg-red-500/10 border-red-400/40 text-red-100'
                : notice.kind === 'success'
                ? 'bg-sky-500/15 border-sky-400/50 text-sky-100'
                : 'bg-white/[0.05] border-white/15 text-[#D5DBE8]'
            }`}
          >
            {notice.text}
          </div>
        )}

        {config && !config.paymentProviderConfigured && (
          <div className="rounded-2xl bg-white/[0.03] border border-sky-400/30 px-4 py-3 text-xs text-[#B6C0D2] leading-relaxed">
            Regional pricing and checkout are shown strictly from verified backend billing configuration. Connect Stripe or Google Play Billing on the server to enable live paid activations and subscription gifts.
          </div>
        )}

        {/* Plan Cards */}
        <section aria-label="Shards subscription plans" className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Choose your plan
            </h2>
            <p className="text-xs text-[#8E96A8]">Currency: {displayCurrency}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {dedupeByKey(plans, (p) => p.planId).map((plan) => {
              const isSelected = plan.planId === selectedPlanId;
              const isShards = plan.tier === 'shards';
              const isCurrent =
                effectiveTier === plan.tier && activeSub?.billing_cycle === plan.billingCycle;
              return (
                <motion.article
                  key={plan.planId}
                  whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                  onClick={() => setSelectedPlanId(plan.planId)}
                  className={`rounded-[24px] p-5 sm:p-6 border backdrop-blur-xl transition-all cursor-pointer flex flex-col justify-between gap-5 ${
                    isSelected
                      ? 'bg-sky-500/[0.11] border-sky-400 shadow-[0_18px_48px_-22px_rgba(56,189,248,0.65)]'
                      : 'bg-white/[0.03] border-white/12 hover:border-white/25'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-display text-lg font-bold text-white">{plan.name}</h3>
                          {isShards && (
                            <span className="text-[11px] font-semibold text-sky-300">
                              Full Tier
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[#9EA6B8]">
                          Duration: {plan.durationLabel} · {plan.tier === 'shards' ? '2 GB' : '550 MB'} uploads
                        </p>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-sky-400 border-sky-400 text-[#04121F]'
                            : 'border-white/25'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>

                    <p
                      className={`font-display text-2xl font-bold tracking-tight ${
                        plan.pricingConfigured ? 'text-white' : 'text-[#8E96A8]'
                      }`}
                    >
                      {formatPlanPrice(plan)}
                    </p>

                    <ul className="space-y-2">
                      {Array.from(new Set(plan.benefits)).map((benefit) => (
                        <li
                          key={`${plan.planId}-${benefit}`}
                          className="text-xs text-[#C7CDD9] flex items-start gap-2.5 leading-relaxed"
                        >
                          <Check className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                          <span>{benefit}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busyAction !== null || isCurrent}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPlanId(plan.planId);
                        void handleSubscribe(plan);
                      }}
                      className={`flex-1 min-h-[46px] px-4 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer press-scale disabled:opacity-50 ${
                        isCurrent
                          ? 'bg-white/10 text-white cursor-default'
                          : isSelected
                          ? 'bg-sky-400 hover:bg-sky-300 text-[#031321]'
                          : 'bg-white hover:bg-[#E6E9F0] text-[#06080C]'
                      }`}
                    >
                      <span>
                        {isCurrent
                          ? 'Active Plan'
                          : busyAction === `sub_${plan.planId}`
                          ? 'Opening...'
                          : `Subscribe to ${plan.tier === 'shards' ? 'Shards' : 'Basic'}`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setGiftPlan(plan);
                      }}
                      aria-label={`Gift ${plan.name}`}
                      title={`Gift ${plan.name}`}
                      className="min-h-[46px] min-w-[46px] rounded-2xl bg-white/[0.06] hover:bg-sky-500/20 border border-white/12 hover:border-sky-400/50 text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
                    >
                      <Gift className="w-4 h-4 text-sky-300" />
                    </button>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </section>

        {/* Favorite Shard Perks Carousel */}
        <section aria-label="Favorite Shard Perks" className="space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Favorite Shard Perks
            </h2>
            <p className="text-xs sm:text-sm text-[#9EA6B8]">
              Designed for high-contrast customization and seamless media sharing.
            </p>
          </div>

          <div className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory smooth-scroll-x">
            {FAVORITE_PERKS.map((perk) => (
              <article
                key={perk.id}
                className="min-w-[260px] sm:min-w-[280px] max-w-[300px] snap-start rounded-[22px] bg-white/[0.03] border border-white/12 overflow-hidden shrink-0 flex flex-col"
              >
                <div className="aspect-[16/10] w-full overflow-hidden bg-[#0B0D12]">
                  <img
                    src={perk.image}
                    alt={perk.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </div>
                <div className="p-4 space-y-1.5 flex-1">
                  <h3 className="font-display text-base font-bold text-white">{perk.title}</h3>
                  <p className="text-xs text-[#9EA6B8] leading-relaxed">{perk.description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Pick Your Plan Comparison Table */}
        <section aria-label="Pick Your Plan" className="space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Pick Your Plan
            </h2>
            <p className="text-xs sm:text-sm text-[#9EA6B8]">
              Compare verified feature limits across Free, Shards Basic, and Shards.
            </p>
          </div>

          <div className="rounded-[24px] border border-white/12 bg-white/[0.025] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[460px]">
                <thead>
                  <tr className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wider text-[#9EA6B8]">
                    <th className="py-3.5 px-4 sm:px-5 font-semibold">Feature</th>
                    <th className="py-3.5 px-3 text-center font-semibold">Free</th>
                    <th className="py-3.5 px-3 text-center font-semibold">Shards Basic</th>
                    <th className="py-3.5 px-4 text-center font-semibold text-sky-300">Shards</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.07] text-sm">
                  {PICK_YOUR_PLAN_ROWS.map((row) => (
                    <tr key={row.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-4 sm:px-5 text-xs sm:text-sm font-medium text-white">
                        {row.feature}
                      </td>
                      <td className="py-3.5 px-3 text-center">{renderCell(row.free)}</td>
                      <td className="py-3.5 px-3 text-center">{renderCell(row.basic)}</td>
                      <td className="py-3.5 px-4 text-center bg-sky-500/[0.04]">
                        {renderCell(row.shards)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      <GiftModal
        open={Boolean(giftPlan)}
        mode="subscription"
        currentUserId={profile.id}
        itemName={giftPlan?.name || 'Shards'}
        planDuration={giftPlan?.durationLabel}
        countryLabel={countryLabel}
        priceLabel={giftPlan ? formatPlanPrice(giftPlan) : 'Price unavailable'}
        priceAvailable={Boolean(giftPlan?.pricingConfigured && giftPlan?.amountMinor)}
        reducedMotion={reducedMotion}
        onClose={() => setGiftPlan(null)}
        onConfirmGift={async ({ recipient, message }) => {
          if (!giftPlan) return;
          const res = await startShardsCheckout({
            planId: giftPlan.planId,
            countryCode: activeCountryCode,
            recipientUserId: recipient.id,
            giftMessage: message,
          });
          if (res.checkoutUrl && typeof window !== 'undefined') {
            window.location.href = res.checkoutUrl;
          }
        }}
      />
    </div>
  );
};
