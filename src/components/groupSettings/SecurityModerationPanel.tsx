import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronRight,
  Flag,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import * as api from '../../services/flickApi';
import type {
  AutoModConfig,
  Conversation,
  ConversationMember,
  GroupBan,
  GroupReport,
  GroupSecurityAlert,
  ReportWorkflowStatus,
} from '../../types/flick';

export interface SecuritySectionProps {
  groupId: string;
  verificationLevel: 'none' | 'low' | 'medium' | 'high' | 'highest';
  setVerificationLevel: (v: 'none' | 'low' | 'medium' | 'high' | 'highest') => void;
  joinProtection: boolean;
  setJoinProtection: React.Dispatch<React.SetStateAction<boolean>>;
  suspiciousAlerts: boolean;
  setSuspiciousAlerts: React.Dispatch<React.SetStateAction<boolean>>;
  canManage: boolean;
  saving: boolean;
  alerts: GroupSecurityAlert[];
  onSaveSettings: (payload: Partial<Conversation>, notice: string) => Promise<void>;
  onAlertUpdated: (notice: string) => Promise<void>;
  onError: (msg: string) => void;
}

export const SecurityPanel: React.FC<SecuritySectionProps> = ({
  groupId,
  verificationLevel,
  setVerificationLevel,
  joinProtection,
  setJoinProtection,
  suspiciousAlerts,
  setSuspiciousAlerts,
  canManage,
  saving,
  alerts,
  onSaveSettings,
  onAlertUpdated,
  onError,
}) => {
  const [updatingAlertId, setUpdatingAlertId] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <div className="px-1">
        <h3 className="font-display text-base font-bold text-white light:text-black flex items-center gap-2">
          <Shield className="w-4 h-4" />
          Security & Verification Levels
        </h3>
        <p className="text-xs text-[#A0A0A0] light:text-neutral-600 mt-0.5 leading-relaxed">
          Protect this server from raids, bot floods, and suspicious account joins.
        </p>
      </div>

      <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
        <label className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-sm font-medium text-white light:text-black block">
              Verification Level
            </span>
            <span className="text-[11px] text-[#A0A0A0] light:text-neutral-600">
              Minimum requirement before members can participate
            </span>
          </div>
          <span className="flex items-center gap-1 min-w-0 shrink-0">
            <select
              aria-label="Verification Level"
              value={verificationLevel}
              disabled={!canManage}
              onChange={(e) =>
                setVerificationLevel(
                  e.target.value as 'none' | 'low' | 'medium' | 'high' | 'highest'
                )
              }
              className="appearance-none bg-transparent text-xs font-medium text-[#A0A0A0] light:text-neutral-700 text-end focus:outline-none cursor-pointer disabled:opacity-60 max-w-[190px] truncate"
            >
              <option value="none" className="bg-[#151515] text-white">None — Unrestricted</option>
              <option value="low" className="bg-[#151515] text-white">Low — Verified email</option>
              <option value="medium" className="bg-[#151515] text-white">Medium — 5+ min account</option>
              <option value="high" className="bg-[#151515] text-white">High — 10+ min member / approval</option>
              <option value="highest" className="bg-[#151515] text-white">Highest — Verified Phone & Admin Approval</option>
            </select>
            <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0 pointer-events-none" />
          </span>
        </label>

        <button
          type="button"
          role="switch"
          aria-checked={joinProtection}
          disabled={!canManage}
          onClick={() => setJoinProtection((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-start hover:bg-[#1E1E1E] light:hover:bg-neutral-100 transition-colors cursor-pointer disabled:opacity-50"
        >
          <div>
            <p className="text-sm font-medium text-white light:text-black">Join Protection Mode</p>
            <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600 mt-0.5">
              Rate-limit sudden join spikes and auto-flag bursts
            </p>
          </div>
          <span
            className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
              joinProtection
                ? 'bg-white light:bg-black justify-end'
                : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 justify-start'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full ${
                joinProtection ? 'bg-black light:bg-white' : 'bg-[#A0A0A0]'
              }`}
            />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={suspiciousAlerts}
          disabled={!canManage}
          onClick={() => setSuspiciousAlerts((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-start hover:bg-[#1E1E1E] light:hover:bg-neutral-100 transition-colors cursor-pointer disabled:opacity-50"
        >
          <div>
            <p className="text-sm font-medium text-white light:text-black">
              Suspicious Activity Alerts
            </p>
            <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600 mt-0.5">
              Alert staff when AutoMod triggers repeated spam or escalation blocks
            </p>
          </div>
          <span
            className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
              suspiciousAlerts
                ? 'bg-white light:bg-black justify-end'
                : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 justify-start'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full ${
                suspiciousAlerts ? 'bg-black light:bg-white' : 'bg-[#A0A0A0]'
              }`}
            />
          </span>
        </button>
      </div>

      {canManage && (
        <button
          type="button"
          disabled={saving}
          onClick={() =>
            void onSaveSettings(
              {
                security_verification_level: verificationLevel,
                security_join_protection: joinProtection,
                security_suspicious_alerts: suspiciousAlerts,
              },
              'Security settings saved.'
            )
          }
          className="w-full min-h-[46px] px-4 rounded-[18px] bg-white light:bg-black hover:opacity-90 text-black light:text-white text-sm font-bold cursor-pointer disabled:opacity-50"
        >
          Save Security Settings
        </button>
      )}

      {/* Live Security Alerts Log */}
      <div className="space-y-2">
        <div className="px-1 flex items-center justify-between">
          <p className="text-xs font-semibold text-white light:text-black flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            Security Alerts ({alerts.filter((a) => a.status === 'open').length} open)
          </p>
        </div>
        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
          {alerts.length === 0 ? (
            <p className="px-4 py-5 text-xs text-[#A0A0A0] light:text-neutral-600 text-center">
              No suspicious activity alerts recorded.
            </p>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3 flex-wrap"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white light:text-black">
                      {alert.title}
                    </span>
                    <span
                      className={`text-[10px] uppercase font-bold ${
                        alert.severity === 'critical' || alert.severity === 'high'
                          ? 'text-red-400'
                          : 'text-[#A0A0A0] light:text-neutral-600'
                      }`}
                    >
                      {alert.severity}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600 mt-0.5">
                    {alert.alert_type} · {alert.status} ·{' '}
                    {new Date(alert.created_at).toLocaleString()}
                  </p>
                </div>
                {canManage && alert.status !== 'resolved' && (
                  <button
                    type="button"
                    disabled={updatingAlertId === alert.id}
                    onClick={async () => {
                      setUpdatingAlertId(alert.id);
                      try {
                        await api.updateGroupSecurityAlert(groupId, alert.id, 'resolved');
                        await onAlertUpdated('Security alert resolved.');
                      } catch (err) {
                        onError(api.extractApiErrorMessage(err));
                      } finally {
                        setUpdatingAlertId(null);
                      }
                    }}
                    className="h-8 px-3 rounded-full bg-white light:bg-black text-black light:text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                  >
                    Resolve
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export interface AutoModSectionProps {
  enabled: boolean;
  setEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  antiSpam: boolean;
  setAntiSpam: React.Dispatch<React.SetStateAction<boolean>>;
  blockedWordsInput: string;
  setBlockedWordsInput: (val: string) => void;
  config: AutoModConfig;
  setConfig: React.Dispatch<React.SetStateAction<AutoModConfig>>;
  canManage: boolean;
  saving: boolean;
  onSave: () => Promise<void>;
}

export const AutoModPanel: React.FC<AutoModSectionProps> = ({
  enabled,
  setEnabled,
  antiSpam,
  setAntiSpam,
  blockedWordsInput,
  setBlockedWordsInput,
  config,
  setConfig,
  canManage,
  saving,
  onSave,
}) => (
  <div className="space-y-4">
    <div>
      <h3 className="font-display text-base font-bold text-white light:text-black flex items-center gap-2">
        <ShieldCheck className="w-4 h-4" />
        AutoMod Filters
      </h3>
      <p className="text-xs text-[#A0A0A0] light:text-neutral-600 mt-0.5">
        Screen blocked terms, external links, mention floods, and duplicate spam in real time.
      </p>
    </div>

    <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        disabled={!canManage}
        onClick={() => setEnabled((v) => !v)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start cursor-pointer disabled:opacity-50"
      >
        <div>
          <p className="text-sm font-medium text-white light:text-black">Enable AutoMod</p>
          <p className="text-xs text-[#A0A0A0] light:text-neutral-600">
            Enforce blocked keywords and link/mention rules
          </p>
        </div>
        <span
          className={`w-11 h-6 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${
            enabled
              ? 'bg-white light:bg-black justify-end'
              : 'bg-[#1E1E1E] light:bg-neutral-200 justify-start'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-full ${
              enabled ? 'bg-black light:bg-white' : 'bg-neutral-400'
            }`}
          />
        </span>
      </button>

      <button
        type="button"
        role="switch"
        aria-checked={antiSpam}
        disabled={!canManage}
        onClick={() => setAntiSpam((v) => !v)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start cursor-pointer disabled:opacity-50"
      >
        <div>
          <p className="text-sm font-medium text-white light:text-black">Anti-Spam & Duplicate Burst</p>
          <p className="text-xs text-[#A0A0A0] light:text-neutral-600">
            Throttle rapid bursts and repeated identical messages
          </p>
        </div>
        <span
          className={`w-11 h-6 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${
            antiSpam
              ? 'bg-white light:bg-black justify-end'
              : 'bg-[#1E1E1E] light:bg-neutral-200 justify-start'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-full ${
              antiSpam ? 'bg-black light:bg-white' : 'bg-neutral-400'
            }`}
          />
        </span>
      </button>

      <button
        type="button"
        role="switch"
        aria-checked={Boolean(config.block_links)}
        disabled={!canManage}
        onClick={() => setConfig((prev) => ({ ...prev, block_links: !prev.block_links }))}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start cursor-pointer disabled:opacity-50"
      >
        <div>
          <p className="text-sm font-medium text-white light:text-black">Block External Links</p>
          <p className="text-xs text-[#A0A0A0] light:text-neutral-600">
            Block URLs sent by regular members without Manage Messages
          </p>
        </div>
        <span
          className={`w-11 h-6 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${
            config.block_links
              ? 'bg-white light:bg-black justify-end'
              : 'bg-[#1E1E1E] light:bg-neutral-200 justify-start'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-full ${
              config.block_links ? 'bg-black light:bg-white' : 'bg-neutral-400'
            }`}
          />
        </span>
      </button>

      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-white light:text-black">Max @mentions per message</p>
          <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600">
            Prevent mass-ping raids in chat
          </p>
        </div>
        <select
          aria-label="Max mentions per message"
          value={config.max_mentions ?? 6}
          disabled={!canManage}
          onChange={(e) =>
            setConfig((prev) => ({ ...prev, max_mentions: Number(e.target.value) }))
          }
          className="h-9 px-3 rounded-[10px] bg-black light:bg-white border border-[#303030] light:border-black/15 text-xs text-white light:text-black"
        >
          {[3, 5, 6, 10, 20].map((num) => (
            <option key={num} value={num}>
              {num} mentions
            </option>
          ))}
        </select>
      </div>

      <div className="p-4 space-y-3">
        <div>
          <label className="block text-xs font-semibold text-[#A0A0A0] light:text-neutral-600 mb-1.5">
            Blocked Words (comma separated)
          </label>
          <input
            type="text"
            value={blockedWordsInput}
            disabled={!canManage}
            onChange={(e) => setBlockedWordsInput(e.target.value)}
            placeholder="spam, scam, phishing"
            className="w-full min-h-[44px] px-3.5 rounded-[14px] bg-black light:bg-white border border-[#303030] light:border-black/15 text-sm text-white light:text-black placeholder:text-neutral-500 focus:outline-none"
          />
        </div>
        {canManage && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="w-full min-h-[44px] px-4 rounded-[16px] bg-white light:bg-black hover:opacity-90 text-black light:text-white text-sm font-bold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save AutoMod Rules'}
          </button>
        )}
      </div>
    </div>
  </div>
);

export interface ModerationQueueProps {
  groupId: string;
  reports: GroupReport[];
  bans: GroupBan[];
  mutedMembers: ConversationMember[];
  canManageMessages: boolean;
  canBan: boolean;
  canMute: boolean;
  saving: boolean;
  onActionDone: (notice: string) => Promise<void>;
  onError: (msg: string) => void;
}

export const ModerationQueuePanel: React.FC<ModerationQueueProps> = ({
  groupId,
  reports,
  bans,
  mutedMembers,
  canManageMessages,
  canBan,
  canMute,
  saving,
  onActionDone,
  onError,
}) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('open');
  const [workingId, setWorkingId] = useState<string | null>(null);

  const filteredReports = useMemo(() => {
    if (filter === 'all') return reports;
    if (filter === 'open') {
      return reports.filter((r) =>
        ['open', 'pending', 'under_review'].includes(String(r.status))
      );
    }
    return reports.filter((r) =>
      ['resolved', 'reviewed', 'rejected', 'dismissed'].includes(String(r.status))
    );
  }, [reports, filter]);

  const handleResolveReport = async (
    reportId: string,
    status: ReportWorkflowStatus,
    note: string
  ) => {
    if (workingId) return;
    setWorkingId(reportId);
    try {
      await api.resolveGroupReport(groupId, reportId, status, note);
      await onActionDone(`Report marked ${status.replace('_', ' ')}.`);
    } catch (err) {
      onError(api.extractApiErrorMessage(err));
    } finally {
      setWorkingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Reports Queue */}
      <div className="space-y-2.5">
        <div className="px-1 flex items-center justify-between gap-2 flex-wrap">
          <p className="text-xs font-semibold text-white light:text-black flex items-center gap-1.5">
            <Flag className="w-3.5 h-3.5 text-red-400" />
            Reports Queue ({filteredReports.length})
          </p>
          <div className="flex items-center gap-1.5">
            {(['open', 'resolved', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`h-7 px-2.5 rounded-[10px] text-[11px] font-semibold capitalize cursor-pointer ${
                  filter === tab
                    ? 'bg-white light:bg-black text-black light:text-white'
                    : 'bg-[#151515] light:bg-neutral-100 text-[#A0A0A0] light:text-neutral-600 border border-[#303030] light:border-black/15'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
          {filteredReports.length === 0 ? (
            <p className="px-4 py-6 text-xs text-[#A0A0A0] light:text-neutral-600 text-center">
              No {filter === 'all' ? '' : `${filter} `}reports in queue.
            </p>
          ) : (
            filteredReports.map((rep) => (
              <div key={rep.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white light:text-black">
                        {rep.reason}
                      </span>
                      <span className="text-[10px] uppercase font-bold text-[#A0A0A0] light:text-neutral-600">
                        {rep.target_type || 'message'} · {rep.status.replace('_', ' ')}
                      </span>
                    </div>
                    {rep.description && (
                      <p className="text-xs text-neutral-300 light:text-neutral-700 mt-1">
                        {rep.description}
                      </p>
                    )}
                    <p className="text-[11px] text-[#A0A0A0] light:text-neutral-500 mt-1">
                      Reported by {rep.reporter?.display_name || 'Member'} ·{' '}
                      {new Date(rep.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>

                {rep.evidence_url && (
                  <img
                    src={rep.evidence_url}
                    alt="Report evidence"
                    referrerPolicy="no-referrer"
                    className="max-h-32 rounded-[12px] border border-[#303030] light:border-black/15 object-cover"
                  />
                )}

                {canManageMessages &&
                  !['resolved', 'rejected', 'dismissed'].includes(String(rep.status)) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={saving || workingId === rep.id}
                        onClick={() =>
                          void handleResolveReport(
                            rep.id,
                            'resolved',
                            'Resolved by moderator'
                          )
                        }
                        className="h-8 px-3 rounded-full bg-white light:bg-black text-black light:text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-45"
                      >
                        <Check className="w-3 h-3" /> Resolve
                      </button>
                      <button
                        type="button"
                        disabled={saving || workingId === rep.id}
                        onClick={() =>
                          void handleResolveReport(rep.id, 'dismissed', 'Dismissed by moderator')
                        }
                        className="h-8 px-3 rounded-full bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 text-xs font-semibold text-white light:text-black cursor-pointer disabled:opacity-45"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Bans List */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-white light:text-black px-1 flex items-center gap-1.5">
          <Ban className="w-3.5 h-3.5 text-red-400" />
          Banned Accounts ({bans.length})
        </p>
        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
          {bans.length === 0 ? (
            <p className="px-4 py-5 text-xs text-[#A0A0A0] light:text-neutral-600 text-center">
              No banned users in this server.
            </p>
          ) : (
            bans.map((ban) => (
              <div
                key={ban.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white light:text-black truncate">
                    {ban.profile?.display_name || ban.user_id}
                  </p>
                  <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600 truncate mt-0.5">
                    {ban.reason || 'No reason provided'}
                  </p>
                </div>
                {canBan && (
                  <button
                    type="button"
                    disabled={saving || workingId === ban.user_id}
                    onClick={async () => {
                      setWorkingId(ban.user_id);
                      try {
                        await api.unbanGroupMember(groupId, ban.user_id);
                        await onActionDone('User unbanned.');
                      } catch (err) {
                        onError(api.extractApiErrorMessage(err));
                      } finally {
                        setWorkingId(null);
                      }
                    }}
                    className="h-9 px-3.5 rounded-full bg-[#1E1E1E] light:bg-neutral-200 hover:bg-white light:hover:bg-black border border-[#303030] text-xs font-semibold text-white light:text-black hover:text-black light:hover:text-white cursor-pointer disabled:opacity-45 transition-colors"
                  >
                    Unban
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Active Mutes / Timeouts */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-white light:text-black px-1 flex items-center gap-1.5">
          <ShieldAlert className="w-3.5 h-3.5" />
          Active Timeouts ({mutedMembers.length})
        </p>
        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
          {mutedMembers.length === 0 ? (
            <p className="px-4 py-5 text-xs text-[#A0A0A0] light:text-neutral-600 text-center">
              No members currently timed out.
            </p>
          ) : (
            mutedMembers.map((m) => (
              <div
                key={m.user_id}
                className="px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white light:text-black truncate">
                    {m.profile?.display_name || 'Member'}
                  </p>
                  <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600 truncate mt-0.5">
                    Until {new Date(m.muted_until!).toLocaleString()}
                  </p>
                </div>
                {canMute && (
                  <button
                    type="button"
                    disabled={saving || workingId === m.user_id}
                    onClick={async () => {
                      setWorkingId(m.user_id);
                      try {
                        await api.muteGroupMember(groupId, m.user_id, 0);
                        await onActionDone('Timeout removed.');
                      } catch (err) {
                        onError(api.extractApiErrorMessage(err));
                      } finally {
                        setWorkingId(null);
                      }
                    }}
                    className="h-9 px-3.5 rounded-full bg-[#1E1E1E] light:bg-neutral-200 hover:bg-white light:hover:bg-black border border-[#303030] text-xs font-semibold text-white light:text-black hover:text-black light:hover:text-white cursor-pointer disabled:opacity-45 transition-colors"
                  >
                    Remove Timeout
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
