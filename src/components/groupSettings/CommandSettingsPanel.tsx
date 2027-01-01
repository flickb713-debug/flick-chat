import React, { useEffect, useState } from 'react';
import { Check, Terminal } from 'lucide-react';
import type { GroupChannel, GroupRoleDef } from '../../types/flick';
import {
  SLASH_COMMAND_NAMES,
  SLASH_COMMAND_REGISTRY,
  buildDefaultCommandSetting,
  type GroupCommandSetting,
  type SlashCommandName,
} from '../../lib/commandRegistry';
import {
  fetchGroupCommandSettings,
  saveGroupCommandSetting,
} from '../../services/commandEconomyApi';
import { ButtonLoader } from '../PremiumLoader';

const PERMISSION_OPTIONS = [
  { value: '', label: 'Everyone (no special permission)' },
  { value: 'ban_members', label: 'Ban Members' },
  { value: 'kick_members', label: 'Kick Members' },
  { value: 'manage_announcements', label: 'Manage Announcements' },
  { value: 'manage_messages', label: 'Manage Messages' },
  { value: 'manage_channels', label: 'Manage Channels' },
  { value: 'manage_group_settings', label: 'Manage Server Settings' },
];

export interface CommandSettingsPanelProps {
  groupId: string;
  roles: GroupRoleDef[];
  channels: GroupChannel[];
}

export const CommandSettingsPanel: React.FC<CommandSettingsPanelProps> = ({
  groupId,
  roles,
  channels,
}) => {
  const [selectedCmd, setSelectedCmd] = useState<SlashCommandName>('ban');
  const [settingsByCmd, setSettingsByCmd] = useState<Record<SlashCommandName, GroupCommandSetting>>(
    () =>
      Object.fromEntries(
        SLASH_COMMAND_NAMES.map((n) => [n, buildDefaultCommandSetting(n)])
      ) as Record<SlashCommandName, GroupCommandSetting>
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [migrationApplied, setMigrationApplied] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchGroupCommandSettings(groupId)
      .then((res) => {
        if (!active) return;
        const map = Object.fromEntries(
          SLASH_COMMAND_NAMES.map((n) => [n, buildDefaultCommandSetting(n)])
        ) as Record<SlashCommandName, GroupCommandSetting>;
        for (const s of res.settings) {
          if (SLASH_COMMAND_NAMES.includes(s.command_name)) {
            map[s.command_name] = s;
          }
        }
        setSettingsByCmd(map);
        setMigrationApplied(res.migrationApplied);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load command settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [groupId]);

  const current = settingsByCmd[selectedCmd];
  const meta = SLASH_COMMAND_REGISTRY.find((c) => c.name === selectedCmd)!;
  const textChannels = channels.filter((c) => c.channel_type !== 'voice');

  const patchCurrent = (patch: Partial<GroupCommandSetting>) => {
    setSettingsByCmd((prev) => ({
      ...prev,
      [selectedCmd]: { ...prev[selectedCmd], ...patch },
    }));
  };

  const toggleInArray = (arr: string[], id: string) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveGroupCommandSetting(groupId, selectedCmd, {
        enabled: current.enabled,
        required_permission: current.required_permission,
        allowed_role_ids: current.allowed_role_ids,
        restricted_channel_ids: current.restricted_channel_ids,
        custom_response: current.custom_response,
        logging_channel_id: current.logging_channel_id,
        require_confirmation: current.require_confirmation,
      });
      setSettingsByCmd((prev) => ({ ...prev, [selectedCmd]: saved }));
      setNotice(`Saved independent settings for /${selectedCmd}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save command settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-10 w-64 rounded-xl bg-white/10" />
        <div className="h-52 rounded-2xl bg-white/5" />
      </div>
    );
  }

  return (
    <div className="space-y-5 text-white pb-6">
      <div className="border-b border-white/10 pb-4">
        <h3 className="text-lg font-bold flex items-center gap-2">
          <Terminal className="w-5 h-5 text-neutral-200" />
          Command Setup
        </h3>
        <p className="text-xs text-neutral-400 mt-0.5">
          Configure each official slash command independently. Economy commands (<span className="font-mono text-white">?</span>) live in Economy Settings.
        </p>
      </div>

      {!migrationApplied && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Apply <span className="font-mono">059_commands_and_economy_system.sql</span> in Supabase SQL Editor to persist per-command settings.
        </div>
      )}

      {/* Command selector tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl bg-black/60 p-1 border border-white/10">
        {SLASH_COMMAND_REGISTRY.map((c) => {
          const active = c.name === selectedCmd;
          return (
            <button
              key={c.name}
              type="button"
              onClick={() => {
                setSelectedCmd(c.name);
                setNotice(null);
                setError(null);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-mono font-semibold transition cursor-pointer whitespace-nowrap ${
                active ? 'bg-white text-black' : 'text-neutral-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {c.command}
            </button>
          );
        })}
      </div>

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

      {/* Independent config editor */}
      <div className="space-y-4 rounded-2xl border border-white/10 bg-[#111114] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h4 className="text-sm font-bold font-mono">{meta.command} Settings</h4>
            <p className="text-xs text-neutral-400">
              {meta.category} · {meta.description}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={current.enabled}
              onChange={(e) => patchCurrent({ enabled: e.target.checked })}
              className="h-4 w-4 accent-white"
            />
            <span>{current.enabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Required Permission</label>
            <select
              value={current.required_permission}
              onChange={(e) => patchCurrent({ required_permission: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white"
            >
              {PERMISSION_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-neutral-400">Logging Channel</label>
            <select
              value={current.logging_channel_id || ''}
              onChange={(e) => patchCurrent({ logging_channel_id: e.target.value || null })}
              className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white"
            >
              <option value="">Same channel as command</option>
              {textChannels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-neutral-400">Custom Response Message</label>
          <textarea
            rows={2}
            maxLength={600}
            value={current.custom_response}
            onChange={(e) => patchCurrent({ custom_response: e.target.value })}
            placeholder={`Optional custom response when /${selectedCmd} succeeds...`}
            className="w-full resize-none rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-neutral-500"
          />
        </div>

        <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs cursor-pointer">
          <span>Require confirmation before executing</span>
          <input
            type="checkbox"
            checked={current.require_confirmation}
            onChange={(e) => patchCurrent({ require_confirmation: e.target.checked })}
            className="h-4 w-4 accent-white"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <h5 className="text-xs font-semibold text-neutral-300 mb-1.5">Allowed Roles (leave empty for all eligible)</h5>
            <div className="space-y-1 max-h-36 overflow-y-auto rounded-xl border border-white/10 bg-black/40 p-2">
              {roles.length === 0 ? (
                <p className="text-xs text-neutral-500 p-1">No custom roles created yet.</p>
              ) : (
                roles.map((r) => (
                  <label key={r.id} className="flex items-center justify-between px-2 py-1 rounded-lg hover:bg-white/5 text-xs cursor-pointer">
                    <span className="truncate">{r.name}</span>
                    <input
                      type="checkbox"
                      checked={current.allowed_role_ids.includes(r.id)}
                      onChange={() =>
                        patchCurrent({ allowed_role_ids: toggleInArray(current.allowed_role_ids, r.id) })
                      }
                      className="h-3.5 w-3.5 accent-white"
                    />
                  </label>
                ))
              )}
            </div>
          </div>
          <div>
            <h5 className="text-xs font-semibold text-neutral-300 mb-1.5">Restricted Channels</h5>
            <div className="space-y-1 max-h-36 overflow-y-auto rounded-xl border border-white/10 bg-black/40 p-2">
              {textChannels.map((ch) => (
                <label key={ch.id} className="flex items-center justify-between px-2 py-1 rounded-lg hover:bg-white/5 text-xs cursor-pointer">
                  <span className="truncate">#{ch.name}</span>
                  <input
                    type="checkbox"
                    checked={current.restricted_channel_ids.includes(ch.id)}
                    onChange={() =>
                      patchCurrent({
                        restricted_channel_ids: toggleInArray(current.restricted_channel_ids, ch.id),
                      })
                    }
                    className="h-3.5 w-3.5 accent-white"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-bold text-black hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
          >
            {saving ? (
              <ButtonLoader inverted label="Saving" />
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                Save /{selectedCmd} Settings
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
