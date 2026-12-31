import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clapperboard,
  Flag,
  Heart,
  Loader2,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { authApiFetch } from '../lib/authFetch';
import { getTierEntitlements } from '../lib/shardsConfig';
import type { Profile, ShardsTier, ShortPost } from '../types/flick';

interface ShortsViewProps {
  profile: Profile;
  shardsTier?: ShardsTier;
  onBack?: () => void;
}

export const ShortsView: React.FC<ShortsViewProps> = ({
  profile,
  shardsTier = 'free',
  onBack,
}) => {
  const [posts, setPosts] = useState<ShortPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [muted, setMuted] = useState(true);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [videoUrlDraft, setVideoUrlDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Report modal
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const tierEnt = getTierEntitlements(shardsTier);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  const loadShorts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authApiFetch('/api/shorts');
      const json = (await res.json().catch(() => ({}))) as {
        posts?: ShortPost[];
        migrationRequired?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Unable to load Shorts.');
      setMigrationRequired(Boolean(json.migrationRequired));
      setPosts(Array.isArray(json.posts) ? json.posts : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Shorts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShorts();
  }, [loadShorts]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (titleDraft.trim().length < 2) {
      setFormError('Enter a Short title (2–120 chars).');
      return;
    }
    const url = videoUrlDraft.trim();
    if (!/^https?:\/\//i.test(url)) {
      setFormError('Enter a valid HTTPS video URL (MP4, WebM, MOV).');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await authApiFetch('/api/shorts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: titleDraft.trim(),
          description: descDraft.trim(),
          videoUrl: url,
          mimeType: url.toLowerCase().includes('.webm') ? 'video/webm' : 'video/mp4',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { post?: ShortPost; error?: string };
      if (!res.ok) throw new Error(json.error || 'Unable to publish Short.');
      if (json.post) setPosts((prev) => [json.post!, ...prev]);
      setCreateOpen(false);
      setTitleDraft('');
      setDescDraft('');
      setVideoUrlDraft('');
      showToast('Short published.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to publish Short.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (shortId: string) => {
    try {
      const res = await authApiFetch(`/api/shorts/${encodeURIComponent(shortId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || 'Unable to delete Short.');
      }
      setPosts((prev) => prev.filter((p) => p.id !== shortId));
      showToast('Short deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleLike = async (shortId: string) => {
    try {
      const res = await authApiFetch(`/api/shorts/${encodeURIComponent(shortId)}/like`, {
        method: 'POST',
      });
      const json = (await res.json().catch(() => ({}))) as {
        liked?: boolean;
        likes_count?: number;
      };
      if (!res.ok) return;
      setPosts((prev) =>
        prev.map((p) =>
          p.id === shortId
            ? {
                ...p,
                liked_by_me: Boolean(json.liked),
                likes_count: typeof json.likes_count === 'number' ? json.likes_count : p.likes_count,
              }
            : p
        )
      );
    } catch {
      // ignore transient errors
    }
  };

  const handleShare = async (post: ShortPost) => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: post.title,
          text: post.description || post.title,
          url: post.video_url,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(post.video_url);
        showToast('Short link copied.');
      }
    } catch {
      // Cancelled
    }
  };

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingId || reportReason.trim().length < 3 || reportBusy) return;
    setReportBusy(true);
    try {
      const res = await authApiFetch(`/api/shorts/${encodeURIComponent(reportingId)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reportReason.trim() }),
      });
      if (res.ok) {
        showToast('Report submitted.');
        setReportingId(null);
        setReportReason('');
      }
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <section
      aria-label="Shorts"
      className="min-h-full bg-[#000000] text-white px-4 pt-4 pb-24 max-w-xl mx-auto space-y-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="w-10 h-10 rounded-xl bg-[#111111] border border-white/20 hover:border-white/50 flex items-center justify-center cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-white" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-wide text-white flex items-center gap-2">
              <Clapperboard className="w-4 h-4 text-white" />
              <span>Shorts</span>
            </h1>
            <p className="text-[11px] text-[#A1A1AA] truncate">
              Vertical videos · Plan limit {tierEnt.uploadLimitLabel}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute Shorts' : 'Mute Shorts'}
            className="w-10 h-10 rounded-xl bg-[#111111] border border-white/20 hover:border-white/50 flex items-center justify-center cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-white" /> : <Volume2 className="w-4 h-4 text-white" />}
          </button>
          <button
            type="button"
            onClick={() => void loadShorts()}
            aria-label="Refresh Shorts"
            className="w-10 h-10 rounded-xl bg-[#111111] border border-white/20 hover:border-white/50 flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-white ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
            className="min-h-[40px] px-3.5 rounded-xl bg-white text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Post</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl bg-[#141414] border border-white/30 px-3.5 py-2 text-xs text-white">
          {toast}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#A1A1AA]">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
          <span>Loading Shorts…</span>
        </div>
      ) : error ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border border-white/20 p-6 text-center space-y-3">
          <p className="text-xs text-[#E4E4E7]">{error}</p>
          <button
            type="button"
            onClick={() => void loadShorts()}
            className="min-h-[38px] px-4 rounded-xl bg-white text-black text-xs font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : migrationRequired ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border border-white/20 p-6 text-center space-y-2">
          <p className="text-sm font-bold text-white">Shorts Database Setup Needed</p>
          <p className="text-xs text-[#A1A1AA]">
            Apply Migration 047 in Supabase SQL Editor to enable dedicated Shorts storage.
          </p>
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border border-white/15 p-10 text-center space-y-3">
          <Clapperboard className="w-7 h-7 text-white/50 mx-auto" />
          <p className="text-sm font-semibold text-white">No Shorts yet</p>
          <p className="text-xs text-[#A1A1AA]">
            Share a vertical video clip separate from chat messages and Shayari.
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="min-h-[40px] px-4 rounded-xl bg-white text-black text-xs font-bold cursor-pointer"
          >
            Post a Short
          </button>
        </div>
      ) : (
        <div className="space-y-5 snap-y snap-mandatory">
          {posts.map((post) => {
            const isMine = post.author_id === profile.id;
            return (
              <article
                key={post.id}
                className="snap-start rounded-[26px] bg-[#080808] border border-white/20 overflow-hidden"
              >
                <div className="relative aspect-[9/14] max-h-[70vh] w-full bg-black flex items-center justify-center">
                  <video
                    src={post.video_url}
                    playsInline
                    controls
                    muted={muted}
                    preload="metadata"
                    className="w-full h-full object-cover"
                  />
                  {/* Floating Action Rail */}
                  <div className="absolute right-3 bottom-16 flex flex-col items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleLike(post.id)}
                      aria-label="Like Short"
                      className={`w-11 h-11 rounded-full border flex flex-col items-center justify-center cursor-pointer backdrop-blur-md ${
                        post.liked_by_me
                          ? 'bg-white text-black border-white'
                          : 'bg-black/65 text-white border-white/30'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${post.liked_by_me ? 'fill-current' : ''}`} />
                      <span className="text-[9px] font-bold leading-none mt-0.5">
                        {post.likes_count || 0}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShare(post)}
                      aria-label="Share Short"
                      className="w-11 h-11 rounded-full bg-black/65 border border-white/30 text-white flex items-center justify-center cursor-pointer backdrop-blur-md"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    {isMine ? (
                      <button
                        type="button"
                        onClick={() => void handleDelete(post.id)}
                        aria-label="Delete Short"
                        className="w-11 h-11 rounded-full bg-black/65 border border-white/30 text-white flex items-center justify-center cursor-pointer backdrop-blur-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setReportingId(post.id);
                          setReportReason('');
                        }}
                        aria-label="Report Short"
                        className="w-11 h-11 rounded-full bg-black/65 border border-white/30 text-white flex items-center justify-center cursor-pointer backdrop-blur-md"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Caption Footer */}
                <div className="p-4 space-y-1.5 bg-[#0A0A0A]">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white">
                      @{post.author?.username || 'flick'}
                    </span>
                    <span className="text-[10px] text-[#9A9A9A]">
                      {post.author?.display_name || ''}
                    </span>
                  </div>
                  <h2 className="text-sm font-bold text-white">{post.title}</h2>
                  {post.description && (
                    <p className="text-xs text-[#CCCCCC] leading-relaxed">{post.description}</p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Post Short Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-label="Post Short"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handlePublish(e)}
            className="w-full max-w-md rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                Post Short
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>
            {formError && (
              <p className="text-xs text-white bg-white/10 border border-white/25 rounded-xl px-3 py-2">
                {formError}
              </p>
            )}
            <input
              type="text"
              required
              maxLength={120}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              placeholder="Title"
              className="w-full min-h-[42px] rounded-xl bg-[#141414] border border-white/20 px-3.5 text-sm text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white"
            />
            <textarea
              rows={3}
              maxLength={1000}
              value={descDraft}
              onChange={(e) => setDescDraft(e.target.value)}
              placeholder="Description (optional)"
              className="w-full rounded-xl bg-[#141414] border border-white/20 px-3.5 py-2.5 text-xs text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white resize-none"
            />
            <input
              type="url"
              required
              value={videoUrlDraft}
              onChange={(e) => setVideoUrlDraft(e.target.value)}
              placeholder="https://... (MP4 or WebM video URL)"
              className="w-full min-h-[42px] rounded-xl bg-[#141414] border border-white/20 px-3.5 text-xs text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white"
            />
            <p className="text-[10px] text-[#9A9A9A]">
              Videos are enforced against your {tierEnt.label} limit ({tierEnt.uploadLimitLabel}).
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl bg-white text-black text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Publishing…' : 'Publish Short'}
            </button>
          </form>
        </div>
      )}

      {/* Report Modal */}
      {reportingId && (
        <div
          role="dialog"
          aria-label="Report Short"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleReport(e)}
            className="w-full max-w-sm rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5 space-y-3"
          >
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Report Short
            </h2>
            <textarea
              rows={3}
              required
              minLength={3}
              maxLength={500}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain why you are reporting this Short…"
              className="w-full rounded-xl bg-[#141414] border border-white/20 p-3 text-xs text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white resize-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setReportingId(null)}
                className="min-h-[40px] rounded-xl bg-[#141414] border border-white/20 text-xs font-semibold text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="min-h-[40px] rounded-xl bg-white text-black text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {reportBusy ? 'Sending…' : 'Report'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
