import React, { useMemo, useState } from 'react';
import { Code2, History, RotateCcw, Save, Search, Settings, Shield } from 'lucide-react';
import {
  DEFAULT_PLATFORM_OWNER_SETTINGS,
  mergePlatformOwnerSettings,
  type PlatformOwnerSettings,
} from '../../lib/ownerSettingsSchema';
import type { OwnerSettingsHistoryEntry } from '../../types/flick';
import type { ConfirmDialogRequest } from './OwnerRolesPermissionsSection';

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/35 p-3.5';
const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[18px] bg-[#000000] border-[1.5px] border-white/55 focus:border-white text-xs text-white placeholder:text-[#BDBDBD] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[40px] px-4 rounded-[18px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale';
const BTN_OUTLINE =
  'min-h-[40px] px-4 rounded-[18px] bg-[#0B0B0B] border-[1.5px] border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale';

type SettingCategoryKey = keyof PlatformOwnerSettings;

interface FieldDescriptor {
  key: string;
  label: string;
  description: string;
}

const CATEGORY_METADATA: Array<{
  key: SettingCategoryKey;
  title: string;
  description: string;
  fields: FieldDescriptor[];
}> = [
  {
    key: 'application',
    title: '1. Application Settings',
    description: 'Core platform name, onboarding, maintenance banner, and discovery.',
    fields: [
      { key: 'appName', label: 'Application Name', description: 'Displayed platform brand name.' },
      { key: 'registrationEnabled', label: 'Registration Enabled', description: 'Allow new users to create accounts.' },
      { key: 'maintenanceMode', label: 'Maintenance Mode', description: 'Display maintenance overlay to non-owner users.' },
      { key: 'maintenanceMessage', label: 'Maintenance Message', description: 'Banner shown during maintenance.' },
      { key: 'announcementEnabled', label: 'Global Announcement Banner', description: 'Display top announcement across app.' },
      { key: 'announcementBanner', label: 'Announcement Banner Text', description: 'Text rendered in global banner.' },
      { key: 'publicDiscoveryEnabled', label: 'Public Discovery', description: 'Allow discovering public users & groups.' },
    ],
  },
  {
    key: 'chat',
    title: '2. Chat Settings',
    description: 'Messaging limits, slow mode, read receipts, and live chat controls.',
    fields: [
      { key: 'slowModeSeconds', label: 'Slow Mode (seconds)', description: 'Minimum seconds between outgoing messages (0 = off).' },
      { key: 'maxMessageLength', label: 'Max Message Length', description: 'Maximum allowed characters per message.' },
      { key: 'readReceiptsEnabled', label: 'Read Receipts', description: 'Broadcast read & delivery checkmarks.' },
      { key: 'typingIndicatorsEnabled', label: 'Typing Indicators', description: 'Broadcast live typing indicators.' },
      { key: 'messageEditsEnabled', label: 'Message Edits', description: 'Allow senders to edit sent messages.' },
      { key: 'voiceMessagesEnabled', label: 'Voice Messages', description: 'Enable inline voice message recording.' },
      { key: 'imageAttachmentsEnabled', label: 'Image Attachments', description: 'Allow sending image attachments in chats.' },
      { key: 'videoAttachmentsEnabled', label: 'Video Attachments', description: 'Allow sending video attachments in chats.' },
      { key: 'documentAttachmentsEnabled', label: 'Document Attachments', description: 'Allow sending documents & PDFs in chats.' },
    ],
  },
  {
    key: 'messageModeration',
    title: '3. Message Moderation',
    description: 'Automated filters, mention caps, and abuse thresholds.',
    fields: [
      { key: 'autoModerationEnabled', label: 'Auto Moderation', description: 'Enable automated spam & abuse scanning.' },
      { key: 'profanityFilterEnabled', label: 'Profanity Filter', description: 'Filter severe abusive terms automatically.' },
      { key: 'linkFilteringEnabled', label: 'External Link Filter', description: 'Restrict suspicious external links.' },
      { key: 'maxMentionsPerMessage', label: 'Max Mentions Per Message', description: 'Anti-mention spam limit.' },
      { key: 'reportAutoHideThreshold', label: 'Auto-Hide Report Threshold', description: 'Hide messages exceeding report count.' },
    ],
  },
  {
    key: 'uploadLimits',
    title: '4. File Upload Limits',
    description: 'Subscription tier quotas, batch limits, and blocked file extensions.',
    fields: [
      { key: 'freeMaxMb', label: 'Free Tier Max Upload (MB)', description: 'Max file size for Free accounts.' },
      { key: 'basicMaxMb', label: 'Basic Tier Max Upload (MB)', description: 'Max file size for Basic accounts.' },
      { key: 'shardsMaxMb', label: 'Shards Tier Max Upload (MB)', description: 'Max file size for Shards accounts.' },
      { key: 'maxFilesPerBatch', label: 'Max Files Per Batch', description: 'Maximum files per multi-file send.' },
      { key: 'blockedExtensions', label: 'Blocked Extensions', description: 'Comma-separated disallowed executable types.' },
    ],
  },
  {
    key: 'media',
    title: '5. Media Settings',
    description: 'Video playback, thumbnails, GIFs, and picker controls.',
    fields: [
      { key: 'mediaPickerEnabled', label: 'Media Picker', description: 'Enable stickers/GIFs & media picker in chat.' },
      { key: 'autoPlayVideos', label: 'Auto-Play Inline Videos', description: 'Play muted inline videos automatically.' },
      { key: 'videoThumbnailsEnabled', label: 'Video Thumbnails', description: 'Render fast compressed video previews.' },
      { key: 'externalEmbedsEnabled', label: 'External Embeds', description: 'Preview safe external link cards.' },
      { key: 'allowCustomGifs', label: 'Custom GIFs', description: 'Allow users to save custom GIFs.' },
      { key: 'maxConcurrentUploads', label: 'Max Concurrent Uploads', description: 'Simultaneous file upload workers.' },
    ],
  },
  {
    key: 'friendRequests',
    title: '6. Friend Requests',
    description: 'Friend request rate limits and privacy protections.',
    fields: [
      { key: 'friendRequestsEnabled', label: 'Friend Requests Enabled', description: 'Allow sending new friend requests.' },
      { key: 'maxPendingOutgoing', label: 'Max Pending Outgoing', description: 'Maximum open friend requests per user.' },
      { key: 'autoBlockSpamRequests', label: 'Auto-Block Spam Requests', description: 'Reject repeated spam request bursts.' },
      { key: 'requireUsernameSearch', label: 'Require Exact Username', description: 'Require exact username match on search.' },
    ],
  },
  {
    key: 'group',
    title: '7. Group Settings',
    description: 'Community limits, creation permissions, and invite controls.',
    fields: [
      { key: 'groupCreationEnabled', label: 'Group Creation Enabled', description: 'Allow users to create new groups.' },
      { key: 'maxGroupsPerUser', label: 'Max Groups Per User', description: 'Limit group count per member.' },
      { key: 'defaultMemberLimit', label: 'Default Member Limit', description: 'Maximum members per standard group.' },
      { key: 'groupInviteLinksEnabled', label: 'Invite Links Enabled', description: 'Allow invite links to join groups.' },
      { key: 'groupDiscoveryEnabled', label: 'Group Discovery Enabled', description: 'Show public groups in discovery feeds.' },
    ],
  },
  {
    key: 'coins',
    title: '8. Coin & Economy Settings',
    description: 'Daily rewards, leaderboard visibility, adjustment limits, and coin guards.',
    fields: [
      { key: 'coinsEnabled', label: 'Coins System Enabled', description: 'Master toggle for coin rewards and balances.' },
      { key: 'dailyClaimEnabled', label: 'Daily Login Claim Enabled', description: 'Allow users to claim daily login coins.' },
      { key: 'dailyLoginBonusAmount', label: 'Daily Login Bonus (Coins)', description: 'Coins granted per daily login claim.' },
      { key: 'dailyTaskRewardAmount', label: 'Daily Task Reward (Coins)', description: 'Default reward per completed daily task.' },
      { key: 'maxAdminGrantAmount', label: 'Max Admin Grant Amount', description: 'Safety cap per single owner grant.' },
      { key: 'maxAdminDeductAmount', label: 'Max Admin Deduct Amount', description: 'Safety cap per single owner deduction.' },
      { key: 'allowNegativeBalance', label: 'Allow Negative Balance', description: 'Keep OFF to block deductions below 0.' },
      { key: 'leaderboardEnabled', label: 'Coin Leaderboard Enabled', description: 'Expose public Coin Center leaderboard.' },
      { key: 'showCoinBalanceInHeader', label: 'Show Balance in Header', description: 'Display tabular coin balance in Home header.' },
      { key: 'requireReasonForAdjustment', label: 'Require Adjustment Reason', description: 'Mandate written reason for deductions/grants.' },
    ],
  },
  {
    key: 'staff',
    title: '9. Staff Settings',
    description: 'Verified Staff Team badge defaults and delegated moderation capabilities.',
    fields: [
      { key: 'staffBadgeEnabled', label: 'Verified Staff Badge Enabled', description: 'Show green Staff Team badge on verified staff.' },
      { key: 'staffBadgeLabel', label: 'Default Staff Badge Label', description: 'Label printed inside Staff badge.' },
      { key: 'staffCanModerateChats', label: 'Staff Can Moderate Chats', description: 'Allow Staff roles with permission to delete abusive messages.' },
      { key: 'staffCanIssueMutes', label: 'Staff Can Issue Mutes', description: 'Allow authorized Staff roles to mute users.' },
      { key: 'staffCanIssueTempBans', label: 'Staff Can Issue Temp Bans', description: 'Allow authorized Staff roles to issue temporary bans.' },
    ],
  },
  {
    key: 'role',
    title: '10. Role Settings',
    description: 'RBAC custom role guardrails and hierarchy protection.',
    fields: [
      { key: 'customRolesEnabled', label: 'Custom Roles Enabled', description: 'Allow creating custom admin/staff roles.' },
      { key: 'maxRolesCount', label: 'Max Roles Count', description: 'Maximum number of admin roles.' },
      { key: 'requireConfirmOnRoleChange', label: 'Confirm Role Changes', description: 'Prompt before assigning/removing roles.' },
      { key: 'strictHierarchyCheck', label: 'Strict Hierarchy Check', description: 'Protect owner role from any delegated edit.' },
    ],
  },
  {
    key: 'security',
    title: '11. Security Settings',
    description: 'Global ban lock enforcement, rate limits, and admin verification.',
    fields: [
      { key: 'enforceGlobalBanLock', label: 'Enforce Global Ban Lock', description: 'Block all sessions & endpoints for banned accounts.' },
      { key: 'requireVerifiedEmailForAdmin', label: 'Verified Email Required', description: 'Require verified Firebase email for Owner access.' },
      { key: 'sessionTimeoutMinutes', label: 'Session Timeout (min)', description: 'Idle timeout window in minutes.' },
      { key: 'rateLimitRequestsPerMinute', label: 'API Rate Limit (req/min)', description: 'Throttle abusive bursts.' },
      { key: 'logSecurityEvents', label: 'Log Security Events', description: 'Persist security denials & lockouts in logs.' },
    ],
  },
  {
    key: 'notifications',
    title: '12. Notification Settings',
    description: 'Global push and system notification delivery controls.',
    fields: [
      { key: 'pushNotificationsEnabled', label: 'Push Notifications Enabled', description: 'Master push switch for platform.' },
      { key: 'dmPushEnabled', label: 'DM Push Alerts', description: 'Notify offline members on direct messages.' },
      { key: 'groupMentionPushEnabled', label: 'Group Mention Alerts', description: 'Notify when @mentioned in groups.' },
      { key: 'announcementPushEnabled', label: 'Announcement Alerts', description: 'Deliver owner broadcasts via push.' },
    ],
  },
  {
    key: 'maintenance',
    title: '13. Maintenance Settings',
    description: 'Read-only safeguards, emergency lockdown, and call/upload pauses.',
    fields: [
      { key: 'readOnlyMode', label: 'Read-Only Mode', description: 'Disable writes while keeping chats readable.' },
      { key: 'disableNewUploadsDuringMaintenance', label: 'Pause Uploads During Maintenance', description: 'Reject file uploads during maintenance.' },
      { key: 'disableCallsDuringMaintenance', label: 'Pause Calls During Maintenance', description: 'Block new calls during maintenance.' },
      { key: 'emergencyLockdown', label: 'Emergency Lockdown', description: 'Immediately restrict platform writes to Owner only.' },
    ],
  },
  {
    key: 'performance',
    title: '14. Performance Settings',
    description: 'Telemetry sampling, presence broadcasts, cache TTL, and chat page size.',
    fields: [
      { key: 'monitoringEnabled', label: 'Runtime Performance Monitoring', description: 'Record API latency & error snapshots.' },
      { key: 'realtimePresenceBroadcast', label: 'Realtime Presence Broadcast', description: 'Sync live online/typing statuses.' },
      { key: 'queryCacheTtlSeconds', label: 'Query Cache TTL (sec)', description: 'Server/client profile cache lifetime.' },
      { key: 'messagePageSize', label: 'Message Page Size', description: 'Messages loaded per pagination request.' },
    ],
  },
];

interface OwnerAdvancedSettingsSectionProps {
  focusMode: 'all' | 'security';
  initialSettings: PlatformOwnerSettings;
  version: number;
  updatedAt: string | null;
  legacyEnvSettings?: any;
  historyEntries?: OwnerSettingsHistoryEntry[];
  onLoadHistory?: () => Promise<void>;
  activeProfileId: string;
  onSave: (next: PlatformOwnerSettings) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  onConfirmDialog: (d: ConfirmDialogRequest) => void;
}

export const OwnerAdvancedSettingsSection: React.FC<OwnerAdvancedSettingsSectionProps> = ({
  focusMode,
  initialSettings,
  version,
  updatedAt,
  legacyEnvSettings,
  historyEntries = [],
  onLoadHistory,
  activeProfileId,
  onSave,
  onResetDefaults,
  onConfirmDialog,
}) => {
  const [draft, setDraft] = useState<PlatformOwnerSettings>(() =>
    mergePlatformOwnerSettings(initialSettings, DEFAULT_PLATFORM_OWNER_SETTINGS)
  );
  const [activeCategory, setActiveCategory] = useState<SettingCategoryKey>(
    focusMode === 'security' ? 'security' : 'application'
  );
  const [search, setSearch] = useState('');
  const [showJson, setShowJson] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    setDraft(mergePlatformOwnerSettings(initialSettings, DEFAULT_PLATFORM_OWNER_SETTINGS));
  }, [initialSettings, version]);

  React.useEffect(() => {
    if (focusMode === 'security') setActiveCategory('security');
  }, [focusMode]);

  const categoriesToDisplay = useMemo(() => {
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return CATEGORY_METADATA.map((cat) => ({
        ...cat,
        fields: cat.fields.filter(
          (f) =>
            cat.title.toLowerCase().includes(q) ||
            f.label.toLowerCase().includes(q) ||
            f.description.toLowerCase().includes(q)
        ),
      })).filter((c) => c.fields.length > 0);
    }
    return CATEGORY_METADATA.filter((c) => c.key === activeCategory);
  }, [activeCategory, search]);

  const updateField = (catKey: SettingCategoryKey, fieldKey: string, val: unknown) => {
    setDraft((prev) => ({
      ...prev,
      [catKey]: {
        ...(prev[catKey] as Record<string, unknown>),
        [fieldKey]: val,
      },
    }));
  };

  return (
    <div className="space-y-4">
      <div className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold uppercase flex items-center gap-2">
              {focusMode === 'security' ? <Shield className="w-5 h-5" /> : <Settings className="w-5 h-5" />}
              {focusMode === 'security' ? 'Security Settings' : 'Owner Settings (14 Categories)'}
            </h2>
            <p className="text-xs text-[#DADADA]">
              Version v{version}
              {updatedAt ? ` · Updated ${new Date(updatedAt).toLocaleString()}` : ' · Defaults active'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const next = !showHistory;
                setShowHistory(next);
                if (next && onLoadHistory) {
                  setHistoryLoading(true);
                  try {
                    await onLoadHistory();
                  } finally {
                    setHistoryLoading(false);
                  }
                }
              }}
              className={`${BTN_OUTLINE} flex items-center gap-1.5`}
            >
              <History className="w-4 h-4" /> {showHistory ? 'Hide History' : 'Change History'}
            </button>
            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              className={`${BTN_OUTLINE} flex items-center gap-1.5`}
            >
              <Code2 className="w-4 h-4" /> {showJson ? 'Hide JSON' : 'View Settings JSON'}
            </button>
            <button
              type="button"
              onClick={() =>
                onConfirmDialog({
                  title: 'Restore Default Settings',
                  message: 'Reset all 14 platform setting categories back to factory defaults?',
                  confirmLabel: 'Restore Defaults',
                  onConfirm: async () => {
                    await onResetDefaults();
                  },
                })
              }
              className={`${BTN_OUTLINE} flex items-center gap-1.5`}
            >
              <RotateCcw className="w-4 h-4" /> Restore Defaults
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave(draft);
                } finally {
                  setSaving(false);
                }
              }}
              className={`${BTN_PRIMARY} flex items-center gap-1.5`}
            >
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#DADADA]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search any of the 14 settings categories..."
            className={`${INPUT_CLS} pl-9`}
          />
        </div>

        {!search.trim() && (
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_METADATA.map((cat) => {
              const selected = activeCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setActiveCategory(cat.key)}
                  className={`px-3 py-1.5 rounded-[12px] text-[11px] font-semibold transition cursor-pointer ${
                    selected
                      ? 'bg-white text-black font-bold'
                      : 'bg-[#111111] border border-white/25 text-white hover:bg-white/10'
                  }`}
                >
                  {cat.title}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {showHistory && (
        <div className={`${CARD} space-y-2.5`}>
          <p className="text-[11px] font-bold uppercase text-[#DADADA]">
            Setting Change History ({historyEntries.length})
          </p>
          {historyLoading ? (
            <p className="text-xs text-[#BDBDBD]">Loading change history...</p>
          ) : historyEntries.length === 0 ? (
            <p className="text-xs text-[#BDBDBD]">No setting changes recorded yet.</p>
          ) : (
            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
              {historyEntries.map((entry) => (
                <div key={entry.id} className={`${INNER_CARD} text-xs space-y-1`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white">
                      {entry.summary || entry.action}
                    </span>
                    <span className="font-mono text-[10px] text-[#BDBDBD]">
                      v{entry.version} · {new Date(entry.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-[#DADADA] break-all">
                    {entry.action} · {JSON.stringify(entry.diff ?? {})}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showJson && (
        <div className={CARD}>
          <p className="text-[11px] font-bold uppercase text-[#DADADA] mb-2">
            Current Settings Payload (v{version})
          </p>
          <pre className="text-[11px] font-mono text-[#DADADA] bg-[#000000] border border-white/20 rounded-[16px] p-3.5 max-h-72 overflow-auto">
            {JSON.stringify(draft, null, 2)}
          </pre>
        </div>
      )}

      <div className="space-y-4">
        {categoriesToDisplay.map((cat) => {
          const sectionObj = (draft[cat.key] ?? {}) as Record<string, unknown>;
          return (
            <div key={cat.key} className={`${CARD} space-y-3`}>
              <div className="border-b border-white/15 pb-2.5">
                <h3 className="font-display text-sm font-bold uppercase text-white">{cat.title}</h3>
                <p className="text-xs text-[#DADADA]">{cat.description}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {cat.fields.map((field) => {
                  const val = sectionObj[field.key];
                  if (typeof val === 'boolean') {
                    return (
                      <div key={field.key} className={`${INNER_CARD} flex items-center justify-between gap-3`}>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">{field.label}</p>
                          <p className="text-[11px] text-[#DADADA]">{field.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateField(cat.key, field.key, !val)}
                          className={val ? BTN_PRIMARY : BTN_OUTLINE}
                        >
                          {val ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    );
                  }
                  if (typeof val === 'number') {
                    return (
                      <div key={field.key} className={`${INNER_CARD} space-y-1.5`}>
                        <label className="block text-xs font-bold text-white">{field.label}</label>
                        <p className="text-[11px] text-[#DADADA]">{field.description}</p>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          value={val}
                          onChange={(e) =>
                            updateField(cat.key, field.key, Math.max(0, Number(e.target.value) || 0))
                          }
                          className={INPUT_CLS}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={field.key} className={`${INNER_CARD} space-y-1.5`}>
                      <label className="block text-xs font-bold text-white">{field.label}</label>
                      <p className="text-[11px] text-[#DADADA]">{field.description}</p>
                      <input
                        type="text"
                        value={typeof val === 'string' ? val : ''}
                        onChange={(e) => updateField(cat.key, field.key, e.target.value)}
                        className={INPUT_CLS}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {legacyEnvSettings && (
        <div className={`${CARD} space-y-2.5 text-xs`}>
          <h3 className="font-display text-sm font-bold uppercase text-white">
            Environment &amp; Runtime Verification
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <div className={INNER_CARD}>Configured Owner Email: <strong>{legacyEnvSettings?.ownerEmail || '—'}</strong></div>
            <div className={INNER_CARD}>Owner UID Env Set: <strong>{legacyEnvSettings?.ownerUidConfigured ? 'YES' : 'NO'}</strong></div>
            <div className={INNER_CARD}>Firebase Admin Ready: <strong>{legacyEnvSettings?.firebaseAdminReady ? 'YES' : 'NO'}</strong></div>
            <div className={INNER_CARD}>Unity Test Mode: <strong>{legacyEnvSettings?.unityTestMode ? 'TRUE' : 'FALSE'}</strong></div>
            <div className={INNER_CARD}>Live Monetization: <strong>{legacyEnvSettings?.liveMonetizationEnabled ? 'ENABLED' : 'DISABLED'}</strong></div>
            <div className={INNER_CARD}>Active Profile ID: <strong className="font-mono break-all">{activeProfileId}</strong></div>
          </div>
        </div>
      )}
    </div>
  );
};
