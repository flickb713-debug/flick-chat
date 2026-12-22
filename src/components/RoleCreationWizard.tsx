import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  Shield,
  X,
} from 'lucide-react';
import type { GroupPermissionKey, GroupPermissions } from '../types/flick';

export interface RoleWizardSubmitPayload {
  name: string;
  color: string;
  icon_emoji: string | null;
  display_separately: boolean;
  allow_mention: boolean;
  permissions: Partial<GroupPermissions>;
}

const ROLE_COLOR_SWATCHES = [
  '#FFFFFF',
  '#E5E5E5',
  '#A3A3A3',
  '#737373',
  '#525252',
  '#262626',
];

const ROLE_ICON_EMOJIS = ['👑', '🛡️', '⚔️', '⭐', '🔥', '🎮', '🎬', '💎', '🎧', '✦'];

const PERMISSION_GROUPS: Array<{
  title: string;
  items: Array<{ key: GroupPermissionKey; label: string; desc: string }>;
}> = [
  {
    title: 'General',
    items: [
      { key: 'manage_channels', label: 'Manage Channels', desc: 'Edit, reorder, and organize channels' },
      { key: 'create_channels', label: 'Create Channels', desc: 'Create text, voice, and announcement rooms' },
      { key: 'manage_categories', label: 'Manage Categories', desc: 'Create, rename, and reorder categories' },
      { key: 'manage_roles', label: 'Manage Roles', desc: 'Create and edit lower roles' },
      { key: 'manage_community', label: 'Manage Community', desc: 'Manage server template, rules, and discovery' },
      { key: 'manage_invites', label: 'Manage Invites', desc: 'Create and revoke invite links' },
      { key: 'view_audit_log', label: 'View Audit Logs', desc: 'Inspect moderation and admin history' },
    ],
  },
  {
    title: 'Membership',
    items: [
      { key: 'invite_members', label: 'Create Invites', desc: 'Generate and share community invites' },
      { key: 'manage_members', label: 'Manage Members', desc: 'Approve join requests and edit nicknames' },
      { key: 'kick_members', label: 'Kick Members', desc: 'Remove disruptive members' },
      { key: 'ban_members', label: 'Ban Members', desc: 'Permanently ban and unban users' },
      { key: 'mute_members', label: 'Timeout Members', desc: 'Temporarily mute or timeout members' },
    ],
  },
  {
    title: 'Text',
    items: [
      { key: 'manage_messages', label: 'Manage Messages', desc: 'Moderate threads and resolve reports' },
      { key: 'delete_messages', label: 'Delete Messages', desc: 'Remove messages sent by members' },
      { key: 'pin_messages', label: 'Pin Messages', desc: 'Pin important updates inside channels' },
      { key: 'manage_announcements', label: 'Post Announcements', desc: 'Publish in announcement channels' },
    ],
  },
  {
    title: 'Voice',
    items: [
      { key: 'manage_voice_rooms', label: 'Manage Voice Rooms', desc: 'Move, mute, deafen, and configure voice rooms' },
    ],
  },
];

const DEFAULT_ROLE_PERMS: Partial<GroupPermissions> = {
  invite_members: true,
};

export const RoleCreationWizard: React.FC<{
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: RoleWizardSubmitPayload) => Promise<void>;
}> = ({ open, onClose, onSubmit }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#FFFFFF');
  const [iconEmoji, setIconEmoji] = useState<string>('🛡️');
  const [displaySeparately, setDisplaySeparately] = useState(false);
  const [allowMention, setAllowMention] = useState(true);
  const [permissions, setPermissions] = useState<Partial<GroupPermissions>>(DEFAULT_ROLE_PERMS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const enabledList = PERMISSION_GROUPS.flatMap((g) => g.items).filter((i) =>
    Boolean(permissions[i.key])
  );

  const togglePerm = (key: GroupPermissionKey) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleNextStep1 = () => {
    if (name.trim().length < 2) {
      setError('Role name must be at least 2 characters.');
      return;
    }
    setError(null);
    setStep(2);
  };

  const handleFinish = async () => {
    if (name.trim().length < 2) {
      setStep(1);
      setError('Role name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        color,
        icon_emoji: iconEmoji || null,
        display_separately: displaySeparately,
        allow_mention: allowMention,
        permissions,
      });
      setStep(1);
      setName('');
      setPermissions(DEFAULT_ROLE_PERMS);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create role.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create Role Wizard"
      className="fixed inset-0 z-[120] bg-black flex flex-col"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10 bg-[#070708] shrink-0">
        <button
          type="button"
          onClick={() => {
            if (step === 1) onClose();
            else setStep((s) => (s === 3 ? 2 : 1));
          }}
          className="h-10 px-3 rounded-[14px] flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          {step === 1 ? 'Cancel' : 'Back'}
        </button>

        <div className="text-center">
          <div className="text-sm font-bold text-white">
            {step === 1 ? 'Create Role' : step === 2 ? 'Set Permissions' : 'Final Review'}
          </div>
          <div className="text-[11px] text-neutral-500">Step {step} of 3</div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close role wizard"
          className="h-10 w-10 rounded-[14px] flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-lg mx-auto">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="role-step-1"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <div className="rounded-[20px] bg-[#121216] border border-white/10 p-4 space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                      Role Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={32}
                      placeholder="e.g., VIP, Event Host, Streamer"
                      className="w-full h-12 rounded-[14px] bg-black border border-white/15 px-3.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                      Role Color
                    </label>
                    <div className="flex items-center gap-2 flex-wrap">
                      {ROLE_COLOR_SWATCHES.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setColor(swatch)}
                          className={`w-10 h-10 rounded-full border-2 flex items-center justify-center cursor-pointer transition ${
                            color === swatch ? 'border-white scale-110' : 'border-white/20'
                          }`}
                          style={{ backgroundColor: swatch }}
                          aria-label={`Color ${swatch}`}
                        >
                          {color === swatch && (
                            <Check
                              className={`w-4 h-4 ${
                                swatch === '#262626' || swatch === '#525252'
                                  ? 'text-white'
                                  : 'text-black'
                              }`}
                            />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                      Role Icon
                    </label>
                    <div className="grid grid-cols-5 gap-2">
                      {ROLE_ICON_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setIconEmoji(em)}
                          className={`h-11 rounded-[14px] border text-lg flex items-center justify-center cursor-pointer transition ${
                            iconEmoji === em
                              ? 'bg-white text-black border-white'
                              : 'bg-black border-white/12 text-white hover:border-white/30'
                          }`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-[20px] bg-[#121216] border border-white/10 divide-y divide-white/[0.06] overflow-hidden">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={displaySeparately}
                    onClick={() => setDisplaySeparately((v) => !v)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.03]"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">Display Separately</div>
                      <div className="text-xs text-neutral-400 mt-0.5">
                        Show role members separately in the member list.
                      </div>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center transition ${
                        displaySeparately ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'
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
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.03]"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">
                        Allow Anyone to @Mention This Role
                      </div>
                      <div className="text-xs text-neutral-400 mt-0.5">
                        Let community members ping this role in chat.
                      </div>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center transition ${
                        allowMention ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'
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

            {step === 2 && (
              <motion.div
                key="role-step-2"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                {PERMISSION_GROUPS.map((group) => (
                  <div
                    key={group.title}
                    className="rounded-[20px] bg-[#121216] border border-white/10 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      {group.title}
                    </div>
                    <div className="divide-y divide-white/[0.06]">
                      {group.items.map((perm) => {
                        const enabled = Boolean(permissions[perm.key]);
                        return (
                          <button
                            key={perm.key}
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            onClick={() => togglePerm(perm.key)}
                            className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.03]"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-white">{perm.label}</div>
                              <div className="text-xs text-neutral-400 mt-0.5">{perm.desc}</div>
                            </div>
                            <span
                              className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition ${
                                enabled ? 'bg-white justify-end' : 'bg-[#2C2C33] justify-start'
                              }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-full ${
                                  enabled ? 'bg-black' : 'bg-neutral-400'
                                }`}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="role-step-3"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <div className="rounded-[22px] bg-[#121216] border border-white/10 p-5 text-center">
                  <div className="w-14 h-14 rounded-[18px] bg-white/10 mx-auto mb-3 flex items-center justify-center text-2xl">
                    {iconEmoji || <Shield className="w-6 h-6 text-white" />}
                  </div>
                  <div className="text-lg font-bold text-white" style={{ color }}>
                    {name.trim() || 'New Role'}
                  </div>
                  <div className="text-xs text-neutral-400 mt-1">
                    {displaySeparately ? 'Displayed separately' : 'Inline in member list'} ·{' '}
                    {allowMention ? '@mention enabled' : '@mention restricted'}
                  </div>
                </div>

                <div className="rounded-[20px] bg-[#121216] border border-white/10 p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2.5">
                    Enabled Permissions ({enabledList.length})
                  </div>
                  {enabledList.length === 0 ? (
                    <div className="text-xs text-neutral-500">
                      Standard member permissions only. You can add permissions anytime.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06]">
                      {enabledList.map((perm) => (
                        <div key={perm.key} className="py-2 flex items-center gap-2 text-xs text-white">
                          <Check className="w-3.5 h-3.5 text-white shrink-0" />
                          <span>{perm.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <div className="mt-4 rounded-[16px] border border-white/25 bg-white/10 px-4 py-2.5 text-xs text-white">
              {error}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="px-4 py-4 border-t border-white/10 bg-[#070708] shrink-0">
        <div className="max-w-lg mx-auto">
          {step === 1 && (
            <button
              type="button"
              onClick={handleNextStep1}
              className="w-full h-12 rounded-[18px] bg-white text-black font-semibold text-sm flex items-center justify-center gap-2 hover:bg-neutral-200 transition cursor-pointer"
            >
              Next: Set Permissions
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          {step === 2 && (
            <button
              type="button"
              onClick={() => setStep(3)}
              className="w-full h-12 rounded-[18px] bg-white text-black font-semibold text-sm flex items-center justify-center gap-2 hover:bg-neutral-200 transition cursor-pointer"
            >
              Next: Review Role
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              onClick={handleFinish}
              disabled={saving}
              className="w-full h-12 rounded-[18px] bg-white text-black font-semibold text-sm flex items-center justify-center gap-2 hover:bg-neutral-200 disabled:opacity-60 transition cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating Role...
                </>
              ) : (
                'Finish Setup'
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
