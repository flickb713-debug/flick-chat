import React, { useMemo, useState } from 'react';
import { Check, Loader2, Pencil, Search, Smile, Sticker, Trash2, Upload, X } from 'lucide-react';
import * as api from '../../services/flickApi';
import type { CommunityExpression } from '../../types/flick';
import {
  processImageAsset,
  validateImageFileForProcessing,
} from '../../lib/imageProcessing';
import { APP_EVENTS } from '../../lib/appPreferences';
import { ServerEmojiImg } from '../ServerTagBadge';
import { invalidateServerEmojiCache } from '../../lib/serverEmojiCache';

function notifyExpressionsUpdated(groupId: string) {
  invalidateServerEmojiCache(groupId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APP_EVENTS.expressionsUpdated, { detail: { groupId } }));
  }
}

export interface ExpressionsPanelProps {
  groupId: string;
  mode: 'emoji' | 'sticker' | 'all';
  expressions: CommunityExpression[];
  maxSlots?: number;
  activatedBoostLevel?: number;
  canManage: boolean;
  onChanged: (notice: string) => Promise<void> | void;
  onExpressionCreated?: (expr: CommunityExpression, notice: string) => void;
  onExpressionUpdated?: (expr: CommunityExpression, notice: string) => void;
  onExpressionDeleted?: (exprId: string, notice: string) => void;
  onError: (error: string) => void;
}

export const ExpressionsPanel: React.FC<ExpressionsPanelProps> = ({
  groupId,
  mode,
  expressions,
  maxSlots,
  activatedBoostLevel = 0,
  canManage,
  onChanged,
  onExpressionCreated,
  onExpressionUpdated,
  onExpressionDeleted,
  onError,
}) => {
  const [kind, setKind] = useState<'emoji' | 'sticker' | 'icon'>(
    mode === 'sticker' ? 'sticker' : 'emoji'
  );
  const [name, setName] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [lastTrimNotice, setLastTrimNotice] = useState<string | null>(null);

  // Emoji management modal & rename flow
  const [selectedExpr, setSelectedExpr] = useState<CommunityExpression | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const activeKind = mode === 'all' ? kind : mode;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expressions.filter((e) => {
      if (mode !== 'all' && e.kind !== mode) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [expressions, mode, search]);

  const openEmojiManager = (expr: CommunityExpression) => {
    setSelectedExpr(expr);
    setDraftName(expr.name);
    setIsEditingName(false);
    setRenameErr(null);
  };

  const closeEmojiManager = () => {
    if (renaming) return;
    setSelectedExpr(null);
    setIsEditingName(false);
    setDraftName('');
    setRenameErr(null);
  };

  const handleFileUpload = async (file: File) => {
    if (!canManage || saving) return;
    const valid = validateImageFileForProcessing(file, 4 * 1024 * 1024);
    if (!valid.ok) {
      onError(valid.error);
      return;
    }
    const cleanName = (
      name.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_')
    )
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    if (cleanName.length < 2) {
      onError('Enter an expression name (at least 2 characters).');
      return;
    }
    setSaving(true);
    setUploadErr(null);
    setFailedFile(null);
    setLastTrimNotice(null);
    try {
      const processed = await processImageAsset(
        file,
        activeKind === 'sticker' ? 'sticker' : 'emoji'
      );
      const created = await api.uploadCommunityExpressionFile(groupId, {
        kind: activeKind,
        name: cleanName,
        dataUrl: processed.processedDataUrl,
        originalDataUrl: processed.originalDataUrl,
        thumbnailDataUrl: processed.thumbnailDataUrl,
      });
      setName('');
      setUrlInput('');
      setFailedFile(null);
      setUploadErr(null);
      setLastTrimNotice(
        processed.trimmed
          ? `Auto-cropped transparent padding for ":${cleanName}:" (original kept intact).`
          : `Uploaded ":${cleanName}:" cleanly.`
      );
      const notice = `Uploaded custom ${activeKind} ":${created.name || cleanName}:".`;
      notifyExpressionsUpdated(groupId);
      if (onExpressionCreated) {
        onExpressionCreated(created, notice);
      } else {
        await onChanged(notice);
      }
    } catch (err) {
      const msg = api.extractApiErrorMessage(err, 'Unable to upload expression image.');
      setFailedFile(file);
      setUploadErr(msg);
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleUrlCreate = async () => {
    if (!canManage || saving || !name.trim() || !urlInput.trim()) return;
    setSaving(true);
    try {
      const created = await api.createCommunityExpression(groupId, {
        kind: activeKind,
        name: name.trim(),
        media_url: urlInput.trim(),
      });
      setName('');
      setUrlInput('');
      const notice = `Added custom ${activeKind}.`;
      notifyExpressionsUpdated(groupId);
      if (onExpressionCreated) {
        onExpressionCreated(created, notice);
      } else {
        await onChanged(notice);
      }
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to add expression.'));
    } finally {
      setSaving(false);
    }
  };

  const handleRenameSave = async () => {
    if (!canManage || !selectedExpr || renaming) return;
    const sanitized = draftName
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    if (sanitized.length < 2) {
      setRenameErr('Name must be 2–32 letters, numbers, hyphens, or underscores.');
      return;
    }
    setRenaming(true);
    setRenameErr(null);
    try {
      const updated = await api.renameCommunityExpression(groupId, selectedExpr.id, sanitized);
      setSelectedExpr(updated);
      setDraftName(updated.name);
      setIsEditingName(false);
      const notice = `Renamed ${selectedExpr.kind} to ":${updated.name}:".`;
      notifyExpressionsUpdated(groupId);
      if (onExpressionUpdated) {
        onExpressionUpdated(updated, notice);
      } else {
        await onChanged(notice);
      }
    } catch (err) {
      const msg = api.extractApiErrorMessage(err, 'Unable to rename emoji.');
      setRenameErr(msg);
      onError(msg);
    } finally {
      setRenaming(false);
    }
  };

  const handleDelete = async (exprId: string) => {
    if (!canManage || saving || deletingId === exprId) return;
    setDeletingId(exprId);
    setSaving(true);
    try {
      await api.deleteCommunityExpression(groupId, exprId);
      if (selectedExpr?.id === exprId) closeEmojiManager();
      notifyExpressionsUpdated(groupId);
      if (onExpressionDeleted) {
        onExpressionDeleted(exprId, 'Expression removed.');
      } else {
        await onChanged('Expression removed.');
      }
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to remove expression.'));
    } finally {
      setDeletingId(null);
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="px-1 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="font-display text-base font-bold text-white light:text-black flex items-center gap-2">
            {mode === 'sticker' ? (
              <Sticker className="w-4 h-4" />
            ) : (
              <Smile className="w-4 h-4" />
            )}
            <span>
              {mode === 'emoji'
                ? 'Custom Emoji'
                : mode === 'sticker'
                ? 'Custom Stickers'
                : 'Server Expressions'}
            </span>
          </h3>
          <p className="text-xs text-[#A0A0A0] light:text-neutral-600 mt-0.5 leading-relaxed">
            Upload PNG, WEBP, JPG, or GIF files. Images are auto-cropped with transparency preserved. Click any item to manage or rename it.
          </p>
        </div>
        <span className="text-xs font-mono-tabular text-[#A0A0A0] light:text-neutral-600">
          {typeof maxSlots === 'number'
            ? `${filtered.length} / ${maxSlots} slots (Boost L${activatedBoostLevel})`
            : `${filtered.length} items`}
        </span>
      </div>

      {canManage && (
        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 divide-y divide-[#303030] light:divide-black/10 overflow-hidden">
          {mode === 'all' && (
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-white light:text-black shrink-0">Type</span>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'emoji' | 'sticker' | 'icon')}
                className="bg-transparent text-sm text-[#A0A0A0] light:text-neutral-700 text-end focus:outline-none cursor-pointer"
              >
                <option value="emoji" className="bg-[#151515] text-white">Emoji</option>
                <option value="sticker" className="bg-[#151515] text-white">Sticker</option>
                <option value="icon" className="bg-[#151515] text-white">Custom Icon</option>
              </select>
            </div>
          )}

          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-white light:text-black shrink-0">
              {activeKind === 'sticker' ? 'Sticker Name' : 'Emoji Name'}
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={32}
              placeholder={activeKind === 'sticker' ? 'e.g. gg_clap' : 'e.g. flick_fire'}
              className="flex-1 min-w-0 bg-transparent text-sm text-white light:text-black text-end placeholder:text-[#A0A0A0]/60 focus:outline-none"
            />
          </div>

          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-white light:text-black shrink-0">Image URL</span>
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://... (optional if uploading)"
              className="flex-1 min-w-0 bg-transparent text-sm text-white light:text-black text-end placeholder:text-[#A0A0A0]/60 focus:outline-none"
            />
          </div>

          <div className="p-3.5 flex flex-col sm:flex-row gap-2">
            <label
              className={`flex-1 min-h-[44px] px-4 rounded-[16px] bg-white light:bg-black text-black light:text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 ${
                saving ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              <span>Upload {activeKind === 'sticker' ? 'Sticker' : 'Emoji'} File</span>
              <input
                type="file"
                accept="image/png,image/webp,image/gif,image/jpeg"
                disabled={saving}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload(file);
                  e.target.value = '';
                }}
              />
            </label>

            <button
              type="button"
              disabled={saving || !name.trim() || !urlInput.trim()}
              onClick={() => void handleUrlCreate()}
              className="min-h-[44px] px-4 rounded-[16px] bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 text-xs sm:text-sm font-semibold text-white light:text-black cursor-pointer disabled:opacity-45"
            >
              + Add from URL
            </button>
          </div>
          {uploadErr && failedFile && (
            <div className="px-3.5 py-2.5 bg-[#111111] flex items-center justify-between gap-2 text-xs text-white">
              <span className="truncate flex-1">{uploadErr}</span>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleFileUpload(failedFile)}
                className="px-3 py-1 rounded-lg bg-white text-black font-bold text-[11px] cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}
          {lastTrimNotice && (
            <div className="px-3.5 py-2 bg-[#111111] text-[11px] text-white/90">
              {lastTrimNotice}
            </div>
          )}
        </div>
      )}

      {/* Search + Grid */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-[#A0A0A0] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search expressions..."
            className="w-full h-10 rounded-[14px] bg-[#151515] light:bg-neutral-100 border border-[#303030] light:border-black/15 ps-10 pe-4 text-xs text-white light:text-black placeholder:text-neutral-500 focus:outline-none focus:border-white/50"
          />
        </div>

        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 p-4">
          {filtered.length === 0 ? (
            <p className="text-xs text-[#A0A0A0] light:text-neutral-600 text-center py-4">
              No custom {mode === 'all' ? 'expressions' : `${mode}s`} uploaded yet.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {filtered.map((expr) => (
                <div
                  key={expr.id}
                  className="p-2.5 rounded-[16px] bg-[#1E1E1E] light:bg-white border border-[#303030] light:border-black/10 hover:border-white/40 transition-colors flex items-center gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => openEmojiManager(expr)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    aria-label={`Manage ${expr.name}`}
                  >
                    <ServerEmojiImg
                      src={expr.thumbnail_url || expr.media_url || expr.url}
                      name={expr.name}
                      className="w-9 h-9 rounded-lg shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-white light:text-black truncate">
                        :{expr.name}:
                      </p>
                      <p className="text-[10px] text-[#A0A0A0] light:text-neutral-500 uppercase">
                        {expr.kind}
                      </p>
                    </div>
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={`Delete ${expr.name}`}
                      onClick={() => void handleDelete(expr.id)}
                      className="text-[#A0A0A0] hover:text-white cursor-pointer disabled:opacity-45 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Emoji Management & Name Editing Modal */}
      {selectedExpr && (
        <div
          className="fixed inset-0 z-[220] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Manage Emoji"
          onClick={closeEmojiManager}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[24px] bg-[#0D0D10] border border-white/20 p-5 space-y-4 text-white"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-base font-bold text-white">
                Manage {selectedExpr.kind === 'sticker' ? 'Sticker' : 'Emoji'}
              </h4>
              <button
                type="button"
                disabled={renaming}
                onClick={closeEmojiManager}
                aria-label="Close emoji manager"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center justify-center gap-3 p-5 rounded-[18px] bg-[#16161A] border border-white/10">
              <ServerEmojiImg
                src={selectedExpr.media_url || selectedExpr.url}
                name={selectedExpr.name}
                className="w-20 h-20 rounded-xl"
              />
              {!isEditingName ? (
                <p className="text-sm font-mono font-semibold text-white">
                  :{selectedExpr.name}:
                </p>
              ) : (
                <div className="w-full space-y-1.5">
                  <label htmlFor="rename-emoji-input" className="text-[11px] font-semibold text-[#A1A1AA]">
                    New {selectedExpr.kind === 'sticker' ? 'Sticker' : 'Emoji'} Name
                  </label>
                  <input
                    id="rename-emoji-input"
                    type="text"
                    value={draftName}
                    maxLength={32}
                    autoFocus
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      setRenameErr(null);
                    }}
                    placeholder="letters, numbers, _ or -"
                    className="w-full h-11 px-3.5 rounded-[12px] bg-[#0B0B0D] border border-white/25 text-sm font-mono text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
                  />
                </div>
              )}
            </div>

            {renameErr && (
              <p className="text-xs text-white bg-[#1F1F24] border border-white/25 rounded-xl px-3 py-2">
                {renameErr}
              </p>
            )}

            {canManage ? (
              !isEditingName ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftName(selectedExpr.name);
                      setRenameErr(null);
                      setIsEditingName(true);
                    }}
                    className="flex-1 h-11 rounded-full bg-white text-black text-sm font-bold hover:bg-neutral-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit Name</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDelete(selectedExpr.id)}
                    className="h-11 px-4 rounded-full bg-[#1C1C22] border border-white/20 text-white text-sm font-semibold hover:bg-[#26262E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={renaming}
                    onClick={() => void handleRenameSave()}
                    className="flex-1 h-11 rounded-full bg-white text-black text-sm font-bold hover:bg-neutral-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {renaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    disabled={renaming}
                    onClick={() => {
                      setDraftName(selectedExpr.name);
                      setRenameErr(null);
                      setIsEditingName(false);
                    }}
                    className="flex-1 h-11 rounded-full bg-[#1C1C22] border border-white/20 text-white text-sm font-semibold hover:bg-[#26262E] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )
            ) : (
              <button
                type="button"
                onClick={closeEmojiManager}
                className="w-full h-11 rounded-full bg-[#1C1C22] border border-white/20 text-white text-sm font-semibold cursor-pointer"
              >
                Close
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
