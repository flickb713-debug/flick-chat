import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FolderKanban,
  Hash,
  Layers,
  Loader2,
  Plus,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { authApiFetch } from '../../lib/authFetch';

type TemplateCategory =
  | 'Gaming'
  | 'Community'
  | 'Friends'
  | 'Anime'
  | 'General'
  | 'Custom';

const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  'Gaming',
  'Community',
  'Friends',
  'Anime',
  'General',
  'Custom',
];

interface SavedTemplateSummary {
  id: string;
  short_code: string;
  name: string;
  description: string;
  category: string;
  uses_count: number;
  shareUrl: string;
  created_at: string;
  counts?: {
    categories: number;
    channels: number;
    roles: number;
  };
}

interface PreviewTemplatePayload {
  id: string;
  short_code: string;
  name: string;
  description: string;
  category: string;
  uses_count: number;
  shareUrl: string;
  structure: {
    categories?: Array<{ sourceId: string; name: string; position: number }>;
    channels?: Array<{
      sourceId: string;
      categorySourceId?: string | null;
      name: string;
      channel_type: string;
    }>;
    roles?: Array<{ sourceId: string; name: string; color?: string }>;
  };
}

export interface ServerTemplatesPanelProps {
  groupId: string;
  serverName?: string;
  canManage: boolean;
  themePreset?: string;
  onThemePresetChange?: (value: string) => void;
  onSaveThemePreset?: () => Promise<void> | void;
  savingThemePreset?: boolean;
  onApplied: (notice: string) => Promise<void> | void;
  onError: (msg: string) => void;
}

type TemplatesView = 'home' | 'create' | 'load';

export const ServerTemplatesPanel: React.FC<ServerTemplatesPanelProps> = ({
  groupId,
  serverName,
  canManage,
  themePreset = 'monochrome',
  onThemePresetChange,
  onSaveThemePreset,
  savingThemePreset = false,
  onApplied,
  onError,
}) => {
  const [view, setView] = useState<TemplatesView>('home');
  const [myTemplates, setMyTemplates] = useState<SavedTemplateSummary[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);

  // Create state
  const [tplName, setTplName] = useState(serverName ? `${serverName} Template` : '');
  const [tplDesc, setTplDesc] = useState('');
  const [tplCategory, setTplCategory] = useState<TemplateCategory>('Community');
  const [creating, setCreating] = useState(false);
  const [createProgress, setCreateProgress] = useState(0);
  const [createStepLabel, setCreateStepLabel] = useState('');
  const [createdShareUrl, setCreatedShareUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  // Load state
  const [urlInput, setUrlInput] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState<PreviewTemplatePayload | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyProgress, setApplyProgress] = useState(0);
  const [applyStepLabel, setApplyStepLabel] = useState('');

  // Popup & errors
  const [localError, setLocalError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [successPopup, setSuccessPopup] = useState<{
    open: boolean;
    templateName: string;
    summary?: string;
  }>({ open: false, templateName: '' });

  const loadMyTemplates = useCallback(async () => {
    setLoadingMine(true);
    try {
      const res = await authApiFetch('/api/groups/templates/mine');
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as {
        templates?: SavedTemplateSummary[];
      };
      if (Array.isArray(data.templates)) {
        setMyTemplates(data.templates);
      }
    } catch {
      // ignore transient list refresh failures
    } finally {
      setLoadingMine(false);
    }
  }, []);

  useEffect(() => {
    void loadMyTemplates();
  }, [loadMyTemplates]);

  const handleCopy = async (text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const el = document.createElement('textarea');
        el.value = text;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedUrl(text);
      setTimeout(() => {
        setCopiedUrl((prev) => (prev === text ? null : prev));
      }, 2200);
    } catch {
      onError('Unable to copy template URL.');
    }
  };

  const handleCreateTemplate = async () => {
    if (!canManage || creating) return;
    const cleanName = tplName.trim();
    if (cleanName.length < 2) {
      const msg = 'Template name must be at least 2 characters.';
      setLocalError(msg);
      onError(msg);
      return;
    }

    setCreating(true);
    setLocalError(null);
    setCreatedShareUrl(null);
    setCreateProgress(18);
    setCreateStepLabel('Capturing server categories, channels & roles...');

    try {
      const progressTimer = window.setTimeout(() => {
        setCreateProgress(58);
        setCreateStepLabel('Sanitizing permissions & generating template link...');
      }, 260);

      const res = await authApiFetch(`/api/groups/${encodeURIComponent(groupId)}/templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          description: tplDesc.trim(),
          category: tplCategory,
        }),
      });
      window.clearTimeout(progressTimer);

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        template?: SavedTemplateSummary;
      };
      if (!res.ok || !data.template) {
        throw new Error(data.error || 'Failed to create server template.');
      }

      setCreateProgress(100);
      setCreateStepLabel('Template ready to share.');
      setCreatedShareUrl(data.template.shareUrl);
      await loadMyTemplates();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create server template.';
      setLocalError(msg);
      onError(msg);
      setCreateProgress(0);
      setCreateStepLabel('');
    } finally {
      setCreating(false);
    }
  };

  const handlePreviewTemplate = async () => {
    const raw = urlInput.trim();
    if (!raw) {
      const msg = 'Paste a valid Server Template URL or code.';
      setLocalError(msg);
      onError(msg);
      return;
    }

    setPreviewLoading(true);
    setLocalError(null);
    setPreviewTemplate(null);
    try {
      const encoded = encodeURIComponent(raw);
      const res = await authApiFetch(`/api/groups/templates/preview/${encoded}`);
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        template?: PreviewTemplatePayload;
      };
      if (!res.ok || !data.template) {
        throw new Error(data.error || 'Template not found or invalid URL.');
      }
      setPreviewTemplate(data.template);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load template preview.';
      setLocalError(msg);
      onError(msg);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleApplyTemplate = async () => {
    if (!canManage || !previewTemplate || applying) return;

    setApplying(true);
    setLocalError(null);
    setApplyProgress(22);
    setApplyStepLabel('Creating roles & remapping permissions...');

    try {
      const stepTimer = window.setTimeout(() => {
        setApplyProgress(64);
        setApplyStepLabel('Building categories, channels & overrides...');
      }, 320);

      const res = await authApiFetch(
        `/api/groups/${encodeURIComponent(groupId)}/templates/apply`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            templateUrlOrCode: previewTemplate.short_code,
          }),
        }
      );
      window.clearTimeout(stepTimer);

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        applied?: {
          templateName?: string;
          rolesCreated?: number;
          categoriesCreated?: number;
          channelsCreated?: number;
        };
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load template into this server.');
      }

      setApplyProgress(100);
      setApplyStepLabel('Template loaded successfully.');
      const a = data.applied;
      const summary = a
        ? `Added ${a.categoriesCreated ?? 0} categories, ${a.channelsCreated ?? 0} channels, and ${a.rolesCreated ?? 0} roles.`
        : undefined;
      setSuccessPopup({
        open: true,
        templateName: a?.templateName || previewTemplate.name,
        summary,
      });
      await onApplied('Template loaded successfully');
      setPreviewTemplate(null);
      setUrlInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to apply server template.';
      setLocalError(msg);
      onError(msg);
      setApplyProgress(0);
      setApplyStepLabel('');
    } finally {
      setApplying(false);
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    if (deletingId) return;
    setDeletingId(templateId);
    setLocalError(null);
    try {
      const res = await authApiFetch(`/api/groups/templates/${encodeURIComponent(templateId)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to delete template.');
      setMyTemplates((prev) => prev.filter((t) => t.id !== templateId));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete template.';
      setLocalError(msg);
      onError(msg);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {view !== 'home' && (
            <button
              type="button"
              onClick={() => {
                setView('home');
                setLocalError(null);
                setCreatedShareUrl(null);
                setPreviewTemplate(null);
                setCreateProgress(0);
                setApplyProgress(0);
              }}
              aria-label="Back to Server Templates"
              className="w-9 h-9 rounded-full bg-[#17171B] border border-white/15 flex items-center justify-center text-white hover:border-white/40 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 shrink-0" />
              <span>
                {view === 'create'
                  ? 'Create Server Template'
                  : view === 'load'
                  ? 'Load Server Template'
                  : 'Server Templates'}
              </span>
            </h3>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              {view === 'create'
                ? 'Save categories, channels, roles, and permissions without members or messages.'
                : view === 'load'
                ? 'Paste a FLICK CHAT template link to preview and import its structure safely.'
                : 'Share your server layout or import another server structure in seconds.'}
            </p>
          </div>
        </div>
      </div>

      {/* HOME VIEW — EXACTLY TWO MAIN CHOICE CARDS */}
      {view === 'home' && (
        <div className="space-y-5">
          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
            data-testid="server-templates-choices"
          >
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                setCreatedShareUrl(null);
                setView('create');
              }}
              className="group rounded-[22px] bg-[#141417] hover:bg-[#1B1B20] border border-white/15 hover:border-white/40 p-5 text-left transition-all cursor-pointer flex flex-col gap-3"
            >
              <div className="w-11 h-11 rounded-2xl bg-white text-black flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-base font-bold text-white">
                  Create My Server Template
                </p>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  Package this server&apos;s categories, channels, roles, and permission hierarchy into a shareable template link.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                setPreviewTemplate(null);
                setView('load');
              }}
              className="group rounded-[22px] bg-[#141417] hover:bg-[#1B1B20] border border-white/15 hover:border-white/40 p-5 text-left transition-all cursor-pointer flex flex-col gap-3"
            >
              <div className="w-11 h-11 rounded-2xl bg-[#0B0B0D] text-white border border-white/25 flex items-center justify-center shrink-0">
                <Download className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-base font-bold text-white">
                  Load Another Server&apos;s Template
                </p>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  Paste another server&apos;s Template URL, preview its structure, and apply it cleanly to this server.
                </p>
              </div>
            </button>
          </div>

          {/* Creator's Saved Templates */}
          <div className="rounded-[20px] bg-[#141417] border border-[#2C2C34] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#25252C] flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Your Saved Templates
              </p>
              <span className="text-xs font-mono text-[#7E7E88]">{myTemplates.length}</span>
            </div>
            {loadingMine ? (
              <div className="p-6 flex items-center justify-center text-[#A1A1AA] gap-2 text-xs">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading templates...</span>
              </div>
            ) : myTemplates.length === 0 ? (
              <p className="p-5 text-xs text-[#A1A1AA] text-center">
                No templates created yet. Click &ldquo;Create My Server Template&rdquo; to generate your first shareable URL.
              </p>
            ) : (
              <div className="divide-y divide-[#25252C]">
                {myTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-4 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-white truncate">{tpl.name}</p>
                        <span className="px-2 py-0.5 rounded-md bg-[#1E1E24] border border-white/10 text-[10px] font-semibold text-[#C4C4CC]">
                          {tpl.category}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[#7E7E88] truncate mt-0.5">
                        {tpl.counts?.categories ?? 0} categories · {tpl.counts?.channels ?? 0} channels ·{' '}
                        {tpl.counts?.roles ?? 0} roles · {tpl.uses_count} uses
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopy(tpl.shareUrl)}
                        className="h-9 px-3 rounded-xl bg-white text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-neutral-200"
                      >
                        {copiedUrl === tpl.shareUrl ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === tpl.id}
                        aria-label={`Delete ${tpl.name}`}
                        onClick={() => void handleDeleteTemplate(tpl.id)}
                        className="w-9 h-9 rounded-xl bg-[#1D1D22] border border-white/15 text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer disabled:opacity-45"
                      >
                        {deletingId === tpl.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Compact Theme Preset preserved so existing setting is never lost */}
          {onThemePresetChange && (
            <div className="rounded-[20px] bg-[#141417] border border-[#2C2C34] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">Theme Preset</p>
                <p className="text-[11px] text-[#A1A1AA]">
                  Monochrome surface preset for this server.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={themePreset}
                  disabled={!canManage}
                  onChange={(e) => onThemePresetChange(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/15 text-xs text-white focus:outline-none disabled:opacity-50"
                >
                  <option value="monochrome">Monochrome Black</option>
                  <option value="obsidian">Obsidian Matte</option>
                  <option value="graphite">Graphite Minimal</option>
                  <option value="contrast">High Contrast B&amp;W</option>
                </select>
                {canManage && onSaveThemePreset && (
                  <button
                    type="button"
                    disabled={savingThemePreset}
                    onClick={() => void onSaveThemePreset()}
                    className="h-10 px-4 rounded-xl bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingThemePreset ? 'Saving...' : 'Save'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CREATE VIEW */}
      {view === 'create' && (
        <div className="space-y-4">
          <div className="rounded-[22px] bg-[#141417] border border-[#2C2C34] p-5 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="tpl-name" className="block text-xs font-semibold text-white">
                Template Name
              </label>
              <input
                id="tpl-name"
                type="text"
                maxLength={64}
                value={tplName}
                disabled={creating || !canManage}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Enter your template name"
                className="w-full h-11 px-4 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/50 disabled:opacity-50"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tpl-desc" className="block text-xs font-semibold text-white">
                Template Description
              </label>
              <textarea
                id="tpl-desc"
                rows={3}
                maxLength={500}
                value={tplDesc}
                disabled={creating || !canManage}
                onChange={(e) => setTplDesc(e.target.value)}
                placeholder="Describe your template"
                className="w-full p-3.5 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white placeholder:text-neutral-500 resize-none focus:outline-none focus:border-white/50 disabled:opacity-50"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tpl-type" className="block text-xs font-semibold text-white">
                Template Type
              </label>
              <select
                id="tpl-type"
                value={tplCategory}
                disabled={creating || !canManage}
                onChange={(e) => setTplCategory(e.target.value as TemplateCategory)}
                className="w-full h-11 px-4 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white focus:outline-none focus:border-white/50 disabled:opacity-50"
              >
                {TEMPLATE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
              Only server structure (categories, channels, roles, hierarchy & safe permissions) is included. Members, messages, tokens, webhooks, and private files are never copied.
            </p>

            {(creating || createProgress > 0) && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] text-[#C4C4CC]">
                  <span className="inline-flex items-center gap-1.5">
                    {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {createStepLabel}
                  </span>
                  <span className="font-mono">{createProgress}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-300"
                    style={{ width: `${createProgress}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!canManage || creating}
              onClick={() => void handleCreateTemplate()}
              className="w-full min-h-[48px] px-5 rounded-[16px] bg-white text-black text-sm font-bold tracking-wide hover:bg-neutral-200 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {creating && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>CREATE YOUR TEMPLATE</span>
            </button>
          </div>

          {createdShareUrl && (
            <div className="rounded-[22px] bg-[#141417] border border-white/30 p-5 space-y-3">
              <div className="flex items-center gap-2 text-white">
                <Check className="w-4 h-4" />
                <p className="text-sm font-bold">Template URL</p>
              </div>
              <div className="flex items-center gap-2 rounded-[14px] bg-[#0B0B0D] border border-white/15 p-2 ps-3.5">
                <p className="flex-1 min-w-0 font-mono text-xs text-white truncate">
                  {createdShareUrl}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopy(createdShareUrl)}
                  className="h-9 px-4 rounded-xl bg-white text-black text-xs font-bold tracking-wide inline-flex items-center gap-1.5 cursor-pointer shrink-0 hover:bg-neutral-200"
                >
                  {copiedUrl === createdShareUrl ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>COPIED</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>COPY</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* LOAD VIEW */}
      {view === 'load' && (
        <div className="space-y-4">
          <div className="rounded-[22px] bg-[#141417] border border-[#2C2C34] p-5 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="tpl-url-input" className="block text-xs font-semibold text-white">
                Server Template URL
              </label>
              <input
                id="tpl-url-input"
                type="text"
                value={urlInput}
                disabled={previewLoading || applying}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setLocalError(null);
                }}
                placeholder="Paste another server's template URL"
                className="w-full h-11 px-4 rounded-[14px] bg-[#0B0B0D] border border-white/15 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/50 disabled:opacity-50"
              />
            </div>

            <button
              type="button"
              disabled={previewLoading || applying || !urlInput.trim()}
              onClick={() => void handlePreviewTemplate()}
              className="w-full min-h-[48px] px-5 rounded-[16px] bg-white text-black text-sm font-bold tracking-wide hover:bg-neutral-200 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {previewLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>LOAD TEMPLATE</span>
            </button>
          </div>

          {previewTemplate && (
            <div className="rounded-[22px] bg-[#141417] border border-white/25 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-base font-bold text-white truncate">
                    {previewTemplate.name}
                  </p>
                  {previewTemplate.description && (
                    <p className="text-xs text-[#A1A1AA] mt-0.5 leading-relaxed">
                      {previewTemplate.description}
                    </p>
                  )}
                </div>
                <span className="px-2.5 py-1 rounded-full bg-white text-black text-[10px] font-bold uppercase shrink-0">
                  {previewTemplate.category}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-[#0B0B0D] border border-white/10 p-3 text-center">
                  <FolderKanban className="w-4 h-4 text-white mx-auto mb-1" />
                  <p className="text-sm font-bold text-white font-mono">
                    {previewTemplate.structure.categories?.length ?? 0}
                  </p>
                  <p className="text-[10px] text-[#A1A1AA]">Categories</p>
                </div>
                <div className="rounded-xl bg-[#0B0B0D] border border-white/10 p-3 text-center">
                  <Hash className="w-4 h-4 text-white mx-auto mb-1" />
                  <p className="text-sm font-bold text-white font-mono">
                    {previewTemplate.structure.channels?.length ?? 0}
                  </p>
                  <p className="text-[10px] text-[#A1A1AA]">Channels</p>
                </div>
                <div className="rounded-xl bg-[#0B0B0D] border border-white/10 p-3 text-center">
                  <Shield className="w-4 h-4 text-white mx-auto mb-1" />
                  <p className="text-sm font-bold text-white font-mono">
                    {previewTemplate.structure.roles?.length ?? 0}
                  </p>
                  <p className="text-[10px] text-[#A1A1AA]">Roles</p>
                </div>
              </div>

              {(previewTemplate.structure.channels?.length ?? 0) > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-xl bg-[#0B0B0D] border border-white/10 p-3 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#7E7E88] mb-1.5">
                    Included Channels Preview
                  </p>
                  {(previewTemplate.structure.channels ?? []).slice(0, 18).map((ch) => (
                    <div
                      key={ch.sourceId}
                      className="flex items-center justify-between text-xs text-[#D4D4D8] py-0.5"
                    >
                      <span className="truncate">#{ch.name}</span>
                      <span className="text-[10px] font-mono text-[#7E7E88] uppercase shrink-0">
                        {ch.channel_type}
                      </span>
                    </div>
                  ))}
                  {(previewTemplate.structure.channels?.length ?? 0) > 18 && (
                    <p className="text-[10px] text-[#7E7E88] pt-1">
                      +{(previewTemplate.structure.channels?.length ?? 0) - 18} more channels
                    </p>
                  )}
                </div>
              )}

              {(applying || applyProgress > 0) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#C4C4CC]">
                    <span className="inline-flex items-center gap-1.5">
                      {applying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {applyStepLabel}
                    </span>
                    <span className="font-mono">{applyProgress}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-white transition-all duration-300"
                      style={{ width: `${applyProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!canManage || applying}
                onClick={() => void handleApplyTemplate()}
                className="w-full min-h-[48px] px-5 rounded-[16px] bg-white text-black text-sm font-bold hover:bg-neutral-200 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {applying && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>CONFIRM &amp; LOAD TEMPLATE</span>
              </button>
            </div>
          )}
        </div>
      )}

      {localError && (
        <div className="rounded-2xl bg-[#18181D] border border-white/30 px-4 py-3 text-xs text-white">
          {localError}
        </div>
      )}

      {/* SUCCESS CONFIRMATION POPUP */}
      <AnimatePresence>
        {successPopup.open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label="Template loaded successfully"
            className="fixed inset-0 z-[260] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setSuccessPopup({ open: false, templateName: '' })}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-sm rounded-[26px] bg-[#111114] border border-white/25 p-7 text-center text-white space-y-4"
            >
              <button
                type="button"
                aria-label="Close success popup"
                onClick={() => setSuccessPopup({ open: false, templateName: '' })}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center absolute top-4 end-4 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <motion.div
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 20, delay: 0.08 }}
                className="w-16 h-16 rounded-full bg-white text-black mx-auto flex items-center justify-center"
              >
                <svg viewBox="0 0 24 24" className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round">
                  <motion.path
                    d="M5 13l4 4L19 7"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.42, delay: 0.16, ease: 'easeOut' }}
                  />
                </svg>
              </motion.div>

              <div className="space-y-1.5">
                <h4 className="font-display text-2xl font-bold text-white">Successfully!</h4>
                <p className="text-sm text-[#D4D4D8]">Template loaded successfully</p>
                {successPopup.summary && (
                  <p className="text-xs text-[#9A9AA4] pt-1">{successPopup.summary}</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSuccessPopup({ open: false, templateName: '' })}
                className="w-full h-11 rounded-full bg-white text-black text-sm font-bold hover:bg-neutral-200 cursor-pointer"
              >
                Done
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
