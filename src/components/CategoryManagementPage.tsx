import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  FolderOpen,
  Hash,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  SmilePlus,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { createGroupChannel, extractApiErrorMessage, updateGroupCategory } from '../services/flickApi';
import { dedupeById } from '../lib/dedupe';
import type { ChannelPermissionOverrideRecord } from '../lib/channelPermissions';
import type { GroupCategory, GroupChannel, GroupChannelType } from '../types/flick';

interface CategoryManagementPageProps {
  groupId: string;
  category: GroupCategory;
  channels: GroupChannel[];
  permissionOverrides: ChannelPermissionOverrideRecord[];
  canManage: boolean;
  reducedMotion: boolean;
  onBack: () => void;
  onOpenChannel: (channel: GroupChannel) => void;
  onManageCategoryPermissions?: (category: GroupCategory) => void;
  onManageChannelPermissions?: (channel: GroupChannel) => void;
  onSyncCategoryPermissions?: (category: GroupCategory) => Promise<void> | void;
  onDeleteCategory?: (category: GroupCategory) => Promise<void> | void;
  onDeleteChannel?: (channel: GroupChannel) => Promise<void> | void;
  onMoveChannel?: (channelId: string, direction: 'up' | 'down') => Promise<void> | void;
  onMoveCategory?: (categoryId: string, direction: 'up' | 'down') => Promise<void> | void;
  onRefreshWorkspace?: () => Promise<void> | void;
}

const CHANNEL_TYPES: Array<{ value: GroupChannelType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'announcement', label: 'Announcement' },
  { value: 'media', label: 'Media' },
  { value: 'memes', label: 'Memes' },
  { value: 'staff', label: 'Staff' },
  { value: 'voice', label: 'Voice' },
];

function renderTypeIcon(ch: GroupChannel) {
  switch (ch.channel_type) {
    case 'announcement':
      return <Megaphone className="w-4 h-4 shrink-0" />;
    case 'media':
      return <ImageIcon className="w-4 h-4 shrink-0" />;
    case 'memes':
      return <SmilePlus className="w-4 h-4 shrink-0" />;
    case 'staff':
      return <Lock className="w-4 h-4 shrink-0" />;
    case 'voice':
      return <Volume2 className="w-4 h-4 shrink-0" />;
    default:
      return <Hash className="w-4 h-4 shrink-0" />;
  }
}

export const CategoryManagementPage: React.FC<CategoryManagementPageProps> = ({
  groupId,
  category,
  channels,
  permissionOverrides,
  canManage,
  reducedMotion,
  onBack,
  onOpenChannel,
  onManageCategoryPermissions,
  onManageChannelPermissions,
  onSyncCategoryPermissions,
  onDeleteCategory,
  onDeleteChannel,
  onMoveChannel,
  onMoveCategory,
  onRefreshWorkspace,
}) => {
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(category.name);
  const [editDesc, setEditDesc] = useState(category.description ?? '');
  const [editPrivate, setEditPrivate] = useState(Boolean(category.is_private));
  const [savingEdit, setSavingEdit] = useState(false);

  const [addingChannel, setAddingChannel] = useState(false);
  const [newChName, setNewChName] = useState('');
  const [newChType, setNewChType] = useState<GroupChannelType>('text');
  const [newChDesc, setNewChDesc] = useState('');
  const [newChPrivate, setNewChPrivate] = useState(Boolean(category.is_private));
  const [creatingCh, setCreatingCh] = useState(false);

  const [confirmDeleteCat, setConfirmDeleteCat] = useState(false);
  const [deletingCat, setDeletingCat] = useState(false);
  const [syncingPerms, setSyncingPerms] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setEditName(category.name);
    setEditDesc(category.description ?? '');
    setEditPrivate(Boolean(category.is_private));
    setEditing(false);
    setAddingChannel(false);
    setConfirmDeleteCat(false);
    setFeedback(null);
  }, [category.id, category.name, category.description, category.is_private]);

  const catOverrides = permissionOverrides.filter(
    (o) => o.target_type === 'category' && o.target_id === category.id
  );

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) {
      setFeedback({ type: 'err', text: 'Category name is required.' });
      return;
    }
    setSavingEdit(true);
    setFeedback(null);
    try {
      await updateGroupCategory(groupId, category.id, {
        name: trimmed,
        description: editDesc.trim(),
        is_private: editPrivate,
      });
      await onRefreshWorkspace?.();
      setEditing(false);
      setFeedback({ type: 'ok', text: 'Category updated.' });
    } catch (err) {
      setFeedback({ type: 'err', text: extractApiErrorMessage(err, 'Failed to update category.') });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newChName.trim();
    if (!trimmed) {
      setFeedback({ type: 'err', text: 'Channel name is required.' });
      return;
    }
    setCreatingCh(true);
    setFeedback(null);
    try {
      await createGroupChannel(groupId, {
        name: trimmed,
        description: newChDesc.trim(),
        channel_type: newChType,
        category_id: category.id,
        is_private: newChPrivate,
        is_readonly: newChType === 'announcement',
      });
      setNewChName('');
      setNewChDesc('');
      setNewChType('text');
      setAddingChannel(false);
      await onRefreshWorkspace?.();
      setFeedback({ type: 'ok', text: `Created #${trimmed}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: extractApiErrorMessage(err, 'Failed to create channel.') });
    } finally {
      setCreatingCh(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!onDeleteCategory) return;
    setDeletingCat(true);
    setFeedback(null);
    try {
      await onDeleteCategory(category);
      onBack();
    } catch (err) {
      setFeedback({ type: 'err', text: extractApiErrorMessage(err, 'Failed to delete category.') });
    } finally {
      setDeletingCat(false);
      setConfirmDeleteCat(false);
    }
  };

  const handleSyncPerms = async () => {
    if (!onSyncCategoryPermissions) return;
    setSyncingPerms(true);
    setFeedback(null);
    try {
      await onSyncCategoryPermissions(category);
      setFeedback({ type: 'ok', text: 'Category permissions synced to all channels inside.' });
    } catch (err) {
      setFeedback({ type: 'err', text: extractApiErrorMessage(err, 'Failed to sync permissions.') });
    } finally {
      setSyncingPerms(false);
    }
  };

  return (
    <motion.section
      key={category.id}
      initial={reducedMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, y: 10 }}
      transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`Category management for ${category.name}`}
      className="flex flex-col flex-1 min-w-0 h-full bg-[#0E0E10] text-white overflow-hidden"
    >
      {/* Full-Screen Top Header */}
      <header className="px-4 sm:px-6 py-3.5 bg-[#0B0B0D] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to channels"
            className="min-h-[42px] min-w-[42px] rounded-2xl bg-[#18181B] border border-white/[0.09] hover:border-white/25 text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <FolderOpen className="w-4 h-4 text-neutral-300 shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                {category.name}
              </h2>
              {category.is_private && (
                <Lock className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-label="Private category" />
              )}
            </div>
            <p className="text-xs text-neutral-400 truncate mt-0.5">
              {channels.length} {channels.length === 1 ? 'channel' : 'channels'}
              {category.description ? ` · ${category.description}` : ''}
            </p>
          </div>
        </div>

        {canManage && onMoveCategory && (
          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void onMoveCategory(category.id, 'up')}
              aria-label={`Move ${category.name} up`}
              className="min-h-[38px] min-w-[38px] rounded-xl bg-[#18181B] border border-white/[0.09] hover:border-white/25 text-neutral-200 flex items-center justify-center cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void onMoveCategory(category.id, 'down')}
              aria-label={`Move ${category.name} down`}
              className="min-h-[38px] min-w-[38px] rounded-xl bg-[#18181B] border border-white/[0.09] hover:border-white/25 text-neutral-200 flex items-center justify-center cursor-pointer"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>
        )}
      </header>

      {/* Full-Height Scrollable Management Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-3xl mx-auto space-y-5 pb-8">
          {feedback && (
            <div
              className={`rounded-2xl px-4 py-3 text-xs font-medium border flex items-center justify-between gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-white text-black border-white'
                  : 'bg-[#1A1A1D] text-white border-white/30'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss notice"
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Primary Management Actions */}
          {canManage && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setConfirmDeleteCat(false);
                  setAddingChannel((v) => !v);
                }}
                className="min-h-[52px] px-4 rounded-2xl bg-white text-black hover:bg-neutral-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Add Channel</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingChannel(false);
                  setConfirmDeleteCat(false);
                  setEditing((v) => !v);
                }}
                className="min-h-[52px] px-4 rounded-2xl bg-[#161618] border border-white/[0.09] hover:border-white/25 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Pencil className="w-4 h-4 shrink-0" />
                <span>Edit Category</span>
              </button>
              <button
                type="button"
                onClick={() => onManageCategoryPermissions?.(category)}
                className="min-h-[52px] px-4 rounded-2xl bg-[#161618] border border-white/[0.09] hover:border-white/25 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>Permissions</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingChannel(false);
                  setEditing(false);
                  setConfirmDeleteCat((v) => !v);
                }}
                className="min-h-[52px] px-4 rounded-2xl bg-[#161618] border border-white/[0.09] hover:border-white/25 text-neutral-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Delete Category</span>
              </button>
            </div>
          )}

          {/* Inline Full-Width Add Channel Panel */}
          <AnimatePresence>
            {canManage && addingChannel && (
              <motion.form
                initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                onSubmit={(e) => void handleAddChannel(e)}
                className="overflow-hidden"
              >
                <div className="rounded-3xl bg-[#161618] border border-white/[0.09] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">Add Channel to {category.name}</h3>
                    <button
                      type="button"
                      onClick={() => setAddingChannel(false)}
                      className="w-8 h-8 rounded-full bg-[#222226] text-neutral-300 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="block space-y-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                        Channel Name
                      </span>
                      <input
                        type="text"
                        value={newChName}
                        onChange={(e) => setNewChName(e.target.value)}
                        placeholder="e.g. tournament-chat"
                        maxLength={40}
                        className="w-full h-11 rounded-2xl bg-[#0B0B0D] border border-white/[0.1] px-3.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/40"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                        Channel Type
                      </span>
                      <select
                        value={newChType}
                        onChange={(e) => setNewChType(e.target.value as GroupChannelType)}
                        className="w-full h-11 rounded-2xl bg-[#0B0B0D] border border-white/[0.1] px-3.5 text-sm text-white focus:outline-none focus:border-white/40"
                      >
                        {CHANNEL_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      Description (optional)
                    </span>
                    <input
                      type="text"
                      value={newChDesc}
                      onChange={(e) => setNewChDesc(e.target.value)}
                      placeholder="What is this channel for?"
                      maxLength={140}
                      className="w-full h-11 rounded-2xl bg-[#0B0B0D] border border-white/[0.1] px-3.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/40"
                    />
                  </label>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={newChPrivate}
                    onClick={() => setNewChPrivate((v) => !v)}
                    className="w-full rounded-2xl bg-[#0B0B0D] border border-white/[0.09] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="text-left">
                      <p className="text-sm font-medium text-white">Private Channel</p>
                      <p className="text-xs text-neutral-400">Only selected roles and admins can view.</p>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center transition-colors ${
                        newChPrivate ? 'bg-white justify-end' : 'bg-[#222226] border border-white/[0.12] justify-start'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full ${newChPrivate ? 'bg-black' : 'bg-neutral-400'}`}
                      />
                    </span>
                  </button>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingChannel(false)}
                      className="h-11 px-5 rounded-2xl bg-[#222226] border border-white/[0.09] text-xs font-semibold text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={creatingCh}
                      className="h-11 px-5 rounded-2xl bg-white text-black text-xs font-bold hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                    >
                      {creatingCh ? 'Creating...' : 'Create Channel'}
                    </button>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Inline Full-Width Edit Category Panel */}
          <AnimatePresence>
            {canManage && editing && (
              <motion.form
                initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                onSubmit={(e) => void handleSaveCategory(e)}
                className="overflow-hidden"
              >
                <div className="rounded-3xl bg-[#161618] border border-white/[0.09] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">Edit Category</h3>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="w-8 h-8 rounded-full bg-[#222226] text-neutral-300 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      Category Name
                    </span>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      maxLength={40}
                      className="w-full h-11 rounded-2xl bg-[#0B0B0D] border border-white/[0.1] px-3.5 text-sm text-white focus:outline-none focus:border-white/40"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                      Description
                    </span>
                    <input
                      type="text"
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      maxLength={140}
                      placeholder="Optional description"
                      className="w-full h-11 rounded-2xl bg-[#0B0B0D] border border-white/[0.1] px-3.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/40"
                    />
                  </label>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={editPrivate}
                    onClick={() => setEditPrivate((v) => !v)}
                    className="w-full rounded-2xl bg-[#0B0B0D] border border-white/[0.09] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="text-left">
                      <p className="text-sm font-medium text-white">Private Category</p>
                      <p className="text-xs text-neutral-400">Restrict visibility using role overrides.</p>
                    </div>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 flex items-center transition-colors ${
                        editPrivate ? 'bg-white justify-end' : 'bg-[#222226] border border-white/[0.12] justify-start'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full ${editPrivate ? 'bg-black' : 'bg-neutral-400'}`}
                      />
                    </span>
                  </button>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="h-11 px-5 rounded-2xl bg-[#222226] border border-white/[0.09] text-xs font-semibold text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="h-11 px-5 rounded-2xl bg-white text-black text-xs font-bold hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                    >
                      {savingEdit ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Inline Rounded Delete Confirmation */}
          <AnimatePresence>
            {canManage && confirmDeleteCat && (
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                className="rounded-3xl bg-[#161618] border border-white/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <h3 className="text-sm font-bold text-white">Delete &ldquo;{category.name}&rdquo;?</h3>
                  <p className="text-xs text-neutral-400 mt-1">
                    Channels inside will become uncategorized. This cannot be undone.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCat(false)}
                    className="h-10 px-4 rounded-2xl bg-[#222226] border border-white/[0.09] text-xs font-semibold text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingCat}
                    onClick={() => void handleConfirmDeleteCategory()}
                    className="h-10 px-4 rounded-2xl bg-white text-black text-xs font-bold hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                  >
                    {deletingCat ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Channels Inside This Category */}
          <section className="rounded-3xl bg-[#161618] border border-white/[0.09] overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">Channels in {category.name}</h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Tap any channel to open it in full-screen chat.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setAddingChannel(true)}
                  className="h-9 px-3.5 rounded-xl bg-[#222226] border border-white/[0.1] hover:border-white/25 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              )}
            </div>

            {channels.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-white">No channels in this category yet</p>
                <p className="text-xs text-neutral-400">
                  Add a text, voice, media, or announcement channel to get started.
                </p>
              </div>
            ) : (
              <div className="px-2.5 pb-3 space-y-1.5">
                {dedupeById(channels).map((ch) => (
                  <div
                    key={ch.id}
                    className="px-3 py-3 rounded-2xl flex items-center gap-3 hover:bg-[#1E1E22] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenChannel(ch)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-2xl bg-[#0E0E10] border border-white/[0.09] flex items-center justify-center text-white shrink-0">
                        {renderTypeIcon(ch)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold text-white truncate">{ch.name}</span>
                          {ch.is_private && (
                            <Lock className="w-3 h-3 text-neutral-400 shrink-0" aria-label="Private" />
                          )}
                          {ch.is_readonly && (
                            <span className="text-[10px] text-neutral-400 font-medium">Read-only</span>
                          )}
                        </div>
                        <p className="text-xs text-neutral-400 truncate mt-0.5">
                          {ch.description || `${ch.channel_type} channel`}
                        </p>
                      </div>
                    </button>

                    {canManage && (
                      <div className="flex items-center gap-1 shrink-0">
                        {onMoveChannel && (
                          <>
                            <button
                              type="button"
                              onClick={() => void onMoveChannel(ch.id, 'up')}
                              aria-label={`Move ${ch.name} up`}
                              className="w-8 h-8 rounded-xl bg-[#0E0E10] border border-white/[0.09] hover:border-white/25 text-neutral-300 flex items-center justify-center cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onMoveChannel(ch.id, 'down')}
                              aria-label={`Move ${ch.name} down`}
                              className="w-8 h-8 rounded-xl bg-[#0E0E10] border border-white/[0.09] hover:border-white/25 text-neutral-300 flex items-center justify-center cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {onManageChannelPermissions && (
                          <button
                            type="button"
                            onClick={() => onManageChannelPermissions(ch)}
                            aria-label={`Permissions for ${ch.name}`}
                            className="w-8 h-8 rounded-xl bg-[#0E0E10] border border-white/[0.09] hover:border-white/25 text-neutral-300 flex items-center justify-center cursor-pointer"
                          >
                            <Shield className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onDeleteChannel && ch.slug !== 'general' && (
                          <button
                            type="button"
                            onClick={() => void onDeleteChannel(ch)}
                            aria-label={`Delete ${ch.name}`}
                            className="w-8 h-8 rounded-xl bg-[#0E0E10] border border-white/[0.09] hover:border-white/25 text-neutral-300 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Category Permissions Card */}
          <section className="rounded-3xl bg-[#161618] border border-white/[0.09] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-white" />
                  Category Permissions
                </h3>
                <p className="text-xs text-neutral-400 mt-1">
                  {catOverrides.length} active role or member override
                  {catOverrides.length === 1 ? '' : 's'} applied to {category.name}.
                </p>
              </div>
              {canManage && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onSyncCategoryPermissions && (
                    <button
                      type="button"
                      disabled={syncingPerms}
                      onClick={() => void handleSyncPerms()}
                      className="h-10 px-4 rounded-2xl bg-[#222226] border border-white/[0.1] hover:border-white/25 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingPerms ? 'animate-spin' : ''}`} />
                      Sync to Channels
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onManageCategoryPermissions?.(category)}
                    className="h-10 px-4 rounded-2xl bg-white text-black text-xs font-bold hover:bg-neutral-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    Manage Permissions
                  </button>
                </div>
              )}
            </div>

            {catOverrides.length === 0 ? (
              <div className="rounded-2xl bg-[#0E0E10] border border-white/[0.07] px-4 py-3 text-xs text-neutral-400">
                No custom overrides yet. Channels in this category inherit the group&apos;s role permissions.
              </div>
            ) : (
              <div className="space-y-2">
                {dedupeById(catOverrides).map((ov) => {
                  const entries = Object.entries(ov.overrides ?? {}).filter(
                    ([, v]) => v === 'allow' || v === 'deny'
                  );
                  return (
                    <div
                      key={ov.id}
                      className="rounded-2xl bg-[#0E0E10] border border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {ov.subject_type === 'role' ? `Role: ${ov.subject_id}` : `Member: ${ov.subject_id}`}
                        </p>
                        <p className="text-[11px] text-neutral-400 mt-0.5 truncate">
                          {entries.map(([k, v]) => `${k}: ${v}`).join(' · ') || 'No overrides'}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-neutral-400 shrink-0">
                        {entries.length} rule{entries.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </motion.section>
  );
};
