import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Megaphone,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  getDefaultOfficialBoardConfig,
  OFFICIAL_BOARD_THEME_PRESETS,
  type OfficialBoardAnnouncement,
  type OfficialBoardConfig,
  type OfficialBoardLayout,
  type OfficialBoardTheme,
  type OfficialBoardVisibility,
} from '../../lib/officialBoard';
import { OfficialBoardBanner } from '../OfficialBoardBanner';
import * as ownerApi from '../../services/ownerApi';

interface OwnerOfficialBoardSectionProps {
  config: OfficialBoardConfig | null;
  previousConfig: OfficialBoardConfig | null;
  loading: boolean;
  onUpdated: (next: { config: OfficialBoardConfig; previousConfig: OfficialBoardConfig | null }) => void;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/25 p-4';
const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[14px] bg-[#000000] border border-white/35 focus:border-white text-xs text-white placeholder:text-[#9A9AA3] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[42px] px-4 rounded-[14px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-2';
const BTN_OUTLINE =
  'min-h-[42px] px-4 rounded-[14px] bg-[#0B0B0B] border border-white/55 text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-2';

const THEME_KEYS = Object.keys(OFFICIAL_BOARD_THEME_PRESETS) as OfficialBoardTheme[];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

export const OwnerOfficialBoardSection: React.FC<OwnerOfficialBoardSectionProps> = ({
  config,
  previousConfig,
  loading,
  onUpdated,
  onToast,
  onError,
}) => {
  const [draft, setDraft] = useState<OfficialBoardConfig>(
    () => config ?? getDefaultOfficialBoardConfig()
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [uploadingKind, setUploadingKind] = useState<'logo' | 'banner' | 'profile' | null>(null);

  const [newAnnTitle, setNewAnnTitle] = useState('');
  const [newAnnBody, setNewAnnBody] = useState('');
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [editingAnnTitle, setEditingAnnTitle] = useState('');
  const [editingAnnBody, setEditingAnnBody] = useState('');

  useEffect(() => {
    if (config) {
      setDraft(config);
    }
  }, [config]);

  const updateField = <K extends keyof OfficialBoardConfig>(
    key: K,
    value: OfficialBoardConfig[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const applyThemePreset = (theme: OfficialBoardTheme) => {
    const preset = OFFICIAL_BOARD_THEME_PRESETS[theme];
    setDraft((prev) => ({
      ...prev,
      boardTheme: theme,
      boardBackground: preset.background,
      boardTextColor: preset.textColor,
      boardMutedTextColor: preset.mutedTextColor,
    }));
  };

  const handleImageUpload = async (
    kind: 'logo' | 'banner' | 'profile',
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      onError('Please upload a PNG, JPG, WebP, or GIF image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onError('Image must be smaller than 5 MB.');
      return;
    }

    try {
      setUploadingKind(kind);
      const dataUrl = await readFileAsDataUrl(file);
      const res = await ownerApi.uploadOwnerOfficialBoardImage({
        kind,
        dataUrl,
        fileName: file.name,
      });
      if (kind === 'logo') updateField('boardLogoUrl', res.url);
      if (kind === 'banner') updateField('boardBannerUrl', res.url);
      if (kind === 'profile') updateField('boardProfileImageUrl', res.url);
      onToast(`${kind.charAt(0).toUpperCase() + kind.slice(1)} image uploaded.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to upload image.');
    } finally {
      setUploadingKind(null);
    }
  };

  const handleAddAnnouncement = () => {
    const title = newAnnTitle.trim();
    const body = newAnnBody.trim();
    if (!title && !body) return;
    const nowIso = new Date().toISOString();
    const nextItem: OfficialBoardAnnouncement = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: title || 'Official Update',
      body,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    updateField('announcements', [nextItem, ...draft.announcements].slice(0, 30));
    setNewAnnTitle('');
    setNewAnnBody('');
  };

  const startEditAnnouncement = (ann: OfficialBoardAnnouncement) => {
    setEditingAnnId(ann.id);
    setEditingAnnTitle(ann.title);
    setEditingAnnBody(ann.body);
  };

  const saveEditAnnouncement = () => {
    if (!editingAnnId) return;
    const nowIso = new Date().toISOString();
    updateField(
      'announcements',
      draft.announcements.map((a) =>
        a.id === editingAnnId
          ? {
              ...a,
              title: editingAnnTitle.trim() || 'Official Update',
              body: editingAnnBody.trim(),
              updatedAt: nowIso,
            }
          : a
      )
    );
    setEditingAnnId(null);
    setEditingAnnTitle('');
    setEditingAnnBody('');
  };

  const deleteAnnouncement = (id: string) => {
    updateField(
      'announcements',
      draft.announcements.filter((a) => a.id !== id)
    );
    if (editingAnnId === id) {
      setEditingAnnId(null);
    }
  };

  const handleSaveChanges = async () => {
    try {
      setBusyAction('save');
      const res = await ownerApi.saveOwnerOfficialBoard(draft);
      onUpdated({ config: res.config, previousConfig: res.previousConfig });
      onToast('Official Board changes saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save Official Board changes.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublish = async () => {
    try {
      setBusyAction('publish');
      const res = await ownerApi.publishOwnerOfficialBoard(draft);
      onUpdated({ config: res.config, previousConfig: res.previousConfig });
      onToast('Official Board published live to all users.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to publish Official Board.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnpublish = async () => {
    try {
      setBusyAction('unpublish');
      const res = await ownerApi.unpublishOwnerOfficialBoard();
      onUpdated({ config: res.config, previousConfig: res.previousConfig });
      onToast('Official Board unpublished.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to unpublish Official Board.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestore = async () => {
    try {
      setBusyAction('restore');
      const res = await ownerApi.restoreOwnerOfficialBoard();
      onUpdated({ config: res.config, previousConfig: res.previousConfig });
      onToast('Previous Official Board settings restored.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to restore previous settings.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !config) {
    return (
      <div className={CARD}>
        <p className="text-xs text-[#C4C4CC]">Loading Official Board settings…</p>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="owner-official-board-section">
      {/* Header & Action Bar */}
      <div className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold uppercase tracking-wide">
              Official Board Management
            </h2>
            <p className="text-xs text-[#B8B8C2] mt-1">
              Customize FLICK CHAT OFFICIAL BOARD branding, banner, theme, announcements, and visibility in real time.
            </p>
          </div>
          <span
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wider border inline-flex items-center gap-1.5 ${
              draft.status === 'published'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
                : 'bg-white/10 text-[#DADADA] border-white/25'
            }`}
          >
            {draft.status === 'published' ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span>{draft.status}</span>
          </span>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleSaveChanges}
            disabled={busyAction !== null}
            className={BTN_OUTLINE}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{busyAction === 'save' ? 'Saving…' : 'SAVE CHANGES'}</span>
          </button>
          <button
            type="button"
            onClick={handlePublish}
            disabled={busyAction !== null}
            className={BTN_PRIMARY}
          >
            <Send className="w-3.5 h-3.5" />
            <span>{busyAction === 'publish' ? 'Publishing…' : 'PUBLISH'}</span>
          </button>
          {draft.status === 'published' && (
            <button
              type="button"
              onClick={handleUnpublish}
              disabled={busyAction !== null}
              className={BTN_OUTLINE}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>{busyAction === 'unpublish' ? 'Updating…' : 'UNPUBLISH'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRestore}
            disabled={busyAction !== null || !previousConfig}
            className={BTN_OUTLINE}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{busyAction === 'restore' ? 'Restoring…' : 'RESTORE PREVIOUS'}</span>
          </button>
        </div>
      </div>

      {/* Live Preview */}
      <div className={`${CARD} space-y-3`}>
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#E4E4E7]">
          <Eye className="w-4 h-4" />
          <span>Live Preview</span>
        </div>
        <OfficialBoardBanner config={draft} preview />
      </div>

      {/* Core Identity & Branding */}
      <div className={`${CARD} space-y-4`}>
        <h3 className="font-display text-sm font-bold uppercase tracking-wider">
          Identity, Images & Layout
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              1. Board Name
            </span>
            <input
              value={draft.boardName}
              onChange={(e) => updateField('boardName', e.target.value)}
              maxLength={80}
              placeholder="FLICK CHAT OFFICIAL BOARD"
              className={INPUT_CLS}
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              10. Board Visibility
            </span>
            <select
              value={draft.visibility}
              onChange={(e) =>
                updateField('visibility', e.target.value as OfficialBoardVisibility)
              }
              className={INPUT_CLS}
            >
              <option value="public">Public (All visitors & users)</option>
              <option value="members">Signed-in members only</option>
              <option value="hidden">Hidden</option>
            </select>
          </label>

          <label className="space-y-1.5 block md:col-span-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              4. Board Description
            </span>
            <textarea
              value={draft.boardDescription}
              onChange={(e) => updateField('boardDescription', e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Describe what users will find on the Official Board..."
              className={`${INPUT_CLS} py-2.5`}
            />
          </label>
        </div>

        {/* Image Fields */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {(
            [
              { key: 'boardLogoUrl', kind: 'logo', label: '2. Board Logo' },
              { key: 'boardBannerUrl', kind: 'banner', label: '3. Board Banner' },
              { key: 'boardProfileImageUrl', kind: 'profile', label: '5. Board Profile Image' },
            ] as const
          ).map(({ key, kind, label }) => (
            <div key={kind} className={`${INNER_CARD} space-y-2.5`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#E4E4E7] inline-flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </span>
                {draft[key] && (
                  <button
                    type="button"
                    onClick={() => updateField(key, '')}
                    className="text-[10px] text-rose-300 hover:text-rose-200 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
              <input
                value={draft[key]}
                onChange={(e) => updateField(key, e.target.value)}
                placeholder="https://... or upload image"
                className={INPUT_CLS}
              />
              <label className={`${BTN_OUTLINE} w-full`}>
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingKind === kind ? 'Uploading…' : 'Upload / Replace'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => void handleImageUpload(kind, e)}
                  disabled={uploadingKind !== null}
                />
              </label>
            </div>
          ))}
        </div>

        {/* Theme, Background, Colors & Layout */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              7. Board Theme
            </span>
            <select
              value={draft.boardTheme}
              onChange={(e) => applyThemePreset(e.target.value as OfficialBoardTheme)}
              className={INPUT_CLS}
            >
              {THEME_KEYS.map((key) => (
                <option key={key} value={key}>
                  {OFFICIAL_BOARD_THEME_PRESETS[key].label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              11. Board Layout
            </span>
            <select
              value={draft.layout}
              onChange={(e) => updateField('layout', e.target.value as OfficialBoardLayout)}
              className={INPUT_CLS}
            >
              <option value="banner">Full Banner</option>
              <option value="split">Split Card</option>
              <option value="compact">Compact Strip</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              8. Primary Text Color
            </span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(draft.boardTextColor) ? draft.boardTextColor : '#ffffff'}
                onChange={(e) => updateField('boardTextColor', e.target.value)}
                className="h-[42px] w-12 rounded-xl bg-transparent border border-white/35 cursor-pointer shrink-0"
              />
              <input
                value={draft.boardTextColor}
                onChange={(e) => updateField('boardTextColor', e.target.value)}
                className={INPUT_CLS}
              />
            </div>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              8. Muted Text Color
            </span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={
                  /^#[0-9a-fA-F]{6}$/.test(draft.boardMutedTextColor)
                    ? draft.boardMutedTextColor
                    : '#b3b3b3'
                }
                onChange={(e) => updateField('boardMutedTextColor', e.target.value)}
                className="h-[42px] w-12 rounded-xl bg-transparent border border-white/35 cursor-pointer shrink-0"
              />
              <input
                value={draft.boardMutedTextColor}
                onChange={(e) => updateField('boardMutedTextColor', e.target.value)}
                className={INPUT_CLS}
              />
            </div>
          </label>

          <label className="space-y-1.5 block md:col-span-2 lg:col-span-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C4C4CC]">
              6. Board Background (Hex color or CSS linear-gradient)
            </span>
            <input
              value={draft.boardBackground}
              onChange={(e) => updateField('boardBackground', e.target.value)}
              placeholder="linear-gradient(135deg, #0D0D10 0%, #16161C 100%)"
              className={INPUT_CLS}
            />
          </label>
        </div>
      </div>

      {/* Announcements CRUD */}
      <div className={`${CARD} space-y-4`}>
        <div className="flex items-center gap-2">
          <Megaphone className="w-4 h-4" />
          <h3 className="font-display text-sm font-bold uppercase tracking-wider">
            9. Board Announcements ({draft.announcements.length})
          </h3>
        </div>

        <div className={`${INNER_CARD} space-y-3`}>
          <input
            value={newAnnTitle}
            onChange={(e) => setNewAnnTitle(e.target.value)}
            maxLength={120}
            placeholder="Announcement title"
            className={INPUT_CLS}
          />
          <textarea
            value={newAnnBody}
            onChange={(e) => setNewAnnBody(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="Announcement message shown on the board..."
            className={`${INPUT_CLS} py-2.5`}
          />
          <button type="button" onClick={handleAddAnnouncement} className={BTN_PRIMARY}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Announcement</span>
          </button>
        </div>

        {draft.announcements.length === 0 ? (
          <p className="text-xs text-[#9E9EA8]">No board announcements added yet.</p>
        ) : (
          <div className="space-y-2.5">
            {draft.announcements.map((ann) => {
              const isEditing = editingAnnId === ann.id;
              return (
                <div key={ann.id} className={`${INNER_CARD} space-y-2`}>
                  {isEditing ? (
                    <>
                      <input
                        value={editingAnnTitle}
                        onChange={(e) => setEditingAnnTitle(e.target.value)}
                        className={INPUT_CLS}
                      />
                      <textarea
                        value={editingAnnBody}
                        onChange={(e) => setEditingAnnBody(e.target.value)}
                        rows={2}
                        className={`${INPUT_CLS} py-2.5`}
                      />
                      <div className="flex gap-2">
                        <button type="button" onClick={saveEditAnnouncement} className={BTN_PRIMARY}>
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAnnId(null)}
                          className={BTN_OUTLINE}
                        >
                          Cancel
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{ann.title}</p>
                        {ann.body && (
                          <p className="text-xs text-[#B8B8C2] mt-1 whitespace-pre-wrap">
                            {ann.body}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditAnnouncement(ann)}
                          aria-label="Edit announcement"
                          className="p-2 rounded-xl border border-white/25 hover:bg-white/10 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteAnnouncement(ann.id)}
                          aria-label="Delete announcement"
                          className="p-2 rounded-xl border border-rose-400/35 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
