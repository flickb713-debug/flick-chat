import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_COUNTRY_SHARDS_PRICING,
  getEffectiveShardsTier,
  getTierEntitlements,
  SHARDS_PLAN_DEFINITIONS,
} from '../src/lib/shardsConfig.ts';
import { findCountryByCode } from '../src/data/countries.ts';
import { checkAccountShardRestriction } from './banLock.ts';
import { emitOfficialBotEvent } from './officialBotService.ts';
import type {
  ShardsConfigPayload,
  ShardsPlanPricing,
  ShardsStatePayload,
  ShardsTier,
  ShopGiftRecord,
  UserSubscription,
} from '../src/types/flick.ts';

export interface ShardsVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface ShardsAuthenticatedRequest extends Request {
  firebaseUser?: ShardsVerifiedUser;
}

interface PricingConfigEntry {
  currency: string;
  amountMinor: number;
  providerPriceId?: string | null;
}

type PricingEnvMap = Record<string, Record<string, PricingConfigEntry>>;

const COUNTRY_DEFAULT_CURRENCY: Record<string, string> = {
  US: 'USD',
  CA: 'CAD',
  GB: 'GBP',
  UK: 'GBP',
  DE: 'EUR',
  FR: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  IE: 'EUR',
  PT: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  ET: 'ETB',
  NG: 'NGN',
  KE: 'KES',
  ZA: 'ZAR',
  IN: 'INR',
  BR: 'BRL',
  MX: 'MXN',
  JP: 'JPY',
  KR: 'KRW',
  AU: 'AUD',
  NZ: 'NZD',
  SG: 'SGD',
  AE: 'AED',
  SA: 'SAR',
  PH: 'PHP',
  ID: 'IDR',
  TR: 'TRY',
  PL: 'PLN',
  SE: 'SEK',
  NO: 'NOK',
  CH: 'CHF',
};

function isMissingShardsSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('user_subscriptions') ||
    msg.includes('shards_plans') ||
    msg.includes('shop_gifts') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function parseConfiguredPricingEnv(): PricingEnvMap {
  const raw = process.env.SHARDS_PRICING_JSON?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as PricingEnvMap;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

export function isPaymentProviderConfigured(): {
  configured: boolean;
  providerName: string | null;
} {
  if (process.env.STRIPE_SECRET_KEY?.trim()) {
    return { configured: true, providerName: 'Stripe' };
  }
  if (process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim()) {
    return { configured: true, providerName: 'Google Play Billing' };
  }
  if (process.env.PAYMENT_CHECKOUT_URL_BASE?.trim() && process.env.PAYMENT_WEBHOOK_SECRET?.trim()) {
    return { configured: true, providerName: 'Configured Payment Provider' };
  }
  return { configured: false, providerName: null };
}

export function isGifProviderConfigured(): {
  configured: boolean;
  providerName: string | null;
} {
  if (process.env.KLIPY_API_KEY?.trim()) {
    return { configured: true, providerName: 'KLIPY' };
  }
  return { configured: false, providerName: null };
}

export function detectRequestCountry(req: Request): string {
  const queryCountry =
    typeof req.query.country === 'string' ? req.query.country.trim().toUpperCase() : '';
  if (/^[A-Z]{2}$/.test(queryCountry)) return queryCountry;

  const headerCountry = String(
    req.headers['cf-ipcountry'] ||
      req.headers['x-vercel-ip-country'] ||
      req.headers['x-country-code'] ||
      ''
  )
    .trim()
    .toUpperCase();
  if (/^[A-Z]{2}$/.test(headerCountry) && headerCountry !== 'XX') {
    return headerCountry;
  }

  const acceptLang = String(req.headers['accept-language'] || '');
  const langMatch = acceptLang.match(/[-_]([A-Za-z]{2})\b/);
  if (langMatch) return langMatch[1].toUpperCase();

  return 'US';
}

function currencyForCountry(country: string): string {
  const fromCatalog = findCountryByCode(country);
  if (fromCatalog?.currency) return fromCatalog.currency;
  return COUNTRY_DEFAULT_CURRENCY[country.toUpperCase()] || 'USD';
}

function isMissingOptionalTableError(err: unknown, tableHint: string): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes(tableHint.toLowerCase()) ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

async function resolveCountryPlans(
  supabaseAdmin: SupabaseClient | null,
  countryCode: string
): Promise<{
  country: string;
  countryName: string;
  defaultCurrency: string;
  plans: ShardsPlanPricing[];
}> {
  const countryInfo = findCountryByCode(countryCode);
  const country = countryInfo?.code ?? (countryCode.trim().toUpperCase() || 'US');
  const countryName = countryInfo?.name ?? country;
  const defaultCurrency = currencyForCountry(country);
  const pricingEnv = parseConfiguredPricingEnv();

  let dbPlans: Array<{
    plan_id: string;
    currency: string;
    amount_minor: number | null;
    regional_prices?: Record<string, PricingConfigEntry> | null;
    provider_price_id?: string | null;
    is_active?: boolean;
  }> = [];

  let dbCountryRows: Array<{
    country_code: string;
    plan_id: string;
    currency: string;
    amount_minor: number;
    provider_price_id?: string | null;
    is_active?: boolean;
  }> = [];

  if (supabaseAdmin) {
    try {
      const [plansRes, countryRes] = await Promise.all([
        supabaseAdmin
          .from('shards_plans')
          .select('plan_id, currency, amount_minor, regional_prices, provider_price_id, is_active')
          .eq('is_active', true),
        supabaseAdmin
          .from('country_shards_pricing')
          .select('country_code, plan_id, currency, amount_minor, provider_price_id, is_active')
          .eq('country_code', country)
          .eq('is_active', true),
      ]);
      if (!plansRes.error && Array.isArray(plansRes.data)) {
        dbPlans = plansRes.data as typeof dbPlans;
      }
      if (!countryRes.error && Array.isArray(countryRes.data)) {
        dbCountryRows = countryRes.data as typeof dbCountryRows;
      }
    } catch {
      // Non-fatal; fallback to env or verified built-in PK/IN defaults only.
    }
  }

  const plans: ShardsPlanPricing[] = SHARDS_PLAN_DEFINITIONS.map((def) => {
    const envForPlan = pricingEnv[def.planId];
    const envExact = envForPlan?.[country] || null;
    const dbCountryMatch = dbCountryRows.find((r) => r.plan_id === def.planId) ?? null;
    const dbPlanMatch = dbPlans.find((p) => p.plan_id === def.planId) ?? null;
    const dbRegionalEntry =
      dbPlanMatch?.regional_prices &&
      typeof dbPlanMatch.regional_prices === 'object' &&
      dbPlanMatch.regional_prices[country]
        ? dbPlanMatch.regional_prices[country]
        : null;
    const builtInCountryDefault = DEFAULT_COUNTRY_SHARDS_PRICING[country]?.[def.planId] ?? null;
    const envDefaultFallback = envForPlan?.DEFAULT || null;

    let currency = defaultCurrency;
    let amountMinor: number | null = null;
    let providerPriceId: string | null = null;

    if (envExact && typeof envExact.amountMinor === 'number' && envExact.amountMinor > 0) {
      currency = String(envExact.currency || defaultCurrency).toUpperCase();
      amountMinor = Math.floor(envExact.amountMinor);
      providerPriceId = envExact.providerPriceId ?? null;
    } else if (
      dbCountryMatch &&
      typeof dbCountryMatch.amount_minor === 'number' &&
      dbCountryMatch.amount_minor > 0
    ) {
      currency = String(dbCountryMatch.currency || defaultCurrency).toUpperCase();
      amountMinor = Math.floor(dbCountryMatch.amount_minor);
      providerPriceId = dbCountryMatch.provider_price_id ?? null;
    } else if (
      dbRegionalEntry &&
      typeof dbRegionalEntry.amountMinor === 'number' &&
      dbRegionalEntry.amountMinor > 0
    ) {
      currency = String(dbRegionalEntry.currency || defaultCurrency).toUpperCase();
      amountMinor = Math.floor(dbRegionalEntry.amountMinor);
      providerPriceId = dbRegionalEntry.providerPriceId ?? null;
    } else if (builtInCountryDefault) {
      currency = builtInCountryDefault.currency;
      amountMinor = builtInCountryDefault.amountMinor;
      providerPriceId = builtInCountryDefault.providerPriceId ?? null;
    } else if (
      envDefaultFallback &&
      typeof envDefaultFallback.amountMinor === 'number' &&
      envDefaultFallback.amountMinor > 0
    ) {
      currency = String(envDefaultFallback.currency || defaultCurrency).toUpperCase();
      amountMinor = Math.floor(envDefaultFallback.amountMinor);
      providerPriceId = envDefaultFallback.providerPriceId ?? null;
    } else if (
      dbPlanMatch &&
      typeof dbPlanMatch.amount_minor === 'number' &&
      Number.isFinite(dbPlanMatch.amount_minor) &&
      dbPlanMatch.amount_minor > 0 &&
      String(dbPlanMatch.currency || '').toUpperCase() === defaultCurrency
    ) {
      currency = String(dbPlanMatch.currency).toUpperCase();
      amountMinor = Math.floor(dbPlanMatch.amount_minor);
      providerPriceId = dbPlanMatch.provider_price_id ?? null;
    }

    const entitlements = getTierEntitlements(def.tier);
    return {
      planId: def.planId,
      tier: def.tier,
      billingCycle: def.billingCycle,
      name: def.name,
      durationLabel: def.durationLabel,
      uploadLimitBytes: entitlements.uploadLimitBytes,
      benefits: def.benefits,
      currency,
      countryCode: country,
      amountMinor,
      pricingConfigured: amountMinor !== null && amountMinor > 0,
      providerPriceId,
    };
  });

  return { country, countryName, defaultCurrency, plans };
}

export function buildFreeSubscription(userId: string): UserSubscription {
  return {
    id: null,
    user_id: userId,
    plan_id: null,
    tier: 'free',
    billing_cycle: null,
    status: 'free',
    started_at: null,
    expires_at: null,
    renew_at: null,
    provider: 'none',
    gifted_by: null,
  };
}

export async function resolveProfileByFirebaseUid(
  supabaseAdmin: SupabaseClient,
  firebaseUid: string
): Promise<{ id: string; display_name?: string; username?: string | null; email?: string | null } | null> {
  const selectAttempts = [
    'id, display_name, username, email',
    'id, display_name, email',
    'id, display_name',
    'id',
  ];
  let lastError: unknown = null;
  for (const cols of selectAttempts) {
    const res = await supabaseAdmin
      .from('profiles')
      .select(cols)
      .eq('firebase_uid', firebaseUid)
      .maybeSingle();
    if (!res.error) {
      if (!res.data || typeof (res.data as { id?: unknown }).id !== 'string') return null;
      return res.data as unknown as {
        id: string;
        display_name?: string;
        username?: string | null;
        email?: string | null;
      };
    }
    lastError = res.error;
    const msg = String((res.error as { message?: unknown }).message || '').toLowerCase();
    const code = String((res.error as { code?: unknown }).code || '');
    const isMissingCol =
      code === '42703' ||
      code === 'PGRST204' ||
      msg.includes('does not exist') ||
      msg.includes('schema cache');
    if (!isMissingCol) break;
  }
  throw lastError;
}

export async function resolveUserEffectiveShardsTier(
  supabaseAdmin: SupabaseClient,
  userId: string
): Promise<{
  subscription: UserSubscription;
  effectiveTier: ShardsTier;
  migration023Applied: boolean;
}> {
  const subRes = await supabaseAdmin
    .from('user_subscriptions')
    .select('*')
    .eq('user_id', userId)
    .in('status', ['active', 'gifted'])
    .order('expires_at', { ascending: false, nullsFirst: false })
    .limit(5);

  if (subRes.error) {
    if (isMissingShardsSchemaError(subRes.error)) {
      return {
        subscription: buildFreeSubscription(userId),
        effectiveTier: 'free',
        migration023Applied: false,
      };
    }
    throw subRes.error;
  }

  const rows = (Array.isArray(subRes.data) ? subRes.data : []) as UserSubscription[];
  for (const row of rows) {
    const tier = getEffectiveShardsTier({
      tier: row.tier,
      status: row.status,
      expiresAt: row.expires_at,
    });
    if (tier !== 'free') {
      return {
        subscription: row,
        effectiveTier: tier,
        migration023Applied: true,
      };
    }
  }

  return {
    subscription: rows[0] ?? buildFreeSubscription(userId),
    effectiveTier: 'free',
    migration023Applied: true,
  };
}

export function verifyWebhookHmacSignature(
  rawPayload: string,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  const cleanedSig = signatureHeader.trim().replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(cleanedSig)) return false;

  const expected = crypto.createHmac('sha256', secret).update(rawPayload, 'utf8').digest('hex');
  try {
    return crypto.timingSafeEqual(
      Buffer.from(cleanedSig, 'hex'),
      Buffer.from(expected, 'hex')
    );
  } catch {
    return false;
  }
}

export function createShardsRouter(deps: {
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
}) {
  const router = express.Router();

  /**
   * GET /api/shards/config
   * Returns real configured plans and regional pricing without ever inventing prices.
   */
  router.get('/config', async (req, res) => {
    const requestedCountry = detectRequestCountry(req);
    const paymentStatus = isPaymentProviderConfigured();
    const gifStatus = isGifProviderConfigured();
    const supabaseAdmin = deps.resolveSupabaseAdmin();

    const { country, countryName, defaultCurrency, plans } = await resolveCountryPlans(
      supabaseAdmin,
      requestedCountry
    );

    const payload: ShardsConfigPayload = {
      country,
      countryName,
      currency: plans[0]?.currency || defaultCurrency,
      paymentProviderConfigured: paymentStatus.configured,
      paymentProviderName: paymentStatus.providerName,
      gifProviderConfigured: gifStatus.configured,
      gifProviderName: gifStatus.providerName,
      plans,
    };

    res.json(payload);
  });

  /**
   * POST /api/shards/webhook
   * Verified server-to-server payment webhook. Rejects unsigned or invalid signatures with 401.
   * Note: Must run BEFORE authMiddleware so external payment providers can call it with HMAC signature.
   */
  router.post('/webhook', async (req, res) => {
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET?.trim() || '';
    if (!webhookSecret) {
      res.status(503).json({
        error: 'Payment webhook secret is not configured on this server.',
        code: 'PAYMENT_WEBHOOK_UNCONFIGURED',
      });
      return;
    }

    const signatureHeader =
      (req.headers['x-flick-signature'] as string | undefined) ||
      (req.headers['x-webhook-signature'] as string | undefined);
    const rawBody =
      typeof (req as Request & { rawBody?: string }).rawBody === 'string'
        ? (req as Request & { rawBody?: string }).rawBody!
        : JSON.stringify(req.body ?? {});

    if (!verifyWebhookHmacSignature(rawBody, signatureHeader, webhookSecret)) {
      res.status(401).json({
        error: 'Invalid or missing webhook signature.',
        code: 'INVALID_SIGNATURE',
      });
      return;
    }

    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const planId = typeof body.planId === 'string' ? body.planId.trim() : '';
    const providerRef =
      typeof body.providerSubscriptionId === 'string'
        ? body.providerSubscriptionId.trim()
        : typeof body.transactionId === 'string'
        ? body.transactionId.trim()
        : '';
    const giftedByUserId =
      typeof body.giftedByUserId === 'string' && body.giftedByUserId.trim()
        ? body.giftedByUserId.trim()
        : null;
    const provider =
      typeof body.provider === 'string' && body.provider.trim()
        ? body.provider.trim()
        : 'verified_webhook';

    const planDef = SHARDS_PLAN_DEFINITIONS.find((p) => p.planId === planId);

    if (!userId || !planDef) {
      res.status(400).json({ error: 'Valid userId and planId are required.' });
      return;
    }

    if (giftedByUserId && giftedByUserId === userId) {
      res.status(400).json({ error: 'Self-gifting subscriptions is not allowed.' });
      return;
    }

    try {
      const now = new Date();
      const expiresAt =
        typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt))
          ? new Date(Date.parse(body.expiresAt)).toISOString()
          : new Date(now.getTime() + planDef.durationDays * 86_400_000).toISOString();

      if (eventType === 'subscription.cancelled' || eventType === 'subscription.expired') {
        const nextStatus = eventType === 'subscription.cancelled' ? 'cancelled' : 'expired';
        await supabaseAdmin
          .from('user_subscriptions')
          .update({
            status: nextStatus,
            updated_at: now.toISOString(),
          })
          .eq('user_id', userId)
          .eq('plan_id', planDef.planId);

        res.json({ ok: true, status: nextStatus });
        return;
      }

      if (
        eventType !== 'subscription.activated' &&
        eventType !== 'subscription.renewed' &&
        eventType !== 'gift.completed'
      ) {
        res.status(400).json({ error: 'Unsupported webhook eventType.' });
        return;
      }

      // Replay protection: if providerRef was already completed in subscription_gifts, return idempotently without re-activating or double-notifying
      if (eventType === 'gift.completed' && providerRef) {
        const existingGift = await supabaseAdmin
          .from('subscription_gifts')
          .select('id, status')
          .eq('provider_payment_id', providerRef)
          .maybeSingle();
        if (
          !existingGift.error &&
          existingGift.data &&
          (existingGift.data as { status?: string }).status === 'completed'
        ) {
          res.json({ ok: true, replayed: true, message: 'Gift webhook already processed.' });
          return;
        }
      }

      const subStatus = eventType === 'gift.completed' || giftedByUserId ? 'gifted' : 'active';
      const insertRes = await supabaseAdmin
        .from('user_subscriptions')
        .upsert(
          {
            user_id: userId,
            plan_id: planDef.planId,
            tier: planDef.tier,
            billing_cycle: planDef.billingCycle,
            status: subStatus,
            started_at: now.toISOString(),
            expires_at: expiresAt,
            renew_at: subStatus === 'active' ? expiresAt : null,
            provider,
            provider_subscription_id: providerRef || null,
            gifted_by: giftedByUserId,
            updated_at: now.toISOString(),
          },
          providerRef ? { onConflict: 'provider_subscription_id' } : undefined
        )
        .select('*')
        .single();

      if (insertRes.error) throw insertRes.error;

      if (eventType === 'gift.completed' && giftedByUserId) {
        const rawCurrency =
          typeof body.currency === 'string' && /^[A-Za-z]{3}$/.test(body.currency.trim())
            ? body.currency.trim().toUpperCase()
            : 'USD';
        const rawCountry =
          typeof body.countryCode === 'string' && /^[A-Za-z]{2}$/.test(body.countryCode.trim())
            ? body.countryCode.trim().toUpperCase()
            : 'US';
        const rawAmountMinor =
          typeof body.amountMinor === 'number' && Number.isFinite(body.amountMinor) && body.amountMinor > 0
            ? Math.floor(body.amountMinor)
            : 0;
        const giftMessage =
          typeof body.message === 'string' ? body.message.trim().slice(0, 200) : '';

        if (rawAmountMinor > 0) {
          const giftUpsert = await supabaseAdmin.from('subscription_gifts').upsert(
            {
              sender_id: giftedByUserId,
              recipient_id: userId,
              plan_id: planDef.planId,
              duration_days: planDef.durationDays,
              country_code: rawCountry,
              currency: rawCurrency,
              amount_minor: rawAmountMinor,
              message: giftMessage,
              provider,
              provider_payment_id: providerRef || null,
              idempotency_key: providerRef || `wh_gift_${userId}_${planDef.planId}_${now.getTime()}`,
              status: 'completed',
              activated_at: now.toISOString(),
              expires_at: expiresAt,
              updated_at: now.toISOString(),
            },
            providerRef ? { onConflict: 'provider_payment_id' } : undefined
          );
          if (giftUpsert.error && !isMissingOptionalTableError(giftUpsert.error, 'subscription_gifts')) {
            throw giftUpsert.error;
          }
        }

        await supabaseAdmin.from('notifications').insert({
          user_id: userId,
          actor_id: giftedByUserId,
          type: 'system',
          title: `You received ${planDef.name}!`,
          body: giftMessage
            ? `Your ${planDef.name} gift is active through ${new Date(expiresAt).toLocaleDateString()}: "${giftMessage}"`
            : `Your ${planDef.name} gift is now active through ${new Date(expiresAt).toLocaleDateString()}.`,
          entity_id: planDef.planId,
          is_read: false,
        });
      }

      await emitOfficialBotEvent(supabaseAdmin, {
        eventType: eventType === 'gift.completed' || giftedByUserId ? 'shard_plan_gifted' : 'shard_plan_activated',
        actorUserId: giftedByUserId ?? userId,
        targetUserId: userId,
        planName: planDef.name,
        logOnly: true,
        extraPayload: {
          planId: planDef.planId,
          provider,
          expiresAt,
          webhookEvent: eventType,
        },
      }).catch(() => undefined);

      res.json({ ok: true, subscription: insertRes.data });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to process webhook event.',
      });
    }
  });

  // Require Firebase authentication for all user-specific Shards routes
  router.use(deps.authMiddleware);

  /**
   * GET /api/shards/me
   * Returns verified subscription state, effective upload limit, entitlements, and gift history.
   */
  router.get('/me', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const { subscription, effectiveTier, migration023Applied } =
        await resolveUserEffectiveShardsTier(supabaseAdmin, profile.id);
      const ent = getTierEntitlements(effectiveTier);

      let gifts: ShopGiftRecord[] = [];
      if (migration023Applied) {
        const giftRes = await supabaseAdmin
          .from('shop_gifts')
          .select('*')
          .or(`sender_id.eq.${profile.id},recipient_id.eq.${profile.id}`)
          .order('created_at', { ascending: false })
          .limit(30);

        if (!giftRes.error && Array.isArray(giftRes.data)) {
          const rawGifts = giftRes.data as ShopGiftRecord[];
          const participantIds = Array.from(
            new Set(rawGifts.flatMap((g) => [g.sender_id, g.recipient_id]))
          );
          if (participantIds.length > 0) {
            const profRes = await supabaseAdmin
              .from('profiles')
              .select('id, display_name, username, avatar_url')
              .in('id', participantIds);
            const profMap = new Map<
              string,
              Pick<NonNullable<ShopGiftRecord['sender']>, 'id' | 'display_name' | 'username' | 'avatar_url'>
            >();
            if (!profRes.error && Array.isArray(profRes.data)) {
              for (const p of profRes.data as Array<{
                id: string;
                display_name: string;
                username: string | null;
                avatar_url: string | null;
              }>) {
                profMap.set(p.id, p);
              }
            }
            gifts = rawGifts.map((g) => ({
              ...g,
              sender: profMap.get(g.sender_id) ?? null,
              recipient: profMap.get(g.recipient_id) ?? null,
            }));
          } else {
            gifts = rawGifts;
          }
        }
      }

      const payload: ShardsStatePayload = {
        subscription,
        effectiveTier,
        uploadLimitBytes: ent.uploadLimitBytes,
        uploadLimitLabel: ent.uploadLimitLabel,
        entitlements: {
          customEmojiAnywhere: ent.customEmojiAnywhere,
          specialBadge: ent.specialBadge,
          unlimitedSuperReactions: ent.unlimitedSuperReactions,
          hdScreenSharing: ent.hdScreenSharing,
          profileCustomization: ent.profileCustomization,
          premiumGifsAndStickers: ent.premiumGifsAndStickers,
          customMediaUploads: ent.customMediaUploads,
          giftSubscriptions: ent.giftSubscriptions,
        },
        gifts,
        migration023Applied,
      };

      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Shards subscription state.',
      });
    }
  });

  /**
   * POST /api/shards/checkout
   * Never fakes payment success. Returns 503 if no real payment provider is configured.
   */
  router.post('/checkout', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const callerProfile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
    if (callerProfile?.id) {
      const shardLock = await checkAccountShardRestriction(supabaseAdmin, callerProfile.id);
      if (shardLock.isRestricted) {
        res.status(403).json({
          error: `Shards access is restricted for this account only${shardLock.reason ? `: ${shardLock.reason}` : '.'}`,
          code: 'SHARD_RESTRICTED',
          scope: 'account',
          accountId: callerProfile.id,
          reason: shardLock.reason,
          expiresAt: shardLock.expiresAt,
        });
        return;
      }
    }

    const body = (req.body ?? {}) as {
      planId?: unknown;
      countryCode?: unknown;
      recipientUserId?: unknown;
      giftMessage?: unknown;
      idempotencyKey?: unknown;
    };
    const planId = typeof body.planId === 'string' ? body.planId.trim() : '';
    const recipientUserId =
      typeof body.recipientUserId === 'string' && body.recipientUserId.trim()
        ? body.recipientUserId.trim()
        : null;
    const requestedCountry =
      typeof body.countryCode === 'string' && /^[A-Za-z]{2}$/.test(body.countryCode.trim())
        ? body.countryCode.trim().toUpperCase()
        : detectRequestCountry(req);

    const planDef = SHARDS_PLAN_DEFINITIONS.find((p) => p.planId === planId);
    if (!planDef) {
      res.status(400).json({ error: 'Invalid Shards plan selected.' });
      return;
    }

    try {
      const caller = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!caller) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      if (recipientUserId) {
        if (recipientUserId === caller.id) {
          res.status(400).json({
            error: 'You cannot gift a Shards subscription to yourself.',
            code: 'SELF_GIFT_FORBIDDEN',
          });
          return;
        }
        const recipRes = await supabaseAdmin
          .from('profiles')
          .select('id')
          .eq('id', recipientUserId)
          .maybeSingle();
        if (recipRes.error || !recipRes.data) {
          res.status(404).json({ error: 'Gift recipient account not found.' });
          return;
        }
      }

      const { country, plans } = await resolveCountryPlans(supabaseAdmin, requestedCountry);
      const pricedPlan = plans.find((p) => p.planId === planDef.planId);
      if (!pricedPlan || !pricedPlan.pricingConfigured || !pricedPlan.amountMinor) {
        res.status(400).json({
          error: `Price unavailable for ${country}. An administrator must configure pricing for this country before checkout.`,
          code: 'PRICE_UNAVAILABLE',
          planId: planDef.planId,
          countryCode: country,
        });
        return;
      }

      const paymentStatus = isPaymentProviderConfigured();
      if (!paymentStatus.configured) {
        res.status(503).json({
          error:
            'Real payment billing is not configured on this server yet. No payment was charged and no subscription or gift was activated. Configure Stripe (STRIPE_SECRET_KEY + PAYMENT_WEBHOOK_SECRET) or Google Play Billing to enable live checkout.',
          code: 'PAYMENT_PROVIDER_UNCONFIGURED',
          planId: planDef.planId,
          countryCode: country,
          currency: pricedPlan.currency,
          amountMinor: pricedPlan.amountMinor,
          requiresVerifiedPayment: true,
        });
        return;
      }

      res.status(503).json({
        error: `${paymentStatus.providerName} credentials detected, but merchant checkout session creation and billing-country verification are not yet connected for this account. No subscription or gift was activated.`,
        code: 'PAYMENT_PROVIDER_INTEGRATION_REQUIRED',
        planId: planDef.planId,
        countryCode: country,
        currency: pricedPlan.currency,
        amountMinor: pricedPlan.amountMinor,
        requiresVerifiedPayment: true,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to start Shards checkout.',
      });
    }
  });

  /**
   * POST /api/shards/restore
   * Checks the verified database for any active or gifted subscription without faking activation.
   */
  router.post('/restore', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const { subscription, effectiveTier, migration023Applied } =
        await resolveUserEffectiveShardsTier(supabaseAdmin, profile.id);
      const ent = getTierEntitlements(effectiveTier);

      res.json({
        restored: effectiveTier !== 'free',
        effectiveTier,
        subscription,
        uploadLimitBytes: ent.uploadLimitBytes,
        uploadLimitLabel: ent.uploadLimitLabel,
        migration023Applied,
        message:
          effectiveTier !== 'free'
            ? `Restored active ${ent.label} subscription.`
            : 'No active or gifted Shards subscription was found for this account.',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to restore Shards purchases.',
      });
    }
  });

  /**
   * GET /api/shards/gifts
   * Lists the authenticated user's sent and received gifts.
   */
  router.get('/gifts', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const giftRes = await supabaseAdmin
        .from('shop_gifts')
        .select('*')
        .or(`sender_id.eq.${profile.id},recipient_id.eq.${profile.id}`)
        .order('created_at', { ascending: false })
        .limit(50);

      if (giftRes.error) {
        if (isMissingShardsSchemaError(giftRes.error)) {
          res.json({ gifts: [], migration023Applied: false });
          return;
        }
        throw giftRes.error;
      }

      res.json({ gifts: giftRes.data ?? [], migration023Applied: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load gift history.',
      });
    }
  });

  return router;
}
