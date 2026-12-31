import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Pipette,
  Shield,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { CompactHexColorPicker } from './CompactHexColorPicker';
import { PermissionsEditor } from './PermissionsEditor';
import { processImageAsset, validateImageFileForProcessing } from '../lib/imageProcessing';
import {
  PERMISSION_CATALOG,
  ROLE_TEMPLATES,
  isValidHexColor,
  normalizeHexColor,
  type CanonicalPermissionKey,
  type RoleTemplateDef,
} from '../lib/rolePermissions';
import { isSafeMediaUrl } from '../lib/validation';
import * as api from '../services/flickApi';
import type { GroupPermissions } from '../types/flick';

export interface RoleWizardSubmitPayload {
  name: string;
  color: string;
  icon_emoji: string | null;
  icon_url?: string | null;
  display_separately: boolean;
  allow_mention: boolean;
  permissions: Partial<GroupPermissions>;
}

const QUICK_COLOR_SWATCHES = ['#FFFFFF', '#FF2829', '#3B82F6', '#10B981', '#D97706', '#A855F7'];
const BOOSTER_EMOJI_OPTIONS = ['⚡', '👑', '💎', '🔥', '🛡️', '🎯', '🌟', '🎮', '🦋', '🍀'];

const BOOSTER_SAFE_KEYS = new Set<string>([
  'view_channels',
  'send_messages',
  'read_messages',
  'edit_messages',
  'attach_files',
  'embed_links',
  'add_reactions',
  'use_emojis',
  'connect_voice',
  'speak_voice',
  'change_nicknames',
  'invite_members',
]);

export const RoleCreationWizard: React.FC<{
  open: boolean;
  mode?: 'standard' | 'booster';
  groupId?: string;
  onClose: () => void;
  onSubmit: (payload: RoleWizardSubmitPayload) => Promise<void>;
}> = ({ open, mode = 'standard', groupId, onClose, onSubmit }) => {
  // Step 1: Role Identity (Name, Emoji/Custom Icon for Booster, Color, HEX Code, Color Picker, Custom Permissions ->, Display Separately, Mention)
  // Step 2: Role Templates (Member, Moderation, Staff, Owner + Select / Skip)
  // Step 3: Custom Permissions Editor (28 permissions in 5 categories)
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#FFFFFF');
  const [hexDraft, setHexDraft] = useState('#FFFFFF');
  const [colorDropdownOpen, setColorDropdownOpen] = useState(mode === 'standard');
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [iconEmoji, setIconEmoji] = useState(mode === 'booster' ? '⚡' : '');
  const [iconUrl, setIconUrl] = useState<string | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [displaySeparately, setDisplaySeparately] = useState(false);
  const [allowMention, setAllowMention] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<Partial<GroupPermissions>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isBooster = mode === 'booster';

  const boosterLockedKeys = React.useMemo(() => {
    if (!isBooster) return undefined;
    const map: Partial<Record<CanonicalPermissionKey, string>> = {};
    for (const def of PERMISSION_CATALOG) {
      if (!BOOSTER_SAFE_KEYS.has(def.key)) {
        map[def.key] = 'Privileged';
      }
    }
    return map;
  }, [isBooster]);

  if (!open) return null;

  const resetAndClose = () => {
    setStep(1);
    setName('');
    setColor('#FFFFFF');
    setHexDraft('#FFFFFF');
    setColorDropdownOpen(!isBooster);
    setColorPickerOpen(false);
    setIconEmoji(isBooster ? '⚡' : '');
    setIconUrl(null);
    setUploadingIcon(false);
    setDisplaySeparately(false);
    setAllowMention(true);
    setSelectedTemplateId(null);
    setPermissions({});
    setError(null);
    onClose();
  };

  const applyColor = (hex: string) => {
    const clean = normalizeHexColor(hex, '#FFFFFF');
    setColor(clean);
    setHexDraft(clean);
  };

  const handleHexInput = (raw: string) => {
    const prefixed = raw.startsWith('#') ? raw : `#${raw}`;
    const trimmed = prefixed.slice(0, 7).toUpperCase();
    setHexDraft(trimmed);
    if (isValidHexColor(trimmed)) {
      setColor(trimmed);
    }
  };

  const handleNextStep1 = () => {
    if (name.trim().length < 2) {
      setError('Enter a role name (at least 2 characters).');
      return;
    }
    setError(null);
    setStep(isBooster ? 3 : 2);
  };

  const handleSelectTemplate = (template: RoleTemplateDef) => {
    setSelectedTemplateId(template.id);
    setPermissions({ ...template.permissions });
    setError(null);
    setStep(3);
  };

  const handleSkipTemplate = () => {
    setSelectedTemplateId(null);
    setPermissions({});
    setError(null);
    setStep(3);
  };

  const handleUploadBoosterCustomIcon = async (file: File) => {
    if (!groupId) {
      setError('Select a server before uploading a booster icon.');
      return;
    }
    const valid = validateImageFileForProcessing(file, 2 * 1024 * 1024);
    if (!valid.ok) {
      setError(valid.error);
      return;
    }
    setUploadingIcon(true);
    setError(null);
    try {
      const processed = await processImageAsset(file, 'server_icon');
      const uploaded = await api.uploadBoosterRoleIcon(groupId, {
        dataUrl: processed.processedDataUrl,
      });
      setIconUrl(uploaded.iconUrl);
      setIconEmoji('');
    } catch (err) {
      setError(api.extractApiErrorMessage(err, 'Unable to upload custom icon.'));
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleCreate = async () => {
    if (name.trim().length < 2) {
      setStep(1);
      setError('Enter a role name (at least 2 characters).');
      return;
    }
    const finalColor = isValidHexColor(hexDraft) ? hexDraft.toUpperCase() : color;
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        color: finalColor,
        icon_emoji: iconEmoji.trim() || null,
        icon_url: iconUrl || null,
        display_separately: displaySeparately,
        allow_mention: allowMention,
        permissions,
      });
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create role.');
    } finally {
      setSaving(false);
    }
  };

  const enabledCount = PERMISSION_CATALOG.filter((p) => Boolean(permissions[p.key])).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isBooster ? 'CREATE CUSTOM BOOSTER ROLE' : 'Create Role'}
      className="fixed inset-0 z-[120] bg-black flex flex-col"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#303030] bg-[#000000] shrink-0">
        <button
          type="button"
          onClick={() => {
            if (step === 1) resetAndClose();
            else if (isBooster) setStep(1);
            else setStep((s) => (s === 3 ? 2 : 1));
          }}
          className="h-10 px-3 rounded-[14px] flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-white hover:bg-[#151515] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          {step === 1 ? 'Cancel' : 'Back'}
        </button>

        <div className="text-center">
          <div className="text-sm font-bold text-white">
            {step === 1
              ? isBooster
                ? 'CREATE CUSTOM BOOSTER ROLE'
                : 'Create Role'
              : step === 2
              ? 'Role Templates'
              : 'Custom Permissions'}
          </div>
          <div className="text-[11px] text-[#A0A0A0] tabular-nums">
            {isBooster ? '3× Server Booster Perk' : `Step ${step} of 3`}
          </div>
        </div>

        <button
          type="button"
          onClick={resetAndClose}
          aria-label="Close role dialog"
          className="h-10 w-10 rounded-[14px] flex items-center justify-center text-[#A0A0A0] hover:text-white hover:bg-[#151515] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-xl mx-auto">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="role-step-1"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.16 }}
                className="space-y-4"
              >
                {/* Live Preview */}
                <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-4 flex items-center gap-3">
                  <div
                    className="w-11 h-11 rounded-[14px] border border-white/15 flex items-center justify-center overflow-hidden shrink-0"
                    style={{ backgroundColor: `${color}22` }}
                  >
                    {isSafeMediaUrl(iconUrl) ? (
                      <img
                        src={iconUrl!}
                        alt={name.trim() || 'Booster icon'}
                        className="w-full h-full object-cover"
                      />
                    ) : iconEmoji ? (
                      <span className="text-xl leading-none">{iconEmoji}</span>
                    ) : (
                      <Shield className="w-5 h-5" style={{ color }} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold truncate" style={{ color }}>
                        {name.trim() || (isBooster ? 'Booster Role' : 'New Role')}
                      </span>
                      {isBooster && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white text-black text-[10px] font-bold">
                          <Sparkles className="w-2.5 h-2.5" />
                          3× Booster
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#A0A0A0] font-mono tabular-nums">{color}</div>
                  </div>
                </div>

                {/* Role Name & Optional Booster Icons */}
                <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                  <div className="p-4 space-y-2">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0]">
                      ROLE NAME
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={32}
                      placeholder={isBooster ? 'Enter your booster role name' : 'Enter Role Name (e.g. Moderator, VIP)'}
                      className="w-full h-11 rounded-[14px] bg-black border border-[#303030] px-3.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
                    />
                  </div>

                  {isBooster && (
                    <>
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0]">
                            EMOJI ICON
                          </span>
                          {iconEmoji && (
                            <button
                              type="button"
                              onClick={() => setIconEmoji('')}
                              className="text-[11px] text-[#A0A0A0] hover:text-white cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {BOOSTER_EMOJI_OPTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => {
                                setIconEmoji(em);
                                setIconUrl(null);
                              }}
                              className={`w-9 h-9 rounded-[10px] border text-base flex items-center justify-center cursor-pointer ${
                                iconEmoji === em && !iconUrl
                                  ? 'bg-white text-black border-white'
                                  : 'bg-black border-[#303030] hover:border-white/40'
                              }`}
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0]">
                            CUSTOM ICON
                          </p>
                          <p className="text-[11px] text-[#A0A0A0] mt-0.5">
                            Uploaded image is automatically cropped to a square icon beside your role name.
                          </p>
                        </div>
                        <label className="h-9 px-3.5 rounded-[12px] bg-white text-black hover:bg-neutral-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                          {uploadingIcon ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>Upload Image</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={uploadingIcon}
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleUploadBoosterCustomIcon(f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </>
                  )}

                  {/* COLOUR Preview + Dropdown Arrow */}
                  <div className="p-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => setColorDropdownOpen((v) => !v)}
                      className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0]">
                        COLOUR
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className="w-7 h-7 rounded-[10px] border border-white/25 shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-mono text-xs text-white">{color}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-[#A0A0A0] transition-transform ${
                            colorDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                    </button>

                    {colorDropdownOpen && (
                      <div className="space-y-3 pt-2 border-t border-[#262626]">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            {QUICK_COLOR_SWATCHES.map((swatch) => {
                              const active = color.toUpperCase() === swatch.toUpperCase();
                              return (
                                <button
                                  key={swatch}
                                  type="button"
                                  onClick={() => applyColor(swatch)}
                                  aria-label={`Color ${swatch}`}
                                  className={`w-9 h-9 rounded-full border-2 flex items-center justify-center cursor-pointer transition-transform ${
                                    active ? 'border-white scale-110' : 'border-white/20'
                                  }`}
                                  style={{ backgroundColor: swatch }}
                                >
                                  {active && (
                                    <Check
                                      className={`w-3.5 h-3.5 ${
                                        swatch === '#FFFFFF' ? 'text-black' : 'text-white'
                                      }`}
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => setColorPickerOpen(true)}
                            className="h-9 px-3 rounded-[12px] bg-black border border-[#303030] hover:border-white/50 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <Pipette className="w-3.5 h-3.5" />
                            Color Picker
                          </button>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <div
                            className="w-11 h-11 rounded-[14px] border border-white/20 shrink-0 cursor-pointer"
                            style={{ backgroundColor: color }}
                            onClick={() => setColorPickerOpen(true)}
                          />
                          <div className="flex-1 min-w-0">
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-1">
                              HEX Color Code
                            </label>
                            <input
                              type="text"
                              value={hexDraft}
                              onChange={(e) => handleHexInput(e.target.value)}
                              placeholder="#FF2829"
                              maxLength={7}
                              aria-label="HEX Color Code"
                              className="w-full h-10 rounded-[12px] bg-black border border-[#303030] px-3 font-mono text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* CUSTOM PERMISSIONS -> Separate Step */}
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="w-full rounded-[20px] bg-[#151515] border border-[#303030] hover:border-white/40 px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-white">
                      CUSTOM PERMISSIONS
                    </div>
                    <div className="text-[11px] text-[#A0A0A0] mt-0.5">
                      {enabledCount} selected · Configure individual role permissions
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0" />
                </button>

                {/* Display & Mention toggles */}
                <div className="rounded-[20px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={displaySeparately}
                    onClick={() => setDisplaySeparately((v) => !v)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#1E1E1E]"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">Display Separately</div>
                      <div className="text-xs text-[#A0A0A0] mt-0.5">
                        Group members with this role together in the member list.
                      </div>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                        displaySeparately ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full ${
                          displaySeparately ? 'bg-black' : 'bg-neutral-400'
                        }`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={allowMention}
                    onClick={() => setAllowMention((v) => !v)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#1E1E1E]"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">
                        Allow Anyone to Mention This Role
                      </div>
                      <div className="text-xs text-[#A0A0A0] mt-0.5">
                        Members can notify everyone with this role.
                      </div>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                        allowMention ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full ${
                          allowMention ? 'bg-black' : 'bg-neutral-400'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              </motion.div>
            )}

            {step === 2 && !isBooster && (
              <motion.div
                key="role-step-2"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                <p className="text-xs text-[#A0A0A0] px-1 leading-relaxed">
                  Choose a recommended template to pre-fill permissions, or skip straight to the full custom permissions editor.
                </p>

                <div className="space-y-2.5">
                  {ROLE_TEMPLATES.map((tpl) => {
                    const recommendedLabels = PERMISSION_CATALOG.filter((p) =>
                      Boolean(tpl.permissions[p.key])
                    ).map((p) => p.label);
                    const isSelected = selectedTemplateId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        className={`rounded-[20px] bg-[#151515] border p-4 space-y-3 transition-colors ${
                          isSelected ? 'border-white' : 'border-[#303030]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-white">{tpl.name}</h4>
                            <p className="text-xs text-[#A0A0A0] mt-0.5 leading-snug">
                              {tpl.tagline}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectTemplate(tpl)}
                            className="h-9 px-4 rounded-[12px] bg-white text-black text-xs font-bold hover:bg-neutral-200 cursor-pointer shrink-0"
                          >
                            Select
                          </button>
                        </div>
                        <div className="text-[11px] text-[#A0A0A0] leading-relaxed">
                          <span className="text-white/80 font-medium">Recommended: </span>
                          {recommendedLabels.slice(0, 8).join(' · ')}
                          {recommendedLabels.length > 8
                            ? ` · +${recommendedLabels.length - 8} more`
                            : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="role-step-3"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.16 }}
                className="space-y-4"
              >
                <div className="rounded-[20px] bg-[#151515] border border-[#303030] p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-sm font-bold truncate" style={{ color }}>
                      {name.trim() || (isBooster ? 'Booster Role' : 'New Role')}
                    </span>
                  </div>
                  <span className="text-xs text-[#A0A0A0] tabular-nums shrink-0">
                    {enabledCount} active
                  </span>
                </div>

                {isBooster && (
                  <p className="text-xs text-[#A0A0A0] bg-[#151515] border border-[#303030] rounded-[16px] px-3.5 py-2.5">
                    3× Server Booster roles support custom identity & chat/voice permissions. Privileged admin and moderation permissions are locked.
                  </p>
                )}

                <PermissionsEditor
                  permissions={permissions}
                  onChange={setPermissions}
                  lockedKeys={boosterLockedKeys}
                  compact
                />
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <div className="mt-4 rounded-[16px] border border-white/25 bg-[#151515] px-4 py-2.5 text-xs text-white">
              {error}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="px-4 py-3.5 border-t border-[#303030] bg-[#000000] shrink-0">
        <div className="max-w-xl mx-auto flex items-center gap-2.5">
          {step === 1 && (
            <>
              <button
                type="button"
                onClick={resetAndClose}
                className="h-11 px-4 rounded-[16px] bg-[#151515] border border-[#303030] text-sm font-medium text-white hover:bg-[#1E1E1E] cursor-pointer"
              >
                Cancel
              </button>
              {!isBooster && (
                <button
                  type="button"
                  onClick={handleNextStep1}
                  className="h-11 px-4 rounded-[16px] bg-[#151515] border border-[#303030] hover:border-white/40 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  Next: Role Templates
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCreate()}
                disabled={saving}
                className="flex-1 h-11 rounded-[16px] bg-white text-black font-bold text-sm flex items-center justify-center gap-2 hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving...
                  </>
                ) : isBooster ? (
                  'OK'
                ) : (
                  'CREATE ROLE'
                )}
              </button>
            </>
          )}

          {step === 2 && !isBooster && (
            <>
              <button
                type="button"
                onClick={resetAndClose}
                className="h-11 px-5 rounded-[16px] bg-[#151515] border border-[#303030] text-sm font-medium text-white hover:bg-[#1E1E1E] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSkipTemplate}
                className="flex-1 h-11 rounded-[16px] bg-white text-black font-bold text-sm hover:bg-neutral-200 cursor-pointer"
              >
                Skip to Custom Permissions
              </button>
            </>
          )}

          {step === 3 && (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                disabled={saving}
                className="h-11 px-5 rounded-[16px] bg-[#151515] border border-[#303030] text-sm font-medium text-white hover:bg-[#1E1E1E] cursor-pointer disabled:opacity-50"
              >
                {isBooster ? 'Done' : 'Back'}
              </button>
              <button
                type="button"
                onClick={() => void handleCreate()}
                disabled={saving}
                className="flex-1 h-11 rounded-[16px] bg-white text-black font-bold text-sm flex items-center justify-center gap-2 hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving...
                  </>
                ) : isBooster ? (
                  'OK'
                ) : (
                  'Save & Create Role'
                )}
              </button>
            </>
          )}
        </div>
      </div>

      <CompactHexColorPicker
        open={colorPickerOpen}
        value={isValidHexColor(color) ? color : '#FFFFFF'}
        previewName={name.trim() || (isBooster ? 'Booster Role' : 'New Role')}
        onClose={() => setColorPickerOpen(false)}
        onSave={applyColor}
      />
    </div>
  );
};

