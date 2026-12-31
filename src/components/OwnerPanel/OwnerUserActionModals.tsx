import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Lock,
  Palette,
  Search,
  Shield,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALLOWED_TAG_ICONS,
  BUILT_IN_TAG_OPTIONS,
  getReadableTextColor,
  isValidHexColor,
  normalizeHexColor,
  resolveProfileDisplayTag,
  sanitizeCustomTagName,
  TAG_COLOR_PALETTE,
} from '../../lib/displayTags';
import * as ownerApi from '../../services/ownerApi';
import type { BuiltInTagSlug, CustomTagPreset, DisplayTag } from '../../types/flick';
import { ProfileTagBadge, TagIconGlyph } from '../ProfileTagBadge';

const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[14px] bg-[#000000] border-[1.5px] border-white/40 focus:border-white text-xs text-white placeholder:text-[#9E9EA8] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[42px] px-4 rounded-[14px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';
const BTN_OUTLINE =
  'min-h-[42px] px-4 rounded-[14px] bg-[#0B0B0B] border-[1.5px] border-white/60 hover:border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';

export interface OwnerModalUserSummary {
  id: string;
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  is_staff?: boolean | null;
  staff_badge_label?: string | null;
  is_protected_owner?: boolean | null;
  assigned_roles?: Array<{ id: string; name: string; slug?: string; permissions?: Record<string, boolean> }>;
  display_tag_type?: BuiltInTagSlug | null;
  display_tag_label?: string | null;
  display_tag_bg?: string | null;
  display_tag_color?: string | null;
  display_tag_icon?: string | null;
  display_tag_show_icon?: boolean | null;
  display_tag_color_mode?: 'default' | 'custom' | null;
  display_tag_preset_id?: string | null;
  display_tag_custom_bg?: string | null;
  display_tag_custom_text?: string | null;
}

export interface OwnerAssignRoleModalProps {
  user: OwnerModalUserSummary;
  availableRoles: Array<{
    id: string;
    name: string;
    slug?: string;
    description?: string;
    color?: string;
    is_staff_role?: boolean;
    permissions?: Record<string, boolean>;
  }>;
  isOwnerViewer: boolean;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}

export const OwnerAssignRoleModal: React.FC<OwnerAssignRoleModalProps> = ({
  user,
  availableRoles,
  isOwnerViewer,
  onClose,
  onSaved,
}) => {
  const initialRoleIds = useMemo(
    () => (Array.isArray(user.assigned_roles) ? user.assigned_roles.map((r) => r.id).filter(Boolean) : []),
    [user.assigned_roles]
  );

  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>(initialRoleIds);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewRoleId, setPreviewRoleId] = useState<string | null>(
    initialRoleIds[0] ?? availableRoles[0]?.id ?? null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isProtectedOwner, setIsProtectedOwner] = useState(Boolean(user.is_protected_owner));
  const [effectivePerms, setEffectivePerms] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    ownerApi
      .fetchUserEffectivePermissions(user.id)
      .then((res) => {
        if (!active) return;
        setIsProtectedOwner(Boolean(res.isProtectedOwner));
        setEffectivePerms(Array.isArray(res.effectivePermissions) ? res.effectivePermissions : []);
        if (Array.isArray(res.roles) && res.roles.length > 0) {
          setSelectedRoleIds(res.roles.map((r) => r.id));
        }
      })
      .catch(() => {
        // Non-fatal; fallback to card-supplied roles
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const filteredRoles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return availableRoles;
    return availableRoles.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q) ||
        (r.slug || '').toLowerCase().includes(q)
    );
  }, [availableRoles, searchQuery]);

  const previewRole = useMemo(() => {
    if (!previewRoleId) return null;
    return availableRoles.find((r) => r.id === previewRoleId) ?? null;
  }, [availableRoles, previewRoleId]);

  const previewRolePerms = useMemo(() => {
    if (!previewRole?.permissions) return [];
    return Object.entries(previewRole.permissions)
      .filter(([, enabled]) => Boolean(enabled))
      .map(([key]) => key);
  }, [previewRole]);

  const toggleRole = (roleId: string) => {
    setError(null);
    setPreviewRoleId(roleId);
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    );
  };

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await ownerApi.updateUserRoles(user.id, {
        roleIds: selectedRoleIds,
        preserveExplicitStaff: true,
      });
      await onSaved(
        selectedRoleIds.length > 0
          ? `Updated roles for @${user.username || user.display_name || 'user'}.`
          : `Removed assigned roles for @${user.username || user.display_name || 'user'}.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update roles.');
    } finally {
      setBusy(false);
    }
  };

  const currentTag = resolveProfileDisplayTag(user);

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Manage roles for ${user.display_name || user.username || 'user'}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white text-white flex flex-col overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.95)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/20 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-[12px] bg-white text-black flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold uppercase tracking-wider truncate">
                Assign Roles
              </h2>
              <p className="text-[11px] text-[#BDBDBD] truncate">
                Authorization permissions are kept separate from decorative display tags.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close role modal"
            className="w-9 h-9 rounded-[12px] bg-[#151515] border border-white/30 hover:border-white flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Selected User Card */}
          <div className="rounded-[18px] bg-[#111111] border border-white/25 p-3.5 flex items-center gap-3">
            {user.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.display_name || 'User'}
                className="w-11 h-11 rounded-[12px] object-cover border border-white/30 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-[12px] bg-[#1C1C1C] border border-white/30 flex items-center justify-center font-display font-bold text-sm shrink-0">
                {String(user.display_name || user.username || 'U').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-display text-sm font-bold text-white truncate">
                  {user.display_name || 'Player'}
                </p>
                {currentTag && currentTag.type !== 'none' && (
                  <ProfileTagBadge tag={currentTag} compact />
                )}
              </div>
              <p className="text-xs text-[#DADADA] truncate">@{user.username || 'unknown'}</p>
              <p className="font-mono text-[10px] text-[#9E9EA8] truncate">ID: {user.id}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[10px] uppercase tracking-wider text-[#9E9EA8]">Selected</p>
              <p className="font-mono text-sm font-bold text-white">{selectedRoleIds.length}</p>
            </div>
          </div>

          {isProtectedOwner && (
            <div className="rounded-[14px] bg-[#141414] border border-white/45 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-white">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Protected Owner Account</p>
                <p className="text-[#DADADA] text-[11px] mt-0.5">
                  Core owner authorization cannot be stripped or overridden by delegated roles.
                </p>
              </div>
            </div>
          )}

          {/* Current Role Tags & Quick Remove */}
          {selectedRoleIds.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                Assigned Roles ({selectedRoleIds.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {selectedRoleIds.map((rid) => {
                  const found = availableRoles.find((r) => r.id === rid);
                  const label = found?.name ?? rid;
                  return (
                    <span
                      key={rid}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] bg-white text-black text-[11px] font-bold"
                    >
                      <span>{label}</span>
                      <button
                        type="button"
                        onClick={() => toggleRole(rid)}
                        aria-label={`Remove ${label} role`}
                        className="hover:opacity-70 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSelectedRoleIds([])}
                  className="px-2.5 py-1 rounded-[10px] border border-white/30 text-[11px] text-[#DADADA] hover:text-white hover:border-white cursor-pointer"
                >
                  Clear All
                </button>
              </div>
            </div>
          )}

          {/* Search Available Roles */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#9E9EA8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search available roles by name or description..."
                className={`${INPUT_CLS} pl-9`}
              />
            </div>

            {filteredRoles.length === 0 ? (
              <div className="rounded-[16px] bg-[#111111] border border-white/20 p-4 text-center text-xs text-[#BDBDBD]">
                No roles match your search.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {filteredRoles.map((role) => {
                  const selected = selectedRoleIds.includes(role.id);
                  const permCount = role.permissions
                    ? Object.values(role.permissions).filter(Boolean).length
                    : 0;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => toggleRole(role.id)}
                      onMouseEnter={() => setPreviewRoleId(role.id)}
                      className={`text-left rounded-[16px] p-3 border transition cursor-pointer flex items-start justify-between gap-2 ${
                        selected
                          ? 'bg-white text-black border-white'
                          : 'bg-[#111111] text-white border-white/25 hover:border-white/65'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-display text-xs font-bold truncate">
                            {role.name}
                          </span>
                          {role.is_staff_role && (
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-[4px] ${
                                selected ? 'bg-black text-white' : 'bg-white/15 text-white'
                              }`}
                            >
                              Staff
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-[11px] line-clamp-1 ${
                            selected ? 'text-black/70' : 'text-[#BDBDBD]'
                          }`}
                        >
                          {role.description || `${permCount} active permission(s)`}
                        </p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-[6px] border flex items-center justify-center shrink-0 mt-0.5 ${
                          selected
                            ? 'bg-black border-black text-white'
                            : 'border-white/40 text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Permission Preview */}
          <div className="rounded-[16px] bg-[#111111] border border-white/25 p-3.5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
              {previewRole
                ? `Permission Preview — ${previewRole.name} (${previewRolePerms.length})`
                : `Current Effective Permissions (${effectivePerms.length})`}
            </p>
            {(previewRole ? previewRolePerms : effectivePerms).length === 0 ? (
              <p className="text-[11px] text-[#9E9EA8]">
                No explicit RBAC permissions enabled for this selection.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {(previewRole ? previewRolePerms : effectivePerms).map((perm) => (
                  <span
                    key={perm}
                    className="px-2 py-0.5 rounded-[6px] bg-black border border-white/20 font-mono text-[10px] text-[#E5E5E5]"
                  >
                    {perm}
                  </span>
                ))}
              </div>
            )}
          </div>

          {!isOwnerViewer && (
            <p className="text-[11px] text-[#9E9EA8]">
              Note: Server-side authorization enforces role hierarchy restrictions on save.
            </p>
          )}

          {error && (
            <div className="rounded-[14px] bg-[#181818] border border-white/60 px-3.5 py-2.5 text-xs text-white">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/20 flex items-center justify-end gap-2 shrink-0 bg-[#080808]">
          <button type="button" disabled={busy} onClick={onClose} className={BTN_OUTLINE}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || (isProtectedOwner && !isOwnerViewer)}
            onClick={() => void handleConfirm()}
            className={BTN_PRIMARY}
          >
            {busy ? 'Saving…' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface OwnerAssignTagModalProps {
  user: OwnerModalUserSummary;
  savedPresets: CustomTagPreset[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
  onPresetsChanged?: () => Promise<void> | void;
}

const TEXT_COLOR_PRESETS = ['#FFFFFF', '#0B0B0B', '#E5E7EB', '#FEF08A', '#BBF7D0', '#BFDBFE'];

export const OwnerAssignTagModal: React.FC<OwnerAssignTagModalProps> = ({
  user,
  savedPresets,
  onClose,
  onSaved,
  onPresetsChanged,
}) => {
  const initialType: BuiltInTagSlug = (user.display_tag_type as BuiltInTagSlug) || 'none';
  const initialOpt = BUILT_IN_TAG_OPTIONS.find((o) => o.slug === initialType);
  const initialColorMode: 'default' | 'custom' =
    user.display_tag_color_mode === 'custom' || initialType === 'custom'
      ? 'custom'
      : 'default';
  const initialBg = normalizeHexColor(
    (initialColorMode === 'custom' ? user.display_tag_custom_bg : null) ||
      user.display_tag_bg ||
      initialOpt?.defaultBg,
    '#2563EB'
  );
  const initialTextAuto = !user.display_tag_custom_text && !user.display_tag_color;
  const initialText = initialTextAuto
    ? getReadableTextColor(initialBg)
    : normalizeHexColor(
        user.display_tag_custom_text || user.display_tag_color,
        getReadableTextColor(initialBg)
      );

  const [selectedType, setSelectedType] = useState<BuiltInTagSlug>(initialType);
  const [colorMode, setColorMode] = useState<'default' | 'custom'>(initialColorMode);
  const [tagName, setTagName] = useState(user.display_tag_label ?? '');
  const [bgColor, setBgColor] = useState(initialBg);
  const [bgHexInput, setBgHexInput] = useState(initialBg);
  const [autoTextColor, setAutoTextColor] = useState(initialTextAuto);
  const [textColor, setTextColor] = useState(initialText);
  const [textHexInput, setTextHexInput] = useState(initialText);
  const [iconKey, setIconKey] = useState<string | null>(
    user.display_tag_icon ?? initialOpt?.defaultIcon ?? 'star'
  );
  const [showIcon, setShowIcon] = useState(user.display_tag_show_icon !== false);
  const [saveAsPreset, setSaveAsPreset] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(
    user.display_tag_preset_id ?? null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const activePresetOption = useMemo(
    () => BUILT_IN_TAG_OPTIONS.find((opt) => opt.slug === selectedType) ?? null,
    [selectedType]
  );
  const activeSavedPreset = useMemo(
    () => savedPresets.find((p) => p.id === editingPresetId) ?? null,
    [savedPresets, editingPresetId]
  );

  const defaultBgForSelection =
    activeSavedPreset?.bg_color
      ? normalizeHexColor(activeSavedPreset.bg_color, '#2563EB')
      : activePresetOption?.defaultBg || '#2563EB';
  const defaultTextForSelection =
    activeSavedPreset?.text_color
      ? normalizeHexColor(activeSavedPreset.text_color, getReadableTextColor(defaultBgForSelection))
      : activePresetOption?.defaultText || getReadableTextColor(defaultBgForSelection);

  const effectiveBgColor = colorMode === 'custom' ? bgColor : defaultBgForSelection;
  const effectiveTextColor =
    colorMode === 'custom'
      ? autoTextColor
        ? getReadableTextColor(effectiveBgColor)
        : textColor
      : defaultTextForSelection;

  const selectBuiltIn = (slug: BuiltInTagSlug) => {
    setError(null);
    setEditingPresetId(null);
    setSelectedType(slug);
    if (slug === 'custom') {
      setColorMode('custom');
      if (!tagName.trim()) setTagName(user.display_tag_label || '');
      return;
    }
    const preset = BUILT_IN_TAG_OPTIONS.find((opt) => opt.slug === slug);
    if (preset) {
      setColorMode('default');
      setTagName(slug === 'none' ? '' : preset.label);
      setBgColor(preset.defaultBg);
      setBgHexInput(preset.defaultBg);
      setAutoTextColor(true);
      const readable = getReadableTextColor(preset.defaultBg);
      setTextColor(readable);
      setTextHexInput(readable);
      setIconKey(preset.defaultIcon);
      setShowIcon(Boolean(preset.defaultIcon));
    }
  };

  const applySavedPreset = (preset: CustomTagPreset) => {
    setError(null);
    setEditingPresetId(preset.id);
    setSelectedType('custom');
    setColorMode('default');
    setTagName(preset.name);
    const nextBg = normalizeHexColor(preset.bg_color, '#2563EB');
    setBgColor(nextBg);
    setBgHexInput(nextBg);
    const nextTxt = preset.text_color
      ? normalizeHexColor(preset.text_color, getReadableTextColor(nextBg))
      : getReadableTextColor(nextBg);
    setAutoTextColor(!preset.text_color);
    setTextColor(nextTxt);
    setTextHexInput(nextTxt);
    setIconKey(preset.icon_key ?? 'star');
    setShowIcon(preset.show_icon !== false);
  };

  const handleResetToDefaultColor = () => {
    setError(null);
    setColorMode('default');
    setBgColor(defaultBgForSelection);
    setBgHexInput(defaultBgForSelection);
    setAutoTextColor(true);
    setTextColor(defaultTextForSelection);
    setTextHexInput(defaultTextForSelection);
  };

  const previewTag: DisplayTag = useMemo(() => {
    if (selectedType === 'none') {
      return {
        type: 'none',
        label: '',
        bgColor: '#27272A',
        textColor: '#FFFFFF',
        iconKey: null,
        showIcon: false,
      };
    }
    const label =
      selectedType === 'custom'
        ? tagName.trim() || 'Custom Tag'
        : activePresetOption?.label || tagName.trim() || 'Tag';
    return {
      type: selectedType,
      label,
      bgColor: effectiveBgColor,
      textColor: effectiveTextColor,
      iconKey: showIcon ? iconKey : null,
      showIcon: Boolean(showIcon && iconKey),
      colorMode,
    };
  }, [
    selectedType,
    tagName,
    activePresetOption,
    effectiveBgColor,
    effectiveTextColor,
    iconKey,
    showIcon,
    colorMode,
  ]);

  const handleSaveTag = async () => {
    if (busy) return;
    setError(null);

    const cleanedRes = selectedType === 'custom' ? sanitizeCustomTagName(tagName) : null;
    if (selectedType === 'custom') {
      if (!cleanedRes || !cleanedRes.valid) {
        setError(cleanedRes?.error || 'Please enter a valid custom tag name (2–24 characters).');
        return;
      }
    }
    if (selectedType !== 'none' && colorMode === 'custom') {
      if (!isValidHexColor(bgColor)) {
        setError('Background color must be a valid 6-digit HEX code (e.g., #2563EB).');
        return;
      }
      if (!autoTextColor && !isValidHexColor(textColor)) {
        setError('Text color must be a valid 6-digit HEX code (e.g., #FFFFFF).');
        return;
      }
    }

    setBusy(true);
    try {
      if (selectedType === 'custom' && saveAsPreset && cleanedRes?.valid) {
        if (editingPresetId) {
          await ownerApi.updateOwnerCustomTag(editingPresetId, {
            name: cleanedRes.value,
            bgColor: effectiveBgColor,
            iconKey: showIcon ? iconKey : null,
            showIcon,
          });
        } else {
          await ownerApi.createOwnerCustomTag({
            name: cleanedRes.value,
            bgColor: effectiveBgColor,
            iconKey: showIcon ? iconKey : null,
            showIcon,
          });
        }
        await onPresetsChanged?.();
      }

      await ownerApi.assignUserDisplayTag(user.id, {
        type: selectedType,
        label: selectedType === 'custom' && cleanedRes?.valid ? cleanedRes.value : null,
        bgColor: selectedType === 'none' ? null : effectiveBgColor,
        textColor:
          selectedType === 'none'
            ? null
            : colorMode === 'custom' && !autoTextColor
            ? textColor
            : effectiveTextColor,
        iconKey: selectedType === 'none' ? null : showIcon ? iconKey : null,
        showIcon: selectedType === 'none' ? false : showIcon,
        colorMode: selectedType === 'none' ? 'default' : colorMode,
        presetId: editingPresetId,
      });

      await onSaved(
        selectedType === 'none'
          ? `Removed display tag from @${user.username || user.display_name || 'user'}.`
          : `Saved display tag for @${user.username || user.display_name || 'user'}.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save tag.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTag = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await ownerApi.assignUserDisplayTag(user.id, {
        type: 'none',
        label: null,
        bgColor: null,
        textColor: null,
        iconKey: null,
        showIcon: false,
        colorMode: 'default',
      });
      await onSaved(`Removed display tag from @${user.username || user.display_name || 'user'}.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove tag.');
    } finally {
      setBusy(false);
    }
  };

  const fullPalette = TAG_COLOR_PALETTE;

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Manage display tag for ${user.display_name || user.username || 'user'}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white text-white flex flex-col overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.95)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/20 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-[12px] bg-white text-black flex items-center justify-center shrink-0">
              <Tag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold uppercase tracking-wider truncate">
                Custom Tag &amp; Badge
              </h2>
              <p className="text-[11px] text-[#BDBDBD] truncate">
                Decorative badge displayed beside @{user.username || 'user'} across chats &amp; profiles.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close tag modal"
            className="w-9 h-9 rounded-[12px] bg-[#151515] border border-white/30 hover:border-white flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Live Preview (Dark & Light surface) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-[16px] bg-[#000000] border border-white/25 p-3 space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-[#9E9EA8]">Dark Preview</p>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display text-xs font-bold text-white">
                  {user.display_name || user.username || 'Player'}
                </span>
                {previewTag.type !== 'none' ? (
                  <ProfileTagBadge tag={previewTag} compact />
                ) : (
                  <span className="text-[10px] text-[#9E9EA8]">(No tag)</span>
                )}
              </div>
            </div>
            <div className="rounded-[16px] bg-[#F5F5F7] border border-black/15 p-3 space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-[#555555]">Light Preview</p>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display text-xs font-bold text-[#0A0A0A]">
                  {user.display_name || user.username || 'Player'}
                </span>
                {previewTag.type !== 'none' ? (
                  <ProfileTagBadge tag={previewTag} compact />
                ) : (
                  <span className="text-[10px] text-[#666666]">(No tag)</span>
                )}
              </div>
            </div>
          </div>

          {/* Built-in Options */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
              Tag Type
            </p>
            <div className="flex flex-wrap gap-1.5">
              {BUILT_IN_TAG_OPTIONS.map((opt) => {
                const active = selectedType === opt.slug;
                return (
                  <button
                    key={opt.slug}
                    type="button"
                    onClick={() => selectBuiltIn(opt.slug)}
                    className={`px-3 py-1.5 rounded-[10px] text-[11px] font-bold border transition cursor-pointer ${
                      active
                        ? 'bg-white text-black border-white'
                        : 'bg-[#111111] text-white border-white/25 hover:border-white/65'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Saved Custom Presets */}
          {savedPresets.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                Saved Custom Presets
              </p>
              <div className="flex flex-wrap gap-2">
                {savedPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applySavedPreset(preset)}
                    className={`rounded-[10px] p-1 border transition cursor-pointer ${
                      editingPresetId === preset.id
                        ? 'border-white bg-white/15'
                        : 'border-white/20 hover:border-white/55 bg-[#111111]'
                    }`}
                  >
                    <ProfileTagBadge
                      tag={{
                        type: 'custom',
                        label: preset.name,
                        bgColor: preset.bg_color,
                        textColor: preset.text_color || getReadableTextColor(preset.bg_color),
                        iconKey: preset.icon_key,
                        showIcon: preset.show_icon !== false,
                      }}
                      compact
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Background Color Mode (Available for EVERY selected tag) */}
          {selectedType !== 'none' && (
            <div className="rounded-[18px] bg-[#111111] border border-white/25 p-4 space-y-4">
              {selectedType === 'custom' && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA] block">
                    Tag Name
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={tagName}
                    onChange={(e) => {
                      setTagName(e.target.value);
                      setError(null);
                    }}
                    placeholder="Enter custom tag name (e.g., Pro Builder)"
                    className={INPUT_CLS}
                  />
                </div>
              )}

              {/* Default vs Custom Background Toggle */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA] flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    Tag Background Mode
                  </span>
                  {colorMode === 'custom' && (
                    <button
                      type="button"
                      onClick={handleResetToDefaultColor}
                      className="px-2.5 py-1 rounded-[8px] text-[10px] font-bold border border-white/35 bg-black text-white hover:bg-white/10 cursor-pointer"
                    >
                      Reset to Default
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleResetToDefaultColor}
                    className={`min-h-[40px] px-3 rounded-[12px] text-[11px] font-bold border transition cursor-pointer ${
                      colorMode === 'default'
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-white border-white/25 hover:border-white/60'
                    }`}
                  >
                    Default Background
                  </button>
                  <button
                    type="button"
                    onClick={() => setColorMode('custom')}
                    className={`min-h-[40px] px-3 rounded-[12px] text-[11px] font-bold border transition cursor-pointer ${
                      colorMode === 'custom'
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-white border-white/25 hover:border-white/60'
                    }`}
                  >
                    Custom Background Color
                  </button>
                </div>
                <p className="text-[10px] text-[#9E9EA8]">
                  Changes only this user&apos;s tag appearance. Other users keep the default tag color.
                </p>
              </div>

              {colorMode === 'custom' && (
                <>
                  {/* Background Color */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                        Background Color
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label="Pick tag background color"
                          value={bgColor}
                          onChange={(e) => {
                            const v = e.target.value.toUpperCase();
                            setBgColor(v);
                            setBgHexInput(v);
                          }}
                          className="w-8 h-8 rounded-[8px] border border-white/30 bg-transparent cursor-pointer"
                        />
                        <input
                          type="text"
                          value={bgHexInput}
                          maxLength={7}
                          onChange={(e) => {
                            const v = e.target.value.toUpperCase();
                            setBgHexInput(v);
                            if (isValidHexColor(v)) setBgColor(v);
                          }}
                          aria-label="Background HEX color"
                          className="w-24 min-h-[34px] px-2.5 rounded-[10px] bg-black border border-white/40 font-mono text-[11px] text-white"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {fullPalette.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.name}
                          aria-label={`Set background ${sw.name}`}
                          onClick={() => {
                            setBgColor(sw.hex);
                            setBgHexInput(sw.hex);
                          }}
                          style={{ backgroundColor: sw.hex }}
                          className={`w-7 h-7 rounded-[8px] border-2 cursor-pointer transition ${
                            bgColor.toUpperCase() === sw.hex.toUpperCase()
                              ? 'border-white scale-105'
                              : 'border-white/20 hover:border-white/70'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Text Color */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                        Text Color
                      </span>
                      <button
                        type="button"
                        onClick={() => setAutoTextColor((v) => !v)}
                        className={`px-2.5 py-1 rounded-[8px] text-[10px] font-bold border cursor-pointer ${
                          autoTextColor
                            ? 'bg-white text-black border-white'
                            : 'bg-black text-white border-white/35'
                        }`}
                      >
                        {autoTextColor ? 'Auto Contrast: ON' : 'Custom HEX'}
                      </button>
                    </div>
                    {!autoTextColor && (
                      <div className="flex flex-wrap items-center gap-2">
                        {TEXT_COLOR_PRESETS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            aria-label={`Set text color ${hex}`}
                            onClick={() => {
                              setTextColor(hex);
                              setTextHexInput(hex);
                            }}
                            style={{ backgroundColor: hex }}
                            className={`w-6 h-6 rounded-[6px] border-2 cursor-pointer ${
                              textColor.toUpperCase() === hex.toUpperCase()
                                ? 'border-white scale-105'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Pick custom text color"
                          value={textColor}
                          onChange={(e) => {
                            const v = e.target.value.toUpperCase();
                            setTextColor(v);
                            setTextHexInput(v);
                          }}
                          className="w-7 h-7 rounded-[6px] border border-white/30 bg-transparent cursor-pointer"
                        />
                        <input
                          type="text"
                          value={textHexInput}
                          maxLength={7}
                          onChange={(e) => {
                            const v = e.target.value.toUpperCase();
                            setTextHexInput(v);
                            if (isValidHexColor(v)) setTextColor(v);
                          }}
                          aria-label="Text HEX color"
                          className="w-24 min-h-[32px] px-2 rounded-[8px] bg-black border border-white/40 font-mono text-[11px] text-white"
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Icon Toggle & Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Tag Icon
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowIcon((v) => !v)}
                    className="px-2.5 py-1 rounded-[8px] bg-black border border-white/35 text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    {showIcon ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    {showIcon ? 'Shown' : 'Hidden'}
                  </button>
                </div>
                {showIcon && (
                  <div className="flex flex-wrap gap-1.5">
                    {ALLOWED_TAG_ICONS.map((ic) => (
                      <button
                        key={ic.key}
                        type="button"
                        title={ic.label}
                        aria-label={ic.label}
                        onClick={() => setIconKey(ic.key)}
                        className={`w-9 h-9 rounded-[10px] border flex items-center justify-center cursor-pointer transition ${
                          iconKey === ic.key
                            ? 'bg-white text-black border-white'
                            : 'bg-black text-white border-white/25 hover:border-white/70'
                        }`}
                      >
                        <TagIconGlyph iconKey={ic.key} className="w-4 h-4" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {selectedType === 'custom' && (
                <label className="flex items-center gap-2 text-xs text-[#DADADA] cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={saveAsPreset}
                    onChange={(e) => setSaveAsPreset(e.target.checked)}
                    className="accent-white w-4 h-4"
                  />
                  <span>
                    {editingPresetId
                      ? 'Also update the selected saved preset'
                      : 'Also save as a reusable custom tag preset'}
                  </span>
                </label>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-[14px] bg-[#181818] border border-white/60 px-3.5 py-2.5 text-xs text-white">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/20 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#080808]">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRemoveTag()}
            className={BTN_OUTLINE}
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove Tag
          </button>
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy} onClick={onClose} className={BTN_OUTLINE}>
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveTag()}
              className={BTN_PRIMARY}
            >
              {busy ? 'Saving…' : 'Save Tag'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
