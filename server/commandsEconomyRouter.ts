import crypto from 'node:crypto';
import type { Request, Response, NextFunction, Router } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALL_ECONOMY_COMMAND_NAMES,
  buildDefaultCommandSetting,
  buildDefaultEconomySettings,
  ECONOMY_COMMAND_REGISTRY,
  SLASH_COMMAND_NAMES,
  SLASH_COMMAND_REGISTRY,
  type EconomyCommandName,
  type GroupCommandSetting,
  type GroupEconomySettings,
  type SlashCommandName,
} from '../src/lib/commandRegistry.ts';
import { emitOfficialBotEvent, insertOfficialBotMessage } from './officialBotService.ts';
import { buildOfficialBotMetadata } from '../src/lib/officialBot.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function isMissingSchemaError(err: unknown): boolean {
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

function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return null;
  }
  return null;
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanUuidArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => UUID_RE.test(v))
    )
  ).slice(0, 100);
}

function formatRemainingCooldown(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function randomIntInclusive(min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (lo === hi) return lo;
  return crypto.randomInt(lo, hi + 1);
}

export interface CommandEconomyMountDeps {
  router: Router;
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  resolveCallerProfile: (req: Request, supabase: SupabaseClient) => Promise<{
    id: string;
    username?: string | null;
    display_name?: string | null;
  } | null>;
  getGroupContext: (supabase: SupabaseClient, groupId: string, userId: string) => Promise<{
    group: Record<string, any> | null;
    member: Record<string, any> | null;
    roles: Array<Record<string, any>>;
    permissions: Record<string, boolean>;
    isBanned: boolean;
  }>;
  recordAudit: (
    supabase: SupabaseClient,
    entry: {
      conversationId: string;
      actorId: string;
      action: string;
      targetType: string;
      targetId: string;
      details?: Record<string, unknown>;
    }
  ) => Promise<void>;
  fetchProfilesMap: (supabase: SupabaseClient, ids: string[]) => Promise<Map<string, Record<string, any>>>;
}

export function mountCommandsAndEconomyRoutes(deps: CommandEconomyMountDeps): void {
  const {
    router,
    authMiddleware,
    resolveSupabaseAdmin,
    resolveCallerProfile,
    getGroupContext,
    recordAudit,
    fetchProfilesMap,
  } = deps;

  function isGroupAdminOrOwner(ctx: Awaited<ReturnType<typeof getGroupContext>>): boolean {
    if (!ctx.group || !ctx.member) return false;
    const role = String(ctx.member.role || '').toLowerCase();
    return Boolean(
      ctx.member.user_id === ctx.group.created_by ||
        role === 'owner' ||
        role === 'admin' ||
        ctx.permissions.manage_group_settings ||
        ctx.permissions.manage_community ||
        ctx.permissions.administrator
    );
  }

  function hasAnyRoleId(
    ctx: Awaited<ReturnType<typeof getGroupContext>>,
    roleIds: string[]
  ): boolean {
    if (!ctx.member || roleIds.length === 0) return false;
    const assigned = new Set<string>();
    if (typeof ctx.member.custom_role_id === 'string' && ctx.member.custom_role_id) {
      assigned.add(ctx.member.custom_role_id);
    }
    if (Array.isArray(ctx.member.additional_role_ids)) {
      for (const id of ctx.member.additional_role_ids) {
        if (typeof id === 'string' && id) assigned.add(id);
      }
    }
    return roleIds.some((id) => assigned.has(id));
  }

  function isEconomyAdmin(
    ctx: Awaited<ReturnType<typeof getGroupContext>>,
    econ: GroupEconomySettings
  ): boolean {
    return isGroupAdminOrOwner(ctx) || hasAnyRoleId(ctx, econ.admin_role_ids);
  }

  async function loadCommandSettingsMap(
    supabase: SupabaseClient,
    groupId: string
  ): Promise<{ map: Record<SlashCommandName, GroupCommandSetting>; migrationApplied: boolean }> {
    const defaults = Object.fromEntries(
      SLASH_COMMAND_NAMES.map((n) => [n, buildDefaultCommandSetting(n)])
    ) as Record<SlashCommandName, GroupCommandSetting>;

    const { data, error } = await supabase
      .from('group_command_settings')
      .select('*')
      .eq('conversation_id', groupId);

    if (error) {
      if (isMissingSchemaError(error)) {
        return { map: defaults, migrationApplied: false };
      }
      return { map: defaults, migrationApplied: true };
    }

    for (const row of (data ?? []) as Array<Record<string, any>>) {
      const name = String(row.command_name || '') as SlashCommandName;
      if (!SLASH_COMMAND_NAMES.includes(name)) continue;
      defaults[name] = {
        command_name: name,
        enabled: row.enabled !== false,
        required_permission: typeof row.required_permission === 'string' ? row.required_permission : '',
        allowed_role_ids: Array.isArray(row.allowed_role_ids) ? row.allowed_role_ids.map(String) : [],
        restricted_channel_ids: Array.isArray(row.restricted_channel_ids)
          ? row.restricted_channel_ids.map(String)
          : [],
        custom_response: typeof row.custom_response === 'string' ? row.custom_response : '',
        logging_channel_id: typeof row.logging_channel_id === 'string' ? row.logging_channel_id : null,
        require_confirmation: row.require_confirmation !== false,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
      };
    }

    return { map: defaults, migrationApplied: true };
  }

  async function loadEconomySettings(
    supabase: SupabaseClient,
    groupId: string
  ): Promise<{ settings: GroupEconomySettings; migrationApplied: boolean }> {
    const fallback = buildDefaultEconomySettings(groupId);
    const { data, error } = await supabase
      .from('group_economy_settings')
      .select('*')
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        return { settings: fallback, migrationApplied: false };
      }
      return { settings: fallback, migrationApplied: true };
    }
    if (!data) {
      return { settings: fallback, migrationApplied: true };
    }

    const row = data as Record<string, any>;
    const rawEnabledCmds = Array.isArray(row.enabled_commands)
      ? row.enabled_commands.map(String).filter((c) => (ALL_ECONOMY_COMMAND_NAMES as string[]).includes(c))
      : fallback.enabled_commands;

    return {
      migrationApplied: true,
      settings: {
        conversation_id: groupId,
        enabled: Boolean(row.enabled),
        currency_name: String(row.currency_name || 'Credits').slice(0, 32),
        currency_symbol: String(row.currency_symbol || '✦').slice(0, 8),
        starting_balance: Number(row.starting_balance ?? 0),
        daily_reward: Number(row.daily_reward ?? 250),
        weekly_reward: Number(row.weekly_reward ?? 1200),
        work_reward_min: Number(row.work_reward_min ?? 80),
        work_reward_max: Number(row.work_reward_max ?? 220),
        beg_reward_min: Number(row.beg_reward_min ?? 10),
        beg_reward_max: Number(row.beg_reward_max ?? 60),
        crime_reward_min: Number(row.crime_reward_min ?? 120),
        crime_reward_max: Number(row.crime_reward_max ?? 350),
        daily_cooldown_seconds: Number(row.daily_cooldown_seconds ?? 86400),
        weekly_cooldown_seconds: Number(row.weekly_cooldown_seconds ?? 604800),
        work_cooldown_seconds: Number(row.work_cooldown_seconds ?? 3600),
        beg_cooldown_seconds: Number(row.beg_cooldown_seconds ?? 900),
        rob_cooldown_seconds: Number(row.rob_cooldown_seconds ?? 3600),
        crime_cooldown_seconds: Number(row.crime_cooldown_seconds ?? 1800),
        gamble_cooldown_seconds: Number(row.gamble_cooldown_seconds ?? 30),
        min_balance: Number(row.min_balance ?? 0),
        max_balance: Number(row.max_balance ?? 100000000),
        transfers_enabled: row.transfers_enabled !== false,
        transfer_tax_percent: Number(row.transfer_tax_percent ?? 0),
        max_transfer_amount: Number(row.max_transfer_amount ?? 50000),
        shop_enabled: row.shop_enabled !== false,
        leaderboard_enabled: row.leaderboard_enabled !== false,
        rob_enabled: Boolean(row.rob_enabled),
        crime_enabled: row.crime_enabled !== false,
        gamble_enabled: Boolean(row.gamble_enabled),
        gamble_max_bet: Number(row.gamble_max_bet ?? 5000),
        enabled_commands: rawEnabledCmds as EconomyCommandName[],
        allowed_role_ids: Array.isArray(row.allowed_role_ids) ? row.allowed_role_ids.map(String) : [],
        admin_role_ids: Array.isArray(row.admin_role_ids) ? row.admin_role_ids.map(String) : [],
        restricted_channel_ids: Array.isArray(row.restricted_channel_ids)
          ? row.restricted_channel_ids.map(String)
          : [],
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
      },
    };
  }

  async function ensureBalanceRow(
    supabase: SupabaseClient,
    groupId: string,
    userId: string,
    startingBalance: number
  ): Promise<Record<string, any>> {
    const existing = await supabase
      .from('group_economy_balances')
      .select('*')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (existing.data) {
      return existing.data as Record<string, any>;
    }
    if (existing.error && isMissingSchemaError(existing.error)) {
      throw new Error('Apply supabase/migrations/059_commands_and_economy_system.sql in Supabase SQL Editor first.');
    }

    const start = Math.max(0, Math.round(startingBalance || 0));
    const inserted = await supabase
      .from('group_economy_balances')
      .upsert(
        {
          conversation_id: groupId,
          user_id: userId,
          wallet: start,
          bank: 0,
        },
        { onConflict: 'conversation_id,user_id', ignoreDuplicates: true }
      )
      .select('*')
      .maybeSingle();

    if (inserted.data) return inserted.data as Record<string, any>;

    const refetch = await supabase
      .from('group_economy_balances')
      .select('*')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .single();
    if (refetch.error) throw new Error(refetch.error.message);
    return refetch.data as Record<string, any>;
  }

  async function logEconomyTx(
    supabase: SupabaseClient,
    entry: {
      groupId: string;
      userId: string;
      counterpartyId?: string | null;
      txType: string;
      amount: number;
      walletAfter: number;
      bankAfter: number;
      note: string;
      idempotencyKey?: string | null;
    }
  ): Promise<{ error: { code?: string; message?: string } | null }> {
    const { error } = await supabase.from('group_economy_transactions').insert({
      conversation_id: entry.groupId,
      user_id: entry.userId,
      counterparty_id: entry.counterpartyId ?? null,
      tx_type: entry.txType,
      amount: Math.round(entry.amount),
      wallet_after: Math.max(0, Math.round(entry.walletAfter)),
      bank_after: Math.max(0, Math.round(entry.bankAfter)),
      note: entry.note.slice(0, 240),
      idempotency_key: entry.idempotencyKey ?? null,
    });
    return { error: error ? { code: error.code, message: error.message } : null };
  }

  function isCommandPermitted(
    ctx: Awaited<ReturnType<typeof getGroupContext>>,
    setting: GroupCommandSetting,
    channelId: string | null
  ): { ok: true } | { ok: false; error: string } {
    if (!setting.enabled) {
      return { ok: false, error: `/${setting.command_name} is disabled in this server.` };
    }
    const adminBypass = isGroupAdminOrOwner(ctx);
    if (channelId && setting.restricted_channel_ids.includes(channelId) && !adminBypass) {
      return { ok: false, error: `/${setting.command_name} cannot be used in this channel.` };
    }
    if (setting.allowed_role_ids.length > 0 && !adminBypass && !hasAnyRoleId(ctx, setting.allowed_role_ids)) {
      return { ok: false, error: `Your role is not permitted to use /${setting.command_name}.` };
    }
    if (setting.required_permission && !adminBypass && !ctx.permissions[setting.required_permission]) {
      return {
        ok: false,
        error: `Forbidden: missing ${setting.required_permission} permission for /${setting.command_name}.`,
      };
    }
    return { ok: true };
  }

  // ==========================================================================
  // 1. COMMAND SETTINGS (Independent per command: /ban, /kick, /help, /announce, /poll)
  // ==========================================================================

  router.get('/:groupId/command-settings', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const ctx = await getGroupContext(supabase, req.params.groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member of this server.' });
      return;
    }
    const { map, migrationApplied } = await loadCommandSettingsMap(supabase, req.params.groupId);
    res.json({
      settings: SLASH_COMMAND_NAMES.map((n) => map[n]),
      migrationApplied,
      canManage: isGroupAdminOrOwner(ctx),
    });
  });

  router.put('/:groupId/command-settings/:commandName', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const cmdName = String(req.params.commandName || '').toLowerCase() as SlashCommandName;
    if (!SLASH_COMMAND_NAMES.includes(cmdName)) {
      res.status(400).json({ error: 'Invalid slash command name.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !isGroupAdminOrOwner(ctx)) {
      res.status(403).json({ error: 'Only server owners and admins can configure bot commands.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const defaults = buildDefaultCommandSetting(cmdName);
    const payload = {
      conversation_id: groupId,
      command_name: cmdName,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : defaults.enabled,
      required_permission:
        typeof body.required_permission === 'string'
          ? body.required_permission.trim().slice(0, 64)
          : defaults.required_permission,
      allowed_role_ids: cleanUuidArray(body.allowed_role_ids),
      restricted_channel_ids: cleanUuidArray(body.restricted_channel_ids),
      custom_response:
        typeof body.custom_response === 'string' ? body.custom_response.trim().slice(0, 600) : '',
      logging_channel_id:
        typeof body.logging_channel_id === 'string' && UUID_RE.test(body.logging_channel_id.trim())
          ? body.logging_channel_id.trim()
          : null,
      require_confirmation:
        typeof body.require_confirmation === 'boolean'
          ? body.require_confirmation
          : defaults.require_confirmation,
      updated_by: caller.id,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('group_command_settings')
      .upsert(payload, { onConflict: 'conversation_id,command_name' })
      .select('*')
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        res.status(503).json({
          error: 'Apply supabase/migrations/059_commands_and_economy_system.sql in Supabase SQL Editor first.',
        });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: `command_setting_updated_${cmdName}`,
      targetType: 'command',
      targetId: cmdName,
      details: { enabled: payload.enabled, required_permission: payload.required_permission },
    });

    res.json({ setting: data });
  });

  // ==========================================================================
  // 2. RICH OFFICIAL BOT ANNOUNCEMENT (/announce modal)
  // ==========================================================================

  router.post('/:groupId/commands/announce', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member of this server.' });
      return;
    }

    const { map: cmdMap } = await loadCommandSettingsMap(supabase, groupId);
    const channelId =
      typeof req.body?.channelId === 'string' && UUID_RE.test(req.body.channelId.trim())
        ? req.body.channelId.trim()
        : null;
    const perm = isCommandPermitted(ctx, cmdMap.announce, channelId);
    if (!perm.ok) {
      res.status(403).json({ error: perm.error });
      return;
    }

    const messageText = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
    const embedRaw = (req.body?.embed && typeof req.body.embed === 'object' ? req.body.embed : null) as
      | Record<string, unknown>
      | null;
    const embedEnabled = Boolean(embedRaw?.enabled);
    const embedTitle = embedEnabled && typeof embedRaw?.title === 'string' ? embedRaw.title.trim().slice(0, 200) : '';
    const embedDescription =
      embedEnabled && typeof embedRaw?.description === 'string' ? embedRaw.description.trim().slice(0, 2000) : '';
    const embedColor =
      embedEnabled && typeof embedRaw?.color === 'string' && HEX_COLOR_RE.test(embedRaw.color.trim())
        ? embedRaw.color.trim()
        : '#FFFFFF';
    const embedImageUrl = embedEnabled ? safeHttpsUrl(embedRaw?.imageUrl) : null;
    const embedThumbnailUrl = embedEnabled ? safeHttpsUrl(embedRaw?.thumbnailUrl) : null;
    const embedFooterText =
      embedEnabled && typeof embedRaw?.footerText === 'string' ? embedRaw.footerText.trim().slice(0, 200) : '';
    const embedFooterIconUrl = embedEnabled ? safeHttpsUrl(embedRaw?.footerIconUrl) : null;

    if (!messageText && !embedTitle && !embedDescription) {
      res.status(400).json({ error: 'Enter an announcement message or embed content.' });
      return;
    }

    const embedObject = embedEnabled
      ? {
          title: embedTitle || undefined,
          description: embedDescription || undefined,
          color: embedColor,
          image_url: embedImageUrl || undefined,
          thumbnail_url: embedThumbnailUrl || undefined,
          footer_text: embedFooterText || undefined,
          footer_icon_url: embedFooterIconUrl || undefined,
        }
      : undefined;

    const botMetadata = {
      ...buildOfficialBotMetadata('server_created', {
        actorUsername: caller.display_name || caller.username || 'Staff',
        serverName: String(ctx.group.name || 'Server'),
      }),
      announcement: true,
      ...(embedObject ? { embed: embedObject } : {}),
    };

    const fullContent = messageText || [embedTitle, embedDescription].filter(Boolean).join('\n\n');
    const inserted = await insertOfficialBotMessage(supabase, {
      conversationId: groupId,
      channelId,
      fallbackSenderId: caller.id,
      content: fullContent,
      eventType: 'server_created',
      botMetadata: botMetadata as any,
    });

    if (inserted.error) {
      res.status(400).json({ error: inserted.error });
      return;
    }

    let postedMessage: Record<string, any> | null = null;
    if (inserted.messageId) {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('id', inserted.messageId)
        .maybeSingle();
      postedMessage = (data as Record<string, any> | null) ?? null;
    }

    if (cmdMap.announce.logging_channel_id && cmdMap.announce.logging_channel_id !== channelId) {
      await emitOfficialBotEvent(supabase, {
        eventType: 'server_created',
        conversationId: groupId,
        channelId: cmdMap.announce.logging_channel_id,
        actorUserId: caller.id,
        actorUsername: caller.display_name || caller.username || 'Staff',
        serverName: String(ctx.group.name || 'Server'),
        fallbackSenderId: caller.id,
        contentOverride: `${caller.display_name || caller.username || 'Staff'} published an announcement via /announce.`,
      });
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'command_announce',
      targetType: 'message',
      targetId: inserted.messageId || groupId,
      details: { channelId, hasEmbed: embedEnabled },
    });

    res.status(201).json({
      command: 'announce',
      postedMessage,
      message: cmdMap.announce.custom_response || 'Announcement published by FLICK CHAT OFFICIAL.',
    });
  });

  // ==========================================================================
  // 3. UNIFIED SLASH COMMAND EXECUTOR (STRICTLY: /ban, /kick, /help, /announce, /poll)
  // ==========================================================================

  router.post('/:groupId/commands', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member of this server.' });
      return;
    }

    const rawCmd = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    const channelId =
      typeof req.body?.channelId === 'string' && UUID_RE.test(req.body.channelId.trim())
        ? req.body.channelId.trim()
        : null;

    if (!rawCmd.startsWith('/')) {
      res.status(400).json({ error: 'Slash commands must start with "/". For economy commands, use "?".' });
      return;
    }

    const parts = rawCmd.slice(1).trim().split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase() as SlashCommandName;
    const argText = rawCmd.slice(1 + (parts[0]?.length || 0)).trim();

    if (!SLASH_COMMAND_NAMES.includes(cmd)) {
      res.status(400).json({
        error: `Unknown command "/${cmd}". Available slash commands: /ban, /kick, /help, /announce, /poll. (Economy commands use "?".)`,
      });
      return;
    }

    const { map: cmdMap } = await loadCommandSettingsMap(supabase, groupId);
    const setting = cmdMap[cmd];
    const perm = isCommandPermitted(ctx, setting, channelId);
    if (!perm.ok) {
      res.status(403).json({ error: perm.error });
      return;
    }

    if (cmd === 'help') {
      const grouped = {
        Moderation: SLASH_COMMAND_REGISTRY.filter((c) => c.category === 'Moderation'),
        General: SLASH_COMMAND_REGISTRY.filter((c) => c.category === 'General'),
        Announcements: SLASH_COMMAND_REGISTRY.filter((c) => c.category === 'Announcements'),
        Polls: SLASH_COMMAND_REGISTRY.filter((c) => c.category === 'Polls'),
        Economy: ECONOMY_COMMAND_REGISTRY,
      };
      const lines = [
        'FLICK CHAT OFFICIAL Commands',
        '',
        'Moderation: /ban, /kick',
        'General: /help',
        'Announcements: /announce',
        'Polls: /poll Question | Option A | Option B',
        '',
        'Economy (uses ? prefix): ?balance, ?daily, ?weekly, ?work, ?beg, ?deposit, ?withdraw, ?pay, ?leaderboard, ?shop, ?inventory, ?rob, ?crime, ?gamble',
      ];
      res.json({
        command: 'help',
        ephemeral: true,
        categories: grouped,
        message: setting.custom_response || lines.join('\n'),
      });
      return;
    }

    if (cmd === 'ban' || cmd === 'kick') {
      const targetToken = (parts[1] || '').replace(/^@/, '').trim();
      const reason = parts.slice(2).join(' ').trim().slice(0, 400) || `Action via /${cmd}`;
      if (!targetToken) {
        res.status(400).json({ error: `Usage: /${cmd} @username [reason]` });
        return;
      }

      const { data: memRows } = await supabase
        .from('conversation_members')
        .select('user_id, role')
        .eq('conversation_id', groupId);
      const members = (memRows ?? []) as Array<{ user_id: string; role: string }>;
      const profMap = await fetchProfilesMap(supabase, members.map((m) => m.user_id));
      const matched = members.find((m) => {
        if (UUID_RE.test(targetToken) && m.user_id === targetToken) return true;
        const p = profMap.get(m.user_id);
        const un = String(p?.username ?? '').toLowerCase();
        const dn = String(p?.display_name ?? '').toLowerCase();
        return un === targetToken.toLowerCase() || dn === targetToken.toLowerCase();
      });

      if (!matched) {
        res.status(404).json({ error: `Member "${targetToken}" was not found in this server.` });
        return;
      }
      if (matched.user_id === ctx.group.created_by || matched.role === 'owner') {
        res.status(403).json({ error: `Cannot ${cmd} the server owner.` });
        return;
      }
      if (matched.user_id === caller.id) {
        res.status(400).json({ error: `You cannot ${cmd} yourself.` });
        return;
      }

      const targetProfile = profMap.get(matched.user_id);
      const targetName = String(targetProfile?.display_name || targetProfile?.username || 'Member');
      const actorName = String(caller.display_name || caller.username || 'Moderator');

      await supabase.from('voice_room_participants').delete().eq('conversation_id', groupId).eq('user_id', matched.user_id);
      const delRes = await supabase
        .from('conversation_members')
        .delete()
        .eq('conversation_id', groupId)
        .eq('user_id', matched.user_id);
      if (delRes.error) {
        res.status(400).json({ error: delRes.error.message });
        return;
      }

      if (cmd === 'ban') {
        await supabase.from('group_bans').upsert(
          {
            conversation_id: groupId,
            user_id: matched.user_id,
            banned_by: caller.id,
            reason,
          },
          { onConflict: 'conversation_id,user_id' }
        );
      }

      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: cmd === 'ban' ? 'member_banned' : 'member_kicked',
        targetType: 'member',
        targetId: matched.user_id,
        details: { via: `/${cmd}`, reason },
      });

      const logChannelId = setting.logging_channel_id || channelId;
      await emitOfficialBotEvent(supabase, {
        eventType: cmd === 'ban' ? 'member_banned' : 'member_left',
        conversationId: groupId,
        channelId: logChannelId,
        actorUserId: caller.id,
        actorUsername: actorName,
        targetUserId: matched.user_id,
        targetUsername: String(targetProfile?.username || targetName),
        targetDisplayName: targetName,
        serverName: String(ctx.group.name || 'Server'),
        reason,
        fallbackSenderId: caller.id,
        contentOverride:
          cmd === 'ban'
            ? `${targetName} was banned by ${actorName}. Reason: ${reason}`
            : `${targetName} was kicked by ${actorName}. Reason: ${reason}`,
      });

      res.json({
        command: cmd,
        ephemeral: true,
        targetUserId: matched.user_id,
        message:
          setting.custom_response ||
          `${targetName} has been ${cmd === 'ban' ? 'banned' : 'kicked'} from the server.`,
      });
      return;
    }

    if (cmd === 'announce') {
      if (!argText) {
        res.status(400).json({ error: 'Usage: /announce <message>' });
        return;
      }
      const inserted = await insertOfficialBotMessage(supabase, {
        conversationId: groupId,
        channelId,
        fallbackSenderId: caller.id,
        content: argText.slice(0, 2000),
        eventType: 'server_created',
        botMetadata: {
          ...buildOfficialBotMetadata('server_created', {
            actorUsername: caller.display_name || caller.username || 'Staff',
            serverName: String(ctx.group.name || 'Server'),
          }),
          announcement: true,
        } as any,
      });
      if (inserted.error) {
        res.status(400).json({ error: inserted.error });
        return;
      }
      const { data: postedMessage } = inserted.messageId
        ? await supabase.from('messages').select('*').eq('id', inserted.messageId).maybeSingle()
        : { data: null };
      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'command_announce',
        targetType: 'message',
        targetId: inserted.messageId || groupId,
      });
      res.status(201).json({
        command: 'announce',
        postedMessage,
        message: setting.custom_response || 'Announcement published.',
      });
      return;
    }

    if (cmd === 'poll') {
      const segments = argText
        .split('|')
        .map((s: string) => s.trim())
        .filter(Boolean);
      const question = segments[0] || '';
      const optionLabels = segments.slice(1, 11);
      if (!question || optionLabels.length < 2) {
        res.status(400).json({ error: 'Usage: /poll Question | Option A | Option B' });
        return;
      }
      // Prefer the new polls / poll_options tables so the poll is interactive and real
      const { data: pollRow, error: pollErr } = await supabase
        .from('polls')
        .insert({
          conversation_id: groupId,
          channel_id: channelId,
          created_by: caller.id,
          title: question.slice(0, 180),
          description: '',
          icon_emoji: '📊',
          allow_multiple_choice: false,
          status: 'active',
          scope: 'server',
        })
        .select('*')
        .single();

      if (!pollErr && pollRow) {
        const optionInserts = optionLabels.map((label: string, idx: number) => ({
          poll_id: pollRow.id,
          label: label.slice(0, 180),
          position: idx,
          vote_count: 0,
        }));
        await supabase.from('poll_options').insert(optionInserts);
        const { data: msgRow } = await supabase
          .from('messages')
          .insert({
            conversation_id: groupId,
            sender_id: caller.id,
            content: `[POLL:${pollRow.id}] ${question.slice(0, 180)}`,
            message_type: 'poll',
            ...(channelId ? { channel_id: channelId } : {}),
          })
          .select('*')
          .single();
        if (msgRow?.id) {
          await supabase.from('polls').update({ message_id: msgRow.id }).eq('id', pollRow.id);
        }
        res.status(201).json({
          command: 'poll',
          poll: pollRow,
          postedMessage: msgRow ?? null,
          message: setting.custom_response || 'Poll created.',
        });
        return;
      }

      // Fallback if polls migration isn't applied yet
      const formatted = `POLL: ${question}\n${optionLabels.map((l: string, i: number) => `${i + 1}. ${l}`).join('\n')}`;
      const { data: msgRow, error: msgErr } = await supabase
        .from('messages')
        .insert({
          conversation_id: groupId,
          sender_id: caller.id,
          content: formatted,
          message_type: 'text',
          ...(channelId ? { channel_id: channelId } : {}),
        })
        .select('*')
        .single();
      if (msgErr) {
        res.status(400).json({ error: msgErr.message });
        return;
      }
      res.status(201).json({
        command: 'poll',
        postedMessage: msgRow,
        message: setting.custom_response || 'Poll created.',
      });
    }
  });

  // ==========================================================================
  // 4. SERVER ECONOMY SETTINGS & MANAGEMENT (Prefix: ?)
  // ==========================================================================

  router.get('/:groupId/economy/settings', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const ctx = await getGroupContext(supabase, req.params.groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member of this server.' });
      return;
    }
    const { settings, migrationApplied } = await loadEconomySettings(supabase, req.params.groupId);
    res.json({
      settings,
      migrationApplied,
      canManage: isEconomyAdmin(ctx, settings),
    });
  });

  router.put('/:groupId/economy/settings', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    const { settings: current } = await loadEconomySettings(supabase, groupId);
    if (!ctx.group || ctx.isBanned || !isEconomyAdmin(ctx, current)) {
      res.status(403).json({ error: 'Only server owners, admins, or economy managers can update economy settings.' });
      return;
    }

    const b = (req.body ?? {}) as Record<string, unknown>;
    const workMin = clampInt(b.work_reward_min, current.work_reward_min, 0, 1_000_000);
    const workMax = clampInt(b.work_reward_max, current.work_reward_max, workMin, 1_000_000);
    const begMin = clampInt(b.beg_reward_min, current.beg_reward_min, 0, 100_000);
    const begMax = clampInt(b.beg_reward_max, current.beg_reward_max, begMin, 100_000);
    const crimeMin = clampInt(b.crime_reward_min, current.crime_reward_min, 0, 1_000_000);
    const crimeMax = clampInt(b.crime_reward_max, current.crime_reward_max, crimeMin, 1_000_000);
    const minBal = clampInt(b.min_balance, current.min_balance, 0, 10_000_000);
    const maxBal = clampInt(b.max_balance, current.max_balance, Math.max(100, minBal), 1_000_000_000);
    const rawEnabledCmds = Array.isArray(b.enabled_commands)
      ? b.enabled_commands
          .map(String)
          .filter((c) => (ALL_ECONOMY_COMMAND_NAMES as string[]).includes(c))
      : current.enabled_commands;

    const payload = {
      conversation_id: groupId,
      enabled: typeof b.enabled === 'boolean' ? b.enabled : current.enabled,
      currency_name:
        typeof b.currency_name === 'string' && b.currency_name.trim()
          ? b.currency_name.trim().slice(0, 32)
          : current.currency_name,
      currency_symbol:
        typeof b.currency_symbol === 'string' && b.currency_symbol.trim()
          ? b.currency_symbol.trim().slice(0, 8)
          : current.currency_symbol,
      starting_balance: clampInt(b.starting_balance, current.starting_balance, 0, maxBal),
      daily_reward: clampInt(b.daily_reward, current.daily_reward, 0, 10_000_000),
      weekly_reward: clampInt(b.weekly_reward, current.weekly_reward, 0, 50_000_000),
      work_reward_min: workMin,
      work_reward_max: workMax,
      beg_reward_min: begMin,
      beg_reward_max: begMax,
      crime_reward_min: crimeMin,
      crime_reward_max: crimeMax,
      daily_cooldown_seconds: clampInt(b.daily_cooldown_seconds, current.daily_cooldown_seconds, 60, 604_800),
      weekly_cooldown_seconds: clampInt(b.weekly_cooldown_seconds, current.weekly_cooldown_seconds, 60, 2_592_000),
      work_cooldown_seconds: clampInt(b.work_cooldown_seconds, current.work_cooldown_seconds, 10, 86_400),
      beg_cooldown_seconds: clampInt(b.beg_cooldown_seconds, current.beg_cooldown_seconds, 10, 86_400),
      rob_cooldown_seconds: clampInt(b.rob_cooldown_seconds, current.rob_cooldown_seconds, 60, 86_400),
      crime_cooldown_seconds: clampInt(b.crime_cooldown_seconds, current.crime_cooldown_seconds, 60, 86_400),
      gamble_cooldown_seconds: clampInt(b.gamble_cooldown_seconds, current.gamble_cooldown_seconds, 0, 3600),
      min_balance: minBal,
      max_balance: maxBal,
      transfers_enabled: typeof b.transfers_enabled === 'boolean' ? b.transfers_enabled : current.transfers_enabled,
      transfer_tax_percent: clampInt(b.transfer_tax_percent, current.transfer_tax_percent, 0, 50),
      max_transfer_amount: clampInt(b.max_transfer_amount, current.max_transfer_amount, 1, maxBal),
      shop_enabled: typeof b.shop_enabled === 'boolean' ? b.shop_enabled : current.shop_enabled,
      leaderboard_enabled:
        typeof b.leaderboard_enabled === 'boolean' ? b.leaderboard_enabled : current.leaderboard_enabled,
      rob_enabled: typeof b.rob_enabled === 'boolean' ? b.rob_enabled : current.rob_enabled,
      crime_enabled: typeof b.crime_enabled === 'boolean' ? b.crime_enabled : current.crime_enabled,
      gamble_enabled: typeof b.gamble_enabled === 'boolean' ? b.gamble_enabled : current.gamble_enabled,
      gamble_max_bet: clampInt(b.gamble_max_bet, current.gamble_max_bet, 1, maxBal),
      enabled_commands: rawEnabledCmds,
      allowed_role_ids: Array.isArray(b.allowed_role_ids)
        ? cleanUuidArray(b.allowed_role_ids)
        : current.allowed_role_ids,
      admin_role_ids: Array.isArray(b.admin_role_ids)
        ? cleanUuidArray(b.admin_role_ids)
        : current.admin_role_ids,
      restricted_channel_ids: Array.isArray(b.restricted_channel_ids)
        ? cleanUuidArray(b.restricted_channel_ids)
        : current.restricted_channel_ids,
      updated_by: caller.id,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('group_economy_settings')
      .upsert(payload, { onConflict: 'conversation_id' })
      .select('*')
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        res.status(503).json({
          error: 'Apply supabase/migrations/059_commands_and_economy_system.sql in Supabase SQL Editor first.',
        });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'economy_settings_updated',
      targetType: 'economy',
      targetId: groupId,
      details: { enabled: payload.enabled, currency_name: payload.currency_name },
    });

    res.json({ settings: data });
  });

  router.post('/:groupId/economy/reset', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !isGroupAdminOrOwner(ctx)) {
      res.status(403).json({ error: 'Only server owners and admins can reset the economy.' });
      return;
    }
    const { count } = await supabase
      .from('group_economy_balances')
      .delete({ count: 'exact' })
      .eq('conversation_id', groupId);
    await supabase.from('group_economy_transactions').delete().eq('conversation_id', groupId);
    await supabase.from('group_economy_inventory').delete().eq('conversation_id', groupId);
    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'economy_reset',
      targetType: 'economy',
      targetId: groupId,
      details: { clearedCount: count ?? 0 },
    });
    res.json({ ok: true, clearedCount: count ?? 0 });
  });

  router.get('/:groupId/economy/shop', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const ctx = await getGroupContext(supabase, req.params.groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member of this server.' });
      return;
    }
    const { data, error } = await supabase
      .from('group_economy_shop_items')
      .select('*')
      .eq('conversation_id', req.params.groupId)
      .order('price', { ascending: true });
    if (error && isMissingSchemaError(error)) {
      res.json({ items: [], migrationApplied: false });
      return;
    }
    res.json({ items: data ?? [], migrationApplied: true });
  });

  router.post('/:groupId/economy/shop', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    const { settings: econ } = await loadEconomySettings(supabase, groupId);
    if (!ctx.group || ctx.isBanned || !isEconomyAdmin(ctx, econ)) {
      res.status(403).json({ error: 'Only economy admins can manage shop items.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 64) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
    const price = clampInt(req.body?.price, 0, 1, econ.max_balance);
    const iconEmoji =
      typeof req.body?.icon_emoji === 'string' && req.body.icon_emoji.trim()
        ? req.body.icon_emoji.trim().slice(0, 8)
        : '🎁';
    const stock =
      req.body?.stock === null || req.body?.stock === undefined || req.body?.stock === ''
        ? null
        : clampInt(req.body.stock, 0, 0, 1_000_000);
    const roleId =
      typeof req.body?.role_id === 'string' && UUID_RE.test(req.body.role_id.trim())
        ? req.body.role_id.trim()
        : null;
    if (!name || price < 1) {
      res.status(400).json({ error: 'Item name and positive price are required.' });
      return;
    }
    const { data, error } = await supabase
      .from('group_economy_shop_items')
      .insert({
        conversation_id: groupId,
        name,
        description,
        price,
        icon_emoji: iconEmoji,
        stock,
        role_id: roleId,
        enabled: true,
        created_by: caller.id,
      })
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.status(201).json({ item: data });
  });

  router.delete('/:groupId/economy/shop/:itemId', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const itemId = req.params.itemId;
    if (!UUID_RE.test(itemId)) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    const { settings: econ } = await loadEconomySettings(supabase, groupId);
    if (!ctx.group || ctx.isBanned || !isEconomyAdmin(ctx, econ)) {
      res.status(403).json({ error: 'Only economy admins can delete shop items.' });
      return;
    }
    const { error } = await supabase
      .from('group_economy_shop_items')
      .delete()
      .eq('conversation_id', groupId)
      .eq('id', itemId);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/:groupId/economy/leaderboard', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member of this server.' });
      return;
    }
    const { settings: econ } = await loadEconomySettings(supabase, groupId);
    const { data, error } = await supabase
      .from('group_economy_balances')
      .select('user_id, wallet, bank')
      .eq('conversation_id', groupId)
      .order('wallet', { ascending: false })
      .limit(25);
    if (error && isMissingSchemaError(error)) {
      res.json({ leaderboard: [], currencyName: econ.currency_name, currencySymbol: econ.currency_symbol });
      return;
    }
    const rows = (data ?? []) as Array<{ user_id: string; wallet: number; bank: number }>;
    const profMap = await fetchProfilesMap(supabase, rows.map((r) => r.user_id));
    const leaderboard = rows
      .map((r) => {
        const p = profMap.get(r.user_id);
        const wallet = Number(r.wallet ?? 0);
        const bank = Number(r.bank ?? 0);
        return {
          user_id: r.user_id,
          wallet,
          bank,
          total: wallet + bank,
          username: p?.username ? String(p.username) : undefined,
          display_name: p?.display_name ? String(p.display_name) : 'Member',
          avatar_url: p?.avatar_url ? String(p.avatar_url) : null,
        };
      })
      .sort((a, b) => b.total - a.total);
    res.json({ leaderboard, currencyName: econ.currency_name, currencySymbol: econ.currency_symbol });
  });

  // ==========================================================================
  // 5. ECONOMY COMMAND EXECUTOR (STRICTLY "?" PREFIX — VIRTUAL CREDITS ONLY)
  // ==========================================================================

  router.post('/:groupId/economy/execute', authMiddleware, async (req, res) => {
    const supabase = resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member of this server.' });
      return;
    }

    const rawCmd = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    const channelId =
      typeof req.body?.channelId === 'string' && UUID_RE.test(req.body.channelId.trim())
        ? req.body.channelId.trim()
        : null;

    if (!rawCmd.startsWith('?')) {
      res.status(400).json({ error: 'Economy commands must start with "?".' });
      return;
    }

    const { settings: econ, migrationApplied } = await loadEconomySettings(supabase, groupId);
    if (!migrationApplied) {
      res.status(503).json({
        error: 'Apply supabase/migrations/059_commands_and_economy_system.sql in Supabase SQL Editor to enable the server economy.',
      });
      return;
    }
    if (!econ.enabled) {
      res.status(403).json({
        error: 'Server economy is currently disabled. Ask a server admin to enable it in Group Settings → Economy.',
      });
      return;
    }

    const adminBypass = isEconomyAdmin(ctx, econ);
    if (channelId && econ.restricted_channel_ids.includes(channelId) && !adminBypass) {
      res.status(403).json({ error: 'Economy commands are restricted in this channel.' });
      return;
    }
    if (econ.allowed_role_ids.length > 0 && !adminBypass && !hasAnyRoleId(ctx, econ.allowed_role_ids)) {
      res.status(403).json({ error: 'Your role cannot use economy commands in this server.' });
      return;
    }

    const parts = rawCmd.slice(1).trim().split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase() as EconomyCommandName;
    if (!(ALL_ECONOMY_COMMAND_NAMES as string[]).includes(cmd)) {
      res.status(400).json({
        error: `Unknown economy command "?${cmd}". Try ?balance, ?daily, ?weekly, ?work, ?shop, or ?leaderboard.`,
      });
      return;
    }
    if (!econ.enabled_commands.includes(cmd)) {
      res.status(403).json({ error: `?${cmd} is disabled in this server's economy settings.` });
      return;
    }

    const sym = econ.currency_symbol;
    const fmt = (n: number) => `${sym}${Math.round(n).toLocaleString()} ${econ.currency_name}`;

    try {
      const bal = await ensureBalanceRow(supabase, groupId, caller.id, econ.starting_balance);
      const wallet = Math.max(0, Number(bal.wallet ?? 0));
      const bank = Math.max(0, Number(bal.bank ?? 0));
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      if (cmd === 'balance') {
        const targetToken = (parts[1] || '').replace(/^@/, '').trim();
        let targetUserId = caller.id;
        let label = 'Your balance';
        if (targetToken) {
          const { data: memRows } = await supabase
            .from('conversation_members')
            .select('user_id')
            .eq('conversation_id', groupId);
          const ids = (memRows ?? []).map((m) => String(m.user_id));
          const profMap = await fetchProfilesMap(supabase, ids);
          const hit = ids.find((id) => {
            const p = profMap.get(id);
            return (
              String(p?.username ?? '').toLowerCase() === targetToken.toLowerCase() ||
              String(p?.display_name ?? '').toLowerCase() === targetToken.toLowerCase()
            );
          });
          if (!hit) {
            res.status(404).json({ error: `Member "${targetToken}" not found.` });
            return;
          }
          targetUserId = hit;
          const tp = profMap.get(hit);
          label = `${tp?.display_name || tp?.username || 'Member'}'s balance`;
        }
        const tBal =
          targetUserId === caller.id
            ? bal
            : await ensureBalanceRow(supabase, groupId, targetUserId, econ.starting_balance);
        const tw = Number(tBal.wallet ?? 0);
        const tb = Number(tBal.bank ?? 0);
        res.json({
          command: 'balance',
          ephemeral: true,
          wallet: tw,
          bank: tb,
          currencyName: econ.currency_name,
          currencySymbol: econ.currency_symbol,
          message: `${label}\nWallet: ${fmt(tw)} · Bank: ${fmt(tb)} · Total: ${fmt(tw + tb)}`,
        });
        return;
      }

      if (cmd === 'daily' || cmd === 'weekly') {
        const isDaily = cmd === 'daily';
        const col = isDaily ? 'last_daily_at' : 'last_weekly_at';
        const cooldownMs = (isDaily ? econ.daily_cooldown_seconds : econ.weekly_cooldown_seconds) * 1000;
        const lastAt = bal[col] ? Date.parse(String(bal[col])) : 0;
        if (lastAt && nowMs - lastAt < cooldownMs) {
          res.status(429).json({
            error: `You already claimed ?${cmd}. Come back in ${formatRemainingCooldown(cooldownMs - (nowMs - lastAt))}.`,
          });
          return;
        }
        const reward = isDaily ? econ.daily_reward : econ.weekly_reward;
        const nextWallet = Math.min(econ.max_balance, wallet + reward);
        const credited = Math.max(0, nextWallet - wallet);
        const periodBucket = Math.floor(nowMs / Math.max(60_000, cooldownMs));
        const idemKey = `${cmd}:${caller.id}:${periodBucket}`;

        const txCheck = await logEconomyTx(supabase, {
          groupId,
          userId: caller.id,
          txType: cmd,
          amount: credited,
          walletAfter: nextWallet,
          bankAfter: bank,
          note: `Claimed ?${cmd} reward`,
          idempotencyKey: idemKey,
        });
        if (txCheck.error?.code === '23505') {
          res.status(429).json({ error: `Your ?${cmd} reward was already claimed for this period.` });
          return;
        }
        await supabase
          .from('group_economy_balances')
          .update({ wallet: nextWallet, [col]: nowIso, updated_at: nowIso })
          .eq('conversation_id', groupId)
          .eq('user_id', caller.id);
        res.json({
          command: cmd,
          ephemeral: true,
          wallet: nextWallet,
          bank,
          message: `Claimed ${fmt(credited)} (${cmd}). New wallet: ${fmt(nextWallet)}.`,
        });
        return;
      }

      if (cmd === 'work' || cmd === 'beg' || cmd === 'crime') {
        if (cmd === 'crime' && !econ.crime_enabled) {
          res.status(403).json({ error: '?crime is currently disabled in this server.' });
          return;
        }
        const col = cmd === 'work' ? 'last_work_at' : cmd === 'beg' ? 'last_beg_at' : 'last_crime_at';
        const cdSec =
          cmd === 'work'
            ? econ.work_cooldown_seconds
            : cmd === 'beg'
            ? econ.beg_cooldown_seconds
            : econ.crime_cooldown_seconds;
        const lastAt = bal[col] ? Date.parse(String(bal[col])) : 0;
        if (lastAt && nowMs - lastAt < cdSec * 1000) {
          res.status(429).json({
            error: `Cooldown active for ?${cmd}. Try again in ${formatRemainingCooldown(cdSec * 1000 - (nowMs - lastAt))}.`,
          });
          return;
        }

        const minR = cmd === 'work' ? econ.work_reward_min : cmd === 'beg' ? econ.beg_reward_min : econ.crime_reward_min;
        const maxR = cmd === 'work' ? econ.work_reward_max : cmd === 'beg' ? econ.beg_reward_max : econ.crime_reward_max;
        let delta = randomIntInclusive(minR, maxR);
        let text = '';
        if (cmd === 'work') {
          text = `You finished a server shift and earned ${fmt(delta)}.`;
        } else if (cmd === 'beg') {
          text = `The community tossed you ${fmt(delta)}.`;
        } else {
          const success = crypto.randomInt(0, 100) < 55;
          if (success) {
            text = `Heist succeeded! You scored ${fmt(delta)}.`;
          } else {
            delta = -Math.min(wallet, Math.max(0, Math.round(delta * 0.5)));
            text = `Caught! You paid a fine of ${fmt(Math.abs(delta))}.`;
          }
        }
        const nextWallet = Math.max(0, Math.min(econ.max_balance, wallet + delta));
        await supabase
          .from('group_economy_balances')
          .update({ wallet: nextWallet, [col]: nowIso, updated_at: nowIso })
          .eq('conversation_id', groupId)
          .eq('user_id', caller.id);
        await logEconomyTx(supabase, {
          groupId,
          userId: caller.id,
          txType: cmd,
          amount: delta,
          walletAfter: nextWallet,
          bankAfter: bank,
          note: text,
        });
        res.json({
          command: cmd,
          ephemeral: true,
          wallet: nextWallet,
          bank,
          message: `${text} Wallet: ${fmt(nextWallet)}.`,
        });
        return;
      }

      if (cmd === 'deposit' || cmd === 'withdraw') {
        const rawAmt = (parts[1] || '').toLowerCase();
        const available = cmd === 'deposit' ? wallet : bank;
        const amount = rawAmt === 'all' ? available : Number.parseInt(rawAmt, 10);
        if (!Number.isFinite(amount) || amount <= 0) {
          res.status(400).json({ error: `Usage: ?${cmd} <amount|all>` });
          return;
        }
        if (amount > available) {
          res.status(400).json({
            error: `Insufficient ${cmd === 'deposit' ? 'wallet' : 'bank'} funds (${fmt(available)} available).`,
          });
          return;
        }
        const nextWallet = cmd === 'deposit' ? wallet - amount : Math.min(econ.max_balance, wallet + amount);
        const nextBank = cmd === 'deposit' ? Math.min(econ.max_balance, bank + amount) : bank - amount;
        await supabase
          .from('group_economy_balances')
          .update({ wallet: nextWallet, bank: nextBank, updated_at: nowIso })
          .eq('conversation_id', groupId)
          .eq('user_id', caller.id);
        await logEconomyTx(supabase, {
          groupId,
          userId: caller.id,
          txType: cmd,
          amount,
          walletAfter: nextWallet,
          bankAfter: nextBank,
          note: `${cmd === 'deposit' ? 'Deposited to bank' : 'Withdrew to wallet'}`,
        });
        res.json({
          command: cmd,
          ephemeral: true,
          wallet: nextWallet,
          bank: nextBank,
          message: `${cmd === 'deposit' ? 'Deposited' : 'Withdrew'} ${fmt(amount)}. Wallet: ${fmt(nextWallet)} · Bank: ${fmt(nextBank)}.`,
        });
        return;
      }

      if (cmd === 'pay') {
        if (!econ.transfers_enabled) {
          res.status(403).json({ error: 'Transfers are disabled in this server.' });
          return;
        }
        const targetToken = (parts[1] || '').replace(/^@/, '').trim();
        const amount = Number.parseInt(parts[2] || '', 10);
        if (!targetToken || !Number.isFinite(amount) || amount <= 0) {
          res.status(400).json({ error: 'Usage: ?pay @username <amount>' });
          return;
        }
        if (amount > econ.max_transfer_amount) {
          res.status(400).json({ error: `Max transfer per transaction is ${fmt(econ.max_transfer_amount)}.` });
          return;
        }
        if (wallet - amount < Math.max(0, econ.min_balance)) {
          res.status(400).json({ error: `Insufficient wallet funds. Available: ${fmt(wallet)}.` });
          return;
        }
        const { data: memRows } = await supabase
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', groupId);
        const ids = (memRows ?? []).map((m) => String(m.user_id));
        const profMap = await fetchProfilesMap(supabase, ids);
        const recipientId = ids.find((id) => {
          const p = profMap.get(id);
          return (
            String(p?.username ?? '').toLowerCase() === targetToken.toLowerCase() ||
            String(p?.display_name ?? '').toLowerCase() === targetToken.toLowerCase()
          );
        });
        if (!recipientId) {
          res.status(404).json({ error: `Member "${targetToken}" not found in this server.` });
          return;
        }
        if (recipientId === caller.id) {
          res.status(400).json({ error: 'You cannot pay yourself.' });
          return;
        }
        const tax = Math.floor((amount * econ.transfer_tax_percent) / 100);
        const net = Math.max(1, amount - tax);
        const rBal = await ensureBalanceRow(supabase, groupId, recipientId, econ.starting_balance);
        const nextSenderWallet = wallet - amount;
        const nextRecipientWallet = Math.min(econ.max_balance, Number(rBal.wallet ?? 0) + net);

        await supabase
          .from('group_economy_balances')
          .update({ wallet: nextSenderWallet, updated_at: nowIso })
          .eq('conversation_id', groupId)
          .eq('user_id', caller.id);
        await supabase
          .from('group_economy_balances')
          .update({ wallet: nextRecipientWallet, updated_at: nowIso })
          .eq('conversation_id', groupId)
          .eq('user_id', recipientId);

        const recName = String(profMap.get(recipientId)?.display_name || profMap.get(recipientId)?.username || 'Member');
        await logEconomyTx(supabase, {
          groupId,
          userId: caller.id,
          counterpartyId: recipientId,
          txType: 'pay_out',
          amount: -amount,
          walletAfter: nextSenderWallet,
          bankAfter: bank,
          note: `Paid ${recName}`,
        });
        await logEconomyTx(supabase, {
          groupId,
          userId: recipientId,
          counterpartyId: caller.id,
          txType: 'pay_in',
          amount: net,
          walletAfter: nextRecipientWallet,
          bankAfter: Number(rBal.bank ?? 0),
          note: `Received from ${caller.display_name || caller.username || 'Member'}`,
        });
        res.json({
          command: 'pay',
          ephemeral: true,
          wallet: nextSenderWallet,
          bank,
          message: `Sent ${fmt(net)} to ${recName}${tax > 0 ? ` (${fmt(tax)} tax)` : ''}. Remaining wallet: ${fmt(nextSenderWallet)}.`,
        });
        return;
      }

      if (cmd === 'leaderboard') {
        if (!econ.leaderboard_enabled) {
          res.status(403).json({ error: 'The economy leaderboard is disabled in this server.' });
          return;
        }
        const { data: rows } = await supabase
          .from('group_economy_balances')
          .select('user_id, wallet, bank')
          .eq('conversation_id', groupId)
          .order('wallet', { ascending: false })
          .limit(10);
        const list = (rows ?? []) as Array<{ user_id: string; wallet: number; bank: number }>;
        const profMap = await fetchProfilesMap(supabase, list.map((r) => r.user_id));
        const sorted = list
          .map((r) => ({ ...r, total: Number(r.wallet ?? 0) + Number(r.bank ?? 0) }))
          .sort((a, b) => b.total - a.total);
        const text =
          sorted.length === 0
            ? 'No balances recorded yet. Try ?daily or ?work!'
            : `${ctx.group.name} Leaderboard\n` +
              sorted
                .map((r, idx) => {
                  const p = profMap.get(r.user_id);
                  return `${idx + 1}. ${p?.display_name || p?.username || 'Member'} — ${fmt(r.total)}`;
                })
                .join('\n');
        res.json({ command: 'leaderboard', ephemeral: true, message: text });
        return;
      }

      if (cmd === 'shop') {
        if (!econ.shop_enabled) {
          res.status(403).json({ error: 'The server shop is disabled.' });
          return;
        }
        const sub = (parts[1] || '').toLowerCase();
        const { data: items } = await supabase
          .from('group_economy_shop_items')
          .select('*')
          .eq('conversation_id', groupId)
          .eq('enabled', true)
          .order('price', { ascending: true });
        const shopList = (items ?? []) as Array<Record<string, any>>;

        if (sub === 'buy') {
          const itemName = parts.slice(2).join(' ').trim().toLowerCase();
          const item = shopList.find((i) => String(i.name || '').toLowerCase() === itemName);
          if (!item) {
            res.status(404).json({ error: `Shop item "${itemName}" not found.` });
            return;
          }
          if (item.stock !== null && Number(item.stock) <= 0) {
            res.status(400).json({ error: `"${item.name}" is out of stock.` });
            return;
          }
          const price = Number(item.price ?? 0);
          if (wallet < price) {
            res.status(400).json({ error: `Need ${fmt(price)}, you have ${fmt(wallet)} in wallet.` });
            return;
          }
          const nextWallet = wallet - price;
          await supabase
            .from('group_economy_balances')
            .update({ wallet: nextWallet, updated_at: nowIso })
            .eq('conversation_id', groupId)
            .eq('user_id', caller.id);
          if (item.stock !== null) {
            await supabase
              .from('group_economy_shop_items')
              .update({ stock: Math.max(0, Number(item.stock) - 1) })
              .eq('id', item.id);
          }
          const invExisting = await supabase
            .from('group_economy_inventory')
            .select('quantity')
            .eq('conversation_id', groupId)
            .eq('user_id', caller.id)
            .eq('item_id', item.id)
            .maybeSingle();
          const nextQty = Number(invExisting.data?.quantity ?? 0) + 1;
          await supabase.from('group_economy_inventory').upsert(
            {
              conversation_id: groupId,
              user_id: caller.id,
              item_id: item.id,
              quantity: nextQty,
              updated_at: nowIso,
            },
            { onConflict: 'conversation_id,user_id,item_id' }
          );
          await logEconomyTx(supabase, {
            groupId,
            userId: caller.id,
            txType: 'shop_purchase',
            amount: -price,
            walletAfter: nextWallet,
            bankAfter: bank,
            note: `Bought ${item.name}`,
          });
          res.json({
            command: 'shop',
            ephemeral: true,
            wallet: nextWallet,
            bank,
            message: `Purchased ${item.icon_emoji || '🎁'} ${item.name} for ${fmt(price)}. Remaining wallet: ${fmt(nextWallet)}.`,
          });
          return;
        }

        const text =
          shopList.length === 0
            ? 'The server shop is empty. Admins can add items in Group Settings → Economy.'
            : 'Server Shop (buy with ?shop buy <item name>)\n' +
              shopList
                .map((i) => `${i.icon_emoji || '🎁'} ${i.name} — ${fmt(Number(i.price))}${i.stock !== null ? ` (${i.stock} left)` : ''}`)
                .join('\n');
        res.json({ command: 'shop', ephemeral: true, message: text });
        return;
      }

      if (cmd === 'inventory') {
        const { data: inv } = await supabase
          .from('group_economy_inventory')
          .select('item_id, quantity')
          .eq('conversation_id', groupId)
          .eq('user_id', caller.id);
        const rows = (inv ?? []) as Array<{ item_id: string; quantity: number }>;
        if (rows.length === 0) {
          res.json({ command: 'inventory', ephemeral: true, message: 'Your inventory is empty. Visit ?shop to browse items.' });
          return;
        }
        const { data: items } = await supabase
          .from('group_economy_shop_items')
          .select('id, name, icon_emoji')
          .in('id', rows.map((r) => r.item_id));
        const itemMap = new Map<string, Record<string, any>>();
        for (const i of items ?? []) itemMap.set(String((i as Record<string, any>).id), i as Record<string, any>);
        const text =
          'Your Inventory\n' +
          rows
            .map((r) => {
              const it = itemMap.get(r.item_id);
              return `${it?.icon_emoji || '🎁'} ${it?.name || 'Item'} ×${r.quantity}`;
            })
            .join('\n');
        res.json({ command: 'inventory', ephemeral: true, message: text });
        return;
      }

      if (cmd === 'rob') {
        if (!econ.rob_enabled) {
          res.status(403).json({ error: '?rob is disabled in this server.' });
          return;
        }
        const lastAt = bal.last_rob_at ? Date.parse(String(bal.last_rob_at)) : 0;
        if (lastAt && nowMs - lastAt < econ.rob_cooldown_seconds * 1000) {
          res.status(429).json({
            error: `Cooldown active for ?rob. Try again in ${formatRemainingCooldown(econ.rob_cooldown_seconds * 1000 - (nowMs - lastAt))}.`,
          });
          return;
        }
        const targetToken = (parts[1] || '').replace(/^@/, '').trim();
        if (!targetToken) {
          res.status(400).json({ error: 'Usage: ?rob @username' });
          return;
        }
        const { data: memRows } = await supabase
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', groupId);
        const ids = (memRows ?? []).map((m) => String(m.user_id));
        const profMap = await fetchProfilesMap(supabase, ids);
        const targetId = ids.find((id) => {
          const p = profMap.get(id);
          return (
            String(p?.username ?? '').toLowerCase() === targetToken.toLowerCase() ||
            String(p?.display_name ?? '').toLowerCase() === targetToken.toLowerCase()
          );
        });
        if (!targetId || targetId === caller.id) {
          res.status(400).json({ error: 'Pick another valid member to rob.' });
          return;
        }
        const tBal = await ensureBalanceRow(supabase, groupId, targetId, econ.starting_balance);
        const tWallet = Number(tBal.wallet ?? 0);
        if (tWallet < 20) {
          res.status(400).json({ error: 'That member does not have enough wallet credits to rob.' });
          return;
        }
        const success = crypto.randomInt(0, 100) < 40;
        if (success) {
          const stolen = Math.max(1, Math.min(tWallet, Math.floor(tWallet * (randomIntInclusive(10, 30) / 100))));
          const nw = Math.min(econ.max_balance, wallet + stolen);
          const tw = Math.max(0, tWallet - stolen);
          await supabase.from('group_economy_balances').update({ wallet: nw, last_rob_at: nowIso, updated_at: nowIso }).eq('conversation_id', groupId).eq('user_id', caller.id);
          await supabase.from('group_economy_balances').update({ wallet: tw, updated_at: nowIso }).eq('conversation_id', groupId).eq('user_id', targetId);
          await logEconomyTx(supabase, { groupId, userId: caller.id, counterpartyId: targetId, txType: 'rob_win', amount: stolen, walletAfter: nw, bankAfter: bank, note: `Robbed ${targetToken}` });
          res.json({ command: 'rob', ephemeral: true, wallet: nw, bank, message: `Success! You grabbed ${fmt(stolen)} from ${targetToken}.` });
        } else {
          const fine = Math.min(wallet, Math.max(10, Math.floor(wallet * 0.1)));
          const nw = Math.max(0, wallet - fine);
          await supabase.from('group_economy_balances').update({ wallet: nw, last_rob_at: nowIso, updated_at: nowIso }).eq('conversation_id', groupId).eq('user_id', caller.id);
          await logEconomyTx(supabase, { groupId, userId: caller.id, txType: 'rob_fail', amount: -fine, walletAfter: nw, bankAfter: bank, note: `Caught robbing ${targetToken}` });
          res.json({ command: 'rob', ephemeral: true, wallet: nw, bank, message: `Caught! You paid a fine of ${fmt(fine)}.` });
        }
        return;
      }

      if (cmd === 'gamble') {
        if (!econ.gamble_enabled) {
          res.status(403).json({ error: 'Virtual credit coin-flip (?gamble) is disabled in this server.' });
          return;
        }
        const lastAt = bal.last_gamble_at ? Date.parse(String(bal.last_gamble_at)) : 0;
        if (lastAt && nowMs - lastAt < econ.gamble_cooldown_seconds * 1000) {
          res.status(429).json({
            error: `Slow down! Wait ${formatRemainingCooldown(econ.gamble_cooldown_seconds * 1000 - (nowMs - lastAt))}.`,
          });
          return;
        }
        const bet = Number.parseInt(parts[1] || '', 10);
        if (!Number.isFinite(bet) || bet <= 0) {
          res.status(400).json({ error: 'Usage: ?gamble <amount> (virtual server credits only)' });
          return;
        }
        if (bet > econ.gamble_max_bet) {
          res.status(400).json({ error: `Maximum virtual wager is ${fmt(econ.gamble_max_bet)}.` });
          return;
        }
        if (bet > wallet) {
          res.status(400).json({ error: `Insufficient wallet credits (${fmt(wallet)} available).` });
          return;
        }
        const win = crypto.randomInt(0, 2) === 1;
        const delta = win ? bet : -bet;
        const nextWallet = Math.max(0, Math.min(econ.max_balance, wallet + delta));
        await supabase
          .from('group_economy_balances')
          .update({ wallet: nextWallet, last_gamble_at: nowIso, updated_at: nowIso })
          .eq('conversation_id', groupId)
          .eq('user_id', caller.id);
        await logEconomyTx(supabase, {
          groupId,
          userId: caller.id,
          txType: win ? 'gamble_win' : 'gamble_loss',
          amount: delta,
          walletAfter: nextWallet,
          bankAfter: bank,
          note: `Virtual coin-flip (${bet})`,
        });
        res.json({
          command: 'gamble',
          ephemeral: true,
          wallet: nextWallet,
          bank,
          message: `${win ? `Heads — you won ${fmt(bet)}!` : `Tails — you lost ${fmt(bet)}.`} (Virtual credits only.) Wallet: ${fmt(nextWallet)}.`,
        });
      }
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Economy command failed.' });
    }
  });
}
