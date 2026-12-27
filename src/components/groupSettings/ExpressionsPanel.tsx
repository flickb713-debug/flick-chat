import React, { useMemo, useState } from 'react';
import { Loader2, Search, Smile, Sticker, Trash2, Upload } from 'lucide-react';
import * as api from '../../services/flickApi';
import type { CommunityExpression } from '../../types/flick';

export interface ExpressionsPanelProps {
  groupId: string;
  mode: 'emoji' | 'sticker' | 'all';
  expressions: CommunityExpression[];
  canManage: boolean;
  onChanged: (notice: string) => Promise<void> | void;
  onError: (error: string) => void;
}

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

export const ExpressionsPanel: React.FC<ExpressionsPanelProps> = ({
  groupId,
  mode,
  expressions,
  canManage,
  onChanged,
  onError,
}) => {
  const [kind, setKind] = useState<'emoji' | 'sticker' | 'icon'>(
    mode === 'sticker' ? 'sticker' : 'emoji'
  );
  const [name, setName] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const activeKind = mode === 'all' ? kind : mode;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expressions.filter((e) => {
      if (mode !== 'all' && e.kind !== mode) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [expressions, mode, search]);

  const handleFileUpload = async (file: File) => {
    if (!canManage || saving) return;
    if (!file.type.startsWith('image/')) {
      onError('Select a PNG, JPG, WEBP, or GIF image file.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onError('Expression image must be under 4 MB.');
      return;
    }
    const cleanName = (
      name.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]+/g, '_')
    ).slice(0, 32);
    if (cleanName.length < 2) {
      onError('Enter an expression name (at least 2 characters).');
      return;
    }
    setSaving(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      await api.uploadCommunityExpressionFile(groupId, {
        kind: activeKind,
        name: cleanName,
        dataUrl,
      });
      setName('');
      setUrlInput('');
      await onChanged(`Uploaded custom ${activeKind} ":${cleanName}:".`);
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to upload expression image.'));
    } finally {
      setSaving(false);
    }
  };

  const handleUrlCreate = async () => {
    if (!canManage || saving || !name.trim() || !urlInput.trim()) return;
    setSaving(true);
    try {
      await api.createCommunityExpression(groupId, {
        kind: activeKind,
        name: name.trim(),
        media_url: urlInput.trim(),
      });
      setName('');
      setUrlInput('');
      await onChanged(`Added custom ${activeKind}.`);
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to add expression.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (exprId: string) => {
    if (!canManage || saving) return;
    setSaving(true);
    try {
      await api.deleteCommunityExpression(groupId, exprId);
      await onChanged('Expression removed.');
    } catch (err) {
      onError(api.extractApiErrorMessage(err, 'Unable to remove expression.'));
    } finally {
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
            Upload PNG, WEBP, or GIF files directly from your device or paste an image URL.
          </p>
        </div>
        <span className="text-xs font-mono-tabular text-[#A0A0A0] light:text-neutral-600">
          {filtered.length} items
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
                  className="p-2.5 rounded-[16px] bg-[#1E1E1E] light:bg-white border border-[#303030] light:border-black/10 flex items-center gap-2.5"
                >
                  <img
                    src={expr.media_url || expr.url}
                    alt={expr.name}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white light:text-black truncate">
                      :{expr.name}:
                    </p>
                    <p className="text-[10px] text-[#A0A0A0] light:text-neutral-500 uppercase">
                      {expr.kind}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={`Delete ${expr.name}`}
                      onClick={() => void handleDelete(expr.id)}
                      className="text-[#A0A0A0] hover:text-red-400 cursor-pointer disabled:opacity-45 shrink-0"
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
    </div>
  );
};
