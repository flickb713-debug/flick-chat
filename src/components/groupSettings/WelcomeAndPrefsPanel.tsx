import React, { useState } from 'react';
import { Bell, BellOff, EyeOff, Plus, Sparkles, Trash2, Volume2 } from 'lucide-react';
import * as api from '../../services/flickApi';
import type {
  ChannelNotifyLevel,
  Conversation,
  ConversationMember,
  SpeechAlertsConfig,
} from '../../types/flick';

export interface WelcomeScreenPanelProps {
  welcomeMessage: string;
  setWelcomeMessage: (val: string) => void;
  welcomeTemplates: string[];
  setWelcomeTemplates: React.Dispatch<React.SetStateAction<string[]>>;
  welcomeRandomEnabled: boolean;
  setWelcomeRandomEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  canEdit: boolean;
  saving: boolean;
  onSave: () => Promise<void>;
}

export const WelcomeScreenPanel: React.FC<WelcomeScreenPanelProps> = ({
  welcomeMessage,
  setWelcomeMessage,
  welcomeTemplates,
  setWelcomeTemplates,
  welcomeRandomEnabled,
  setWelcomeRandomEnabled,
  canEdit,
  saving,
  onSave,
}) => {
  const [draftTemplate, setDraftTemplate] = useState('');

  const addTemplate = () => {
    const clean = draftTemplate.trim();
    if (!clean || welcomeTemplates.length >= 15) return;
    setWelcomeTemplates((prev) => [...prev, clean.slice(0, 300)]);
    setDraftTemplate('');
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-display text-base font-bold text-white light:text-black flex items-center gap-2">
          <Sparkles className="w-4 h-4" />
          Welcome Screen & Auto-Welcome Templates
        </h3>
        <p className="text-xs text-[#A0A0A0] light:text-neutral-600 mt-0.5">
          Set your greeting and random welcome templates sent to the System Messages channel when new members join. Use{' '}
          <code className="text-white light:text-black">{'{user}'}</code> and{' '}
          <code className="text-white light:text-black">{'{server}'}</code>.
        </p>
      </div>

      <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 p-4 space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[#A0A0A0] light:text-neutral-600">
            Default Welcome Banner Message
          </label>
          <textarea
            rows={3}
            maxLength={500}
            value={welcomeMessage}
            disabled={!canEdit}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            placeholder="Welcome to our server! Pick a channel to start chatting."
            className="w-full p-3.5 rounded-[14px] bg-black light:bg-white border border-[#303030] light:border-black/15 text-sm text-white light:text-black placeholder:text-neutral-500 resize-none focus:outline-none"
          />
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={welcomeRandomEnabled}
          disabled={!canEdit}
          onClick={() => setWelcomeRandomEnabled((v) => !v)}
          className="w-full py-2 flex items-center justify-between gap-3 text-start cursor-pointer disabled:opacity-50"
        >
          <div>
            <p className="text-sm font-medium text-white light:text-black">
              Randomize Join Welcome Templates
            </p>
            <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600">
              Pick a random template below when new members join
            </p>
          </div>
          <span
            className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
              welcomeRandomEnabled
                ? 'bg-white light:bg-black justify-end'
                : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] justify-start'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full ${
                welcomeRandomEnabled ? 'bg-black light:bg-white' : 'bg-[#A0A0A0]'
              }`}
            />
          </span>
        </button>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-white light:text-black">
            Welcome Templates ({welcomeTemplates.length}/15)
          </p>
          <div className="space-y-2">
            {welcomeTemplates.map((tpl, idx) => (
              <div
                key={`${idx}-${tpl.slice(0, 16)}`}
                className="px-3.5 py-2.5 rounded-[12px] bg-black light:bg-white border border-[#303030] light:border-black/15 flex items-center justify-between gap-2"
              >
                <span className="text-xs text-white light:text-black break-words">{tpl}</span>
                {canEdit && (
                  <button
                    type="button"
                    aria-label="Remove welcome template"
                    onClick={() =>
                      setWelcomeTemplates((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[#A0A0A0] hover:text-red-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {canEdit && welcomeTemplates.length < 15 && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draftTemplate}
                maxLength={300}
                onChange={(e) => setDraftTemplate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTemplate();
                  }
                }}
                placeholder="Welcome {user} to {server}! 🎉"
                className="flex-1 h-10 px-3 rounded-[12px] bg-black light:bg-white border border-[#303030] light:border-black/15 text-xs text-white light:text-black placeholder:text-neutral-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!draftTemplate.trim()}
                onClick={addTemplate}
                className="h-10 px-3.5 rounded-[12px] bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 text-xs font-semibold text-white light:text-black flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          )}
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="w-full min-h-[44px] px-5 rounded-[16px] bg-white light:bg-black text-black light:text-white text-sm font-bold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Welcome Screen'}
          </button>
        )}
      </div>
    </div>
  );
};

export interface NotificationsAndVoicePrefsPanelProps {
  groupId: string;
  myMember?: ConversationMember;
  speechAlertsConfig: SpeechAlertsConfig;
  setSpeechAlertsConfig: React.Dispatch<React.SetStateAction<SpeechAlertsConfig>>;
  defaultNotifications: 'all' | 'mentions' | 'none';
  setDefaultNotifications: (v: 'all' | 'mentions' | 'none') => void;
  voiceEnabled: boolean;
  setVoiceEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  canManageServer: boolean;
  onSaveServerDefaults: (payload: Partial<Conversation>, notice: string) => Promise<void>;
  onUpdated: (notice: string) => Promise<void>;
  onError: (msg: string) => void;
}

export const NotificationsAndVoicePrefsPanel: React.FC<
  NotificationsAndVoicePrefsPanelProps
> = ({
  groupId,
  myMember,
  speechAlertsConfig,
  setSpeechAlertsConfig,
  defaultNotifications,
  setDefaultNotifications,
  voiceEnabled,
  setVoiceEnabled,
  canManageServer,
  onSaveServerDefaults,
  onUpdated,
  onError,
}) => {
  const [savingPersonal, setSavingPersonal] = useState(false);

  const currentLevel: ChannelNotifyLevel = (myMember?.notify_level as ChannelNotifyLevel) || 'all';
  const hideMuted = Boolean(myMember?.hide_muted_channels);
  const mySpeechAlerts = myMember?.speech_alerts_enabled !== false;

  const updateMyNotif = async (payload: {
    notify_level?: ChannelNotifyLevel;
    action?: 'unmute';
    hide_muted_channels?: boolean;
    speech_alerts_enabled?: boolean;
  }, msg: string) => {
    setSavingPersonal(true);
    try {
      await api.updateGroupNotifications(groupId, payload);
      await onUpdated(msg);
    } catch (err) {
      onError(api.extractApiErrorMessage(err));
    } finally {
      setSavingPersonal(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Personal Notification Level */}
      <div className="space-y-2">
        <div className="px-1 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-white light:text-black flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5" />
              My Server Notification Level
            </h3>
            <p className="text-[11px] text-[#A0A0A0] light:text-neutral-600 mt-0.5">
              Suppress or customize notifications across this server.
            </p>
          </div>
          {currentLevel === 'mute' && (
            <button
              type="button"
              disabled={savingPersonal}
              onClick={() => void updateMyNotif({ action: 'unmute' }, 'Unmuted — restored previous notification level.')}
              className="h-8 px-3 rounded-full bg-white light:bg-black text-black light:text-white text-[11px] font-bold cursor-pointer disabled:opacity-45 shrink-0"
            >
              Unmute (Restore Previous)
            </button>
          )}
        </div>

        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
          {(
            [
              {
                id: 'all',
                label: 'All Messages',
                desc: 'Receive notifications for every message',
              },
              {
                id: 'mentions',
                label: 'Only @mentions',
                desc: 'Notify only when you or your roles are mentioned',
              },
              {
                id: 'nothing',
                label: 'Nothing',
                desc: 'No notifications or alerts from this server at all',
              },
              {
                id: 'mute',
                label: 'Muted Server',
                desc: 'Temporarily mute server alerts (remembers your previous setting)',
              },
            ] as const
          ).map((opt) => {
            const selected = currentLevel === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={savingPersonal}
                onClick={() =>
                  void updateMyNotif(
                    { notify_level: opt.id },
                    `Server notification level set to ${opt.label}.`
                  )
                }
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start hover:bg-[#1E1E1E]/60 light:hover:bg-neutral-100 cursor-pointer disabled:opacity-45"
              >
                <div className="min-w-0">
                  <span className="text-sm font-medium text-white light:text-black block">
                    {opt.label}
                  </span>
                  <span className="text-[11px] text-[#A0A0A0] light:text-neutral-600">
                    {opt.desc}
                  </span>
                </div>
                <span
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    selected ? 'border-white light:border-black' : 'border-[#505050]'
                  }`}
                >
                  {selected && (
                    <span className="w-2.5 h-2.5 rounded-full bg-white light:bg-black" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Personal View & Speech Alerts */}
      <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
        <button
          type="button"
          role="switch"
          aria-checked={hideMuted}
          disabled={savingPersonal}
          onClick={() =>
            void updateMyNotif(
              { hide_muted_channels: !hideMuted },
              !hideMuted
                ? 'Muted channels hidden from your main channel list.'
                : 'Muted channels shown in channel list.'
            )
          }
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start cursor-pointer hover:bg-[#1E1E1E]/60 light:hover:bg-neutral-100 disabled:opacity-45"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <EyeOff className="w-4 h-4 text-[#A0A0A0] mt-0.5 shrink-0" />
            <div>
              <span className="text-sm font-medium text-white light:text-black block">
                Hide Muted Channels
              </span>
              <span className="text-[11px] text-[#A0A0A0] light:text-neutral-600">
                Collapse muted channels into an expandable drawer so you can still inspect and unmute them anytime
              </span>
            </div>
          </div>
          <span
            className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
              hideMuted
                ? 'bg-white light:bg-black justify-end'
                : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] justify-start'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full ${
                hideMuted ? 'bg-black light:bg-white' : 'bg-[#A0A0A0]'
              }`}
            />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={mySpeechAlerts}
          disabled={savingPersonal}
          onClick={() =>
            void updateMyNotif(
              { speech_alerts_enabled: !mySpeechAlerts },
              !mySpeechAlerts
                ? 'Voice room speech activity alerts enabled.'
                : 'Voice room speech activity alerts muted for you.'
            )
          }
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start cursor-pointer hover:bg-[#1E1E1E]/60 light:hover:bg-neutral-100 disabled:opacity-45"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <BellOff className="w-4 h-4 text-[#A0A0A0] mt-0.5 shrink-0" />
            <div>
              <span className="text-sm font-medium text-white light:text-black block">
                Speech Activity Alerts (My Preference)
              </span>
              <span className="text-[11px] text-[#A0A0A0] light:text-neutral-600">
                Receive visual alerts when someone speaks in an active Voice Room (never records audio)
              </span>
            </div>
          </div>
          <span
            className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
              mySpeechAlerts
                ? 'bg-white light:bg-black justify-end'
                : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] justify-start'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full ${
                mySpeechAlerts ? 'bg-black light:bg-white' : 'bg-[#A0A0A0]'
              }`}
            />
          </span>
        </button>
      </div>

      {/* Server-Wide Notification & Speech Alert Defaults (Admin/Owner) */}
      {canManageServer && (
        <div className="space-y-2">
          <p className="px-1 text-xs font-semibold text-white light:text-black flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5" />
            Server Defaults & Voice Activity Alerts
          </p>
          <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-white light:text-black shrink-0">
                Default Alerts
              </span>
              <select
                value={defaultNotifications}
                onChange={(e) =>
                  setDefaultNotifications(e.target.value as 'all' | 'mentions' | 'none')
                }
                className="bg-transparent text-sm text-[#A0A0A0] light:text-neutral-700 text-end focus:outline-none cursor-pointer"
              >
                <option value="all" className="bg-[#151515] text-white">All Messages</option>
                <option value="mentions" className="bg-[#151515] text-white">Mentions Only</option>
                <option value="none" className="bg-[#151515] text-white">Nothing / Muted</option>
              </select>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={voiceEnabled}
              onClick={() => setVoiceEnabled((v) => !v)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start cursor-pointer"
            >
              <span className="text-sm font-medium text-white light:text-black">
                Enable Group Voice Room
              </span>
              <span
                className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                  voiceEnabled
                    ? 'bg-white light:bg-black justify-end'
                    : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] justify-start'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full ${
                    voiceEnabled ? 'bg-black light:bg-white' : 'bg-[#A0A0A0]'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={speechAlertsConfig.enabled !== false}
              onClick={() =>
                setSpeechAlertsConfig((prev) => ({
                  ...prev,
                  enabled: prev.enabled === false,
                }))
              }
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-start cursor-pointer"
            >
              <div>
                <span className="text-sm font-medium text-white light:text-black block">
                  Voice Room Speech Activity Alerts
                </span>
                <span className="text-[11px] text-[#A0A0A0] light:text-neutral-600">
                  Show non-intrusive speaking alerts when joined in a Voice Room
                </span>
              </div>
              <span
                className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                  speechAlertsConfig.enabled !== false
                    ? 'bg-white light:bg-black justify-end'
                    : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] justify-start'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full ${
                    speechAlertsConfig.enabled !== false
                      ? 'bg-black light:bg-white'
                      : 'bg-[#A0A0A0]'
                  }`}
                />
              </span>
            </button>

            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-white light:text-black">
                Speaking Alert Threshold
              </span>
              <select
                value={speechAlertsConfig.threshold_seconds ?? 8}
                onChange={(e) =>
                  setSpeechAlertsConfig((prev) => ({
                    ...prev,
                    threshold_seconds: Number(e.target.value),
                  }))
                }
                className="h-9 px-3 rounded-[10px] bg-black light:bg-white border border-[#303030] light:border-black/15 text-xs text-white light:text-black"
              >
                {[3, 5, 8, 12, 20].map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}s continuous speech
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3.5">
              <button
                type="button"
                onClick={() =>
                  void onSaveServerDefaults(
                    {
                      default_notifications: defaultNotifications,
                      voice_room_enabled: voiceEnabled,
                      speech_alerts_config: speechAlertsConfig,
                    },
                    'Notification & voice alert defaults saved.'
                  )
                }
                className="w-full min-h-[44px] px-4 rounded-[16px] bg-white light:bg-black hover:opacity-90 text-black light:text-white text-sm font-bold cursor-pointer"
              >
                Save Notification Defaults
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
