import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  ChevronDown,
  ChevronUp,
  Copy,
  Dices,
  Eye,
  Hash,
  Image as ImageIcon,
  ImageOff,
  LayoutGrid,
  Link2,
  Megaphone,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  Variable,
  X,
} from 'lucide-react';
import type { Conversation, GroupChannel, Profile } from '../../types/flick';
import { patchGroupSettings, uploadPublicAsset } from '../../services/flickApi';
import {
  EVENT_PRESET_META,
  MESSAGE_EVENT_KEYS,
  MESSAGE_LIMITS,
  MESSAGE_VARIABLES,
  createDefaultEmbed,
  createDefaultEventConfig,
  createLocalId,
  normalizeGroupMessageSettings,
  normalizeHexColor,
  resolveRenderableImageUrl,
  validateConfigurableUrl,
  type ActionRow,
  type ActionRowComponent,
  type ButtonActionType,
  type ButtonStyleType,
  type EmbedButton,
  type EmbedField,
  type EmbedObject,
  type EmbedSelectMenu,
  type ImageAvatarShape,
  type ImageDesignConfig,
  type ImageFontType,
  type ImageLayoutType,
  type ImagePositionType,
  type MessageEventConfig,
  type MessageEventKey,
  type MessageVariableContext,
} from '../../lib/messageSettings';
import { DiscordEmbedPreview, ImageMessageCardPreview } from './DiscordEmbedPreview';

export interface GroupMessageSettingsPanelProps {
  groupId: string;
  group: Conversation;
  channels: GroupChannel[];
  canManage: boolean;
  currentUserProfile?: Profile | null;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
  onWorkspaceUpdated: () => Promise<void>;
}

const EVENT_ICONS: Record<MessageEventKey, React.ComponentType<{ className?: string }>> = {
  welcome: UserCheck,
  leave: UserMinus,
  ban: ShieldAlert,
  boost: Sparkles,
};

const QUICK_SWATCHES = [
  '#38bdf8',
  '#5865f2',
  '#22c55e',
  '#f59e0b',
  '#ef4444',
  '#d946ef',
  '#f97316',
  '#14b8a6',
];

const SURPRISE_PALETTES: Array<Partial<ImageDesignConfig>> = [
  {
    layout: 'classic',
    backgroundColorEnabled: true,
    backgroundColor: '#13162b',
    titleColor: '#60a5fa',
    usernameColor: '#34d399',
    messageColor: '#e2e8f0',
    avatarRingColor: '#38bdf8',
    overlayColor: '#000000',
    overlayOpacity: 20,
  },
  {
    layout: 'left',
    backgroundColorEnabled: true,
    backgroundColor: '#231129',
    titleColor: '#f472b6',
    usernameColor: '#facc15',
    messageColor: '#f8fafc',
    avatarRingColor: '#d946ef',
    overlayColor: '#09090b',
    overlayOpacity: 15,
  },
  {
    layout: 'right',
    backgroundColorEnabled: true,
    backgroundColor: '#0f1f1c',
    titleColor: '#2dd4bf',
    usernameColor: '#ffffff',
    messageColor: '#cbd5e1',
    avatarRingColor: '#14b8a6',
    overlayColor: '#000000',
    overlayOpacity: 25,
  },
  {
    layout: 'text',
    backgroundColorEnabled: true,
    backgroundColor: '#1c1917',
    titleColor: '#fb923c',
    usernameColor: '#fde047',
    messageColor: '#fafaf9',
    avatarRingColor: '#fb923c',
    overlayColor: '#000000',
    overlayOpacity: 30,
  },
];

type MediaModalField = 'authorIcon' | 'authorUrl' | 'imageUrl' | 'thumbnailUrl' | 'footerIcon' | 'titleUrl' | 'backgroundUrl';

interface MediaModalState {
  embedId: string | null;
  field: MediaModalField;
  title: string;
  subtitle: string;
  allowVariables: boolean;
  isImage: boolean;
  value: string;
  error: string | null;
}

type VariableInsertTarget =
  | { kind: 'normalMessage' }
  | { kind: 'imageText' }
  | { kind: 'embed'; embedId: string; field: 'authorName' | 'title' | 'description' | 'footerText' }
  | { kind: 'field'; embedId: string; fieldId: string; field: 'name' | 'value' };

function cloneConfig<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function getDefaultChannelId(channels: GroupChannel[], group: Conversation): string | null {
  if (group.system_channel_id) return group.system_channel_id;
  const welcome = channels.find((c) => c.slug === 'welcome');
  if (welcome) return welcome.id;
  const general = channels.find((c) => c.slug === 'general');
  if (general) return general.id;
  return channels[0]?.id ?? null;
}

function safeColorInputValue(hex: string, fallback = '#38bdf8'): string {
  return normalizeHexColor(hex, fallback);
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
  orange?: boolean;
}> = ({ checked, onChange, disabled, ariaLabel, orange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
      checked ? (orange ? 'bg-orange-500' : 'bg-emerald-500') : 'bg-zinc-700'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

const MediaSlotPreview: React.FC<{
  rawUrl: string;
  variableContext: MessageVariableContext;
  className: string;
  roundedClass: string;
  emptyLabel: string;
  alt: string;
}> = ({ rawUrl, variableContext, className, roundedClass, emptyLabel, alt }) => {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const resolved = resolveRenderableImageUrl(rawUrl, variableContext);
  const isBroken = Boolean(resolved.resolvedUrl && brokenUrl === resolved.resolvedUrl);

  return (
    <div
      className={`overflow-hidden bg-[#1e1f22] border border-white/10 flex items-center justify-center ${roundedClass} ${className}`}
    >
      {resolved.valid && !isBroken ? (
        <img
          src={resolved.resolvedUrl}
          alt={alt}
          className="w-full h-full object-cover"
          onError={() => setBrokenUrl(resolved.resolvedUrl)}
        />
      ) : resolved.rawUrl ? (
        <div className="flex flex-col items-center justify-center gap-0.5 text-zinc-400 p-1 text-center">
          <ImageOff className="w-4 h-4" />
          {emptyLabel && <span className="text-[10px] leading-tight">Unavailable</span>}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 text-zinc-500 p-1 text-center">
          <ImageIcon className="w-5 h-5" />
          {emptyLabel && <span className="text-[10px] leading-tight">{emptyLabel}</span>}
        </div>
      )}
    </div>
  );
};

export const GroupMessageSettingsPanel: React.FC<GroupMessageSettingsPanelProps> = ({
  groupId,
  group,
  channels,
  canManage,
  currentUserProfile,
  onNotice,
  onError,
  onWorkspaceUpdated,
}) => {
  const fallbackChannelId = useMemo(
    () => getDefaultChannelId(channels, group),
    [channels, group]
  );

  // Track server-persisted configurations for all 4 events independently
  const persistedSettingsJson = JSON.stringify(group.message_settings ?? {});
  const [savedConfigs, setSavedConfigs] = useState<Record<MessageEventKey, MessageEventConfig>>(() =>
    normalizeGroupMessageSettings(group.message_settings, { fallbackChannelId })
  );
  const [draftConfigs, setDraftConfigs] = useState<Record<MessageEventKey, MessageEventConfig>>(() =>
    cloneConfig(normalizeGroupMessageSettings(group.message_settings, { fallbackChannelId }))
  );

  const [activeEvent, setActiveEvent] = useState<MessageEventKey | null>(null);
  const [savingEvent, setSavingEvent] = useState<MessageEventKey | null>(null);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [expandedEmbeds, setExpandedEmbeds] = useState<Record<string, boolean>>({});
  const [expandedComponents, setExpandedComponents] = useState<Record<string, boolean>>({});
  const [mediaModal, setMediaModal] = useState<MediaModalState | null>(null);
  const [modalBrokenUrl, setModalBrokenUrl] = useState<string | null>(null);
  const [variableTarget, setVariableTarget] = useState<VariableInsertTarget | null>(null);
  const [variableSearch, setVariableSearch] = useState('');
  const [variableCategory, setVariableCategory] = useState<'all' | 'user' | 'server' | 'mentions' | 'events'>('all');
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [surpriseIndex, setSurpriseIndex] = useState(0);

  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync from server whenever groupId or persisted message_settings change,
  // preserving dirty drafts on untouched events during edits.
  const prevGroupIdRef = useRef(groupId);
  useEffect(() => {
    const incoming = normalizeGroupMessageSettings(group.message_settings, { fallbackChannelId });
    if (prevGroupIdRef.current !== groupId) {
      prevGroupIdRef.current = groupId;
      setSavedConfigs(incoming);
      setDraftConfigs(cloneConfig(incoming));
      setActiveEvent(null);
      return;
    }
    setSavedConfigs((prevSaved) => {
      setDraftConfigs((prevDraft) => {
        const nextDraft: Record<MessageEventKey, MessageEventConfig> = { ...prevDraft };
        for (const key of MESSAGE_EVENT_KEYS) {
          const isDirty = JSON.stringify(prevDraft[key]) !== JSON.stringify(prevSaved[key]);
          if (!isDirty) {
            nextDraft[key] = cloneConfig(incoming[key]);
          }
        }
        return nextDraft;
      });
      return incoming;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, persistedSettingsJson, fallbackChannelId]);

  const currentConfig = activeEvent ? draftConfigs[activeEvent] : null;
  const isCurrentDirty = useMemo(() => {
    if (!activeEvent) return false;
    return JSON.stringify(draftConfigs[activeEvent]) !== JSON.stringify(savedConfigs[activeEvent]);
  }, [activeEvent, draftConfigs, savedConfigs]);

  const variableContext: MessageVariableContext = useMemo(
    () => ({
      userName: currentUserProfile?.display_name || currentUserProfile?.username || 'Member',
      userUsername: currentUserProfile?.username || currentUserProfile?.display_name || 'member',
      userId: currentUserProfile?.id || '',
      userAvatar: currentUserProfile?.avatar_url || '',
      serverName: group.name || 'Group',
      serverId: group.id,
      serverIcon: group.icon_url || '',
      serverMemberCount: group.member_count ?? 1,
      boostLevel: group.activated_boost_level ?? group.boost_level ?? 0,
      boostCount: group.boost_count ?? 0,
      banReason: 'Rule violation',
    }),
    [currentUserProfile, group]
  );

  const textChannels = useMemo(
    () => channels.filter((c) => c.channel_type !== 'voice'),
    [channels]
  );

  const updateCurrentConfig = (updater: (prev: MessageEventConfig) => MessageEventConfig) => {
    if (!activeEvent) return;
    setDraftConfigs((prev) => ({
      ...prev,
      [activeEvent]: updater(prev[activeEvent]),
    }));
  };

  const updateEmbed = (embedId: string, updater: (prev: EmbedObject) => EmbedObject) => {
    updateCurrentConfig((cfg) => ({
      ...cfg,
      embeds: cfg.embeds.map((em) => (em.id === embedId ? updater(em) : em)),
    }));
  };

  const updateActionRow = (rowId: string, updater: (prev: ActionRow) => ActionRow) => {
    updateCurrentConfig((cfg) => ({
      ...cfg,
      actionRows: cfg.actionRows.map((row) => (row.id === rowId ? updater(row) : row)),
    }));
  };

  const updateImageDesign = (patch: Partial<ImageDesignConfig>) => {
    updateCurrentConfig((cfg) => ({
      ...cfg,
      imageDesign: { ...cfg.imageDesign, ...patch },
    }));
  };

  const persistSingleEvent = async (
    eventKey: MessageEventKey,
    nextConfig: MessageEventConfig,
    successMessage: string
  ) => {
    if (!canManage) {
      onError('You do not have permission to modify group message settings.');
      return;
    }
    setSavingEvent(eventKey);
    try {
      // Send ONLY the target event key so other events can never be overwritten
      const updatedGroup = await patchGroupSettings(groupId, {
        message_settings: {
          [eventKey]: nextConfig,
        },
      });
      const serverNormalized = normalizeGroupMessageSettings(updatedGroup.message_settings, {
        fallbackChannelId,
      });
      setSavedConfigs(serverNormalized);
      setDraftConfigs((prev) => ({
        ...prev,
        [eventKey]: cloneConfig(serverNormalized[eventKey]),
      }));
      onNotice(successMessage);
      await onWorkspaceUpdated();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save message settings.');
    } finally {
      setSavingEvent(null);
    }
  };

  const handleToggleDashboardEvent = async (eventKey: MessageEventKey, nextEnabled: boolean) => {
    const nextCfg: MessageEventConfig = {
      ...draftConfigs[eventKey],
      enabled: nextEnabled,
    };
    setDraftConfigs((prev) => ({ ...prev, [eventKey]: nextCfg }));
    await persistSingleEvent(
      eventKey,
      nextCfg,
      `${EVENT_PRESET_META[eventKey].label} ${nextEnabled ? 'enabled' : 'disabled'}.`
    );
  };

  const handleResetActive = () => {
    if (!activeEvent) return;
    setDraftConfigs((prev) => ({
      ...prev,
      [activeEvent]: cloneConfig(savedConfigs[activeEvent]),
    }));
  };

  const handleRestoreDefaults = () => {
    if (!activeEvent) return;
    setDraftConfigs((prev) => ({
      ...prev,
      [activeEvent]: createDefaultEventConfig(activeEvent, fallbackChannelId),
    }));
  };

  const openMediaModal = (
    embedId: string | null,
    field: MediaModalField,
    currentVal: string
  ) => {
    const metaMap: Record<MediaModalField, { title: string; subtitle: string; allowVariables: boolean; isImage: boolean }> = {
      authorIcon: {
        title: 'Embed Author Icon',
        subtitle: 'Set the embed author icon URL or variable.',
        allowVariables: true,
        isImage: true,
      },
      authorUrl: {
        title: 'Author Link URL',
        subtitle: 'Link destination when clicking the author name.',
        allowVariables: false,
        isImage: false,
      },
      titleUrl: {
        title: 'Embed Title URL',
        subtitle: 'Link destination when clicking the embed title.',
        allowVariables: false,
        isImage: false,
      },
      imageUrl: {
        title: 'Embed Image',
        subtitle: 'Set the embed image.',
        allowVariables: true,
        isImage: true,
      },
      thumbnailUrl: {
        title: 'Embed Thumbnail',
        subtitle: 'Set the embed thumbnail.',
        allowVariables: true,
        isImage: true,
      },
      footerIcon: {
        title: 'Embed Footer Icon',
        subtitle: 'Set the embed footer icon.',
        allowVariables: true,
        isImage: true,
      },
      backgroundUrl: {
        title: 'Background Image URL',
        subtitle: 'Set a custom background image URL for the image card.',
        allowVariables: true,
        isImage: true,
      },
    };
    const meta = metaMap[field];
    setModalBrokenUrl(null);
    setMediaModal({
      embedId,
      field,
      ...meta,
      value: currentVal || '',
      error: null,
    });
  };

  const handleSaveMediaModal = () => {
    if (!mediaModal) return;
    const check = validateConfigurableUrl(mediaModal.value, {
      allowVariables: mediaModal.allowVariables,
      allowBlob: false,
    });
    if (!check.ok) {
      setMediaModal((prev) => (prev ? { ...prev, error: check.error || 'Invalid URL.' } : null));
      return;
    }

    if (mediaModal.field === 'backgroundUrl') {
      updateImageDesign({ backgroundUrl: check.normalized });
    } else if (mediaModal.embedId) {
      const targetId = mediaModal.embedId;
      const targetField = mediaModal.field;
      updateEmbed(targetId, (em) => ({ ...em, [targetField]: check.normalized }));
    }
    setMediaModal(null);
  };

  const handleInsertVariable = (token: string) => {
    if (!variableTarget) return;
    if (variableTarget.kind === 'normalMessage') {
      updateCurrentConfig((cfg) => ({
        ...cfg,
        normalMessage: `${cfg.normalMessage}${cfg.normalMessage && !cfg.normalMessage.endsWith(' ') ? ' ' : ''}${token}`.slice(
          0,
          MESSAGE_LIMITS.maxContentLength
        ),
      }));
    } else if (variableTarget.kind === 'imageText') {
      updateCurrentConfig((cfg) => ({
        ...cfg,
        imageDesign: {
          ...cfg.imageDesign,
          textOnImage: `${cfg.imageDesign.textOnImage}${cfg.imageDesign.textOnImage ? ' ' : ''}${token}`.slice(
            0,
            MESSAGE_LIMITS.maxImageText
          ),
        },
      }));
    } else if (variableTarget.kind === 'embed') {
      updateEmbed(variableTarget.embedId, (em) => ({
        ...em,
        [variableTarget.field]: `${em[variableTarget.field]}${em[variableTarget.field] ? ' ' : ''}${token}`,
      }));
    } else if (variableTarget.kind === 'field') {
      updateEmbed(variableTarget.embedId, (em) => ({
        ...em,
        fields: em.fields.map((f) =>
          f.id === variableTarget.fieldId
            ? { ...f, [variableTarget.field]: `${f[variableTarget.field]}${f[variableTarget.field] ? ' ' : ''}${token}` }
            : f
        ),
      }));
    }
    setVariableTarget(null);
  };

  const handleAddEmbed = () => {
    if (!activeEvent || !currentConfig) return;
    if (currentConfig.embeds.length >= MESSAGE_LIMITS.maxEmbeds) return;
    const nextEmbed = createDefaultEmbed(activeEvent);
    updateCurrentConfig((cfg) => ({ ...cfg, embeds: [...cfg.embeds, nextEmbed] }));
    setExpandedEmbeds((prev) => ({ ...prev, [nextEmbed.id]: true }));
  };

  const handleDuplicateEmbed = (embed: EmbedObject) => {
    if (!currentConfig || currentConfig.embeds.length >= MESSAGE_LIMITS.maxEmbeds) return;
    const copy: EmbedObject = {
      ...cloneConfig(embed),
      id: createLocalId('embed-copy'),
      fields: embed.fields.map((f) => ({ ...f, id: createLocalId('field-copy') })),
    };
    updateCurrentConfig((cfg) => ({ ...cfg, embeds: [...cfg.embeds, copy] }));
    setExpandedEmbeds((prev) => ({ ...prev, [copy.id]: true }));
  };

  const handleMoveEmbed = (index: number, delta: -1 | 1) => {
    updateCurrentConfig((cfg) => {
      const next = [...cfg.embeds];
      const target = index + delta;
      if (target < 0 || target >= next.length) return cfg;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...cfg, embeds: next };
    });
  };

  const handleAddActionRow = () => {
    if (!currentConfig || currentConfig.actionRows.length >= MESSAGE_LIMITS.maxActionRows) return;
    const newRow: ActionRow = { id: createLocalId('row'), components: [] };
    updateCurrentConfig((cfg) => ({ ...cfg, actionRows: [...cfg.actionRows, newRow] }));
  };

  const handleAddButton = (rowId: string) => {
    const newBtn: EmbedButton = {
      id: createLocalId('btn'),
      type: 'button',
      label: 'Button',
      emoji: '',
      style: 'secondary',
      action: 'none',
      url: '',
      disabled: false,
    };
    updateActionRow(rowId, (row) => {
      if (row.components.length >= MESSAGE_LIMITS.maxButtonsPerRow) return row;
      if (row.components.some((c) => c.type === 'select')) return row;
      return { ...row, components: [...row.components, newBtn] };
    });
    setExpandedComponents((prev) => ({ ...prev, [newBtn.id]: true }));
  };

  const handleAddSelectMenu = (rowId: string) => {
    const newSelect: EmbedSelectMenu = {
      id: createLocalId('select'),
      type: 'select',
      placeholder: 'Select an option...',
      minValues: 1,
      maxValues: 1,
      disabled: false,
      options: [
        { id: createLocalId('opt'), label: 'Option 1', value: 'option_1', description: '', emoji: '' },
      ],
    };
    updateActionRow(rowId, (row) => {
      if (row.components.length > 0) return row;
      return { ...row, components: [newSelect] };
    });
    setExpandedComponents((prev) => ({ ...prev, [newSelect.id]: true }));
  };

  const handleBackgroundFileUpload = async (file: File | null) => {
    if (!file) return;
    if (!currentUserProfile?.id) {
      onError('Sign in to upload background images, or use a direct https:// image URL.');
      return;
    }
    setUploadingBg(true);
    try {
      const publicUrl = await uploadPublicAsset('group-assets', currentUserProfile.id, file);
      updateImageDesign({ backgroundUrl: publicUrl });
      onNotice('Background image uploaded. Click Save Changes to persist.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not upload background image.');
    } finally {
      setUploadingBg(false);
      if (bgFileInputRef.current) bgFileInputRef.current.value = '';
    }
  };

  const filteredVariables = useMemo(() => {
    const q = variableSearch.trim().toLowerCase();
    return MESSAGE_VARIABLES.filter((v) => {
      if (variableCategory !== 'all' && v.category !== variableCategory) return false;
      if (!q) return true;
      return (
        v.token.toLowerCase().includes(q) ||
        v.label.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q)
      );
    });
  }, [variableSearch, variableCategory]);

  // ── DASHBOARD VIEW (4 Event Cards) ───────────────────────────────────────────
  if (!activeEvent || !currentConfig) {
    return (
      <div className="space-y-6" data-testid="group-messages-dashboard">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-orange-400" />
              <h3 className="text-lg font-bold text-white">Messages</h3>
            </div>
            <p className="text-sm text-zinc-400 mt-1">
              Configure independent Welcome, Leave, Ban, and Boost messages with embeds, action rows, and custom image cards.
            </p>
          </div>
          {!canManage && (
            <span className="inline-flex items-center rounded-full bg-zinc-800 border border-white/10 px-3 py-1 text-xs text-zinc-300">
              Read-only access
            </span>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-zinc-900/60 px-4 py-3 text-xs text-zinc-400">
          These templates run inside Flick Chat&apos;s in-app group channels. External Discord server delivery is not configured in this workspace (requires a separate Discord bot token and gateway worker).
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {MESSAGE_EVENT_KEYS.map((key) => {
            const meta = EVENT_PRESET_META[key];
            const Icon = EVENT_ICONS[key];
            const cfg = draftConfigs[key];
            const embedCount = cfg.embeds.length;
            const rowCount = cfg.actionRows.length;
            const chName = channels.find((c) => c.id === cfg.channelId)?.name;

            return (
              <div
                key={key}
                data-testid={`message-event-card-${key}`}
                className="rounded-2xl border border-white/10 bg-[#141418] p-5 flex flex-col gap-4 hover:border-white/20 transition"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-white/10"
                      style={{ backgroundColor: `${meta.defaultColor}22`, color: meta.defaultColor }}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-semibold text-white">{meta.label}</h4>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            cfg.enabled
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-zinc-800 text-zinc-400 border border-white/10'
                          }`}
                        >
                          {cfg.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1">{meta.description}</p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={cfg.enabled}
                    disabled={!canManage || savingEvent === key}
                    ariaLabel={`Toggle ${meta.label}`}
                    onChange={(next) => void handleToggleDashboardEvent(key, next)}
                  />
                </div>

                <div className="flex items-center flex-wrap gap-2 text-[11px] text-zinc-400">
                  <span className="inline-flex items-center gap-1 rounded-md bg-zinc-900 border border-white/10 px-2 py-1">
                    <Hash className="w-3 h-3" />
                    {chName ? `#${chName}` : 'Default channel'}
                  </span>
                  <span className="rounded-md bg-zinc-900 border border-white/10 px-2 py-1">
                    {embedCount} {embedCount === 1 ? 'embed' : 'embeds'}
                  </span>
                  <span className="rounded-md bg-zinc-900 border border-white/10 px-2 py-1">
                    {rowCount} {rowCount === 1 ? 'row' : 'rows'}
                  </span>
                  {cfg.imageDesign.enabled && (
                    <span className="rounded-md bg-orange-500/15 border border-orange-500/30 text-orange-300 px-2 py-1">
                      Image card on
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-end pt-1 mt-auto">
                  <button
                    type="button"
                    data-testid={`open-event-editor-${key}`}
                    onClick={() => {
                      setActiveEvent(key);
                      const firstEmbedId = draftConfigs[key].embeds[0]?.id;
                      if (firstEmbedId) {
                        setExpandedEmbeds((prev) => ({ ...prev, [firstEmbedId]: true }));
                      }
                    }}
                    className="h-9 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white cursor-pointer transition"
                  >
                    Configure {meta.shortLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── COMPLETE REUSABLE MESSAGE BUILDER (identical for all 4 events) ───────────
  const eventMeta = EVENT_PRESET_META[activeEvent];
  const EventIcon = EVENT_ICONS[activeEvent];
  const isSaving = savingEvent === activeEvent;

  const modalPreview =
    mediaModal && mediaModal.isImage
      ? resolveRenderableImageUrl(mediaModal.value, variableContext)
      : null;

  return (
    <div className="space-y-5 pb-28" data-testid={`message-editor-${activeEvent}`}>
      {/* Editor Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActiveEvent(null)}
            className="w-9 h-9 rounded-xl bg-zinc-900 border border-white/10 hover:bg-zinc-800 flex items-center justify-center text-zinc-200 cursor-pointer shrink-0"
            aria-label="Back to Messages"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-white/10"
            style={{ backgroundColor: `${eventMeta.defaultColor}22`, color: eventMeta.defaultColor }}
          >
            <EventIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-white truncate">{eventMeta.label}</h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  currentConfig.enabled
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-zinc-800 text-zinc-400 border border-white/10'
                }`}
              >
                {currentConfig.enabled ? 'On' : 'Off'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 truncate">{eventMeta.description}</p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            disabled={!canManage}
            onClick={handleRestoreDefaults}
            className="h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs text-zinc-300 cursor-pointer disabled:opacity-50"
          >
            Defaults
          </button>
          <button
            type="button"
            disabled={!canManage || isSaving}
            onClick={() =>
              void persistSingleEvent(
                activeEvent,
                currentConfig,
                `${eventMeta.label} saved.`
              )
            }
            className="h-8 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
          >
            Save only
          </button>
          <button
            type="button"
            disabled={!canManage || isSaving}
            onClick={() => {
              const nextCfg = { ...currentConfig, enabled: !currentConfig.enabled };
              updateCurrentConfig(() => nextCfg);
              void persistSingleEvent(
                activeEvent,
                nextCfg,
                `${eventMeta.label} saved and turned ${nextCfg.enabled ? 'on' : 'off'}.`
              );
            }}
            className={`h-8 px-3 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
              currentConfig.enabled
                ? 'bg-zinc-700 hover:bg-zinc-600'
                : 'bg-orange-500 hover:bg-orange-400'
            }`}
          >
            {currentConfig.enabled ? 'Turn off' : 'Save & turn on'}
          </button>
        </div>
      </div>

      {/* Main 2-column Editor + Sticky Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 space-y-5">
          {/* Delivery Settings Card */}
          <div className="rounded-2xl border border-white/10 bg-[#141418] p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-white">Event Trigger & Channel</h4>
                <p className="text-xs text-zinc-400">
                  Choose whether to post this event and where it should be sent.
                </p>
              </div>
              <ToggleSwitch
                checked={currentConfig.enabled}
                disabled={!canManage}
                ariaLabel={`Enable ${eventMeta.label}`}
                onChange={(enabled) => updateCurrentConfig((cfg) => ({ ...cfg, enabled }))}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-zinc-400" />
                  Target Channel
                </span>
                <select
                  value={currentConfig.channelId ?? ''}
                  disabled={!canManage}
                  onChange={(e) =>
                    updateCurrentConfig((cfg) => ({
                      ...cfg,
                      channelId: e.target.value || null,
                    }))
                  }
                  className="w-full h-10 rounded-xl bg-[#0e0e12] border border-white/10 px-3 text-sm text-white focus:outline-none focus:border-orange-500/60"
                >
                  <option value="">Default system channel</option>
                  {textChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rounded-xl bg-[#0e0e12] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-zinc-400" />
                    Send Notification / DM
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate">
                    Also send an in-app notice to the user
                  </p>
                </div>
                <ToggleSwitch
                  checked={currentConfig.sendDm}
                  disabled={!canManage}
                  ariaLabel="Send notification"
                  onChange={(sendDm) => updateCurrentConfig((cfg) => ({ ...cfg, sendDm }))}
                />
              </div>
            </div>
          </div>

          {/* Normal Message Content */}
          <div className="rounded-2xl border border-white/10 bg-[#141418] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-white">Message Content</h4>
              <button
                type="button"
                disabled={!canManage}
                onClick={() => setVariableTarget({ kind: 'normalMessage' })}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 px-2.5 py-1 text-xs font-medium text-indigo-200 cursor-pointer disabled:opacity-50"
              >
                <Variable className="w-3.5 h-3.5" />
                Variables
              </button>
            </div>
            <textarea
              value={currentConfig.normalMessage}
              disabled={!canManage}
              maxLength={MESSAGE_LIMITS.maxContentLength}
              rows={3}
              onChange={(e) =>
                updateCurrentConfig((cfg) => ({ ...cfg, normalMessage: e.target.value }))
              }
              placeholder={eventMeta.defaultMessage}
              className="w-full rounded-xl bg-[#0e0e12] border border-white/10 p-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-orange-500/60 resize-y"
            />
            <div className="text-[11px] text-zinc-500 text-right">
              {currentConfig.normalMessage.length} / {MESSAGE_LIMITS.maxContentLength}
            </div>
          </div>

          {/* ── EMBEDS BUILDER ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-white">
                Embeds ({currentConfig.embeds.length}/{MESSAGE_LIMITS.maxEmbeds})
              </h4>
            </div>

            {currentConfig.embeds.map((embed, index) => {
              const isExpanded = expandedEmbeds[embed.id] ?? true;
              const authorIconResolved = resolveRenderableImageUrl(embed.authorIcon, variableContext);
              const footerIconResolved = resolveRenderableImageUrl(embed.footerIcon, variableContext);
              return (
                <div
                  key={embed.id}
                  data-testid={`embed-editor-card-${index}`}
                  className="rounded-2xl border border-white/10 bg-[#1c1d22] overflow-hidden"
                  style={{ borderLeft: `4px solid ${embed.color || eventMeta.defaultColor}` }}
                >
                  {/* Embed Card Header */}
                  <div className="flex items-center justify-between gap-2 px-4 py-3 bg-black/20">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedEmbeds((prev) => ({ ...prev, [embed.id]: !isExpanded }))
                      }
                      className="flex items-center gap-2 min-w-0 text-left cursor-pointer flex-1"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-white truncate">
                        Embed #{index + 1}
                        {embed.title ? ` — ${embed.title}` : ''}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={!canManage || index === 0}
                        onClick={() => handleMoveEmbed(index, -1)}
                        className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-300 disabled:opacity-30 cursor-pointer"
                        aria-label="Move embed up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!canManage || index === currentConfig.embeds.length - 1}
                        onClick={() => handleMoveEmbed(index, 1)}
                        className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-300 disabled:opacity-30 cursor-pointer"
                        aria-label="Move embed down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!canManage || currentConfig.embeds.length >= MESSAGE_LIMITS.maxEmbeds}
                        onClick={() => handleDuplicateEmbed(embed)}
                        className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-300 disabled:opacity-30 cursor-pointer"
                        aria-label="Duplicate embed"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() =>
                          updateCurrentConfig((cfg) => ({
                            ...cfg,
                            embeds: cfg.embeds.filter((item) => item.id !== embed.id),
                          }))
                        }
                        className="w-7 h-7 rounded-lg hover:bg-red-500/20 flex items-center justify-center text-red-400 disabled:opacity-30 cursor-pointer"
                        aria-label="Delete embed"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-4 space-y-5">
                      {/* Color Picker */}
                      <div className="space-y-2">
                        <span className="text-xs font-semibold text-zinc-300">Embed Color</span>
                        <div className="flex items-center flex-wrap gap-2">
                          <input
                            type="color"
                            aria-label="Embed color picker"
                            disabled={!canManage}
                            value={safeColorInputValue(embed.color, eventMeta.defaultColor)}
                            onChange={(e) => updateEmbed(embed.id, (em) => ({ ...em, color: e.target.value }))}
                            className="w-9 h-9 rounded-lg bg-transparent border border-white/10 cursor-pointer p-0.5"
                          />
                          <input
                            type="text"
                            disabled={!canManage}
                            value={embed.color}
                            onChange={(e) => updateEmbed(embed.id, (em) => ({ ...em, color: e.target.value }))}
                            onBlur={() =>
                              updateEmbed(embed.id, (em) => ({
                                ...em,
                                color: normalizeHexColor(em.color, eventMeta.defaultColor),
                              }))
                            }
                            placeholder="#38bdf8"
                            className="w-28 h-9 rounded-lg bg-[#111216] border border-white/10 px-2.5 font-mono text-xs text-white focus:outline-none focus:border-orange-500/60"
                          />
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {QUICK_SWATCHES.map((swatch) => (
                              <button
                                key={swatch}
                                type="button"
                                disabled={!canManage}
                                onClick={() => updateEmbed(embed.id, (em) => ({ ...em, color: swatch }))}
                                className={`w-6 h-6 rounded-full cursor-pointer border-2 transition ${
                                  embed.color.toLowerCase() === swatch ? 'border-white scale-110' : 'border-transparent'
                                }`}
                                style={{ backgroundColor: swatch }}
                                aria-label={`Color ${swatch}`}
                              />
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Author Section (matches Koya screenshot 1) */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-300">Author</span>
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() =>
                              setVariableTarget({ kind: 'embed', embedId: embed.id, field: 'authorName' })
                            }
                            className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                          >
                            + Insert Variable
                          </button>
                        </div>
                        <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              disabled={!canManage}
                              onClick={() => openMediaModal(embed.id, 'authorIcon', embed.authorIcon)}
                              className="cursor-pointer block"
                              aria-label="Set author icon"
                            >
                              <MediaSlotPreview
                                rawUrl={embed.authorIcon}
                                variableContext={variableContext}
                                className="w-10 h-10"
                                roundedClass="rounded-full"
                                emptyLabel=""
                                alt="Author icon preview"
                              />
                            </button>
                            {embed.authorIcon && canManage && (
                              <button
                                type="button"
                                onClick={() => updateEmbed(embed.id, (em) => ({ ...em, authorIcon: '' }))}
                                aria-label="Remove author icon"
                                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-zinc-900 border border-white/20 flex items-center justify-center text-white hover:bg-red-500 cursor-pointer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => openMediaModal(embed.id, 'authorUrl', embed.authorUrl)}
                            title={embed.authorUrl ? `Author link: ${embed.authorUrl}` : 'Set author link URL'}
                            className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                              embed.authorUrl
                                ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200'
                                : 'bg-[#111216] border-white/10 text-zinc-400 hover:text-white'
                            }`}
                          >
                            <Link2 className="w-4 h-4" />
                          </button>

                          <input
                            type="text"
                            disabled={!canManage}
                            value={embed.authorName}
                            maxLength={MESSAGE_LIMITS.maxAuthorName}
                            onChange={(e) =>
                              updateEmbed(embed.id, (em) => ({ ...em, authorName: e.target.value }))
                            }
                            placeholder="{user.username}"
                            className="flex-1 min-w-[160px] h-10 rounded-xl bg-[#111216] border border-white/10 px-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-orange-500/60"
                          />
                        </div>
                        {authorIconResolved.error && (
                          <p className="text-[11px] text-amber-300">{authorIconResolved.error}</p>
                        )}
                      </div>

                      {/* Title + Title URL */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-300">Title</span>
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() =>
                              setVariableTarget({ kind: 'embed', embedId: embed.id, field: 'title' })
                            }
                            className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                          >
                            + Insert Variable
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() => openMediaModal(embed.id, 'titleUrl', embed.titleUrl)}
                            title={embed.titleUrl ? `Title link: ${embed.titleUrl}` : 'Set title link URL'}
                            className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                              embed.titleUrl
                                ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200'
                                : 'bg-[#111216] border-white/10 text-zinc-400 hover:text-white'
                            }`}
                          >
                            <Link2 className="w-4 h-4" />
                          </button>
                          <input
                            type="text"
                            disabled={!canManage}
                            value={embed.title}
                            maxLength={MESSAGE_LIMITS.maxTitle}
                            onChange={(e) =>
                              updateEmbed(embed.id, (em) => ({ ...em, title: e.target.value }))
                            }
                            placeholder="Embed title..."
                            className="flex-1 h-10 rounded-xl bg-[#111216] border border-white/10 px-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-orange-500/60"
                          />
                        </div>
                      </div>

                      {/* Description */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-300">Description</span>
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() =>
                              setVariableTarget({ kind: 'embed', embedId: embed.id, field: 'description' })
                            }
                            className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                          >
                            + Insert Variable
                          </button>
                        </div>
                        <textarea
                          disabled={!canManage}
                          value={embed.description}
                          maxLength={MESSAGE_LIMITS.maxDescription}
                          rows={4}
                          onChange={(e) =>
                            updateEmbed(embed.id, (em) => ({ ...em, description: e.target.value }))
                          }
                          placeholder="Write your embed description..."
                          className="w-full rounded-xl bg-[#111216] border border-white/10 p-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-orange-500/60 resize-y"
                        />
                        <div className="text-[11px] text-zinc-500 text-right">
                          {embed.description.length} / {MESSAGE_LIMITS.maxDescription}
                        </div>
                      </div>

                      {/* Fields */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-300">
                            Fields ({embed.fields.length}/{MESSAGE_LIMITS.maxFieldsPerEmbed})
                          </span>
                          <button
                            type="button"
                            disabled={!canManage || embed.fields.length >= MESSAGE_LIMITS.maxFieldsPerEmbed}
                            onClick={() => {
                              const newField: EmbedField = {
                                id: createLocalId('field'),
                                name: '',
                                value: '',
                                inline: true,
                              };
                              updateEmbed(embed.id, (em) => ({
                                ...em,
                                fields: [...em.fields, newField],
                              }));
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1 text-xs font-medium text-white cursor-pointer disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Field
                          </button>
                        </div>

                        {embed.fields.map((field, fIdx) => (
                          <div
                            key={field.id}
                            className="rounded-xl bg-[#111216] border border-white/10 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-zinc-400">
                                Field #{fIdx + 1}
                              </span>
                              <div className="flex items-center gap-2">
                                <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!canManage}
                                    checked={field.inline}
                                    onChange={(e) =>
                                      updateEmbed(embed.id, (em) => ({
                                        ...em,
                                        fields: em.fields.map((it) =>
                                          it.id === field.id ? { ...it, inline: e.target.checked } : it
                                        ),
                                      }))
                                    }
                                    className="rounded border-white/20 accent-orange-500"
                                  />
                                  Inline
                                </label>
                                <button
                                  type="button"
                                  disabled={!canManage || fIdx === 0}
                                  onClick={() =>
                                    updateEmbed(embed.id, (em) => {
                                      const next = [...em.fields];
                                      [next[fIdx - 1], next[fIdx]] = [next[fIdx], next[fIdx - 1]];
                                      return { ...em, fields: next };
                                    })
                                  }
                                  className="p-1 text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                                  aria-label="Move field up"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={!canManage}
                                  onClick={() =>
                                    updateEmbed(embed.id, (em) => ({
                                      ...em,
                                      fields: em.fields.filter((it) => it.id !== field.id),
                                    }))
                                  }
                                  className="p-1 text-red-400 hover:text-red-300 cursor-pointer"
                                  aria-label="Delete field"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            <input
                              type="text"
                              disabled={!canManage}
                              value={field.name}
                              maxLength={MESSAGE_LIMITS.maxFieldName}
                              placeholder="Field name"
                              onChange={(e) =>
                                updateEmbed(embed.id, (em) => ({
                                  ...em,
                                  fields: em.fields.map((it) =>
                                    it.id === field.id ? { ...it, name: e.target.value } : it
                                  ),
                                }))
                              }
                              className="w-full h-9 rounded-lg bg-[#18191e] border border-white/10 px-2.5 text-xs text-white focus:outline-none focus:border-orange-500/60"
                            />
                            <textarea
                              disabled={!canManage}
                              value={field.value}
                              maxLength={MESSAGE_LIMITS.maxFieldValue}
                              rows={2}
                              placeholder="Field value"
                              onChange={(e) =>
                                updateEmbed(embed.id, (em) => ({
                                  ...em,
                                  fields: em.fields.map((it) =>
                                    it.id === field.id ? { ...it, value: e.target.value } : it
                                  ),
                                }))
                              }
                              className="w-full rounded-lg bg-[#18191e] border border-white/10 p-2.5 text-xs text-white focus:outline-none focus:border-orange-500/60 resize-y"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Image & Thumbnail slots (matches Koya screenshot 2) */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
                        <div className="sm:col-span-2 space-y-1.5">
                          <span className="text-xs font-semibold text-zinc-300">Image</span>
                          <div className="relative">
                            <button
                              type="button"
                              disabled={!canManage}
                              onClick={() => openMediaModal(embed.id, 'imageUrl', embed.imageUrl)}
                              className="w-full block cursor-pointer"
                              aria-label={`Set embed image for embed ${index + 1}`}
                            >
                              <MediaSlotPreview
                                rawUrl={embed.imageUrl}
                                variableContext={variableContext}
                                className="w-full h-36"
                                roundedClass="rounded-xl"
                                emptyLabel="Click to set banner image"
                                alt="Embed image preview"
                              />
                            </button>
                            {embed.imageUrl && canManage && (
                              <button
                                type="button"
                                onClick={() => updateEmbed(embed.id, (em) => ({ ...em, imageUrl: '' }))}
                                aria-label="Remove embed image"
                                className="absolute top-2 right-2 w-6 h-6 rounded-full bg-zinc-900/90 border border-white/20 flex items-center justify-center text-white hover:bg-red-500 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-xs font-semibold text-zinc-300">Thumbnail</span>
                          <div className="relative inline-block">
                            <button
                              type="button"
                              disabled={!canManage}
                              onClick={() => openMediaModal(embed.id, 'thumbnailUrl', embed.thumbnailUrl)}
                              className="block cursor-pointer"
                              aria-label={`Set embed thumbnail for embed ${index + 1}`}
                            >
                              <MediaSlotPreview
                                rawUrl={embed.thumbnailUrl}
                                variableContext={variableContext}
                                className="w-24 h-24"
                                roundedClass="rounded-xl"
                                emptyLabel="Thumbnail"
                                alt="Embed thumbnail preview"
                              />
                            </button>
                            {embed.thumbnailUrl && canManage && (
                              <button
                                type="button"
                                onClick={() => updateEmbed(embed.id, (em) => ({ ...em, thumbnailUrl: '' }))}
                                aria-label="Remove embed thumbnail"
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-zinc-900 border border-white/20 flex items-center justify-center text-white hover:bg-red-500 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Footer Section (matches Koya screenshots 2 & 5) */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-300">Footer</span>
                          <button
                            type="button"
                            disabled={!canManage}
                            onClick={() =>
                              setVariableTarget({ kind: 'embed', embedId: embed.id, field: 'footerText' })
                            }
                            className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
                          >
                            + Insert Variable
                          </button>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              disabled={!canManage}
                              onClick={() => openMediaModal(embed.id, 'footerIcon', embed.footerIcon)}
                              className="block cursor-pointer"
                              aria-label={`Set footer icon for embed ${index + 1}`}
                            >
                              <MediaSlotPreview
                                rawUrl={embed.footerIcon}
                                variableContext={variableContext}
                                className="w-10 h-10"
                                roundedClass="rounded-full"
                                emptyLabel=""
                                alt="Footer icon preview"
                              />
                            </button>
                            {embed.footerIcon && canManage && (
                              <button
                                type="button"
                                onClick={() => updateEmbed(embed.id, (em) => ({ ...em, footerIcon: '' }))}
                                aria-label="Remove footer icon"
                                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-zinc-900 border border-white/20 flex items-center justify-center text-white hover:bg-red-500 cursor-pointer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>

                          <input
                            type="text"
                            disabled={!canManage}
                            value={embed.footerText}
                            maxLength={MESSAGE_LIMITS.maxFooterText}
                            onChange={(e) =>
                              updateEmbed(embed.id, (em) => ({ ...em, footerText: e.target.value }))
                            }
                            placeholder="Footer text..."
                            className="flex-1 h-10 rounded-xl bg-[#111216] border border-white/10 px-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-orange-500/60"
                          />
                        </div>
                        {footerIconResolved.error && (
                          <p className="text-[11px] text-amber-300">{footerIconResolved.error}</p>
                        )}
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-zinc-500">•</span>
                          <select
                            aria-label="Embed timestamp"
                            disabled={!canManage}
                            value={embed.timestamp === 'now' ? 'now' : 'none'}
                            onChange={(e) =>
                              updateEmbed(embed.id, (em) => ({ ...em, timestamp: e.target.value }))
                            }
                            className="h-8 rounded-lg bg-[#111216] border border-white/10 px-2.5 text-xs text-zinc-300 focus:outline-none focus:border-orange-500/60"
                          >
                            <option value="none">Add timestamp (None)</option>
                            <option value="now">Current time (Now)</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              disabled={!canManage || currentConfig.embeds.length >= MESSAGE_LIMITS.maxEmbeds}
              onClick={handleAddEmbed}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#1c1d22] hover:bg-zinc-800 border border-white/10 text-sm font-medium text-white cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              Add Embed
            </button>
          </div>

          {/* ── ACTION ROWS (Buttons & Select Menus) ── */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-white">Action Rows</h4>
              <span className="inline-flex items-center gap-1 rounded-full bg-zinc-900 border border-white/10 px-2.5 py-0.5 text-xs text-zinc-300">
                <Plus className="w-3 h-3" />
                {currentConfig.actionRows.length}/{MESSAGE_LIMITS.maxActionRows}
              </span>
            </div>

            {currentConfig.actionRows.map((row) => {
              const hasSelect = row.components.some((c) => c.type === 'select');
              return (
                <div
                  key={row.id}
                  className="rounded-2xl border border-white/10 bg-[#141418] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <LayoutGrid className="w-4 h-4 text-zinc-400" />
                      Action Row
                    </div>
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() =>
                        updateCurrentConfig((cfg) => ({
                          ...cfg,
                          actionRows: cfg.actionRows.filter((r) => r.id !== row.id),
                        }))
                      }
                      aria-label="Delete action row"
                      className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-zinc-400">
                    Components ({row.components.length})
                    {row.components.length === 0 && (
                      <span className="text-red-400 italic">
                        {' '}— At least one button or select menu is required
                      </span>
                    )}
                  </p>

                  {row.components.map((comp) => {
                    const isCompExpanded = expandedComponents[comp.id] ?? true;
                    const updateComp = (next: ActionRowComponent) =>
                      updateActionRow(row.id, (r) => ({
                        ...r,
                        components: r.components.map((c) => (c.id === comp.id ? next : c)),
                      }));

                    if (comp.type === 'select') {
                      return (
                        <div
                          key={comp.id}
                          className="rounded-xl border border-white/10 bg-[#1c1d22] p-3 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white">
                              Select Menu ({comp.options.length} options)
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedComponents((prev) => ({ ...prev, [comp.id]: !isCompExpanded }))
                                }
                                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                              >
                                {isCompExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </button>
                              <button
                                type="button"
                                disabled={!canManage}
                                onClick={() =>
                                  updateActionRow(row.id, (r) => ({
                                    ...r,
                                    components: r.components.filter((c) => c.id !== comp.id),
                                  }))
                                }
                                className="p-1 text-red-400 hover:text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {isCompExpanded && (
                            <div className="space-y-2.5">
                              <input
                                type="text"
                                disabled={!canManage}
                                value={comp.placeholder}
                                maxLength={MESSAGE_LIMITS.maxSelectPlaceholder}
                                onChange={(e) => updateComp({ ...comp, placeholder: e.target.value })}
                                placeholder="Select placeholder..."
                                className="w-full h-9 rounded-lg bg-[#111216] border border-white/10 px-3 text-xs text-white"
                              />
                              <div className="grid grid-cols-2 gap-2">
                                <label className="text-[11px] text-zinc-400 space-y-1">
                                  <span>Min values</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={25}
                                    disabled={!canManage}
                                    value={comp.minValues}
                                    onChange={(e) =>
                                      updateComp({ ...comp, minValues: Math.max(0, Math.min(25, Number(e.target.value) || 0)) })
                                    }
                                    className="w-full h-8 rounded-lg bg-[#111216] border border-white/10 px-2 text-xs text-white"
                                  />
                                </label>
                                <label className="text-[11px] text-zinc-400 space-y-1">
                                  <span>Max values</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={25}
                                    disabled={!canManage}
                                    value={comp.maxValues}
                                    onChange={(e) =>
                                      updateComp({ ...comp, maxValues: Math.max(1, Math.min(25, Number(e.target.value) || 1)) })
                                    }
                                    className="w-full h-8 rounded-lg bg-[#111216] border border-white/10 px-2 text-xs text-white"
                                  />
                                </label>
                              </div>
                              <div className="space-y-1.5">
                                {comp.options.map((opt) => (
                                  <div key={opt.id} className="grid grid-cols-12 gap-1.5 items-center">
                                    <input
                                      type="text"
                                      disabled={!canManage}
                                      value={opt.label}
                                      placeholder="Label"
                                      onChange={(e) =>
                                        updateComp({
                                          ...comp,
                                          options: comp.options.map((o) =>
                                            o.id === opt.id ? { ...o, label: e.target.value } : o
                                          ),
                                        })
                                      }
                                      className="col-span-5 h-8 rounded-lg bg-[#111216] border border-white/10 px-2 text-xs text-white"
                                    />
                                    <input
                                      type="text"
                                      disabled={!canManage}
                                      value={opt.value}
                                      placeholder="Value"
                                      onChange={(e) =>
                                        updateComp({
                                          ...comp,
                                          options: comp.options.map((o) =>
                                            o.id === opt.id ? { ...o, value: e.target.value } : o
                                          ),
                                        })
                                      }
                                      className="col-span-6 h-8 rounded-lg bg-[#111216] border border-white/10 px-2 text-xs text-white"
                                    />
                                    <button
                                      type="button"
                                      disabled={!canManage}
                                      onClick={() =>
                                        updateComp({
                                          ...comp,
                                          options: comp.options.filter((o) => o.id !== opt.id),
                                        })
                                      }
                                      className="col-span-1 flex justify-center text-red-400 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                                <button
                                  type="button"
                                  disabled={!canManage || comp.options.length >= MESSAGE_LIMITS.maxSelectOptions}
                                  onClick={() =>
                                    updateComp({
                                      ...comp,
                                      options: [
                                        ...comp.options,
                                        {
                                          id: createLocalId('opt'),
                                          label: `Option ${comp.options.length + 1}`,
                                          value: `option_${comp.options.length + 1}`,
                                          description: '',
                                          emoji: '',
                                        },
                                      ],
                                    })
                                  }
                                  className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer disabled:opacity-40"
                                >
                                  + Add option
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    }

                    const missingLabel = !comp.label.trim() && !comp.emoji.trim();
                    const urlCheck =
                      comp.action === 'url' || comp.style === 'link'
                        ? validateConfigurableUrl(comp.url, { allowBlob: false })
                        : null;

                    return (
                      <div
                        key={comp.id}
                        className="rounded-xl border border-white/10 bg-[#1c1d22] p-3 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded bg-[#4e5058] px-3 py-1.5 text-xs font-medium text-white">
                            {comp.emoji && <span>{comp.emoji}</span>}
                            <span>{comp.label || 'Button label'}</span>
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!canManage}
                              onClick={() =>
                                updateActionRow(row.id, (r) => ({
                                  ...r,
                                  components: r.components.filter((c) => c.id !== comp.id),
                                }))
                              }
                              className="p-1.5 text-red-400 hover:text-red-300 cursor-pointer"
                              aria-label="Delete button"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedComponents((prev) => ({ ...prev, [comp.id]: !isCompExpanded }))
                              }
                              className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                              aria-label="Toggle button settings"
                            >
                              {isCompExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        {missingLabel && (
                          <p className="text-xs text-red-400 italic">
                            Label - Button must have either a label or an emoji
                          </p>
                        )}

                        {isCompExpanded && (
                          <div className="space-y-3">
                            <div className="space-y-1">
                              <span className="text-xs font-medium text-zinc-300">
                                Label <span className="text-red-400">*</span> (or emoji)
                              </span>
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  disabled={!canManage}
                                  value={comp.emoji}
                                  maxLength={MESSAGE_LIMITS.maxEmojiLength}
                                  onChange={(e) => updateComp({ ...comp, emoji: e.target.value })}
                                  placeholder="Emoji"
                                  className="w-16 h-10 rounded-xl bg-[#111216] border border-white/10 px-2 text-center text-sm text-white"
                                />
                                <input
                                  type="text"
                                  disabled={!canManage}
                                  value={comp.label}
                                  maxLength={MESSAGE_LIMITS.maxButtonLabel}
                                  onChange={(e) => updateComp({ ...comp, label: e.target.value })}
                                  placeholder="Button label"
                                  className="flex-1 h-10 rounded-xl bg-[#111216] border border-white/10 px-3 text-sm text-white"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <label className="space-y-1">
                                <span className="text-xs font-medium text-zinc-300">Style</span>
                                <select
                                  disabled={!canManage}
                                  value={comp.style}
                                  onChange={(e) => {
                                    const nextStyle = e.target.value as ButtonStyleType;
                                    updateComp({
                                      ...comp,
                                      style: nextStyle,
                                      action: nextStyle === 'link' ? 'url' : comp.action,
                                    });
                                  }}
                                  className="w-full h-10 rounded-xl bg-[#111216] border border-white/10 px-3 text-sm text-white"
                                >
                                  <option value="primary">Primary (Blurple)</option>
                                  <option value="secondary">Secondary (Gray)</option>
                                  <option value="success">Success (Green)</option>
                                  <option value="danger">Danger (Red)</option>
                                  <option value="link">Link (External URL)</option>
                                </select>
                              </label>

                              <label className="space-y-1">
                                <span className="text-xs font-medium text-zinc-300">Action</span>
                                <select
                                  disabled={!canManage}
                                  value={comp.action}
                                  onChange={(e) =>
                                    updateComp({
                                      ...comp,
                                      action: e.target.value as ButtonActionType,
                                    })
                                  }
                                  className="w-full h-10 rounded-xl bg-[#111216] border border-white/10 px-3 text-sm text-white"
                                >
                                  <option value="none">None</option>
                                  <option value="url">Open URL</option>
                                </select>
                              </label>
                            </div>

                            {(comp.action === 'url' || comp.style === 'link') && (
                              <div className="space-y-1">
                                <span className="text-xs font-medium text-zinc-300">Button URL</span>
                                <input
                                  type="url"
                                  disabled={!canManage}
                                  value={comp.url}
                                  onChange={(e) => updateComp({ ...comp, url: e.target.value })}
                                  placeholder="https://example.com"
                                  className="w-full h-10 rounded-xl bg-[#111216] border border-white/10 px-3 text-sm text-white"
                                />
                                {urlCheck && !urlCheck.ok && (
                                  <p className="text-[11px] text-red-400">{urlCheck.error}</p>
                                )}
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-3 pt-1">
                              <div>
                                <div className="text-xs font-semibold text-white">Disabled</div>
                                <p className="text-[11px] text-zinc-400">
                                  The button stays visible but greyed out, and members cannot click it.
                                </p>
                              </div>
                              <ToggleSwitch
                                checked={comp.disabled}
                                disabled={!canManage}
                                ariaLabel="Disable button"
                                onChange={(disabled) => updateComp({ ...comp, disabled })}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        !canManage ||
                        hasSelect ||
                        row.components.length >= MESSAGE_LIMITS.maxButtonsPerRow
                      }
                      onClick={() => handleAddButton(row.id)}
                      className="flex-1 min-w-[140px] h-10 rounded-xl border border-dashed border-white/20 hover:border-sky-400/60 text-xs font-semibold text-sky-400 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Plus className="w-4 h-4" />
                      Add Button
                    </button>
                    {row.components.length === 0 && (
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() => handleAddSelectMenu(row.id)}
                        className="flex-1 min-w-[140px] h-10 rounded-xl border border-dashed border-white/20 hover:border-indigo-400/60 text-xs font-semibold text-indigo-300 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Plus className="w-4 h-4" />
                        Select Menu
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              disabled={!canManage || currentConfig.actionRows.length >= MESSAGE_LIMITS.maxActionRows}
              onClick={handleAddActionRow}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#1c1d22] hover:bg-zinc-800 border border-white/10 text-sm font-medium text-white cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              Add Row
            </button>
          </div>

          {/* ── IMAGE MESSAGE (BETA) ── */}
          <div className="rounded-2xl border border-white/10 bg-[#141418] p-4 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <ToggleSwitch
                  checked={currentConfig.imageDesign.enabled}
                  disabled={!canManage}
                  orange
                  ariaLabel="Enable image message"
                  onChange={(enabled) => updateImageDesign({ enabled })}
                />
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">Image</span>
                    <span className="rounded-full bg-orange-500/20 border border-orange-500/40 px-2 py-0.5 text-[10px] font-semibold text-orange-300">
                      Beta
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Add a custom welcome/event image card to the message.
                  </p>
                </div>
              </div>
            </div>

            {currentConfig.imageDesign.enabled && (
              <div className="space-y-5">
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => {
                    const nextIdx = (surpriseIndex + 1) % SURPRISE_PALETTES.length;
                    setSurpriseIndex(nextIdx);
                    updateImageDesign(SURPRISE_PALETTES[nextIdx]);
                  }}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-xl bg-[#1c1d22] hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
                >
                  <Dices className="w-4 h-4" />
                  Surprise Me
                </button>

                {/* Layout Gallery */}
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-zinc-300">Layout</span>
                  <div className="grid grid-cols-2 gap-3">
                    {(['classic', 'text', 'left', 'right'] as ImageLayoutType[]).map((layoutKey) => {
                      const selected = currentConfig.imageDesign.layout === layoutKey;
                      return (
                        <button
                          key={layoutKey}
                          type="button"
                          disabled={!canManage}
                          onClick={() => updateImageDesign({ layout: layoutKey })}
                          className={`rounded-xl p-1.5 border text-left cursor-pointer transition ${
                            selected
                              ? 'border-orange-500 bg-orange-500/10'
                              : 'border-white/10 bg-[#0e0e12] hover:border-white/25'
                          }`}
                        >
                          <ImageMessageCardPreview
                            imageDesign={{ ...currentConfig.imageDesign, layout: layoutKey }}
                            variableContext={variableContext}
                            failedUrls={{}}
                            onImageError={() => undefined}
                            compact
                          />
                          <div className="text-center text-xs font-medium text-zinc-200 mt-1.5 capitalize">
                            {layoutKey}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Background Image */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-semibold text-zinc-300">Background Image</span>
                    <div className="flex items-center gap-2">
                      {currentConfig.imageDesign.backgroundUrl && (
                        <button
                          type="button"
                          disabled={!canManage}
                          onClick={() => updateImageDesign({ backgroundUrl: '' })}
                          className="h-8 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
                        >
                          Remove image
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() =>
                          openMediaModal(null, 'backgroundUrl', currentConfig.imageDesign.backgroundUrl)
                        }
                        className="h-8 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-white cursor-pointer"
                      >
                        Use a link
                      </button>
                    </div>
                  </div>
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleBackgroundFileUpload(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    disabled={!canManage || uploadingBg}
                    onClick={() => bgFileInputRef.current?.click()}
                    className="w-full rounded-xl border border-dashed border-white/20 hover:border-orange-500/60 bg-[#0e0e12] px-4 py-3 flex items-center gap-3 text-left cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4 text-zinc-400 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {uploadingBg ? 'Uploading...' : 'Upload an image'}
                      </div>
                      <div className="text-[11px] text-zinc-400">PNG, JPG or WebP</div>
                    </div>
                  </button>
                </div>

                {/* Text on image */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-300">Text on the image</span>
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() => setVariableTarget({ kind: 'imageText' })}
                      className="text-[11px] font-medium text-indigo-300 cursor-pointer"
                    >
                      + Variable
                    </button>
                  </div>
                  <input
                    type="text"
                    disabled={!canManage}
                    maxLength={MESSAGE_LIMITS.maxImageText}
                    value={currentConfig.imageDesign.textOnImage}
                    onChange={(e) => updateImageDesign({ textOnImage: e.target.value })}
                    placeholder="Insert image message"
                    className="w-full h-10 rounded-xl bg-[#0e0e12] border border-white/10 px-3 text-sm text-white"
                  />
                  <div className="text-[11px] text-zinc-500 text-right">
                    {currentConfig.imageDesign.textOnImage.length} / {MESSAGE_LIMITS.maxImageText}
                  </div>
                </div>

                {/* Font & Avatar Shape */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold text-zinc-300">Font</span>
                    <select
                      disabled={!canManage}
                      value={currentConfig.imageDesign.font}
                      onChange={(e) =>
                        updateImageDesign({ font: e.target.value as ImageFontType })
                      }
                      className="w-full h-10 rounded-xl bg-[#0e0e12] border border-white/10 px-3 text-sm text-white"
                    >
                      {(['Discord', 'Inter', 'Poppins', 'Montserrat', 'Roboto Mono'] as ImageFontType[]).map(
                        (font) => (
                          <option key={font} value={font}>
                            {font}
                          </option>
                        )
                      )}
                    </select>
                  </label>
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-zinc-300">Avatar Shape</span>
                    <div className="flex items-center gap-2">
                      {(['circle', 'square'] as ImageAvatarShape[]).map((shape) => (
                        <button
                          key={shape}
                          type="button"
                          disabled={!canManage}
                          onClick={() => updateImageDesign({ avatarShape: shape })}
                          className={`h-10 w-10 rounded-xl border flex items-center justify-center cursor-pointer ${
                            currentConfig.imageDesign.avatarShape === shape
                              ? 'border-orange-500 bg-orange-500/20 text-orange-300'
                              : 'border-white/10 bg-[#0e0e12] text-zinc-400'
                          }`}
                          aria-label={`Avatar shape ${shape}`}
                        >
                          <span
                            className={`block w-4 h-4 border-2 border-current ${
                              shape === 'circle' ? 'rounded-full' : 'rounded-sm'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Colors */}
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-zinc-300">Colors</span>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        ['titleColor', 'Title'],
                        ['usernameColor', 'Username'],
                        ['messageColor', 'Message'],
                        ['avatarRingColor', 'Avatar ring'],
                      ] as const
                    ).map(([prop, label]) => (
                      <label key={prop} className="space-y-1">
                        <span className="text-[11px] text-zinc-400">{label}</span>
                        <div className="flex items-center gap-2 h-10 rounded-xl bg-[#0e0e12] border border-white/10 px-2.5">
                          <input
                            type="color"
                            disabled={!canManage}
                            value={safeColorInputValue(currentConfig.imageDesign[prop], '#ffffff')}
                            onChange={(e) => updateImageDesign({ [prop]: e.target.value })}
                            className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer p-0"
                          />
                          <input
                            type="text"
                            disabled={!canManage}
                            value={currentConfig.imageDesign[prop]}
                            onChange={(e) => updateImageDesign({ [prop]: e.target.value })}
                            className="w-full bg-transparent font-mono text-xs text-white focus:outline-none"
                          />
                        </div>
                      </label>
                    ))}
                  </div>

                  {/* Background Color Toggle */}
                  <div className="flex items-center justify-between pt-2">
                    <div className="flex items-center gap-2.5">
                      <ToggleSwitch
                        checked={currentConfig.imageDesign.backgroundColorEnabled}
                        disabled={!canManage}
                        ariaLabel="Enable solid background color"
                        onChange={(backgroundColorEnabled) =>
                          updateImageDesign({ backgroundColorEnabled })
                        }
                      />
                      <span className="text-xs font-medium text-white">Background Color</span>
                    </div>
                    {currentConfig.imageDesign.backgroundColorEnabled && (
                      <div className="flex items-center gap-2 h-9 rounded-lg bg-[#0e0e12] border border-white/10 px-2">
                        <input
                          type="color"
                          disabled={!canManage}
                          value={safeColorInputValue(currentConfig.imageDesign.backgroundColor, '#18181b')}
                          onChange={(e) => updateImageDesign({ backgroundColor: e.target.value })}
                          className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer p-0"
                        />
                        <span className="font-mono text-xs text-zinc-200">
                          {currentConfig.imageDesign.backgroundColor}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Overlay Color & Opacity */}
                  <div className="space-y-2 pt-2">
                    <span className="text-xs font-semibold text-zinc-300">Overlay</span>
                    <div className="flex items-center gap-2 h-10 rounded-xl bg-[#0e0e12] border border-white/10 px-2.5">
                      <input
                        type="color"
                        disabled={!canManage}
                        value={safeColorInputValue(currentConfig.imageDesign.overlayColor, '#000000')}
                        onChange={(e) => updateImageDesign({ overlayColor: e.target.value })}
                        className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer p-0"
                      />
                      <input
                        type="text"
                        disabled={!canManage}
                        value={currentConfig.imageDesign.overlayColor}
                        onChange={(e) => updateImageDesign({ overlayColor: e.target.value })}
                        className="w-full bg-transparent font-mono text-xs text-white focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        disabled={!canManage}
                        value={currentConfig.imageDesign.overlayOpacity}
                        onChange={(e) =>
                          updateImageDesign({ overlayOpacity: Number(e.target.value) || 0 })
                        }
                        className="flex-1 accent-orange-500 cursor-pointer"
                      />
                      <div className="h-8 px-2.5 rounded-lg bg-[#0e0e12] border border-white/10 flex items-center text-xs text-zinc-200">
                        Opacity {currentConfig.imageDesign.overlayOpacity} %
                      </div>
                    </div>
                  </div>
                </div>

                {/* Position in message */}
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-zinc-300">Position in the message</span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['automatic', 'Automatic'],
                        ['attachment', 'Attachment'],
                        ['in_embed', 'In an embed'],
                      ] as Array<[ImagePositionType, string]>
                    ).map(([posKey, label]) => {
                      const active = currentConfig.imageDesign.position === posKey;
                      return (
                        <button
                          key={posKey}
                          type="button"
                          disabled={!canManage}
                          onClick={() => updateImageDesign({ position: posKey })}
                          className={`rounded-xl border px-3 py-3 text-xs font-medium cursor-pointer transition ${
                            active
                              ? 'border-orange-500 bg-orange-500/15 text-orange-200'
                              : 'border-white/10 bg-[#0e0e12] text-zinc-300 hover:border-white/25'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Sticky Live Preview (Desktop) */}
        <div className="hidden xl:block xl:col-span-5 xl:sticky xl:top-4 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Live Preview
            </span>
            <span className="text-[11px] text-zinc-500">
              Previewing as @{variableContext.userUsername}
            </span>
          </div>
          <DiscordEmbedPreview
            normalMessage={currentConfig.normalMessage}
            embeds={currentConfig.embeds}
            actionRows={currentConfig.actionRows}
            imageDesign={currentConfig.imageDesign}
            variableContext={variableContext}
            showEmptyBannerPlaceholder
          />
        </div>
      </div>

      {/* Floating Preview Button (Mobile / Tablet) */}
      <div className="xl:hidden fixed bottom-20 right-4 z-40">
        <button
          type="button"
          onClick={() => setMobilePreviewOpen(true)}
          className="h-11 px-4 rounded-full bg-[#18181b]/95 backdrop-blur border border-white/15 shadow-xl text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
        >
          <Eye className="w-4 h-4 text-orange-400" />
          Preview
          <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
        </button>
      </div>

      {/* Sticky Unsaved Changes Bar */}
      {isCurrentDirty && (
        <div
          data-testid="unsaved-changes-bar"
          className="fixed bottom-4 left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-xl z-50 rounded-2xl bg-[#18191e]/95 backdrop-blur-md border border-white/15 shadow-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <span className="text-xs sm:text-sm font-medium text-white">
            You have unsaved changes! Save or reset them.
          </span>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={handleResetActive}
              className="h-9 px-3.5 rounded-xl text-xs font-semibold text-zinc-200 hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              disabled={!canManage || isSaving}
              onClick={() =>
                void persistSingleEvent(
                  activeEvent,
                  currentConfig,
                  `${eventMeta.label} changes saved.`
                )
              }
              className="h-9 px-4 rounded-xl bg-orange-500 hover:bg-orange-400 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      )}

      {/* Mobile Preview Modal */}
      {mobilePreviewOpen && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
          <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl bg-[#1c1d22] border border-white/15 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-white">Live Preview</h4>
              <button
                type="button"
                onClick={() => setMobilePreviewOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <DiscordEmbedPreview
              normalMessage={currentConfig.normalMessage}
              embeds={currentConfig.embeds}
              actionRows={currentConfig.actionRows}
              imageDesign={currentConfig.imageDesign}
              variableContext={variableContext}
              showEmptyBannerPlaceholder
            />
          </div>
        </div>
      )}

      {/* Dedicated Image / URL Modal (Embed Image, Thumbnail, Author Icon, Footer Icon, Author URL, Title URL, Background URL) */}
      {mediaModal && (
        <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            data-testid="media-url-modal"
            className="w-full max-w-md rounded-2xl bg-[#1c1d22] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-white">{mediaModal.title}</h4>
              <button
                type="button"
                onClick={() => setMediaModal(null)}
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {mediaModal.isImage && (
              <div className="flex flex-col items-center gap-2 py-2">
                <div
                  className={`overflow-hidden bg-[#111216] border border-white/10 flex items-center justify-center ${
                    mediaModal.field === 'imageUrl' || mediaModal.field === 'backgroundUrl'
                      ? 'w-full h-36 rounded-xl'
                      : 'w-24 h-24 rounded-full'
                  }`}
                >
                  {modalPreview?.valid && modalBrokenUrl !== modalPreview.resolvedUrl ? (
                    <img
                      src={modalPreview.resolvedUrl}
                      alt={mediaModal.title}
                      className="w-full h-full object-cover"
                      onError={() => setModalBrokenUrl(modalPreview.resolvedUrl)}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1 text-zinc-500 text-xs px-3 text-center">
                      {mediaModal.value.trim() ? (
                        <>
                          <ImageOff className="w-5 h-5" />
                          <span>{modalPreview?.error || 'Preview unavailable'}</span>
                        </>
                      ) : (
                        <span>Preview</span>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-zinc-400">{mediaModal.subtitle}</p>
              </div>
            )}

            {!mediaModal.isImage && (
              <p className="text-xs text-zinc-400">{mediaModal.subtitle}</p>
            )}

            <div className="space-y-2">
              <input
                type="text"
                autoFocus
                value={mediaModal.value}
                onChange={(e) => {
                  setModalBrokenUrl(null);
                  setMediaModal((prev) =>
                    prev ? { ...prev, value: e.target.value, error: null } : null
                  );
                }}
                placeholder={mediaModal.allowVariables ? 'Insert URL here or select a variable...' : 'https://example.com'}
                className="w-full h-11 rounded-xl bg-[#111216] border border-white/15 px-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-orange-500"
              />
              {mediaModal.error && (
                <p className="text-xs text-red-400">{mediaModal.error}</p>
              )}
              {mediaModal.allowVariables && (
                <div className="flex items-center flex-wrap gap-2 pt-1">
                  {(['{user.avatar}', '{server.icon}'] as const).map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => {
                        setModalBrokenUrl(null);
                        setMediaModal((prev) =>
                          prev ? { ...prev, value: token, error: null } : null
                        );
                      }}
                      className="rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 px-2.5 py-1 text-xs font-mono text-indigo-200 cursor-pointer"
                    >
                      {token}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMediaModal(null)}
                className="h-9 px-4 rounded-xl text-xs font-semibold text-zinc-300 hover:bg-white/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveMediaModal}
                className="h-9 px-5 rounded-xl bg-orange-500 hover:bg-orange-400 text-xs font-semibold text-white cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Variable Picker Modal */}
      {variableTarget && (
        <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[80vh] flex flex-col rounded-2xl bg-[#1c1d22] border border-white/15 p-4 gap-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Variable className="w-4 h-4 text-indigo-400" />
                Insert Variable
              </h4>
              <button
                type="button"
                onClick={() => setVariableTarget(null)}
                className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={variableSearch}
                onChange={(e) => setVariableSearch(e.target.value)}
                placeholder="Search variables..."
                className="w-full h-9 rounded-xl bg-[#111216] border border-white/10 pl-9 pr-3 text-xs text-white"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(['all', 'user', 'server', 'mentions', 'events'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setVariableCategory(cat)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium capitalize cursor-pointer ${
                    variableCategory === cat
                      ? 'bg-indigo-500 text-white'
                      : 'bg-zinc-900 text-zinc-400 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="overflow-y-auto space-y-1.5 pr-1">
              {filteredVariables.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => handleInsertVariable(v.token)}
                  className="w-full rounded-xl bg-[#111216] hover:bg-indigo-500/15 border border-white/5 hover:border-indigo-400/30 p-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">{v.label}</div>
                    <div className="text-[11px] text-zinc-400 truncate">{v.description}</div>
                  </div>
                  <span className="shrink-0 rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-[11px] text-indigo-200">
                    {v.token}
                  </span>
                </button>
              ))}
              {filteredVariables.length === 0 && (
                <p className="text-xs text-zinc-500 text-center py-4">No matching variables.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
