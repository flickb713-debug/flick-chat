import React, { useEffect, useState } from 'react';
import { Check, Loader2, Trash2, Upload } from 'lucide-react';
import {
  SERVER_TAG_PRESET_ICONS,
  ServerTagBadge,
  type ServerTagIconKey,
} from './ServerTagBadge';
import {
  SERVER_TAG_SIZE_LIMITS,
  SERVER_TAG_SIZE_PRESETS,
  applyServerTagScale,
  getReadableTextColor,
  getServerTagPresetConfig,
  isValidHexColor,
  normalizeHexColor,
  sanitizeServerTagSizeConfig,
  type ServerTagSizeConfig,
} from '../lib/displayTags';
import {
  processImageAsset,
  validateImageFileForProcessing,
} from '../lib/imageProcessing';
import {
  SERVER_TAG_BADGE_PACKS,
  getServerBoostEntitlements,
  type ServerTagBadgePackId,
} from '../lib/serverBoostConfig';
import * as api from '../services/flickApi';

const DEFAULT_SERVER_TAG_BG = '#16161A';

interface ServerTagSettingsPanelProps {
  groupId: string;
  initialServerName: string;
  initialTagName: string;
  initialIconKey?: string | null;
  initialIconUrl?: string | null;
  initialBgColor?: string | null;
  initialTextColor?: string | null;
  initialSizeConfig?: ServerTagSizeConfig | null;
  initialBadgePack?: string | null;
  activatedBoostLevel?: number;
  canEdit: boolean;
  onSaved: (patch: {
    name?: string;
    server_tag?: string | null;
    server_tag_icon_key?: string | null;
    server_tag_icon_url?: string | null;
    server_tag_bg_color?: string | null;
    server_tag_text_color?: string | null;
    server_tag_size_config?: ServerTagSizeConfig | null;
    server_tag_badge_pack?: string | null;
  }) => Promise<void>;
  onError: (msg: string) => void;
}

function normalizePresetKey(key?: string | null): ServerTagIconKey | null {
  if (!key) return null;
  return SERVER_TAG_PRESET_ICONS.some((p) => p.key === key.toLowerCase())
    ? (key.toLowerCase() as ServerTagIconKey)
    : null;
}

export const ServerTagSettingsPanel: React.FC<ServerTagSettingsPanelProps> = ({
  groupId,
  initialServerName,
  initialTagName,
  initialIconKey,
  initialIconUrl,
  initialBgColor,
  initialTextColor,
  initialSizeConfig,
  initialBadgePack,
  activatedBoostLevel = 0,
  canEdit,
  onSaved,
  onError,
}) => {
  const [serverName, setServerName] = useState(initialServerName);
  const [tagName, setTagName] = useState(initialTagName);
  const [iconKey, setIconKey] = useState<ServerTagIconKey | null>(
    normalizePresetKey(initialIconKey)
  );
  const [iconUrl, setIconUrl] = useState<string | null>(initialIconUrl ?? null);
  const [bgColor, setBgColor] = useState<string | null>(
    initialBgColor && isValidHexColor(initialBgColor) ? normalizeHexColor(initialBgColor) : null
  );
  const [hexInput, setHexInput] = useState<string>(
    initialBgColor && isValidHexColor(initialBgColor)
      ? normalizeHexColor(initialBgColor)
      : DEFAULT_SERVER_TAG_BG
  );
  const [sizeConfig, setSizeConfig] = useState<ServerTagSizeConfig | null>(() =>
    sanitizeServerTagSizeConfig(initialSizeConfig)
  );
  const [badgePack, setBadgePack] = useState<ServerTagBadgePackId>(
    (initialBadgePack as ServerTagBadgePackId) || 'classic'
  );
  const [pendingUpload, setPendingUpload] = useState<{
    processedDataUrl: string;
    originalDataUrl: string;
    trimmed: boolean;
    fileName: string;
  } | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const boostEntitlements = getServerBoostEntitlements(activatedBoostLevel);
  const initialSizeSerialized = initialSizeConfig ? JSON.stringify(initialSizeConfig) : '';

  // Sync cleanly when switching servers or after server-confirmed reload
  useEffect(() => {
    setServerName(initialServerName);
    setTagName(initialTagName);
    setIconKey(normalizePresetKey(initialIconKey));
    setIconUrl(initialIconUrl ?? null);
    const nextBg =
      initialBgColor && isValidHexColor(initialBgColor) ? normalizeHexColor(initialBgColor) : null;
    setBgColor(nextBg);
    setHexInput(nextBg ?? DEFAULT_SERVER_TAG_BG);
    setSizeConfig(sanitizeServerTagSizeConfig(initialSizeConfig));
    setBadgePack((initialBadgePack as ServerTagBadgePackId) || 'classic');
    setPendingUpload(null);
    setLocalError(null);
    setSavedNotice(null);
  }, [
    groupId,
    initialServerName,
    initialTagName,
    initialIconKey,
    initialIconUrl,
    initialBgColor,
    initialTextColor,
    initialSizeSerialized,
    initialBadgePack,
  ]);

  const effectiveSizeConfig = sizeConfig ?? SERVER_TAG_SIZE_PRESETS.medium;
  const previewUrl = pendingUpload?.processedDataUrl ?? iconUrl;
  const previewLabel = tagName.trim() || serverName.trim().slice(0, 8) || 'TAG';
  const previewBg = bgColor && isValidHexColor(bgColor) ? normalizeHexColor(bgColor) : null;
  const previewText = previewBg ? getReadableTextColor(previewBg) : null;

  const updateSizeField = (
    field: keyof Omit<ServerTagSizeConfig, 'preset'>,
    rawValue: number
  ) => {
    const base = sizeConfig ?? SERVER_TAG_SIZE_PRESETS.medium;
    const next = sanitizeServerTagSizeConfig({
      ...base,
      preset: 'custom',
      [field]: rawValue,
    });
    if (next) {
      setSizeConfig(next);
      setSavedNotice(null);
    }
  };

  const handleFileSelected = async (file: File) => {
    setLocalError(null);
    setSavedNotice(null);
    const mime = (file.type || '').toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mime)) {
      const msg = 'Custom Server Tag Icon supports PNG, JPG, or WebP images only.';
      setLocalError(msg);
      onError(msg);
      return;
    }
    const valid = validateImageFileForProcessing(file, 2 * 1024 * 1024);
    if (!valid.ok) {
      setLocalError(valid.error);
      onError(valid.error);
      return;
    }

    setProcessing(true);
    try {
      const result = await processImageAsset(file, 'server_icon');
      setIconKey(null);
      setPendingUpload({
        processedDataUrl: result.processedDataUrl,
        originalDataUrl: result.originalDataUrl,
        trimmed: result.trimmed,
        fileName: file.name,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process icon image.';
      setLocalError(msg);
      onError(msg);
    } finally {
      setProcessing(false);
    }
  };

  const handleSave = async () => {
    if (!canEdit || saving || processing) return;
    setLocalError(null);
    setSavedNotice(null);
    setSaving(true);
    try {
      let resolvedIconUrl = iconUrl;
      if (pendingUpload) {
        const uploaded = await api.uploadServerTagIcon(groupId, {
          dataUrl: pendingUpload.processedDataUrl,
          originalDataUrl: pendingUpload.originalDataUrl,
        });
        if (!uploaded?.iconUrl) {
          throw new Error('Server did not return a confirmed custom icon URL.');
        }
        resolvedIconUrl = uploaded.iconUrl;
      }

      const resolvedBg =
        bgColor && isValidHexColor(bgColor) ? normalizeHexColor(bgColor) : null;
      const resolvedText = resolvedBg ? getReadableTextColor(resolvedBg) : null;

      const resolvedSizeConfig = sanitizeServerTagSizeConfig(sizeConfig);

      const patch: {
        name?: string;
        server_tag?: string | null;
        server_tag_icon_key?: string | null;
        server_tag_icon_url?: string | null;
        server_tag_bg_color?: string | null;
        server_tag_text_color?: string | null;
        server_tag_size_config?: ServerTagSizeConfig | null;
        server_tag_badge_pack?: string | null;
      } = {
        server_tag: tagName.trim().toUpperCase().slice(0, 12) || null,
        server_tag_icon_key: resolvedIconUrl ? null : iconKey,
        server_tag_icon_url: resolvedIconUrl || null,
        server_tag_bg_color: resolvedBg,
        server_tag_text_color: resolvedText,
        server_tag_size_config: resolvedSizeConfig,
        server_tag_badge_pack: badgePack,
      };
      if (serverName.trim() && serverName.trim() !== initialServerName.trim()) {
        patch.name = serverName.trim();
      }

      await onSaved(patch);
      setIconUrl(resolvedIconUrl || null);
      if (resolvedIconUrl) setIconKey(null);
      setBgColor(resolvedBg);
      setHexInput(resolvedBg ?? DEFAULT_SERVER_TAG_BG);
      setSizeConfig(resolvedSizeConfig);
      setPendingUpload(null);
      setSavedNotice('Server Tag saved successfully.');
    } catch (err) {
      const msg = api.extractApiErrorMessage(err, 'Unable to save Server Tag.');
      setLocalError(msg);
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-display text-lg font-bold text-white">Server Tag</h3>
        <p className="text-xs text-[#A1A1AA] mt-0.5">
          Configure the compact badge shown in your group list, server header, overview, and member profiles.
        </p>
      </div>

      {/* Live Preview */}
      <div className="rounded-[20px] bg-[#111114] border border-[#2C2C34] p-4 space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
          Live Preview
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-[14px] bg-black border border-[#24242B]">
          <div className="flex items-center gap-2 min-w-0 max-w-full">
            <span className="text-sm font-semibold text-white truncate">
              {serverName.trim() || 'Your Server'}
            </span>
            <ServerTagBadge
              serverId={groupId}
              serverName={serverName.trim() || 'Your Server'}
              label={previewLabel}
              iconKey={previewUrl ? null : iconKey}
              iconUrl={previewUrl}
              bgColor={previewBg}
              textColor={previewText}
              sizeConfig={effectiveSizeConfig}
              badgePack={badgePack}
            />
          </div>
          <span className="text-[10px] font-mono text-[#7E7E88] shrink-0">
            {previewUrl ? 'Custom Icon' : iconKey ? `Preset: ${iconKey}` : 'Text Only'} ·{' '}
            {sizeConfig ? `${effectiveSizeConfig.preset.toUpperCase()} ${effectiveSizeConfig.scale}%` : 'MEDIUM 100%'}
          </span>
        </div>
      </div>

      {/* Form */}
      <div className="rounded-[20px] bg-[#151518] border border-[#2E2E36] p-5 space-y-5">
        {/* Server Name */}
        <div className="space-y-1.5">
          <label
            htmlFor="server-tag-server-name"
            className="block text-xs font-semibold text-[#D4D4D8]"
          >
            Server Name
          </label>
          <input
            id="server-tag-server-name"
            type="text"
            maxLength={64}
            value={serverName}
            disabled={!canEdit}
            onChange={(e) => setServerName(e.target.value)}
            placeholder="Enter your server name"
            className="w-full h-11 px-4 rounded-[14px] bg-[#0C0C0E] border border-[#2E2E36] text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/50 disabled:opacity-50"
          />
        </div>

        {/* Tag Name */}
        <div className="space-y-1.5">
          <label
            htmlFor="server-tag-label"
            className="block text-xs font-semibold text-[#D4D4D8]"
          >
            Tag Name
          </label>
          <input
            id="server-tag-label"
            type="text"
            maxLength={12}
            value={tagName}
            disabled={!canEdit}
            onChange={(e) => setTagName(e.target.value.toUpperCase())}
            placeholder="Enter your tag name"
            className="w-full h-11 px-4 rounded-[14px] bg-[#0C0C0E] border border-[#2E2E36] text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/50 disabled:opacity-50"
          />
        </div>

        {/* 5 Predefined Icon Options */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#D4D4D8]">Predefined Icons</p>
          <div className="grid grid-cols-5 gap-2">
            {SERVER_TAG_PRESET_ICONS.map(({ key, label, Icon }) => {
              const selected = !previewUrl && iconKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => {
                    setIconKey(key);
                    setIconUrl(null);
                    setPendingUpload(null);
                    setSavedNotice(null);
                  }}
                  aria-label={`Select ${label} icon`}
                  aria-pressed={selected}
                  className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-1.5 rounded-[14px] border transition-colors cursor-pointer disabled:opacity-50 ${
                    selected
                      ? 'bg-white text-black border-white'
                      : 'bg-[#0C0C0E] text-white border-[#2E2E36] hover:border-white/40'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[10px] font-semibold truncate max-w-full">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Icon Upload */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#D4D4D8]">
              Custom Icon (PNG, JPG, WebP)
            </p>
            {(iconUrl || pendingUpload) && canEdit && (
              <button
                type="button"
                onClick={() => {
                  setPendingUpload(null);
                  setIconUrl(null);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Remove Custom
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 p-3 rounded-[14px] bg-[#0C0C0E] border border-[#2E2E36]">
            <div className="w-12 h-12 rounded-xl bg-[#16161B] border border-white/15 flex items-center justify-center overflow-hidden shrink-0">
              {processing ? (
                <Loader2 className="w-4 h-4 text-white animate-spin" />
              ) : previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Custom tag icon preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="text-[10px] text-[#7E7E88]">Auto</span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-white truncate">
                {pendingUpload
                  ? pendingUpload.fileName
                  : iconUrl
                  ? 'Custom icon active'
                  : 'Upload transparent PNG, JPG, or WebP'}
              </p>
              <p className="text-[10px] text-[#8E8E98] mt-0.5">
                {pendingUpload?.trimmed
                  ? 'Transparent padding auto-trimmed & square centered.'
                  : 'Auto-cropped to a centered square (max 2 MB).'}
              </p>
            </div>

            {canEdit && (
              <label
                className={`min-h-[38px] px-3.5 rounded-full bg-white text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-neutral-200 shrink-0 ${
                  processing || saving ? 'opacity-50 pointer-events-none' : ''
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={processing || saving}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileSelected(file);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {/* Custom Background Colour */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="server-tag-hex-input"
              className="text-xs font-semibold text-[#D4D4D8]"
            >
              Custom Background Colour
            </label>
            {bgColor && canEdit && (
              <button
                type="button"
                onClick={() => {
                  setBgColor(null);
                  setHexInput(DEFAULT_SERVER_TAG_BG);
                  setSavedNotice(null);
                }}
                className="text-[11px] font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Reset to Default
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 p-3 rounded-[14px] bg-[#0C0C0E] border border-[#2E2E36]">
            <input
              type="color"
              aria-label="Pick Server Tag background color"
              disabled={!canEdit}
              value={previewBg ?? DEFAULT_SERVER_TAG_BG}
              onChange={(e) => {
                const picked = e.target.value.toUpperCase();
                setBgColor(picked);
                setHexInput(picked);
                setSavedNotice(null);
              }}
              className="w-11 h-11 rounded-xl border border-white/20 bg-transparent cursor-pointer shrink-0 disabled:opacity-50"
            />
            <div className="flex-1 min-w-0">
              <input
                id="server-tag-hex-input"
                type="text"
                maxLength={7}
                disabled={!canEdit}
                value={hexInput}
                onChange={(e) => {
                  const val = e.target.value.trim().toUpperCase();
                  setHexInput(val);
                  if (isValidHexColor(val)) {
                    setBgColor(normalizeHexColor(val));
                  }
                  setSavedNotice(null);
                }}
                onBlur={() => {
                  if (isValidHexColor(hexInput)) {
                    const norm = normalizeHexColor(hexInput);
                    setBgColor(norm);
                    setHexInput(norm);
                  } else {
                    setHexInput(bgColor ?? DEFAULT_SERVER_TAG_BG);
                  }
                }}
                placeholder="#16161A"
                className="w-full h-10 px-3 rounded-[10px] bg-[#151519] border border-[#2E2E36] text-xs font-mono text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/50 disabled:opacity-50"
              />
              <p className="text-[10px] text-[#8E8E98] mt-1">
                {previewBg
                  ? `Text auto-adjusted (${previewText === '#0B0B0B' ? 'Dark' : 'White'}) for readability.`
                  : 'Using default monochrome tag color.'}
              </p>
            </div>
          </div>
        </div>

        {/* Custom Tag Size */}
        <section
          aria-labelledby="server-tag-custom-size-heading"
          className="space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h4
              id="server-tag-custom-size-heading"
              className="text-xs font-semibold text-[#D4D4D8]"
            >
              Custom Tag Size
            </h4>
            {sizeConfig && canEdit && (
              <button
                type="button"
                onClick={() => {
                  setSizeConfig(null);
                  setSavedNotice(null);
                }}
                className="text-[11px] font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Reset Size
              </button>
            )}
          </div>

          <div className="p-3.5 rounded-[14px] bg-[#0C0C0E] border border-[#2E2E36] space-y-4">
            {/* Presets: Small / Medium / Large */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { key: 'small', label: 'Small' },
                  { key: 'medium', label: 'Medium' },
                  { key: 'large', label: 'Large' },
                ] as const
              ).map(({ key, label }) => {
                const selected = sizeConfig
                  ? sizeConfig.preset === key
                  : key === 'medium';
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={!canEdit}
                    aria-pressed={selected}
                    onClick={() => {
                      setSizeConfig(getServerTagPresetConfig(key));
                      setSavedNotice(null);
                    }}
                    className={`h-9 rounded-[11px] border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'bg-white text-black border-white'
                        : 'bg-[#151519] text-white border-[#2E2E36] hover:border-white/40'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Overall Custom Size Slider */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <label
                  htmlFor="server-tag-size-scale"
                  className="font-medium text-[#D4D4D8]"
                >
                  Custom Size
                </label>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {effectiveSizeConfig.scale}%
                </span>
              </div>
              <input
                id="server-tag-size-scale"
                type="range"
                min={SERVER_TAG_SIZE_LIMITS.scale.min}
                max={SERVER_TAG_SIZE_LIMITS.scale.max}
                step={SERVER_TAG_SIZE_LIMITS.scale.step}
                disabled={!canEdit}
                value={effectiveSizeConfig.scale}
                onChange={(e) => {
                  setSizeConfig(applyServerTagScale(Number(e.target.value)));
                  setSavedNotice(null);
                }}
                className="w-full h-1.5 rounded-full accent-white bg-[#24242B] cursor-pointer disabled:opacity-50"
              />
            </div>

            {/* Fine-grained Dimension Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-[#1F1F26]">
              {(
                [
                  {
                    id: 'server-tag-width',
                    field: 'width',
                    label: 'Tag Width',
                    limits: SERVER_TAG_SIZE_LIMITS.width,
                  },
                  {
                    id: 'server-tag-height',
                    field: 'height',
                    label: 'Tag Height',
                    limits: SERVER_TAG_SIZE_LIMITS.height,
                  },
                  {
                    id: 'server-tag-icon-size',
                    field: 'iconSize',
                    label: 'Icon Size',
                    limits: SERVER_TAG_SIZE_LIMITS.iconSize,
                  },
                  {
                    id: 'server-tag-text-size',
                    field: 'textSize',
                    label: 'Text Size',
                    limits: SERVER_TAG_SIZE_LIMITS.textSize,
                  },
                  {
                    id: 'server-tag-padding-x',
                    field: 'paddingX',
                    label: 'Horizontal Padding',
                    limits: SERVER_TAG_SIZE_LIMITS.paddingX,
                  },
                  {
                    id: 'server-tag-padding-y',
                    field: 'paddingY',
                    label: 'Vertical Padding',
                    limits: SERVER_TAG_SIZE_LIMITS.paddingY,
                  },
                ] as const
              ).map(({ id, field, label, limits }) => (
                <div key={id} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor={id} className="text-[#B4B4BE] font-medium">
                      {label}
                    </label>
                    <span className="font-mono text-[#8E8E98] tabular-nums">
                      {effectiveSizeConfig[field]}px
                    </span>
                  </div>
                  <input
                    id={id}
                    type="range"
                    min={limits.min}
                    max={limits.max}
                    step={limits.step}
                    disabled={!canEdit}
                    value={effectiveSizeConfig[field]}
                    onChange={(e) => updateSizeField(field, Number(e.target.value))}
                    className="w-full h-1.5 rounded-full accent-white bg-[#24242B] cursor-pointer disabled:opacity-50"
                  />
                </div>
              ))}
            </div>

            <p className="text-[10px] text-[#8E8E98]">
              Safely clamped for mobile and desktop so icons and tag text stay crisp and aligned.
            </p>
          </div>
        </section>

        {/* Boost-Unlocked Server Tag Badge Packs */}
        <section className="space-y-2.5 pt-2 border-t border-[#24242B]">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[#D4D4D8]">
              Server Tag Badge Packs
            </h4>
            <span className="text-[10px] font-mono text-[#A1A1AA]">
              Boost Level {activatedBoostLevel}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SERVER_TAG_BADGE_PACKS.map((pack) => {
              const unlocked = boostEntitlements.unlockedBadgePacks.includes(pack.id);
              const selected = badgePack === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  disabled={!canEdit || !unlocked}
                  onClick={() => {
                    setBadgePack(pack.id);
                    setSavedNotice(null);
                  }}
                  className={`p-3 rounded-[14px] border text-left transition-colors ${
                    selected
                      ? 'bg-white text-black border-white'
                      : unlocked
                      ? 'bg-[#0C0C0E] text-white border-[#2E2E36] hover:border-white/40 cursor-pointer'
                      : 'bg-[#09090B] text-[#7E7E88] border-[#1F1F26] opacity-65 cursor-not-allowed'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">{pack.name}</span>
                    <span className="text-[10px] font-mono">
                      {unlocked ? (selected ? 'Active' : 'Unlocked') : `Lv.${pack.requiredLevel}`}
                    </span>
                  </div>
                  <p className={`text-[10px] mt-1 ${selected ? 'text-black/75' : 'text-[#8E8E98]'}`}>
                    {pack.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {localError && (
          <p className="text-xs text-white bg-[#1F1F24] border border-white/25 rounded-xl px-3.5 py-2.5">
            {localError}
          </p>
        )}

        {savedNotice && (
          <p className="text-xs text-white bg-[#17171B] border border-white/20 rounded-xl px-3.5 py-2.5 inline-flex items-center gap-1.5 w-full">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>{savedNotice}</span>
          </p>
        )}

        {canEdit && (
          <button
            type="button"
            disabled={saving || processing}
            onClick={() => void handleSave()}
            className="w-full h-11 rounded-full bg-white text-black text-sm font-bold hover:bg-neutral-200 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{saving ? 'Saving...' : 'SAVE'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
