import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  Eye,
  Hash,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { dedupeById, dedupeByKey } from '../lib/dedupe';
import {
  CHANNEL_PERMISSION_META,
  resolveChannelPermissions,
  type ChannelPermissionKey,
  type ChannelPermissionOverrideRecord,
  type EffectivePermissionSource,
  type PermissionOverrideState,
} from '../lib/channelPermissions';
import * as api from '../services/flickApi';
import type {
  ConversationMember,
  GroupCategory,
  GroupChannel,
  GroupRoleDef,
} from '../types/flick';

export interface ChannelPermissionsModalProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  targetType: 'category' | 'channel';
  target: GroupCategory | GroupChannel | null;
  parentCategory?: GroupCategory | null;
  roles: GroupRoleDef[];
  members: ConversationMember[];
  overrides: ChannelPermissionOverrideRecord[];
  isOwner: boolean;
  currentUserId: string;
  migration028Applied?: boolean;
  onUpdated?: () => Promise<void> | void;
}

const SOURCE_LABELS: Record<EffectivePermissionSource, string> = {
  owner: 'Owner',
  member_override: 'Member Override',
  channel_role_override: 'Channel Role',
  category_override: 'Category Override',
  community_role: 'Role',
  default: 'Default',
};

function isChannelTarget(
  targetType: 'category' | 'channel',
  target: GroupCategory | GroupChannel
): target is GroupChannel {
  return targetType === 'channel';
}

export const ChannelPermissionsModal: React.FC<ChannelPermissionsModalProps> = ({
  open,
  onClose,
  groupId,
  targetType,
  target,
  parentCategory = null,
  roles,
  members,
  overrides,
  isOwner,
  currentUserId,
  migration028Applied = true,
  onUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'overrides' | 'settings' | 'preview'>('overrides');
  const [selectedSubject, setSelectedSubject] = useState<{
    subject_type: 'role' | 'member';
    subject_id: string;
  } | null>(() => {
    if (target) {
      const firstMatch = overrides.find(
        (o) => o.target_type === targetType && o.target_id === target.id
      );
      if (firstMatch) {
        return { subject_type: firstMatch.subject_type, subject_id: firstMatch.subject_id };
      }
    }
    const nonOwner = roles.find((r) => r.slug !== 'owner') ?? roles[0];
    if (nonOwner) return { subject_type: 'role', subject_id: nonOwner.slug || nonOwner.id };
    return { subject_type: 'role', subject_id: 'member' };
  });
  const [addSubjectMode, setAddSubjectMode] = useState<'none' | 'role' | 'member'>('none');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [confirmRemoveRec, setConfirmRemoveRec] = useState<ChannelPermissionOverrideRecord | null>(null);
  const [localOverrides, setLocalOverrides] = useState<ChannelPermissionOverrideRecord[]>(overrides);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Target meta fields
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [isPrivateInput, setIsPrivateInput] = useState(false);
  const [notifyDefaultInput, setNotifyDefaultInput] = useState<'all' | 'mentions' | 'none'>('all');
  const [syncWithCategoryInput, setSyncWithCategoryInput] = useState(true);
  const [previewUserId, setPreviewUserId] = useState<string>(currentUserId);

  useEffect(() => {
    setLocalOverrides(overrides);
  }, [overrides]);

  useEffect(() => {
    if (!open || !target) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    setAddSubjectMode('none');
    setSubjectSearch('');
    setConfirmRemoveRec(null);
    setNameInput(target.name || '');
    setDescInput(target.description || '');
    setIsPrivateInput(Boolean(target.is_private));
    if (isChannelTarget(targetType, target)) {
      setNotifyDefaultInput(target.notify_default ?? 'all');
      setSyncWithCategoryInput(Boolean(target.sync_permissions ?? false));
    } else {
      setSyncWithCategoryInput(false);
    }
    setPreviewUserId(currentUserId);
  }, [open, target, targetType, currentUserId]);

  const targetOverrides = useMemo(() => {
    if (!target) return [];
    return localOverrides.filter(
      (o) => o.target_type === targetType && o.target_id === target.id
    );
  }, [localOverrides, targetType, target]);

  useEffect(() => {
    if (!open || !target) return;
    if (
      selectedSubject &&
      (selectedSubject.subject_type === 'role' ||
        members.some((m) => m.user_id === selectedSubject.subject_id))
    ) {
      return;
    }
    if (targetOverrides.length > 0) {
      setSelectedSubject({
        subject_type: targetOverrides[0].subject_type,
        subject_id: targetOverrides[0].subject_id,
      });
    } else if (roles.length > 0) {
      const nonOwner = roles.find((r) => r.slug !== 'owner') ?? roles[0];
      setSelectedSubject({ subject_type: 'role', subject_id: nonOwner.slug || nonOwner.id });
    } else {
      setSelectedSubject({ subject_type: 'role', subject_id: 'member' });
    }
  }, [open, target, targetOverrides, roles, members, selectedSubject]);

  const currentSubjectRecord = useMemo(() => {
    if (!selectedSubject) return null;
    return (
      targetOverrides.find(
        (o) =>
          o.subject_type === selectedSubject.subject_type &&
          o.subject_id === selectedSubject.subject_id
      ) ?? null
    );
  }, [targetOverrides, selectedSubject]);

  const uniqueMembers = useMemo(
    () => dedupeByKey(members, (m) => m.user_id),
    [members]
  );

  const roleOptions = useMemo(() => {
    if (roles.length > 0) return dedupeById(roles);
    return [
      { id: 'admin', conversation_id: groupId, name: 'Administrator', slug: 'admin', color: '#FFFFFF', position: 1, is_system: true, permissions: {}, created_at: '' },
      { id: 'moderator', conversation_id: groupId, name: 'Moderator', slug: 'moderator', color: '#E5E5E5', position: 2, is_system: true, permissions: {}, created_at: '' },
      { id: 'member', conversation_id: groupId, name: 'Member', slug: 'member', color: '#A3A3A3', position: 3, is_system: true, permissions: {}, created_at: '' },
    ] as GroupRoleDef[];
  }, [roles, groupId]);

  const previewMember = useMemo(
    () => members.find((m) => m.user_id === previewUserId) ?? null,
    [members, previewUserId]
  );

  const previewResult = useMemo(() => {
    if (!target) return null;
    const isCh = isChannelTarget(targetType, target);
    const previewRoleSlug = previewMember?.role ?? 'member';
    const previewRoleDef = roleOptions.find(
      (r) => r.slug === previewRoleSlug || r.id === previewMember?.custom_role_id
    );
    return resolveChannelPermissions({
      isOwner: previewRoleSlug === 'owner',
      userId: previewUserId,
      roleSlugs: [
        previewRoleSlug,
        ...(previewMember?.custom_role_id ? [previewMember.custom_role_id] : []),
      ],
      rolePermissions: (previewRoleDef?.permissions as Record<string, boolean>) ?? {},
      channel: isCh ? { ...target, is_private: isPrivateInput } : null,
      category: isCh ? parentCategory : { ...target, is_private: isPrivateInput },
      overrides: localOverrides,
    });
  }, [target, targetType, parentCategory, previewMember, previewUserId, roleOptions, localOverrides, isPrivateInput]);

  if (!open || !target) return null;

  const isCh = isChannelTarget(targetType, target);
  const subjectLabel = (st: 'role' | 'member', sid: string) => {
    if (st === 'role') {
      const r = roleOptions.find((item) => item.slug === sid || item.id === sid);
      return r ? `${r.icon_emoji ? `${r.icon_emoji} ` : ''}${r.name}` : sid;
    }
    const m = members.find((item) => item.user_id === sid);
    return m?.profile?.display_name || m?.profile?.username || sid.slice(0, 8);
  };

  const handleSetState = async (key: ChannelPermissionKey, nextState: PermissionOverrideState) => {
    if (!selectedSubject || !target) return;
    setSaving(true);
    setErrorMsg(null);
    setNoticeMsg(null);

    const existingMap = { ...(currentSubjectRecord?.overrides ?? {}) };
    if (nextState === 'inherit') {
      delete existingMap[key];
    } else {
      existingMap[key] = nextState;
    }

    try {
      const res = await api.upsertPermissionOverride(groupId, {
        target_type: targetType,
        target_id: target.id,
        subject_type: selectedSubject.subject_type,
        subject_id: selectedSubject.subject_id,
        overrides: existingMap,
      });

      setLocalOverrides((prev) => {
        const filtered = prev.filter(
          (o) =>
            !(
              o.target_type === targetType &&
              o.target_id === target.id &&
              o.subject_type === selectedSubject.subject_type &&
              o.subject_id === selectedSubject.subject_id
            )
        );
        if (res.override) return [...filtered, res.override];
        return filtered;
      });
      await onUpdated?.();
    } catch (err) {
      setErrorMsg(api.extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSubjectOverride = async (rec: ChannelPermissionOverrideRecord) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await api.deletePermissionOverride(groupId, rec.id);
      setLocalOverrides((prev) => prev.filter((o) => o.id !== rec.id));
      setConfirmRemoveRec(null);
      await onUpdated?.();
      setNoticeMsg('Override removed.');
    } catch (err) {
      setErrorMsg(api.extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      if (isCh) {
        await api.updateGroupChannel(groupId, target.id, {
          name: nameInput.trim(),
          description: descInput.trim(),
          is_private: isPrivateInput,
          notify_default: notifyDefaultInput,
          sync_permissions: syncWithCategoryInput,
        });
        setNoticeMsg('Channel settings saved.');
      } else {
        await api.updateGroupCategory(groupId, target.id, {
          name: nameInput.trim(),
          description: descInput.trim(),
          is_private: isPrivateInput,
        });
        setNoticeMsg('Category settings saved.');
      }
      await onUpdated?.();
    } catch (err) {
      setErrorMsg(api.extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSyncToChildren = async () => {
    if (isCh) return;
    setSaving(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await api.syncCategoryPermissions(groupId, target.id);
      setNoticeMsg(`Synced permissions to ${res.syncedChannels} child channel(s).`);
      await onUpdated?.();
    } catch (err) {
      setErrorMsg(api.extractApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const existingSubjects = new Map<string, ChannelPermissionOverrideRecord>();
  for (const rec of targetOverrides) {
    existingSubjects.set(`${rec.subject_type}:${rec.subject_id}`, rec);
  }
  const activeSubjectKeys = Array.from(existingSubjects.keys());
  if (
    selectedSubject &&
    !existingSubjects.has(`${selectedSubject.subject_type}:${selectedSubject.subject_id}`)
  ) {
    activeSubjectKeys.unshift(`${selectedSubject.subject_type}:${selectedSubject.subject_id}`);
  }

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Manage permissions for ${target.name}`}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] bg-[#000000] border border-[#303030] rounded-t-[28px] sm:rounded-[24px] flex flex-col overflow-hidden text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Grab Handle (mobile) */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/25" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-[#303030] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[14px] bg-[#151515] border border-[#303030] flex items-center justify-center shrink-0">
              {isCh ? (
                target.channel_type === 'voice' ? (
                  <Volume2 className="w-5 h-5 text-white" />
                ) : isPrivateInput ? (
                  <Lock className="w-5 h-5 text-white" />
                ) : (
                  <Hash className="w-5 h-5 text-white" />
                )
              ) : (
                <Shield className="w-5 h-5 text-white" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#A0A0A0]">
                {isCh ? 'Channel Permissions' : 'Category Permissions'}
              </p>
              <h2 className="text-base font-bold text-white truncate">
                {isCh && target.channel_type !== 'voice' ? `#${target.name}` : target.name}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close permissions dialog"
            className="w-9 h-9 rounded-full bg-[#151515] border border-[#303030] flex items-center justify-center text-neutral-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 pb-2 flex items-center gap-2 shrink-0 border-b border-[#303030]">
          <button
            type="button"
            onClick={() => setActiveTab('overrides')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === 'overrides'
                ? 'bg-white text-black'
                : 'bg-[#151515] text-neutral-300 border border-[#303030] hover:text-white'
            }`}
          >
            Overrides ({targetOverrides.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-white text-black'
                : 'bg-[#151515] text-neutral-300 border border-[#303030] hover:text-white'
            }`}
          >
            {isCh ? 'Channel Setup' : 'Category Setup'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'preview'
                ? 'bg-white text-black'
                : 'bg-[#151515] text-neutral-300 border border-[#303030] hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Effective Preview
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!migration028Applied && (
            <div className="p-3 rounded-[16px] bg-[#151515] border border-white/20 text-xs text-neutral-200">
              Run Migration 029 (<code className="text-white">supabase/migrations/029_complete_community_rebuild.sql</code>) in Supabase SQL Editor to persist granular role and member overrides across restarts.
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-[16px] bg-[#1E1E1E] border border-white/25 text-xs text-white">
              {errorMsg}
            </div>
          )}
          {noticeMsg && (
            <div className="p-3 rounded-[16px] bg-white text-black text-xs font-semibold">
              {noticeMsg}
            </div>
          )}

          {activeTab === 'overrides' && (
            <div className="space-y-4">
              {/* Subject Picker Card with Search */}
              <div className="p-3.5 rounded-[18px] bg-[#151515] border border-[#303030] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0]">
                    Roles & Members
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAddSubjectMode(addSubjectMode === 'role' ? 'none' : 'role')}
                      className="h-7 px-2.5 rounded-lg bg-black border border-[#303030] text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer hover:border-white/40"
                    >
                      <Plus className="w-3 h-3" />
                      Role
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddSubjectMode(addSubjectMode === 'member' ? 'none' : 'member')}
                      className="h-7 px-2.5 rounded-lg bg-black border border-[#303030] text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer hover:border-white/40"
                    >
                      <UserPlus className="w-3 h-3" />
                      Member
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={subjectSearch}
                    onChange={(e) => setSubjectSearch(e.target.value)}
                    placeholder="Search roles or members..."
                    aria-label="Search roles or members"
                    className="w-full min-h-[36px] pl-8.5 pr-3 rounded-xl bg-black border border-[#303030] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
                  />
                </div>

                {addSubjectMode === 'role' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {roleOptions
                      .filter((r) => r.slug !== 'owner')
                      .filter((r) => {
                        const q = subjectSearch.trim().toLowerCase();
                        return !q || r.name.toLowerCase().includes(q) || (r.slug || '').toLowerCase().includes(q);
                      })
                      .map((r) => {
                        const sid = r.slug || r.id;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              setSelectedSubject({ subject_type: 'role', subject_id: sid });
                              setAddSubjectMode('none');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-black border border-[#303030] text-[11px] text-white hover:bg-white hover:text-black transition cursor-pointer"
                          >
                            {r.icon_emoji ? `${r.icon_emoji} ` : ''}
                            {r.name}
                          </button>
                        );
                      })}
                  </div>
                )}

                {addSubjectMode === 'member' && (
                  <div className="max-h-36 overflow-y-auto space-y-1 pt-1">
                    {uniqueMembers
                      .filter((m) => {
                        const q = subjectSearch.trim().toLowerCase();
                        if (!q) return true;
                        const label = (m.profile?.display_name || m.profile?.username || m.user_id).toLowerCase();
                        return label.includes(q);
                      })
                      .map((m) => (
                        <button
                          key={m.user_id}
                          type="button"
                          onClick={() => {
                            setSelectedSubject({ subject_type: 'member', subject_id: m.user_id });
                            setAddSubjectMode('none');
                          }}
                          className="w-full px-3 py-2 rounded-lg bg-black border border-[#303030] text-left text-xs text-white hover:border-white/40 flex items-center justify-between cursor-pointer"
                        >
                          <span className="truncate">
                            {m.profile?.display_name || m.profile?.username || m.user_id.slice(0, 8)}
                          </span>
                          <span className="text-[10px] text-[#A0A0A0] capitalize">{m.role}</span>
                        </button>
                      ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {activeSubjectKeys
                    .filter((compound) => {
                      const q = subjectSearch.trim().toLowerCase();
                      if (!q) return true;
                      const [st, sid] = compound.split(':') as ['role' | 'member', string];
                      return subjectLabel(st, sid).toLowerCase().includes(q);
                    })
                    .map((compound) => {
                      const [st, sid] = compound.split(':') as ['role' | 'member', string];
                      const rec = existingSubjects.get(compound);
                      const isSelected =
                        selectedSubject?.subject_type === st && selectedSubject?.subject_id === sid;
                      const overrideCount = rec
                        ? Object.values(rec.overrides ?? {}).filter((v) => v === 'allow' || v === 'deny').length
                        : 0;
                      return (
                        <div
                          key={compound}
                          className={`flex items-center gap-1 rounded-xl border text-xs font-semibold transition ${
                            isSelected
                              ? 'bg-white text-black border-white'
                              : 'bg-black text-neutral-200 border-[#303030]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedSubject({ subject_type: st, subject_id: sid })}
                            className="pl-3 pr-2 py-1.5 flex items-center gap-1.5 cursor-pointer"
                          >
                            {st === 'role' ? (
                              <Users className="w-3 h-3 shrink-0" />
                            ) : (
                              <Shield className="w-3 h-3 shrink-0" />
                            )}
                            <span>{subjectLabel(st, sid)}</span>
                            <span
                              className={`text-[9px] px-1.5 py-0.2 rounded font-mono-tabular ${
                                isSelected ? 'bg-black/15 text-black' : 'bg-white/10 text-neutral-300'
                              }`}
                            >
                              {overrideCount > 0 ? `${overrideCount} custom` : 'Inherited'}
                            </span>
                          </button>
                          {rec && (
                            <button
                              type="button"
                              disabled={saving}
                              aria-label={`Remove override for ${subjectLabel(st, sid)}`}
                              onClick={() => setConfirmRemoveRec(rec)}
                              className={`pr-2 py-1.5 cursor-pointer opacity-70 hover:opacity-100 ${
                                isSelected ? 'text-black' : 'text-[#A0A0A0]'
                              }`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>

                {confirmRemoveRec && (
                  <div
                    role="alertdialog"
                    aria-label="Confirm override removal"
                    className="p-3 rounded-xl bg-black border border-white/25 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <p className="text-neutral-200">
                      Remove custom overrides for{' '}
                      <span className="font-semibold text-white">
                        {subjectLabel(confirmRemoveRec.subject_type, confirmRemoveRec.subject_id)}
                      </span>
                      ? They will revert to inherited permissions.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setConfirmRemoveRec(null)}
                        className="px-2.5 py-1 rounded-lg bg-[#151515] border border-[#303030] text-neutral-300 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleRemoveSubjectOverride(confirmRemoveRec)}
                        className="px-2.5 py-1 rounded-lg bg-white text-black font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {saving ? 'Removing...' : 'Remove'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Grouped Permission Sections with Inherited vs Overridden Indicators */}
              {selectedSubject && (
                <div className="space-y-3">
                  <div className="rounded-[18px] bg-[#1E1E1E] border border-[#303030] px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      {subjectLabel(selectedSubject.subject_type, selectedSubject.subject_id)}
                    </span>
                    <span className="text-[10px] text-[#A0A0A0]">
                      Deny overrides conflicting role grants (Owner bypasses all)
                    </span>
                  </div>

                  {(['General', 'Messaging', 'Voice', 'Management'] as const).map((groupName) => {
                    const groupItems = CHANNEL_PERMISSION_META.filter((item) => item.group === groupName);
                    if (groupItems.length === 0) return null;
                    return (
                      <div
                        key={groupName}
                        className="rounded-[18px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden"
                      >
                        <div className="px-4 py-2 bg-[#1A1A1D]">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#A0A0A0]">
                            {groupName} Permissions
                          </span>
                        </div>
                        {groupItems.map((item) => {
                          const currentState: PermissionOverrideState =
                            currentSubjectRecord?.overrides?.[item.key] ?? 'inherit';
                          const inheritedFromParent =
                            isCh &&
                            parentCategory &&
                            localOverrides.some(
                              (o) =>
                                o.target_type === 'category' &&
                                o.target_id === parentCategory.id &&
                                o.subject_type === selectedSubject.subject_type &&
                                o.subject_id === selectedSubject.subject_id &&
                                (o.overrides?.[item.key] === 'allow' || o.overrides?.[item.key] === 'deny')
                            );
                          return (
                            <div
                              key={item.key}
                              className="px-4 py-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="text-xs font-semibold text-white">{item.label}</p>
                                  <span
                                    className={`text-[9px] px-1.5 py-0.5 rounded font-semibold ${
                                      currentState === 'inherit'
                                        ? 'bg-black text-[#A0A0A0] border border-[#303030]'
                                        : 'bg-white/15 text-white'
                                    }`}
                                  >
                                    {currentState === 'inherit'
                                      ? inheritedFromParent
                                        ? 'Inherited (Category)'
                                        : 'Inherited'
                                      : currentState === 'allow'
                                      ? 'Overridden · Allow'
                                      : 'Overridden · Deny'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#A0A0A0] mt-0.5">{item.description}</p>
                              </div>
                              <div className="flex items-center rounded-xl bg-black border border-[#303030] p-0.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={saving}
                                  aria-label={`Deny ${item.label}`}
                                  onClick={() => void handleSetState(item.key, 'deny')}
                                  className={`w-8 h-7 rounded-[9px] flex items-center justify-center transition cursor-pointer ${
                                    currentState === 'deny'
                                      ? 'bg-neutral-300 text-black font-bold'
                                      : 'text-neutral-500 hover:text-white'
                                  }`}
                                  title="Deny"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  aria-label={`Inherit ${item.label}`}
                                  onClick={() => void handleSetState(item.key, 'inherit')}
                                  className={`w-8 h-7 rounded-[9px] flex items-center justify-center transition cursor-pointer ${
                                    currentState === 'inherit'
                                      ? 'bg-[#1E1E1E] text-white'
                                      : 'text-neutral-500 hover:text-white'
                                  }`}
                                  title="Inherit"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  aria-label={`Allow ${item.label}`}
                                  onClick={() => void handleSetState(item.key, 'allow')}
                                  className={`w-8 h-7 rounded-[9px] flex items-center justify-center transition cursor-pointer ${
                                    currentState === 'allow'
                                      ? 'bg-white text-black font-bold'
                                      : 'text-neutral-500 hover:text-white'
                                  }`}
                                  title="Allow"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}

              {!isCh && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSyncToChildren()}
                  className="w-full min-h-[44px] rounded-[16px] bg-white text-black text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-4 h-4" />
                  Sync Permissions with Child Channels
                </button>
              )}
            </div>
          )}

          {activeTab === 'settings' && (
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="p-4 rounded-[18px] bg-[#151515] border border-[#303030] space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0] mb-1.5">
                    {isCh ? 'Channel Name' : 'Category Name'}
                  </label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#303030] text-sm text-white focus:outline-none focus:border-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0] mb-1.5">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={descInput}
                    onChange={(e) => setDescInput(e.target.value)}
                    placeholder={isCh ? 'What is this channel about?' : 'Optional category summary'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black border border-[#303030] text-sm text-white focus:outline-none focus:border-white resize-none"
                  />
                </div>
                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-black border border-[#303030] cursor-pointer">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {isCh ? 'Private Channel' : 'Private Category'}
                    </p>
                    <p className="text-[11px] text-[#A0A0A0]">
                      Only allowed roles and members can view it
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={isPrivateInput}
                    onChange={(e) => setIsPrivateInput(e.target.checked)}
                    className="w-4 h-4 accent-white"
                  />
                </label>

                {isCh && (
                  <>
                    <div className="p-3 rounded-xl bg-black border border-[#303030] space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <Bell className="w-3.5 h-3.5" />
                        Default Notification Settings
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {(['all', 'mentions', 'none'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setNotifyDefaultInput(opt)}
                            className={`min-h-[36px] rounded-lg text-[11px] font-semibold capitalize border cursor-pointer transition ${
                              notifyDefaultInput === opt
                                ? 'bg-white text-black border-white'
                                : 'bg-[#151515] text-neutral-300 border-[#303030]'
                            }`}
                          >
                            {opt === 'all' ? 'All Messages' : opt === 'mentions' ? 'Mentions' : 'Muted'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {parentCategory && (
                      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-black border border-[#303030] cursor-pointer">
                        <div>
                          <p className="text-xs font-semibold text-white">
                            Synced with {parentCategory.name}
                          </p>
                          <p className="text-[11px] text-[#A0A0A0]">
                            Follow category permission updates automatically
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={syncWithCategoryInput}
                          onChange={(e) => setSyncWithCategoryInput(e.target.checked)}
                          className="w-4 h-4 accent-white"
                        />
                      </label>
                    )}
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={saving || !nameInput.trim()}
                className="w-full min-h-[44px] rounded-[16px] bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-45"
              >
                {saving ? 'Saving...' : isCh ? 'Save Channel Setup' : 'Save Category Setup'}
              </button>
            </form>
          )}

          {activeTab === 'preview' && previewResult && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-[18px] bg-[#151515] border border-[#303030] space-y-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#A0A0A0]">
                  Preview Effective Permissions For Member
                </label>
                <select
                  value={previewUserId}
                  onChange={(e) => setPreviewUserId(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-[#303030] text-xs text-white"
                >
                  {uniqueMembers.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.profile?.display_name || m.profile?.username || m.user_id.slice(0, 8)} ({m.role})
                    </option>
                  ))}
                  {members.length === 0 && (
                    <option value={currentUserId}>
                      You ({isOwner ? 'owner' : 'member'})
                    </option>
                  )}
                </select>
              </div>

              <div className="rounded-[18px] bg-[#151515] border border-[#303030] divide-y divide-[#303030] overflow-hidden">
                {CHANNEL_PERMISSION_META.map((item) => {
                  const allowed = previewResult.permissions[item.key];
                  const source = previewResult.sources[item.key];
                  return (
                    <div
                      key={item.key}
                      className="px-4 py-2.5 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-medium text-white">{item.label}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-[#A0A0A0] px-2 py-0.5 rounded-md bg-black border border-[#303030]">
                          {SOURCE_LABELS[source]}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            allowed
                              ? 'bg-white text-black'
                              : 'bg-black text-[#A0A0A0] border border-[#303030]'
                          }`}
                        >
                          {allowed ? 'Allow' : 'Deny'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
