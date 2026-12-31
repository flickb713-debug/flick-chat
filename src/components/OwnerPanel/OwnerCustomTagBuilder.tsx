import React, { useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALLOWED_TAG_ICONS,
  DEFAULT_CUSTOM_TAG_BG,
  getReadableTextColor,
  isValidHexColor,
  normalizeHexColor,
  sanitizeCustomTagName,
  TAG_COLOR_PALETTE,
} from '../../lib/displayTags';
import * as ownerApi from '../../services/ownerApi';
import type { CustomTagPreset, DisplayTag } from '../../types/flick';
import { ProfileTagBadge, TagIconGlyph } from '../ProfileTagBadge';

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/35 p-3.5';
const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[14px] bg-[#000000] border-[1.5px] border-white/55 focus:border-white text-xs text-white placeholder:text-[#9E9EA8] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[40px] px-4 rounded-[14px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';
const BTN_OUTLINE =
  'min-h-[40px] px-4 rounded-[14px] bg-[#0B0B0B] border-[1.5px] border-white/75 hover:border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';

export interface CustomTagDraftValue {
  id?: string;
  name: string;
  bgColor: string;
  iconKey: string | null;
  showIcon: boolean;
}

interface OwnerCustomTagEditorProps {
  initialValue?: Partial<CustomTagDraftValue>;
  previewUsername?: string;
  submitLabel?: string;
  onSave: (draft: { name: string; bgColor: string; iconKey: string | null; showIcon: boolean }) => Promise<void> | void;
  onCancel?: () => void;
  busy?: boolean;
}

export const OwnerCustomTagEditor: React.FC<OwnerCustomTagEditorProps> = ({
  initialValue,
  previewUsername = 'FlickPlayer',
  submitLabel = 'Save Tag',
  onSave,
  onCancel,
  busy = false,
}) => {
  const [name, setName] = useState(initialValue?.name ?? '');
  const [bgColor, setBgColor] = useState(
    normalizeHexColor(initialValue?.bgColor, DEFAULT_CUSTOM_TAG_BG)
  );
  const [hexInput, setHexInput] = useState(
    normalizeHexColor(initialValue?.bgColor, DEFAULT_CUSTOM_TAG_BG)
  );
  const [iconKey, setIconKey] = useState<string | null>(initialValue?.iconKey ?? 'star');
  const [showIcon, setShowIcon] = useState(initialValue?.showIcon !== false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const nextBg = normalizeHexColor(initialValue?.bgColor, DEFAULT_CUSTOM_TAG_BG);
    setName(initialValue?.name ?? '');
    setBgColor(nextBg);
    setHexInput(nextBg);
    setIconKey(initialValue?.iconKey ?? 'star');
    setShowIcon(initialValue?.showIcon !== false);
    setErrorMsg(null);
  }, [initialValue?.id, initialValue?.name, initialValue?.bgColor, initialValue?.iconKey, initialValue?.showIcon]);

  const readableText = getReadableTextColor(bgColor);
  const previewTag: DisplayTag = {
    type: 'custom',
    label: name.trim() || 'Custom Tag',
    bgColor,
    textColor: readableText,
    iconKey,
    showIcon,
  };

  const handleHexChange = (raw: string) => {
    setHexInput(raw.toUpperCase());
    if (isValidHexColor(raw)) {
      setBgColor(normalizeHexColor(raw));
      setErrorMsg(null);
    }
  };

  const handleSave = async () => {
    setErrorMsg(null);
    const check = sanitizeCustomTagName(name);
    if (!check.valid) {
      setErrorMsg(check.error || 'Enter a valid tag name (2–24 characters).');
      return;
    }
    if (!isValidHexColor(bgColor)) {
      setErrorMsg('Background color must be a valid #RRGGBB HEX value.');
      return;
    }
    await onSave({
      name: check.value,
      bgColor: normalizeHexColor(bgColor),
      iconKey: iconKey || 'star',
      showIcon,
    });
  };

  return (
    <div className="space-y-4" data-testid="custom-tag-editor">
      {/* A. Tag Name */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
            Tag Name
          </label>
          <span className="font-mono text-[10px] text-[#9E9EA8] tabular-nums">
            {name.trim().length}/24
          </span>
        </div>
        <input
          value={name}
          maxLength={24}
          onChange={(e) => {
            setName(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder="Enter custom tag name (e.g. Pro Gamer)"
          className={INPUT_CLS}
        />
      </div>

      {/* B. Tag Background Color */}
      <div className={`${INNER_CARD} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-white" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-white">
              Background Color
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setBgColor(DEFAULT_CUSTOM_TAG_BG);
              setHexInput(DEFAULT_CUSTOM_TAG_BG);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] border border-white/30 text-[10px] font-semibold text-[#DADADA] hover:text-white hover:border-white cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset Color
          </button>
        </div>

        <div className="grid grid-cols-6 sm:grid-cols-9 gap-2">
          {TAG_COLOR_PALETTE.map((swatch) => {
            const selected = bgColor.toUpperCase() === swatch.hex.toUpperCase();
            return (
              <button
                key={swatch.hex}
                type="button"
                title={`${swatch.name} (${swatch.hex})`}
                aria-label={`${swatch.name} ${swatch.hex}`}
                onClick={() => {
                  setBgColor(swatch.hex);
                  setHexInput(swatch.hex);
                }}
                className={`h-8 rounded-[8px] border-2 transition cursor-pointer relative ${
                  selected ? 'border-white scale-105' : 'border-white/25 hover:border-white/70'
                }`}
                style={{ backgroundColor: swatch.hex }}
              >
                {selected && (
                  <Check
                    className="w-3.5 h-3.5 mx-auto"
                    style={{ color: getReadableTextColor(swatch.hex) }}
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="color"
            value={isValidHexColor(bgColor) ? bgColor : DEFAULT_CUSTOM_TAG_BG}
            onChange={(e) => {
              const next = normalizeHexColor(e.target.value);
              setBgColor(next);
              setHexInput(next);
            }}
            aria-label="Pick custom color"
            className="w-11 h-10 rounded-[10px] border border-white/40 bg-transparent cursor-pointer shrink-0"
          />
          <input
            value={hexInput}
            maxLength={7}
            onChange={(e) => handleHexChange(e.target.value)}
            placeholder="#DC2626"
            aria-label="Custom HEX color input"
            className={`${INPUT_CLS} max-w-[140px] font-mono uppercase`}
          />
          <div className="flex items-center gap-2 text-[11px] text-[#BDBDBD]">
            <span
              className="w-6 h-6 rounded-[6px] border border-white/30 inline-block shrink-0"
              style={{ backgroundColor: bgColor }}
            />
            <span className="font-mono">{bgColor}</span>
            <span>· Text: {readableText === '#0B0B0B' ? 'Dark' : 'White'}</span>
          </div>
        </div>
      </div>

      {/* C. Tag Icon Selector & Visibility */}
      <div className={`${INNER_CARD} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-white" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-white">
              Tag Icon
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowIcon((v) => !v)}
              className={`px-3 py-1.5 rounded-[10px] border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                showIcon
                  ? 'bg-white text-black border-white'
                  : 'bg-[#000000] text-[#DADADA] border-white/35'
              }`}
            >
              {showIcon ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {showIcon ? 'Show Icon' : 'Icon Hidden'}
            </button>
            <button
              type="button"
              onClick={() => setIconPickerOpen((v) => !v)}
              className="px-3 py-1.5 rounded-[10px] bg-[#000000] border border-white/55 text-[11px] font-semibold text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <TagIconGlyph iconKey={iconKey || 'star'} className="w-3.5 h-3.5" />
              {iconPickerOpen ? 'Close Icons' : 'Choose Icon'}
            </button>
          </div>
        </div>

        {iconPickerOpen && (
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
            {ALLOWED_TAG_ICONS.map((opt) => {
              const selected = showIcon && iconKey === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setIconKey(opt.key);
                    setShowIcon(true);
                  }}
                  className={`px-2 py-2 rounded-[10px] border text-[10px] font-semibold flex flex-col items-center gap-1 cursor-pointer transition ${
                    selected
                      ? 'bg-white text-black border-white'
                      : 'bg-[#000000] text-[#DADADA] border-white/25 hover:border-white/60'
                  }`}
                >
                  <TagIconGlyph iconKey={opt.key} className="w-4 h-4" />
                  <span className="truncate max-w-full">{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* D. Live Username Preview (Dark & Light Surfaces) */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
          Live Preview (Dark &amp; Light Surfaces)
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-[14px] bg-[#0B0B0B] border border-white/25 px-4 py-3 flex items-center gap-2">
            <span className="text-sm font-bold text-white truncate">{previewUsername}</span>
            <ProfileTagBadge tag={previewTag} skipIfStaffShown={false} />
            <span className="ml-auto text-[10px] uppercase font-mono text-[#8F8F8F]">Dark</span>
          </div>
          <div className="rounded-[14px] bg-[#FFFFFF] border border-black/15 px-4 py-3 flex items-center gap-2">
            <span className="text-sm font-bold text-[#0B0B0B] truncate">{previewUsername}</span>
            <ProfileTagBadge tag={previewTag} skipIfStaffShown={false} />
            <span className="ml-auto text-[10px] uppercase font-mono text-[#666666]">Light</span>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-[14px] border border-white bg-[#181818] px-3.5 py-2.5 text-xs text-white">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-white/15">
        {onCancel && (
          <button type="button" onClick={onCancel} className={BTN_OUTLINE}>
            Cancel
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
          className={BTN_PRIMARY}
        >
          <Check className="w-4 h-4" />
          {busy ? 'Saving...' : submitLabel}
        </button>
      </div>
    </div>
  );
};

interface OwnerCustomTagsManagerSectionProps {
  tags: CustomTagPreset[];
  loading: boolean;
  canManage: boolean;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
  onConfirmDialog: (dialog: {
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }) => void;
}

export const OwnerCustomTagsManagerSection: React.FC<OwnerCustomTagsManagerSectionProps> = ({
  tags,
  loading,
  canManage,
  onReload,
  onToast,
  onError,
  onConfirmDialog,
}) => {
  const [editing, setEditing] = useState<CustomTagDraftValue | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold uppercase">Custom Tag Builder</h2>
          <p className="text-xs text-[#DADADA]">
            Create reusable decorative tags with custom name, HEX background color, and icon. Decorative tags never grant permissions.
          </p>
        </div>
        {canManage && !editing && (
          <button
            type="button"
            onClick={() =>
              setEditing({
                name: '',
                bgColor: DEFAULT_CUSTOM_TAG_BG,
                iconKey: 'star',
                showIcon: true,
              })
            }
            className={BTN_PRIMARY}
          >
            <Plus className="w-4 h-4" /> New Custom Tag
          </button>
        )}
      </div>

      {editing && (
        <div className={`${CARD} space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold uppercase">
              {editing.id ? `Edit Tag — ${editing.name}` : 'Create Custom Tag'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              aria-label="Close custom tag editor"
              className="w-8 h-8 rounded-[10px] border border-white/35 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <OwnerCustomTagEditor
            initialValue={editing}
            submitLabel={editing.id ? 'Update Tag' : 'Save Custom Tag'}
            busy={busy}
            onCancel={() => setEditing(null)}
            onSave={async (draft) => {
              setBusy(true);
              try {
                if (editing.id) {
                  await ownerApi.updateOwnerCustomTag(editing.id, draft);
                  onToast('Custom tag updated.');
                } else {
                  await ownerApi.createOwnerCustomTag(draft);
                  onToast('Custom tag created.');
                }
                setEditing(null);
                await onReload();
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Unable to save custom tag.');
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>
      )}

      {loading && tags.length === 0 ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-[18px] border border-white/20 fc-skeleton" />
          ))}
        </div>
      ) : tags.length === 0 ? (
        <div className={`${CARD} text-center text-xs text-[#DADADA] py-8`}>
          No custom tag presets saved yet. Click <strong>New Custom Tag</strong> to build one.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {tags.map((tag) => {
            const resolved: DisplayTag = {
              type: 'custom',
              label: tag.name,
              bgColor: tag.bg_color,
              textColor: tag.text_color,
              iconKey: tag.icon_key,
              showIcon: tag.show_icon,
            };
            return (
              <div key={tag.id} className={`${CARD} space-y-3`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ProfileTagBadge tag={resolved} skipIfStaffShown={false} />
                      <span className="font-mono text-[10px] text-[#BDBDBD]">{tag.bg_color}</span>
                    </div>
                    <p className="text-[11px] text-[#DADADA]">
                      Icon: {tag.show_icon ? tag.icon_key || 'none' : 'hidden'}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            id: tag.id,
                            name: tag.name,
                            bgColor: tag.bg_color,
                            iconKey: tag.icon_key,
                            showIcon: tag.show_icon,
                          })
                        }
                        className={BTN_OUTLINE}
                        aria-label={`Edit ${tag.name}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onConfirmDialog({
                            title: 'Delete Custom Tag',
                            message: `Delete custom tag preset "${tag.name}"?`,
                            confirmLabel: 'Delete',
                            onConfirm: async () => {
                              await ownerApi.deleteOwnerCustomTag(tag.id);
                              onToast('Custom tag deleted.');
                              await onReload();
                            },
                          })
                        }
                        className={BTN_OUTLINE}
                        aria-label={`Delete ${tag.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
