import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  FileText,
  Gift,
  Hash,
  Image as ImageIcon,
  Layers,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Smile,
  Tag,
  Ticket,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { Conversation, GroupChannel } from '../../types/flick';
import * as api from '../../services/flickApi';

export interface GroupMessageSettingsPanelProps {
  groupId: string;
  group: Conversation;
  channels: GroupChannel[];
  canManage: boolean;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
  onWorkspaceUpdated: () => Promise<void>;
}

export type EventConfigKey = 'welcome' | 'leave' | 'ban' | 'boost';

export interface EmbedField {
  id: string;
  name: string;
  value: string;
  inline: boolean;
}

export interface EmbedButton {
  id: string;
  label: string;
  emoji: string;
  style: 'primary' | 'secondary' | 'success' | 'danger' | 'link';
  urlOrAction: string;
}

export interface ActionRow {
  id: string;
  buttons: EmbedButton[];
}

export interface EmbedObject {
  id: string;
  color: string;
  authorName: string;
  authorUrl: string;
  authorIcon: string;
  title: string;
  titleUrl: string;
  description: string;
  fields: EmbedField[];
  imageUrl: string;
  thumbnailUrl: string;
  footerText: string;
  footerIcon: string;
  addTimestamp: boolean;
}

export interface MessageEventConfig {
  enabled: boolean;
  channelId: string;
  sendDm: boolean;
  normalMessage: string;
  embeds: EmbedObject[];
  actionRows: ActionRow[];
  imageBetaEnabled: boolean;
  selectedLayout: string;
}

export const GroupMessageSettingsPanel: React.FC<GroupMessageSettingsPanelProps> = ({
  groupId,
  group,
  channels,
  canManage,
  onNotice,
  onError,
  onWorkspaceUpdated,
}) => {
  const [activeEvent, setActiveEvent] = useState<EventConfigKey | 'dashboard' | 'templates' | 'ticketing' | 'giveaways'>('dashboard');
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'message' | 'embeds' | 'components' | 'image'>('message');
  const [dirty, setDirty] = useState(false);

  // Modals state
  const [variablesModalOpen, setVariablesModalOpen] = useState(false);
  const [imageModalTarget, setImageModalTarget] = useState<'author' | 'image' | 'thumbnail' | 'footer' | null>(null);
  const [modalUrlInput, setModalUrlInput] = useState('');
  const [previewExpanded, setPreviewExpanded] = useState(true);

  const groupAny = group as any;
  const msgSettings = groupAny.message_settings || {};

  // Four Independent Event Configurations (Welcome, Leave, Ban, Boost)
  const [configs, setConfigs] = useState<Record<EventConfigKey, MessageEventConfig>>({
    welcome: {
      enabled: msgSettings.welcome?.enabled ?? true,
      channelId: msgSettings.welcome?.channelId || channels[0]?.id || '',
      sendDm: msgSettings.welcome?.sendDm ?? false,
      normalMessage: msgSettings.welcome?.normalMessage ?? '{user.name} **Welcome** to {server.name}!',
      embeds: msgSettings.welcome?.embeds ?? [],
      actionRows: msgSettings.welcome?.actionRows ?? [],
      imageBetaEnabled: msgSettings.welcome?.imageBetaEnabled ?? false,
      selectedLayout: msgSettings.welcome?.selectedLayout ?? 'classic',
    },
    leave: {
      enabled: msgSettings.leave?.enabled ?? false,
      channelId: msgSettings.leave?.channelId || channels[0]?.id || '',
      sendDm: false,
      normalMessage: msgSettings.leave?.normalMessage ?? '{user.name} has left the server.',
      embeds: [],
      actionRows: [],
      imageBetaEnabled: false,
      selectedLayout: 'classic',
    },
    ban: {
      enabled: msgSettings.ban?.enabled ?? false,
      channelId: msgSettings.ban?.channelId || channels[0]?.id || '',
      sendDm: true,
      normalMessage: msgSettings.ban?.normalMessage ?? '{user.name} was banned from the server.',
      embeds: [],
      actionRows: [],
      imageBetaEnabled: false,
      selectedLayout: 'classic',
    },
    boost: {
      enabled: msgSettings.boost?.enabled ?? true,
      channelId: msgSettings.boost?.channelId || channels[0]?.id || '',
      sendDm: false,
      normalMessage: msgSettings.boost?.normalMessage ?? 'Thank You for Boosting Our Server!',
      embeds: [],
      actionRows: [],
      imageBetaEnabled: false,
      selectedLayout: 'classic',
    },
  });

  const [currentConfig, setCurrentConfig] = useState<MessageEventConfig>(configs.welcome);

  const variablesList = [
    { tag: '{user.name}', name: 'User Name', desc: 'Display name of user', example: 'Alex' },
    { tag: '{user.username}', name: 'Username', desc: 'Unique username tag', example: 'alex_flick' },
    { tag: '{user.mention}', name: 'User Mention', desc: 'Clickable mention badge', example: '@Alex' },
    { tag: '{user.avatar}', name: 'User Avatar', desc: 'Avatar URL of user', example: 'https://...' },
    { tag: '{user.id}', name: 'User ID', desc: 'Database profile ID', example: 'uuid-123' },
    { tag: '{server.name}', name: 'Server Name', desc: 'Name of current community', example: 'Flick Gaming' },
    { tag: '{server.membercount}', name: 'Member Count', desc: 'Total joined members', example: '1,420' },
    { tag: '{server.icon}', name: 'Server Icon', desc: 'Community icon URL', example: 'https://...' },
  ];

  const handleSaveActiveConfig = async (turnOn: boolean) => {
    if (!canManage || activeEvent === 'dashboard' || activeEvent === 'templates' || activeEvent === 'ticketing' || activeEvent === 'giveaways') return;
    setSaving(true);
    try {
      const updated = { ...currentConfig, enabled: turnOn };
      setCurrentConfig(updated);
      const nextConfigs = { ...configs, [activeEvent]: updated };
      setConfigs(nextConfigs);

      await api.patchGroupSettings(groupId, {
        message_settings: nextConfigs,
      } as any);

      await onWorkspaceUpdated();
      setDirty(false);
      onNotice(`${activeEvent.toUpperCase()} configuration saved successfully (${turnOn ? 'Enabled' : 'Disabled'}).`);
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Failed to save configuration.'));
    } finally {
      setSaving(false);
    }
  };

  const insertVariable = (tag: string) => {
    setCurrentConfig((prev) => {
      setDirty(true);
      return { ...prev, normalMessage: prev.normalMessage + ' ' + tag };
    });
    setVariablesModalOpen(false);
  };

  const addEmbed = () => {
    if (currentConfig.embeds.length >= 10) {
      onError('Maximum 10 embeds allowed per message.');
      return;
    }
    const newEmb: EmbedObject = {
      id: Math.random().toString(36).slice(2, 9),
      color: '#00D26A',
      authorName: '{user.username}',
      authorUrl: '',
      authorIcon: '{user.avatar}',
      title: 'Welcome to the Community!',
      titleUrl: '',
      description: 'We are thrilled to have you here. Pick a channel and start chatting!',
      fields: [
        { id: 'f1', name: 'Server Members', value: '{server.membercount}', inline: true },
        { id: 'f2', name: 'User ID', value: '{user.id}', inline: true },
      ],
      imageUrl: '',
      thumbnailUrl: '{user.avatar}',
      footerText: 'Server Boost • Thank you for your support!',
      footerIcon: '{server.icon}',
      addTimestamp: true,
    };
    setCurrentConfig((prev) => {
      setDirty(true);
      return { ...prev, embeds: [...prev.embeds, newEmb] };
    });
  };

  const duplicateEmbed = (embId: string) => {
    const target = currentConfig.embeds.find((e) => e.id === embId);
    if (!target || currentConfig.embeds.length >= 10) return;
    const clone = { ...target, id: Math.random().toString(36).slice(2, 9) };
    setCurrentConfig((prev) => {
      setDirty(true);
      return { ...prev, embeds: [...prev.embeds, clone] };
    });
  };

  const removeEmbed = (embId: string) => {
    setCurrentConfig((prev) => {
      setDirty(true);
      return { ...prev, embeds: prev.embeds.filter((e) => e.id !== embId) };
    });
  };

  const moveEmbed = (index: number, direction: 'up' | 'down') => {
    const embeds = [...currentConfig.embeds];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= embeds.length) return;
    const temp = embeds[index]!;
    embeds[index] = embeds[targetIdx]!;
    embeds[targetIdx] = temp;
    setCurrentConfig((prev) => {
      setDirty(true);
      return { ...prev, embeds };
    });
  };

  const addFieldToEmbed = (embId: string) => {
    setCurrentConfig((prev) => {
      setDirty(true);
      return {
        ...prev,
        embeds: prev.embeds.map((emb) => {
          if (emb.id !== embId || emb.fields.length >= 25) return emb;
          return {
            ...emb,
            fields: [
              ...emb.fields,
              { id: Math.random().toString(36).slice(2, 9), name: 'New Field', value: 'Value here', inline: false },
            ],
          };
        }),
      };
    });
  };

  const selectEventCard = (key: EventConfigKey) => {
    setActiveEvent(key);
    setCurrentConfig(configs[key]);
    setDirty(false);
  };

  // ----------------------------------------------------
  // SUB-VIEWS / EDITORS RENDERER
  // ----------------------------------------------------
  if (activeEvent !== 'dashboard' && activeEvent !== 'templates' && activeEvent !== 'ticketing' && activeEvent !== 'giveaways') {
    const titleMap: Record<EventConfigKey, string> = {
      welcome: 'Welcome Message Editor',
      leave: 'Leave Message Editor',
      ban: 'Ban Message Editor',
      boost: 'Boost Message Editor',
    };

    return (
      <div className="space-y-6 pb-28">
        {/* Header & Save Bar (Special Requirement D & Screenshot 18) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#303030] pb-4">
          <div>
            <button
              type="button"
              onClick={() => setActiveEvent('dashboard')}
              className="text-xs text-[#A0A0A0] hover:text-white flex items-center gap-1 mb-1 cursor-pointer"
            >
              &lsaquo; Back to Event Dashboard
            </button>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-cyan-400" />
              {titleMap[activeEvent]}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setCurrentConfig(configs[activeEvent]);
                setDirty(false);
                onNotice('Reset to last saved configuration.');
              }}
              className="px-3.5 py-2 rounded-[14px] bg-[#1E1E1E] border border-[#303030] text-xs font-semibold text-white hover:bg-neutral-800 cursor-pointer"
            >
              Reset
            </button>
            <button
              type="button"
              disabled={saving || !canManage}
              onClick={() => void handleSaveActiveConfig(currentConfig.enabled)}
              className="px-4 py-2 rounded-[14px] bg-[#222222] border border-white/20 text-xs font-bold text-white hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
            >
              Save only
            </button>
            <button
              type="button"
              disabled={saving || !canManage}
              onClick={() => void handleSaveActiveConfig(true)}
              className="px-5 py-2 rounded-[14px] bg-cyan-500 hover:bg-cyan-600 text-black font-bold text-xs cursor-pointer shadow-lg shadow-cyan-500/20 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save and turn on'}
            </button>
          </div>
        </div>

        {/* Status Card */}
        <div className="p-4 rounded-[20px] bg-[#151515] border border-[#303030] flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${currentConfig.enabled ? 'bg-cyan-400' : 'bg-neutral-500'}`} />
              <p className="text-sm font-bold text-white">
                Status: {currentConfig.enabled ? 'Active & Dispatching' : 'Disabled (Off)'}
              </p>
            </div>
            <p className="text-xs text-[#A0A0A0] mt-0.5">
              {currentConfig.enabled ? 'Automated announcements are enabled for this event.' : 'Nothing happens until you turn it on.'}
            </p>
          </div>
          <div>
            {currentConfig.enabled ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveActiveConfig(false)}
                className="px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-bold hover:bg-red-500/20 cursor-pointer"
              >
                Turn off
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveActiveConfig(true)}
                className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-neutral-200 cursor-pointer"
              >
                Turn on
              </button>
            )}
          </div>
        </div>

        {/* Channel Selection */}
        <div className="p-5 rounded-[20px] bg-[#151515] border border-[#303030] space-y-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#A0A0A0]">Select Channel</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white">Announcement Destination Channel</label>
              <select
                value={currentConfig.channelId}
                onChange={(e) => {
                  setDirty(true);
                  setCurrentConfig((p) => ({ ...p, channelId: e.target.value }));
                }}
                className="w-full h-11 px-3 rounded-[14px] bg-black border border-[#303030] text-xs text-white focus:outline-none cursor-pointer"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    #{ch.name}
                  </option>
                ))}
              </select>
            </div>
            {activeEvent === 'welcome' && (
              <div className="flex items-center justify-between p-3.5 rounded-[14px] bg-black border border-[#303030]">
                <div>
                  <p className="text-xs font-semibold text-white">Send in user DMs</p>
                  <p className="text-[11px] text-[#A0A0A0]">Deliver greeting privately in direct messages</p>
                </div>
                <input
                  type="checkbox"
                  checked={currentConfig.sendDm}
                  onChange={(e) => {
                    setDirty(true);
                    setCurrentConfig((p) => ({ ...p, sendDm: e.target.checked }));
                  }}
                  className="w-4 h-4 rounded accent-cyan-400 cursor-pointer"
                />
              </div>
            )}
          </div>
        </div>

        {/* Editor Tabs */}
        <div className="flex items-center gap-2 border-b border-[#303030] pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('message')}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'message' ? 'bg-white text-black' : 'bg-[#151515] text-[#A0A0A0] hover:text-white'
            }`}
          >
            Normal Message
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('embeds')}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'embeds' ? 'bg-white text-black' : 'bg-[#151515] text-[#A0A0A0] hover:text-white'
            }`}
          >
            Rich Embeds ({currentConfig.embeds.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('components')}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'components' ? 'bg-white text-black' : 'bg-[#151515] text-[#A0A0A0] hover:text-white'
            }`}
          >
            Action Rows & Buttons
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('image')}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'image' ? 'bg-white text-black' : 'bg-[#151515] text-[#A0A0A0] hover:text-white'
            }`}
          >
            Image Message (Beta)
          </button>
        </div>

        {/* Tab 1: Normal Message */}
        {activeTab === 'message' && (
          <div className="p-5 rounded-[20px] bg-[#151515] border border-[#303030] space-y-4">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-cyan-400" /> Without Embed Message Content
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setVariablesModalOpen(true)}
                  className="px-3 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-bold hover:bg-cyan-500/20 flex items-center gap-1 cursor-pointer"
                >
                  { } Insert Variable
                </button>
                <span className="text-[11px] font-mono text-[#A0A0A0]">{currentConfig.normalMessage.length}/2000</span>
              </div>
            </div>
            <textarea
              rows={4}
              maxLength={2000}
              value={currentConfig.normalMessage}
              onChange={(e) => {
                setDirty(true);
                setCurrentConfig((p) => ({ ...p, normalMessage: e.target.value }));
              }}
              placeholder="Enter normal message text..."
              className="w-full p-4 rounded-[16px] bg-black border border-[#303030] text-sm text-white placeholder:text-neutral-500 resize-none focus:outline-none focus:border-cyan-500/50"
            />
          </div>
        )}

        {/* Tab 2: Rich Embeds (Recreating Author, Images, Thumbnails, Footer from Screenshots) */}
        {activeTab === 'embeds' && (
          <div className="p-5 rounded-[20px] bg-[#151515] border border-[#303030] space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">Embeds Manager ({currentConfig.embeds.length}/10)</h4>
                <p className="text-xs text-[#A0A0A0]">Support up to 10 embeds matching Koya reference specifications</p>
              </div>
              <button
                type="button"
                onClick={addEmbed}
                className="px-4 py-2 rounded-[14px] bg-white text-black text-xs font-bold hover:bg-neutral-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Embed
              </button>
            </div>

            {currentConfig.embeds.map((emb, idx) => (
              <div
                key={emb.id}
                className="p-5 rounded-[18px] bg-black border border-[#303030] space-y-5 relative"
                style={{ borderLeftWidth: '4px', borderLeftColor: emb.color || '#00D26A' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Embed #{idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => moveEmbed(idx, 'up')}
                      disabled={idx === 0}
                      className="p-1 rounded bg-[#1E1E1E] text-neutral-400 hover:text-white disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveEmbed(idx, 'down')}
                      disabled={idx === currentConfig.embeds.length - 1}
                      className="p-1 rounded bg-[#1E1E1E] text-neutral-400 hover:text-white disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateEmbed(emb.id)}
                      className="p-1 rounded bg-[#1E1E1E] text-neutral-400 hover:text-white cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeEmbed(emb.id)}
                      className="p-1 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Color & Title */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-[#A0A0A0]">Embed Color (HEX)</label>
                    <div className="flex items-center gap-2 mt-1">
                      <input
                        type="color"
                        value={emb.color || '#00d26a'}
                        onChange={(e) => {
                          setDirty(true);
                          const val = e.target.value;
                          setCurrentConfig((p) => ({
                            ...p,
                            embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, color: val } : item)),
                          }));
                        }}
                        className="w-9 h-9 rounded-lg bg-transparent cursor-pointer"
                      />
                      <input
                        type="text"
                        value={emb.color}
                        onChange={(e) => {
                          setDirty(true);
                          const val = e.target.value;
                          setCurrentConfig((p) => ({
                            ...p,
                            embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, color: val } : item)),
                          }));
                        }}
                        className="flex-1 h-9 px-3 rounded-xl bg-[#151515] border border-[#303030] text-xs font-mono text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] text-[#A0A0A0]">Title</label>
                    <input
                      type="text"
                      value={emb.title}
                      onChange={(e) => {
                        setDirty(true);
                        const val = e.target.value;
                        setCurrentConfig((p) => ({
                          ...p,
                          embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, title: val } : item)),
                        }));
                      }}
                      placeholder="Embed Title"
                      className="w-full h-9 px-3 rounded-xl bg-[#151515] border border-[#303030] text-xs text-white mt-1"
                    />
                  </div>
                </div>

                {/* Author Section (Screenshot 1 & 2 reference) */}
                <div className="space-y-2 pt-2 border-t border-[#303030]">
                  <label className="text-xs font-bold text-white">Author</label>
                  <div className="flex items-center gap-3">
                    <div className="relative w-10 h-10 rounded-full bg-neutral-800 border border-neutral-700 overflow-hidden flex items-center justify-center shrink-0">
                      {emb.authorIcon ? (
                        <img src={emb.authorIcon.replace('{user.avatar}', 'https://api.dicebear.com/7.x/bottts/svg?seed=flick')} alt="Author icon" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-[10px] text-neutral-400">Icon</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDirty(true);
                          setCurrentConfig((p) => ({
                            ...p,
                            embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, authorIcon: '' } : item)),
                          }));
                        }}
                        className="absolute inset-0 bg-black/60 opacity-0 hover:opacity-100 flex items-center justify-center text-white text-xs transition-opacity"
                        title="Remove author icon"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setImageModalTarget('author');
                        setModalUrlInput(emb.authorIcon);
                      }}
                      className="w-9 h-9 rounded-xl bg-[#1E1E1E] border border-[#303030] flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
                      title="Set author icon URL"
                    >
                      <Copy className="w-4 h-4" />
                    </button>

                    <input
                      type="text"
                      value={emb.authorName}
                      onChange={(e) => {
                        setDirty(true);
                        const val = e.target.value;
                        setCurrentConfig((p) => ({
                          ...p,
                          embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, authorName: val } : item)),
                        }));
                      }}
                      placeholder="{user.username}"
                      className="flex-1 h-10 px-3 rounded-xl bg-[#151515] border border-[#303030] text-xs font-mono text-white"
                    />
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="text-[11px] text-[#A0A0A0]">Description</label>
                  <textarea
                    rows={3}
                    value={emb.description}
                    onChange={(e) => {
                      setDirty(true);
                      const val = e.target.value;
                      setCurrentConfig((p) => ({
                        ...p,
                        embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, description: val } : item)),
                      }));
                    }}
                    placeholder="Embed description text..."
                    className="w-full p-3 rounded-xl bg-[#151515] border border-[#303030] text-xs text-white mt-1 resize-none"
                  />
                </div>

                {/* Image & Thumbnail Cards (Screenshot 3 & 4 reference) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#303030]">
                  <div>
                    <label className="text-xs font-bold text-white block mb-1.5">Image</label>
                    <button
                      type="button"
                      onClick={() => {
                        setImageModalTarget('image');
                        setModalUrlInput(emb.imageUrl);
                      }}
                      className="w-full h-24 rounded-xl bg-black border border-[#303030] hover:border-cyan-500/50 flex flex-col items-center justify-center gap-1 cursor-pointer overflow-hidden"
                    >
                      {emb.imageUrl ? (
                        <img src={emb.imageUrl} alt="Embed image preview" className="w-full h-full object-cover" />
                      ) : (
                        <>
                          <ImageIcon className="w-6 h-6 text-neutral-500" />
                          <span className="text-[10px] text-[#A0A0A0]">Click to set image URL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-white block mb-1.5">Thumbnail</label>
                    <button
                      type="button"
                      onClick={() => {
                        setImageModalTarget('thumbnail');
                        setModalUrlInput(emb.thumbnailUrl);
                      }}
                      className="w-full h-24 rounded-xl bg-black border border-[#303030] hover:border-cyan-500/50 flex flex-col items-center justify-center gap-1 cursor-pointer overflow-hidden"
                    >
                      {emb.thumbnailUrl ? (
                        <img src={emb.thumbnailUrl.replace('{user.avatar}', 'https://api.dicebear.com/7.x/bottts/svg?seed=flick')} alt="Thumbnail preview" className="w-full h-full object-cover" />
                      ) : (
                        <>
                          <ImageIcon className="w-6 h-6 text-neutral-500" />
                          <span className="text-[10px] text-[#A0A0A0]">Click to set thumbnail URL</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Footer Section (Screenshot 5 reference) */}
                <div className="space-y-2 pt-2 border-t border-[#303030]">
                  <label className="text-xs font-bold text-white">Footer</label>
                  <div className="flex items-center gap-3">
                    <div className="relative w-8 h-8 rounded-full bg-neutral-800 border border-neutral-700 overflow-hidden flex items-center justify-center shrink-0">
                      {emb.footerIcon ? (
                        <img src={emb.footerIcon.replace('{server.icon}', 'https://api.dicebear.com/7.x/identicon/svg?seed=server')} alt="Footer icon" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-[9px] text-neutral-400">Icon</span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={emb.footerText}
                      onChange={(e) => {
                        setDirty(true);
                        const val = e.target.value;
                        setCurrentConfig((p) => ({
                          ...p,
                          embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, footerText: val } : item)),
                        }));
                      }}
                      placeholder="Server Boost • Thank you for your support!"
                      className="flex-1 h-10 px-3 rounded-xl bg-[#151515] border border-[#303030] text-xs text-white"
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <select
                      value={emb.addTimestamp ? 'current' : 'none'}
                      onChange={(e) => {
                        setDirty(true);
                        const val = e.target.value === 'current';
                        setCurrentConfig((p) => ({
                          ...p,
                          embeds: p.embeds.map((item) => (item.id === emb.id ? { ...item, addTimestamp: val } : item)),
                        }));
                      }}
                      className="h-9 px-3 rounded-xl bg-[#151515] border border-[#303030] text-xs text-white cursor-pointer"
                    >
                      <option value="none">No timestamp</option>
                      <option value="current">Add timestamp (Current time)</option>
                    </select>
                  </div>
                </div>

                {/* Fields Manager */}
                <div className="space-y-2 pt-2 border-t border-[#303030]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#A0A0A0]">Fields ({emb.fields.length}/25)</span>
                    <button
                      type="button"
                      onClick={() => addFieldToEmbed(emb.id)}
                      className="px-2.5 py-1 rounded-lg bg-white/10 text-white text-[11px] font-semibold hover:bg-white/20 cursor-pointer"
                    >
                      + Add Field
                    </button>
                  </div>
                  {emb.fields.map((fld, fIdx) => (
                    <div key={fld.id} className="p-3 rounded-xl bg-[#151515] border border-[#303030] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-neutral-400">Field #{fIdx + 1}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setDirty(true);
                            setCurrentConfig((p) => ({
                              ...p,
                              embeds: p.embeds.map((item) =>
                                item.id === emb.id
                                  ? { ...item, fields: item.fields.filter((f) => f.id !== fld.id) }
                                  : item
                              ),
                            }));
                          }}
                          className="text-neutral-500 hover:text-red-400 text-xs"
                        >
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={fld.name}
                          onChange={(e) => {
                            setDirty(true);
                            const val = e.target.value;
                            setCurrentConfig((p) => ({
                              ...p,
                              embeds: p.embeds.map((item) =>
                                item.id === emb.id
                                  ? {
                                      ...item,
                                      fields: item.fields.map((f) => (f.id === fld.id ? { ...f, name: val } : f)),
                                    }
                                  : item
                              ),
                            }));
                          }}
                          placeholder="Field name"
                          className="h-8 px-2.5 rounded-lg bg-black border border-[#303030] text-xs text-white"
                        />
                        <input
                          type="text"
                          value={fld.value}
                          onChange={(e) => {
                            setDirty(true);
                            const val = e.target.value;
                            setCurrentConfig((p) => ({
                              ...p,
                              embeds: p.embeds.map((item) =>
                                item.id === emb.id
                                  ? {
                                      ...item,
                                      fields: item.fields.map((f) => (f.id === fld.id ? { ...f, value: val } : f)),
                                    }
                                  : item
                              ),
                            }));
                          }}
                          placeholder="Field value"
                          className="h-8 px-2.5 rounded-lg bg-black border border-[#303030] text-xs text-white"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tab 3: Action Rows & Buttons (Screenshot 6 reference) */}
        {activeTab === 'components' && (
          <div className="p-5 rounded-[20px] bg-[#151515] border border-[#303030] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">Action Rows</h4>
                <p className="text-xs text-[#A0A0A0]">Attach interactive buttons below your message.</p>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-black border border-[#303030] text-xs font-mono text-cyan-400">
                {currentConfig.actionRows.length}/5
              </span>
            </div>

            {currentConfig.actionRows.map((row, rIdx) => (
              <div key={row.id} className="p-4 rounded-xl bg-black border border-[#303030] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Action Row #{rIdx + 1}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDirty(true);
                      setCurrentConfig((p) => ({
                        ...p,
                        actionRows: p.actionRows.filter((r) => r.id !== row.id),
                      }));
                    }}
                    className="text-red-400 hover:text-red-300 text-xs"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-2">
                  {row.buttons.map((btn) => (
                    <div key={btn.id} className="p-3 rounded-lg bg-[#151515] border border-[#303030] flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">Button: {btn.label} ({btn.style})</span>
                      <span className="text-xs text-cyan-400">{btn.emoji}</span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDirty(true);
                    setCurrentConfig((p) => ({
                      ...p,
                      actionRows: p.actionRows.map((r) =>
                        r.id === row.id
                          ? {
                              ...r,
                              buttons: [
                                ...r.buttons,
                                {
                                  id: Math.random().toString(36).slice(2, 9),
                                  label: 'New Button',
                                  emoji: '🔗',
                                  style: 'primary',
                                  urlOrAction: '',
                                },
                              ],
                            }
                          : r
                      ),
                    }));
                  }}
                  className="w-full py-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-bold hover:bg-cyan-500/20 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Add Button
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() => {
                setDirty(true);
                setCurrentConfig((p) => ({
                  ...p,
                  actionRows: [
                    ...p.actionRows,
                    {
                      id: Math.random().toString(36).slice(2, 9),
                      buttons: [
                        {
                          id: Math.random().toString(36).slice(2, 9),
                          label: 'Click Here',
                          emoji: '✨',
                          style: 'success',
                          urlOrAction: '',
                        },
                      ],
                    },
                  ],
                }));
              }}
              className="w-full py-3 rounded-xl bg-white text-black text-xs font-bold hover:bg-neutral-200 cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Add Row
            </button>
          </div>
        )}

        {/* Tab 4: Image Message (Beta) */}
        {activeTab === 'image' && (
          <div className="p-5 rounded-[20px] bg-[#151515] border border-[#303030] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">Image Message (Beta)</h4>
                <p className="text-xs text-[#A0A0A0]">Generate stunning welcome/boost banner cards automatically.</p>
              </div>
              <input
                type="checkbox"
                checked={currentConfig.imageBetaEnabled}
                onChange={(e) => {
                  setDirty(true);
                  setCurrentConfig((p) => ({ ...p, imageBetaEnabled: e.target.checked }));
                }}
                className="w-5 h-5 rounded accent-cyan-400 cursor-pointer"
              />
            </div>
            {currentConfig.imageBetaEnabled && (
              <div className="space-y-3 pt-2">
                <label className="text-xs font-semibold text-white">Select Layout</label>
                <div className="grid grid-cols-2 gap-3">
                  {['classic', 'modern', 'left', 'right'].map((lay) => (
                    <button
                      key={lay}
                      type="button"
                      onClick={() => setCurrentConfig((p) => ({ ...p, selectedLayout: lay }))}
                      className={`p-3 rounded-xl border text-left text-xs font-bold capitalize cursor-pointer ${
                        currentConfig.selectedLayout === lay ? 'border-cyan-400 bg-cyan-500/10 text-cyan-300' : 'border-[#303030] bg-black text-neutral-400'
                      }`}
                    >
                      {lay} Layout Card
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Floating Preview Panel (Screenshot 7 & 17 reference) */}
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-[#111113] border-t border-[#303030] shadow-2xl">
          <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-cyan-500/20 flex items-center justify-center font-bold text-xs text-cyan-400">
                👁️
              </div>
              <div>
                <p className="text-xs font-bold text-white">Live Discord Preview</p>
                <p className="text-[10px] text-[#A0A0A0]">Updates instantly as you type or edit embeds</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPreviewExpanded((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-[#1E1E1E] text-xs font-semibold text-white hover:bg-neutral-800 cursor-pointer flex items-center gap-1"
            >
              {previewExpanded ? 'Collapse Preview' : 'Expand Preview'}
              {previewExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          </div>
          {previewExpanded && (
            <div className="px-4 pb-4 max-w-4xl mx-auto">
              <div className="p-4 rounded-xl bg-black border border-[#303030] space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-cyan-500/20 flex items-center justify-center text-cyan-400 text-xs font-bold">F</div>
                  <span className="text-xs font-bold text-white">Flick Bot</span>
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-cyan-500 text-black font-bold">BOT</span>
                </div>
                {currentConfig.normalMessage && (
                  <p className="text-xs text-white pl-9 whitespace-pre-wrap">
                    {currentConfig.normalMessage
                      .replace(/\{user\.name\}/g, 'Alex')
                      .replace(/\{user\.username\}/g, 'alex_flick')
                      .replace(/\{user\.mention\}/g, '@Alex')
                      .replace(/\{server\.name\}/g, group.name || 'Server')
                      .replace(/\{server\.membercount\}/g, '1,420')}
                  </p>
                )}
                {currentConfig.embeds.map((emb) => (
                  <div key={emb.id} className="ml-9 p-3 rounded-lg bg-[#111111] border border-[#262626] max-w-md" style={{ borderLeftWidth: '4px', borderLeftColor: emb.color || '#00D26A' }}>
                    {emb.title && <p className="text-xs font-bold text-white">{emb.title}</p>}
                    {emb.description && <p className="text-[11px] text-neutral-300 mt-1">{emb.description}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Unsaved Changes Save Bar (Screenshot 7 bottom & Requirement D) */}
        {dirty && (
          <div className="fixed bottom-16 left-0 right-0 z-50 bg-orange-500/10 border-t border-orange-500/30 backdrop-blur-md px-4 py-3">
            <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs font-bold text-orange-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>You have unsaved changes! Save or reset them.</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentConfig(configs[activeEvent]);
                    setDirty(false);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-black border border-[#303030] text-xs font-semibold text-white hover:bg-neutral-900 cursor-pointer"
                >
                  Reset
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveActiveConfig(currentConfig.enabled)}
                  className="px-4 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-black text-xs font-bold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Image / Thumbnail URL Modal (Screenshot 3 & 4) */}
        {imageModalTarget && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-[24px] bg-[#151515] border border-[#303030] p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white capitalize">
                  Embed {imageModalTarget}
                </h3>
                <button
                  type="button"
                  onClick={() => setImageModalTarget(null)}
                  className="text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="w-24 h-24 mx-auto rounded-full bg-black border border-[#303030] overflow-hidden flex items-center justify-center">
                {modalUrlInput ? (
                  <img src={modalUrlInput.replace('{user.avatar}', 'https://api.dicebear.com/7.x/bottts/svg?seed=flick')} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-xs text-neutral-500">Preview</span>
                )}
              </div>

              <p className="text-xs text-[#A0A0A0] text-center">Set the embed {imageModalTarget}.</p>

              <input
                type="text"
                value={modalUrlInput}
                onChange={(e) => setModalUrlInput(e.target.value)}
                placeholder="Insert URL here..."
                className="w-full h-11 px-3 rounded-xl bg-black border border-[#303030] text-xs text-white"
              />

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalUrlInput('{user.avatar}')}
                  className="px-3 py-1.5 rounded-lg bg-black border border-[#303030] text-[11px] font-mono text-cyan-400 hover:border-cyan-500/50 cursor-pointer"
                >
                  {'{user.avatar}'}
                </button>
                <button
                  type="button"
                  onClick={() => setModalUrlInput('{server.icon}')}
                  className="px-3 py-1.5 rounded-lg bg-black border border-[#303030] text-[11px] font-mono text-cyan-400 hover:border-cyan-500/50 cursor-pointer"
                >
                  {'{server.icon}'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImageModalTarget(null)}
                  className="h-10 rounded-xl bg-[#1E1E1E] text-xs font-semibold text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirty(true);
                    setCurrentConfig((p) => ({
                      ...p,
                      embeds: p.embeds.map((emb, i) => (i === 0 ? {
                        ...emb,
                        ...(imageModalTarget === 'author' ? { authorIcon: modalUrlInput } : {}),
                        ...(imageModalTarget === 'image' ? { imageUrl: modalUrlInput } : {}),
                        ...(imageModalTarget === 'thumbnail' ? { thumbnailUrl: modalUrlInput } : {}),
                        ...(imageModalTarget === 'footer' ? { footerIcon: modalUrlInput } : {}),
                      } : emb)),
                    }));
                    setImageModalTarget(null);
                  }}
                  className="h-10 rounded-xl bg-orange-500 text-black text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Variables Modal */}
        {variablesModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-[24px] bg-[#151515] border border-[#303030] p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <span className="text-cyan-400">{ }</span> Message Variables
                </h3>
                <button
                  type="button"
                  onClick={() => setVariablesModalOpen(false)}
                  className="text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {variablesList.map((v) => (
                  <button
                    key={v.tag}
                    type="button"
                    onClick={() => insertVariable(v.tag)}
                    className="w-full p-3 rounded-xl bg-black border border-[#303030] hover:border-cyan-500/50 text-left flex items-center justify-between gap-3 cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold text-cyan-400">{v.tag}</span>
                        <span className="text-xs font-semibold text-white">{v.name}</span>
                      </div>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5">{v.desc}</p>
                    </div>
                    <span className="text-xs text-neutral-500 group-hover:text-white shrink-0">Insert &rsaquo;</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ----------------------------------------------------
  // MAIN DASHBOARD VIEW
  // ----------------------------------------------------
  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-cyan-400" />
          Discord Server Message Management System
        </h3>
        <p className="text-xs text-[#A0A0A0] mt-0.5">
          Configure 100% identical advanced message editors for Welcome, Leave, Ban, and Boost events.
        </p>
      </div>

      {/* Four Event Cards */}
      <div className="space-y-3">
        <h4 className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0]">Four Independent Event Editors</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              id: 'welcome' as EventConfigKey,
              name: 'WELCOME MESSAGE',
              desc: 'Automatically welcomes every new server member.',
              icon: <UserPlus className="w-5 h-5 text-cyan-400" />,
            },
            {
              id: 'leave' as EventConfigKey,
              name: 'LEAVE MESSAGE',
              desc: 'Automatically announces when members leave your server.',
              icon: <Users className="w-5 h-5 text-purple-400" />,
            },
            {
              id: 'ban' as EventConfigKey,
              name: 'BAN MESSAGE',
              desc: 'Automatically announces when members get banned.',
              icon: <AlertTriangle className="w-5 h-5 text-red-400" />,
            },
            {
              id: 'boost' as EventConfigKey,
              name: 'BOOST MESSAGE',
              desc: 'Automatically celebrates members boosting your server.',
              icon: <Zap className="w-5 h-5 text-orange-400" />,
            },
          ].map((card) => {
            const cfg = configs[card.id];
            return (
              <div
                key={card.id}
                className="p-5 rounded-[20px] bg-[#151515] border border-[#303030] hover:border-white/20 transition-all flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                      {card.icon}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white">{card.name}</p>
                      <p className="text-[11px] text-[#A0A0A0] mt-0.5 leading-relaxed">{card.desc}</p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                      cfg.enabled ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30' : 'bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {cfg.enabled ? 'Active' : 'Off'}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#262626]">
                  <span className="text-xs text-[#A0A0A0]">
                    Channel: <span className="text-white font-medium">#{channels.find((c) => c.id === cfg.channelId)?.name || 'general'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => selectEventCard(card.id)}
                    className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-neutral-200 cursor-pointer transition-colors"
                  >
                    Edit Configuration &rsaquo;
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Advanced Modules Section */}
      <div className="space-y-2 pt-4">
        <h4 className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0]">Other Management Modules</h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { id: 'templates', label: 'Message Templates', icon: <FileText className="w-4 h-4" /> },
            { id: 'ticketing', label: 'Support Ticketing', icon: <Ticket className="w-4 h-4" /> },
            { id: 'giveaways', label: 'Giveaways Manager', icon: <Gift className="w-4 h-4" /> },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveEvent(m.id as any)}
              className="p-4 rounded-[16px] bg-[#151515] hover:bg-[#1E1E1E] border border-[#303030] text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-bold text-white">
                {m.icon} {m.label}
              </span>
              <ChevronRight className="w-4 h-4 text-neutral-500" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
