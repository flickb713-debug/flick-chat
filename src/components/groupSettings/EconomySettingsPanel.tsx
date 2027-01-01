import React, { useEffect, useState } from 'react';
import {
  Check,
  Coins,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Trash2,
  Trophy,
} from 'lucide-react';
import type { GroupChannel, GroupRoleDef } from '../../types/flick';
import {
  ECONOMY_COMMAND_REGISTRY,
  buildDefaultEconomySettings,
  type EconomyCommandName,
  type GroupEconomyBalanceEntry,
  type GroupEconomySettings,
  type GroupEconomyShopItem,
} from '../../lib/commandRegistry';
import {
  createGroupEconomyShopItem,
  deleteGroupEconomyShopItem,
  fetchGroupEconomyLeaderboard,
  fetchGroupEconomySettings,
  fetchGroupEconomyShop,
  resetGroupEconomy,
  saveGroupEconomySettings,
} from '../../services/commandEconomyApi';
import { ButtonLoader } from '../PremiumLoader';

export interface EconomySettingsPanelProps {
  groupId: string;
  roles: GroupRoleDef[];
  channels: GroupChannel[];
}

export const EconomySettingsPanel: React.FC<EconomySettingsPanelProps> = ({
  groupId,
  roles,
  channels,
}) => {
  const [settings, setSettings] = useState<GroupEconomySettings>(() =>
    buildDefaultEconomySettings(groupId)
  );
  const [shopItems, setShopItems] = useState<GroupEconomyShopItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<GroupEconomyBalanceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationApplied, setMigrationApplied] = useState(true);
  const [canManage, setCanManage] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add shop item form
  const [newItemName, setNewItemName] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('500');
  const [newItemEmoji, setNewItemEmoji] = useState('🎁');
  const [newItemStock, setNewItemStock] = useState('');
  const [addingItem, setAddingItem] = useState(false);

  const loadAll = async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const [settingsRes, shopRes, lbRes] = await Promise.all([
        fetchGroupEconomySettings(groupId, { force }),
        fetchGroupEconomyShop(groupId).catch(() => []),
        fetchGroupEconomyLeaderboard(groupId).catch(() => ({
          leaderboard: [],
          currencyName: 'Credits',
          currencySymbol: '✦',
        })),
      ]);
      setSettings(settingsRes.settings);
      setMigrationApplied(settingsRes.migrationApplied);
      setCanManage(settingsRes.canManage);
      setShopItems(shopRes);
      setLeaderboard(lbRes.leaderboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load economy settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  const update = <K extends keyof GroupEconomySettings>(key: K, val: GroupEconomySettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
  };

  const toggleInArray = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const toggleCommand = (name: EconomyCommandName) => {
    setSettings((prev) => ({
      ...prev,
      enabled_commands: prev.enabled_commands.includes(name)
        ? prev.enabled_commands.filter((c) => c !== name)
        : [...prev.enabled_commands, name],
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveGroupEconomySettings(groupId, settings);
      setSettings(saved);
      setNotice('Economy settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save economy settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await resetGroupEconomy(groupId);
      setLeaderboard([]);
      setConfirmReset(false);
      setNotice(`Economy reset complete (${res.clearedCount} balance records cleared).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset economy.');
    } finally {
      setResetting(false);
    }
  };

  const handleAddShopItem = async () => {
    const price = Number.parseInt(newItemPrice, 10);
    if (!newItemName.trim() || !Number.isFinite(price) || price < 1) {
      setError('Enter an item name and valid positive price.');
      return;
    }
    setAddingItem(true);
    setError(null);
    try {
      const item = await createGroupEconomyShopItem(groupId, {
        name: newItemName.trim(),
        description: newItemDesc.trim(),
        price,
        icon_emoji: newItemEmoji.trim() || '🎁',
        stock: newItemStock.trim() ? Math.max(0, Number.parseInt(newItemStock, 10) || 0) : null,
      });
      setShopItems((prev) => [...prev, item].sort((a, b) => a.price - b.price));
      setNewItemName('');
      setNewItemDesc('');
      setNewItemPrice('500');
      setNewItemStock('');
      setNotice(`Added "${item.name}" to the server shop.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add shop item.');
    } finally {
      setAddingItem(false);
    }
  };

  const handleDeleteShopItem = async (id: string) => {
    try {
      await deleteGroupEconomyShopItem(groupId, id);
      setShopItems((prev) => prev.filter((it) => it.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete item.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-10 w-56 rounded-xl bg-white/10" />
        <div className="h-28 rounded-2xl bg-white/5" />
        <div className="h-44 rounded-2xl bg-white/5" />
      </div>
    );
  }

  const textChannels = channels.filter((c) => c.channel_type !== 'voice');

  return (
    <div className="space-y-6 text-white pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h3 className="text-lg font-bold flex items-center gap-2">
            <Coins className="w-5 h-5 text-amber-300" />
            Server Economy
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            Virtual server credits only · Economy commands use the <span className="font-mono text-white">?</span> prefix (kept separate from slash commands).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-neutral-200 hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={saving || !canManage}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-bold text-black hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
          >
            {saving ? <ButtonLoader inverted label="Saving" /> : <><Check className="w-3.5 h-3.5" /> Save Settings</>}
          </button>
        </div>
      </div>

      {!migrationApplied && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Database migration <span className="font-mono">059_commands_and_economy_system.sql</span> has not been applied in Supabase yet. Apply it to persist economy settings and balances.
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Enable / Disable + Currency */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold">Enable Economy System</h4>
            <p className="text-xs text-neutral-400">
              Allow members to earn, transfer, and spend virtual server credits with <span className="font-mono">?</span> commands.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={settings.enabled}
              onChange={(e) => update('enabled', e.target.checked)}
              className="h-4 w-4 accent-white"
            />
            <span>{settings.enabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Currency Name</label>
            <input
              type="text"
              maxLength={32}
              value={settings.currency_name}
              onChange={(e) => update('currency_name', e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white focus:border-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Currency Symbol</label>
            <input
              type="text"
              maxLength={8}
              value={settings.currency_symbol}
              onChange={(e) => update('currency_symbol', e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white focus:border-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Starting Balance</label>
            <input
              type="number"
              min={0}
              value={settings.starting_balance}
              onChange={(e) => update('starting_balance', Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white focus:border-white focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Rewards & Cooldowns */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <h4 className="text-sm font-semibold">Rewards & Cooldowns</h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Daily Reward</label>
            <input
              type="number"
              min={0}
              value={settings.daily_reward}
              onChange={(e) => update('daily_reward', Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Daily CD (sec)</label>
            <input
              type="number"
              min={60}
              value={settings.daily_cooldown_seconds}
              onChange={(e) => update('daily_cooldown_seconds', Math.max(60, Number(e.target.value) || 86400))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Weekly Reward</label>
            <input
              type="number"
              min={0}
              value={settings.weekly_reward}
              onChange={(e) => update('weekly_reward', Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Weekly CD (sec)</label>
            <input
              type="number"
              min={60}
              value={settings.weekly_cooldown_seconds}
              onChange={(e) => update('weekly_cooldown_seconds', Math.max(60, Number(e.target.value) || 604800))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Work Min</label>
            <input
              type="number"
              min={0}
              value={settings.work_reward_min}
              onChange={(e) => update('work_reward_min', Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Work Max</label>
            <input
              type="number"
              min={0}
              value={settings.work_reward_max}
              onChange={(e) => update('work_reward_max', Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Work CD (sec)</label>
            <input
              type="number"
              min={10}
              value={settings.work_cooldown_seconds}
              onChange={(e) => update('work_cooldown_seconds', Math.max(10, Number(e.target.value) || 3600))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Beg CD (sec)</label>
            <input
              type="number"
              min={10}
              value={settings.beg_cooldown_seconds}
              onChange={(e) => update('beg_cooldown_seconds', Math.max(10, Number(e.target.value) || 900))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
        </div>
      </section>

      {/* Balance Limits & Transfers */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <h4 className="text-sm font-semibold">Balance Limits, Transfers & Features</h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Minimum Balance</label>
            <input
              type="number"
              min={0}
              value={settings.min_balance}
              onChange={(e) => update('min_balance', Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Maximum Balance</label>
            <input
              type="number"
              min={100}
              value={settings.max_balance}
              onChange={(e) => update('max_balance', Math.max(100, Number(e.target.value) || 100000000))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Max Transfer</label>
            <input
              type="number"
              min={1}
              value={settings.max_transfer_amount}
              onChange={(e) => update('max_transfer_amount', Math.max(1, Number(e.target.value) || 50000))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Transfer Tax (%)</label>
            <input
              type="number"
              min={0}
              max={50}
              value={settings.transfer_tax_percent}
              onChange={(e) => update('transfer_tax_percent', Math.max(0, Math.min(50, Number(e.target.value) || 0)))}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
          {[
            { key: 'transfers_enabled' as const, label: 'Member Transfers (?pay)' },
            { key: 'shop_enabled' as const, label: 'Server Shop (?shop)' },
            { key: 'leaderboard_enabled' as const, label: 'Leaderboard (?leaderboard)' },
            { key: 'crime_enabled' as const, label: 'Crime Command (?crime)' },
            { key: 'rob_enabled' as const, label: 'Rob Command (?rob)' },
            { key: 'gamble_enabled' as const, label: 'Virtual Coin-Flip (?gamble)' },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs cursor-pointer"
            >
              <span className="text-neutral-200">{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(settings[item.key])}
                onChange={(e) => update(item.key, e.target.checked)}
                className="h-4 w-4 accent-white"
              />
            </label>
          ))}
        </div>
      </section>

      {/* Economy Commands Toggle */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <h4 className="text-sm font-semibold">Economy Commands (? prefix)</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {ECONOMY_COMMAND_REGISTRY.map((cmd) => {
            const checked = settings.enabled_commands.includes(cmd.name);
            return (
              <label
                key={cmd.name}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs cursor-pointer"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-white">{cmd.command}</span>
                  <p className="text-[11px] text-neutral-500 truncate">{cmd.description}</p>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleCommand(cmd.name)}
                  className="h-4 w-4 accent-white shrink-0"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Permissions & Admin Roles */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <div>
          <h4 className="text-sm font-semibold mb-2">Economy Admin Roles</h4>
          <p className="text-[11px] text-neutral-400 mb-2">
            Members with these roles can edit economy settings and shop items.
          </p>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {roles.length === 0 ? (
              <p className="text-xs text-neutral-500">No custom roles yet.</p>
            ) : (
              roles.map((r) => (
                <label key={r.id} className="flex items-center justify-between rounded-lg bg-black/50 px-2.5 py-1.5 text-xs cursor-pointer">
                  <span className="truncate">{r.name}</span>
                  <input
                    type="checkbox"
                    checked={settings.admin_role_ids.includes(r.id)}
                    onChange={() => update('admin_role_ids', toggleInArray(settings.admin_role_ids, r.id))}
                    className="h-3.5 w-3.5 accent-white"
                  />
                </label>
              ))
            )}
          </div>
        </div>
        <div>
          <h4 className="text-sm font-semibold mb-2">Restricted Channels</h4>
          <p className="text-[11px] text-neutral-400 mb-2">
            Block <span className="font-mono">?</span> economy commands inside selected channels.
          </p>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {textChannels.map((ch) => (
              <label key={ch.id} className="flex items-center justify-between rounded-lg bg-black/50 px-2.5 py-1.5 text-xs cursor-pointer">
                <span className="truncate">#{ch.name}</span>
                <input
                  type="checkbox"
                  checked={settings.restricted_channel_ids.includes(ch.id)}
                  onChange={() => update('restricted_channel_ids', toggleInArray(settings.restricted_channel_ids, ch.id))}
                  className="h-3.5 w-3.5 accent-white"
                />
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* Shop Settings */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <h4 className="text-sm font-semibold flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-neutral-300" />
          Shop Items
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input
            type="text"
            maxLength={4}
            value={newItemEmoji}
            onChange={(e) => setNewItemEmoji(e.target.value)}
            placeholder="🎁"
            className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            placeholder="Item name"
            className="sm:col-span-2 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white"
          />
          <input
            type="number"
            min={1}
            value={newItemPrice}
            onChange={(e) => setNewItemPrice(e.target.value)}
            placeholder="Price"
            className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
          />
          <input
            type="number"
            min={0}
            value={newItemStock}
            onChange={(e) => setNewItemStock(e.target.value)}
            placeholder="Stock (opt)"
            className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs font-mono tabular-nums text-white"
          />
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newItemDesc}
            onChange={(e) => setNewItemDesc(e.target.value)}
            placeholder="Short item description..."
            className="flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white"
          />
          <button
            type="button"
            disabled={addingItem || !canManage}
            onClick={() => void handleAddShopItem()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-neutral-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Add Item
          </button>
        </div>

        <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-black/50">
          {shopItems.length === 0 ? (
            <p className="py-4 text-center text-xs text-neutral-500">No shop items configured yet.</p>
          ) : (
            shopItems.map((it) => (
              <div key={it.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">
                    {it.icon_emoji} {it.name}
                  </p>
                  <p className="text-[11px] text-neutral-500 truncate">
                    {settings.currency_symbol}{it.price.toLocaleString()} {settings.currency_name}
                    {it.stock !== null ? ` · ${it.stock} in stock` : ' · Unlimited'}
                  </p>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteShopItem(it.id)}
                    className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-rose-400 cursor-pointer"
                    aria-label={`Delete ${it.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Live Leaderboard Snapshot */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <h4 className="text-sm font-semibold flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-300" />
          Leaderboard Preview
        </h4>
        {leaderboard.length === 0 ? (
          <p className="text-xs text-neutral-500">
            No server balances yet. Members earn balances using <span className="font-mono">?daily</span> or <span className="font-mono">?work</span>.
          </p>
        ) : (
          <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-black/50">
            {leaderboard.slice(0, 10).map((entry, idx) => (
              <div key={entry.user_id} className="flex items-center justify-between px-3.5 py-2 text-xs">
                <span className="truncate">
                  <span className="font-mono text-neutral-500 mr-2">#{idx + 1}</span>
                  <span className="font-medium text-white">{entry.display_name || entry.username || 'Member'}</span>
                </span>
                <span className="font-mono tabular-nums text-neutral-300 whitespace-nowrap">
                  {settings.currency_symbol}{entry.total.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Reset Economy */}
      {canManage && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4">
          <div>
            <h4 className="text-sm font-semibold text-rose-200">Reset Server Economy</h4>
            <p className="text-xs text-neutral-400">
              Clears all member balances, transaction history, and inventories for this server only.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {confirmReset && (
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-xl border border-white/15 px-3 py-2 text-xs text-neutral-300 hover:bg-white/10 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={resetting}
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {resetting ? 'Resetting...' : confirmReset ? 'Confirm Reset' : 'Reset Economy'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
