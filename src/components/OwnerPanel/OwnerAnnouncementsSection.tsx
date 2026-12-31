import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Edit3,
  Eye,
  History,
  Megaphone,
  RotateCw,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  isValidAnnouncementDownloadUrl,
  type AnnouncementRecord,
} from '../../lib/announcementUrl';
import * as ownerApi from '../../services/ownerApi';
import { AnnouncementDisplayBox } from '../AnnouncementDisplayBox';

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER_CARD = 'rounded-[18px] bg-[#111111] border border-white/30 p-3.5';
const INPUT_CLS =
  'min-h-[42px] px-3.5 rounded-[14px] bg-[#000000] border-[1.5px] border-white/50 focus:border-white text-xs text-white placeholder:text-[#9E9EA8] focus:outline-none w-full';
const BTN_PRIMARY =
  'min-h-[42px] px-4 rounded-[14px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';
const BTN_OUTLINE =
  'min-h-[40px] px-3.5 rounded-[14px] bg-[#0B0B0B] border-[1.5px] border-white/65 hover:border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';

export interface OwnerAnnouncementsSectionProps {
  announcements: AnnouncementRecord[];
  history?: Array<{
    id: string;
    announcement_id: string;
    action: string;
    title?: string | null;
    version?: string | null;
    notifications_sent?: number | null;
    created_at?: string;
  }>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string | null) => void;
  onConfirmDialog: (dialog: {
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }) => void;
}

export const OwnerAnnouncementsSection: React.FC<OwnerAnnouncementsSectionProps> = ({
  announcements,
  history = [],
  onRefresh,
  onToast,
  onError,
  onConfirmDialog,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [version, setVersion] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [category, setCategory] = useState('release');
  const [showPreview, setShowPreview] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const urlValid = !downloadUrl.trim() || isValidAnnouncementDownloadUrl(downloadUrl);

  const previewRecord: AnnouncementRecord = useMemo(
    () => ({
      id: editingId || 'preview',
      title: title.trim() || 'Update Title Preview',
      description: description.trim() || 'Describe what is new in this release.',
      version: version.trim() || '1.0.0',
      download_url: downloadUrl.trim(),
      status: 'published',
    }),
    [editingId, title, description, version, downloadUrl]
  );

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setVersion('');
    setDownloadUrl('');
    setCategory('release');
    setFormError(null);
  };

  const loadForEdit = (item: AnnouncementRecord) => {
    setEditingId(item.id);
    setTitle(item.title || '');
    setDescription(item.description || item.body || '');
    setVersion(item.version || '');
    setDownloadUrl(item.download_url || '');
    setCategory(item.category || 'release');
    setFormError(null);
  };

  const validateDraftFields = (): boolean => {
    if (!title.trim()) {
      setFormError('Title is required.');
      return false;
    }
    if (!description.trim()) {
      setFormError('Description is required.');
      return false;
    }
    if (downloadUrl.trim() && !isValidAnnouncementDownloadUrl(downloadUrl)) {
      setFormError('Download Link must be a valid https:// or http:// URL.');
      return false;
    }
    setFormError(null);
    return true;
  };

  const handleSaveDraft = async () => {
    if (!validateDraftFields()) return;
    setBusyId('save');
    onError(null);
    try {
      if (editingId) {
        await ownerApi.updateOwnerAnnouncement(editingId, {
          title: title.trim(),
          description: description.trim(),
          version: version.trim() || undefined,
          downloadUrl: downloadUrl.trim() || undefined,
          category,
        });
        onToast('Announcement updated (no notifications re-sent).');
      } else {
        await ownerApi.createOwnerAnnouncement({
          title: title.trim(),
          body: description.trim(),
          description: description.trim(),
          version: version.trim() || undefined,
          downloadUrl: downloadUrl.trim() || undefined,
          category,
        });
        onToast('Draft saved. No notifications were sent.');
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save announcement.';
      setFormError(msg);
      onError(msg);
    } finally {
      setBusyId(null);
    }
  };

  const handlePublishStart = (item: AnnouncementRecord) => {
    const url = (item.download_url || '').trim();
    if (!item.title?.trim() || !(item.description || item.body)?.trim() || !item.version?.trim()) {
      onError('Title, Description, and Version are all required before Announcement Start.');
      return;
    }
    if (!isValidAnnouncementDownloadUrl(url)) {
      onError('A valid https:// or http:// Download Link is required before publishing.');
      return;
    }
    onConfirmDialog({
      title: 'Announcement Start — Publish & Notify',
      message: `Publish "${item.title}" (v${item.version}) to all users and send push + in-app notifications now?`,
      confirmLabel: 'Announcement Start',
      onConfirm: async () => {
        setBusyId(item.id);
        try {
          const res = await ownerApi.publishOwnerAnnouncement(item.id);
          onToast(
            res.alreadySent
              ? 'Already published and notified (duplicate send prevented).'
              : `Published! Sent ${Number(res.sent ?? 0)} push/in-app notification(s).`
          );
          await onRefresh();
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Unable to publish announcement.');
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleResend = (item: AnnouncementRecord) => {
    onConfirmDialog({
      title: 'Resend Update Notification',
      message: `Explicitly resend notifications for "${item.title}" (v${item.version || '—'}) to active users?`,
      confirmLabel: 'Resend Now',
      onConfirm: async () => {
        setBusyId(item.id);
        try {
          const res = await ownerApi.resendOwnerAnnouncement(item.id);
          onToast(`Resent notification to ${Number(res.sent ?? 0)} recipient(s).`);
          await onRefresh();
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Unable to resend announcement.');
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleDelete = (item: AnnouncementRecord) => {
    onConfirmDialog({
      title: 'Delete Announcement',
      message: `Permanently delete "${item.title}"?`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setBusyId(item.id);
        try {
          await ownerApi.deleteOwnerAnnouncement(item.id);
          if (editingId === item.id) resetForm();
          onToast('Announcement deleted.');
          await onRefresh();
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Unable to delete announcement.');
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const drafts = announcements.filter((a) => (a.status || 'published') === 'draft');
  const published = announcements.filter((a) => (a.status || 'published') === 'published');

  return (
    <div className="space-y-5">
      {/* Editor Card */}
      <div className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[14px] bg-white text-black flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold uppercase tracking-wider">
                Announcement Manager
              </h2>
              <p className="text-xs text-[#DADADA]">
                Save drafts safely without notifying users. Notifications only send on Announcement Start or explicit Resend.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className={BTN_OUTLINE}
          >
            <Eye className="w-3.5 h-3.5" />
            {showPreview ? 'Hide Preview' : 'Show Preview'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Form Fields */}
          <div className="space-y-3">
            {editingId && (
              <div className="rounded-[12px] bg-[#161616] border border-white/35 px-3 py-2 flex items-center justify-between text-xs">
                <span>Editing announcement — saving will NOT auto-resend notifications.</span>
                <button type="button" onClick={resetForm} className="cursor-pointer hover:opacity-75">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                Title
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., FLICK CHAT v2.4 Update is Live"
                className={INPUT_CLS}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                Description
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                placeholder="What's new, bug fixes, and performance improvements..."
                className={`${INPUT_CLS} py-2.5`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                  Version
                </label>
                <input
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="e.g., 2.4.0"
                  className={INPUT_CLS}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="release">Release</option>
                  <option value="general">General</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="security">Security</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
                Download Link (https:// or http://)
              </label>
              <input
                value={downloadUrl}
                onChange={(e) => setDownloadUrl(e.target.value)}
                placeholder="https://github.com/flickb713-debug/flick-chat/releases/latest"
                className={INPUT_CLS}
              />
              {!urlValid && (
                <p className="text-[11px] text-[#E4E4E7] flex items-center gap-1 pt-0.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  Enter a valid https:// or http:// URL.
                </p>
              )}
            </div>

            {formError && (
              <div className="rounded-[12px] bg-[#181818] border border-white/55 px-3 py-2 text-xs text-white flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={busyId === 'save'}
                onClick={() => void handleSaveDraft()}
                className={BTN_PRIMARY}
              >
                <Save className="w-3.5 h-3.5" />
                {editingId ? 'Save Changes' : 'Save Draft'}
              </button>
              {editingId && (
                <button type="button" onClick={resetForm} className={BTN_OUTLINE}>
                  Cancel Edit
                </button>
              )}
            </div>
          </div>

          {/* Live Preview */}
          {showPreview && (
            <div className="space-y-2 flex flex-col justify-center">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#BDBDBD]">
                Live User Display Preview
              </p>
              <AnnouncementDisplayBox announcement={previewRecord} mode="inline" reducedMotion />
            </div>
          )}
        </div>
      </div>

      {/* Drafts List */}
      <div className={`${CARD} space-y-3`}>
        <h3 className="font-display text-sm font-bold uppercase tracking-wider flex items-center gap-2">
          <Edit3 className="w-4 h-4" />
          Draft Announcements ({drafts.length})
        </h3>
        {drafts.length === 0 ? (
          <p className="text-xs text-[#BDBDBD]">No saved drafts. Create one above to review before publishing.</p>
        ) : (
          <div className="space-y-2.5">
            {drafts.map((item) => (
              <div key={item.id} className={`${INNER_CARD} space-y-3`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-display text-sm font-bold text-white">{item.title}</p>
                      <span className="px-2 py-0.5 rounded-[6px] bg-white/15 border border-white/25 text-[10px] font-bold uppercase">
                        Draft
                      </span>
                      {item.version && (
                        <span className="px-2 py-0.5 rounded-[6px] bg-black border border-white/20 font-mono text-[10px]">
                          v{item.version}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#DADADA] mt-1 line-clamp-2">
                      {item.description || item.body}
                    </p>
                    {item.download_url && (
                      <p className="font-mono text-[10px] text-[#9E9EA8] mt-1 truncate">
                        {item.download_url}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handlePublishStart(item)}
                    className={BTN_PRIMARY}
                  >
                    <Send className="w-3.5 h-3.5" />
                    Announcement Start
                  </button>
                  <button
                    type="button"
                    onClick={() => loadForEdit(item)}
                    className={BTN_OUTLINE}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleDelete(item)}
                    className={BTN_OUTLINE}
                    aria-label="Delete draft"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Published History */}
      <div className={`${CARD} space-y-3`}>
        <h3 className="font-display text-sm font-bold uppercase tracking-wider flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          Published Announcements ({published.length})
        </h3>
        {published.length === 0 ? (
          <p className="text-xs text-[#BDBDBD]">No published announcements yet.</p>
        ) : (
          <div className="space-y-2.5">
            {published.map((item) => (
              <div key={item.id} className={`${INNER_CARD} space-y-3`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-display text-sm font-bold text-white">{item.title}</p>
                      <span className="px-2 py-0.5 rounded-[6px] bg-white text-black text-[10px] font-bold uppercase">
                        Published
                      </span>
                      {item.version && (
                        <span className="px-2 py-0.5 rounded-[6px] bg-black border border-white/25 font-mono text-[10px]">
                          v{item.version}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#DADADA] mt-1">
                      {item.description || item.body}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[10px] font-mono text-[#BDBDBD]">
                      {item.published_at && (
                        <span>Published: {new Date(item.published_at).toLocaleString()}</span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Bell className="w-3 h-3" />
                        Sent: {Number(item.notification_sent_count ?? 0)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => loadForEdit(item)}
                    className={BTN_OUTLINE}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleResend(item)}
                    className={BTN_OUTLINE}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Resend
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleDelete(item)}
                    className={BTN_OUTLINE}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit History */}
      {history.length > 0 && (
        <div className={`${CARD} space-y-2.5`}>
          <h3 className="font-display text-sm font-bold uppercase tracking-wider flex items-center gap-2">
            <History className="w-4 h-4" />
            Announcement Activity History
          </h3>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {history.map((h) => (
              <div key={h.id} className={`${INNER_CARD} flex flex-wrap items-center justify-between gap-2 text-xs`}>
                <div>
                  <span className="font-bold uppercase text-white">{h.action}</span>
                  {h.title && <span className="text-[#DADADA]"> · {h.title}</span>}
                  {h.version && <span className="font-mono text-[#BDBDBD]"> (v{h.version})</span>}
                </div>
                <div className="flex items-center gap-3 text-[10px] font-mono text-[#BDBDBD]">
                  {typeof h.notifications_sent === 'number' && h.notifications_sent > 0 && (
                    <span>{h.notifications_sent} sent</span>
                  )}
                  {h.created_at && <span>{new Date(h.created_at).toLocaleString()}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
