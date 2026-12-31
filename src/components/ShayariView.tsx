import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Feather,
  Flag,
  Heart,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { authApiFetch } from '../lib/authFetch';
import type { Profile, ShayariPost } from '../types/flick';

const SHAYARI_CATEGORIES = ['All', 'General', 'Love', 'Life', 'Friendship', 'Motivation', 'Sad', 'Attitude'];
const SHAYARI_LANGUAGES = ['English', 'Hindi', 'Urdu', 'Hinglish'];

interface ShayariComment {
  id: string;
  content: string;
  created_at: string;
  author?: {
    id?: string;
    username?: string;
    display_name?: string;
    avatar_url?: string | null;
  } | null;
}

interface ShayariViewProps {
  profile: Profile;
  onBack?: () => void;
}

export const ShayariView: React.FC<ShayariViewProps> = ({ profile, onBack }) => {
  const [posts, setPosts] = useState<ShayariPost[]>([]);
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationRequired, setMigrationRequired] = useState(false);

  // Composer / Edit state
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<ShayariPost | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [catDraft, setCatDraft] = useState('General');
  const [langDraft, setLangDraft] = useState('English');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Comments drawer
  const [activeCommentsPostId, setActiveCommentsPostId] = useState<string | null>(null);
  const [comments, setComments] = useState<ShayariComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  // Report modal
  const [reportingPostId, setReportingPostId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  const loadPosts = useCallback(async (cat: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = cat && cat !== 'All' ? `?category=${encodeURIComponent(cat)}` : '';
      const res = await authApiFetch(`/api/shayari${qs}`);
      const json = (await res.json().catch(() => ({}))) as {
        posts?: ShayariPost[];
        migrationRequired?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Unable to load Shayari.');
      setMigrationRequired(Boolean(json.migrationRequired));
      setPosts(Array.isArray(json.posts) ? json.posts : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Shayari.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPosts(category);
  }, [category, loadPosts]);

  const openNewComposer = () => {
    setEditingPost(null);
    setTitleDraft('');
    setContentDraft('');
    setCatDraft('General');
    setLangDraft('English');
    setFormError(null);
    setComposerOpen(true);
  };

  const openEditComposer = (post: ShayariPost) => {
    setEditingPost(post);
    setTitleDraft(post.title || '');
    setContentDraft(post.content);
    setCatDraft(post.category || 'General');
    setLangDraft(post.language || 'English');
    setFormError(null);
    setComposerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contentDraft.trim().length < 3) {
      setFormError('Write at least 3 characters.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      if (editingPost) {
        const res = await authApiFetch(`/api/shayari/${encodeURIComponent(editingPost.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: titleDraft.trim() || null,
            content: contentDraft.trim(),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { post?: ShayariPost; error?: string };
        if (!res.ok) throw new Error(json.error || 'Unable to update Shayari.');
        setPosts((prev) =>
          prev.map((p) =>
            p.id === editingPost.id
              ? { ...p, title: titleDraft.trim() || null, content: contentDraft.trim() }
              : p
          )
        );
        showToast('Shayari updated.');
      } else {
        const res = await authApiFetch('/api/shayari', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: titleDraft.trim() || null,
            content: contentDraft.trim(),
            category: catDraft,
            language: langDraft,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { post?: ShayariPost; error?: string };
        if (!res.ok) throw new Error(json.error || 'Unable to publish Shayari.');
        if (json.post) setPosts((prev) => [json.post!, ...prev]);
        showToast('Shayari published.');
      }
      setComposerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save Shayari.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (postId: string) => {
    try {
      const res = await authApiFetch(`/api/shayari/${encodeURIComponent(postId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || 'Unable to delete Shayari.');
      }
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      showToast('Shayari deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleLike = async (postId: string) => {
    try {
      const res = await authApiFetch(`/api/shayari/${encodeURIComponent(postId)}/like`, {
        method: 'POST',
      });
      const json = (await res.json().catch(() => ({}))) as {
        liked?: boolean;
        likes_count?: number;
      };
      if (!res.ok) return;
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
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

  const handleShare = async (post: ShayariPost) => {
    const shareText = `${post.title ? `${post.title}\n\n` : ''}${post.content}\n\n— ${post.author?.display_name || 'FLICK CHAT'}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title || 'Shayari on FLICK CHAT', text: shareText });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        showToast('Copied Shayari to clipboard.');
      }
    } catch {
      // User cancelled share sheet
    }
  };

  const openComments = async (postId: string) => {
    setActiveCommentsPostId(postId);
    setComments([]);
    setCommentsLoading(true);
    try {
      const res = await authApiFetch(`/api/shayari/${encodeURIComponent(postId)}/comments`);
      const json = (await res.json().catch(() => ({}))) as { comments?: ShayariComment[] };
      if (res.ok && Array.isArray(json.comments)) {
        setComments(json.comments);
      }
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCommentsPostId || !commentDraft.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      const res = await authApiFetch(
        `/api/shayari/${encodeURIComponent(activeCommentsPostId)}/comments`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: commentDraft.trim() }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        comment?: ShayariComment;
        comments_count?: number;
      };
      if (!res.ok) return;
      if (json.comment) setComments((prev) => [...prev, json.comment!]);
      setCommentDraft('');
      setPosts((prev) =>
        prev.map((p) =>
          p.id === activeCommentsPostId
            ? {
                ...p,
                comments_count:
                  typeof json.comments_count === 'number'
                    ? json.comments_count
                    : (p.comments_count || 0) + 1,
              }
            : p
        )
      );
    } finally {
      setCommentBusy(false);
    }
  };

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingPostId || reportReason.trim().length < 3 || reportBusy) return;
    setReportBusy(true);
    try {
      const res = await authApiFetch(
        `/api/shayari/${encodeURIComponent(reportingPostId)}/report`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: reportReason.trim() }),
        }
      );
      if (res.ok) {
        showToast('Report submitted.');
        setReportingPostId(null);
        setReportReason('');
      }
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <section
      aria-label="Shayari"
      className="min-h-full bg-[#000000] text-white px-4 pt-4 pb-24 max-w-2xl mx-auto space-y-4"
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
              <Feather className="w-4 h-4 text-white" />
              <span>Shayari</span>
            </h1>
            <p className="text-[11px] text-[#A1A1AA] truncate">
              Dedicated poetry &amp; quotes — separate from chat and Shorts.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadPosts(category)}
            aria-label="Refresh Shayari"
            className="w-10 h-10 rounded-xl bg-[#111111] border border-white/20 hover:border-white/50 flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-white ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={openNewComposer}
            className="min-h-[40px] px-3.5 rounded-xl bg-white text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-neutral-200 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Write</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl bg-[#141414] border border-white/30 px-3.5 py-2 text-xs text-white">
          {toast}
        </div>
      )}

      {/* Category Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {SHAYARI_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border cursor-pointer transition-colors ${
              category === cat
                ? 'bg-white text-black border-white'
                : 'bg-[#0D0D0D] text-[#B3B3B3] border-white/15 hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Body */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#A1A1AA]">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
          <span>Loading Shayari…</span>
        </div>
      ) : error ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border border-white/20 p-6 text-center space-y-3">
          <p className="text-xs text-[#E4E4E7]">{error}</p>
          <button
            type="button"
            onClick={() => void loadPosts(category)}
            className="min-h-[38px] px-4 rounded-xl bg-white text-black text-xs font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : migrationRequired ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border border-white/20 p-6 text-center space-y-2">
          <p className="text-sm font-bold text-white">Shayari Database Setup Needed</p>
          <p className="text-xs text-[#A1A1AA]">
            Apply Migration 047 in Supabase SQL Editor to enable dedicated Shayari storage.
          </p>
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border border-white/15 p-10 text-center space-y-3">
          <Feather className="w-7 h-7 text-white/50 mx-auto" />
          <p className="text-sm font-semibold text-white">No Shayari yet</p>
          <p className="text-xs text-[#A1A1AA]">
            Be the first to share a poem or quote in {category}.
          </p>
          <button
            type="button"
            onClick={openNewComposer}
            className="min-h-[40px] px-4 rounded-xl bg-white text-black text-xs font-bold cursor-pointer"
          >
            Write Shayari
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {posts.map((post) => {
            const isMine = post.author_id === profile.id;
            return (
              <article
                key={post.id}
                className="rounded-[24px] bg-[#0A0A0A] border border-white/18 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {post.author?.avatar_url ? (
                      <img
                        src={post.author.avatar_url}
                        alt={post.author.display_name || 'Author'}
                        className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-xs font-bold shrink-0">
                        {(post.author?.display_name || 'U').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        {post.author?.display_name || 'FLICK Member'}
                      </p>
                      <p className="text-[10px] text-[#9A9A9A]">
                        {post.category} · {post.language}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {isMine && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditComposer(post)}
                          aria-label="Edit Shayari"
                          className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-[#CCCCCC] hover:text-white cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(post.id)}
                          aria-label="Delete Shayari"
                          className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-[#CCCCCC] hover:text-white cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    {!isMine && (
                      <button
                        type="button"
                        onClick={() => {
                          setReportingPostId(post.id);
                          setReportReason('');
                        }}
                        aria-label="Report Shayari"
                        className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-[#9A9A9A] hover:text-white cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Reading Surface */}
                <div className="rounded-2xl bg-[#111111] border border-white/10 px-5 py-6 text-center space-y-2.5">
                  {post.title && (
                    <h2 className="font-display text-sm font-bold tracking-wider uppercase text-white/90">
                      {post.title}
                    </h2>
                  )}
                  <p className="text-[15px] leading-8 text-white whitespace-pre-line font-serif">
                    {post.content}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleLike(post.id)}
                      className={`min-h-[34px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        post.liked_by_me
                          ? 'bg-white text-black border-white'
                          : 'bg-[#121212] text-white border-white/15 hover:border-white/40'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${post.liked_by_me ? 'fill-current' : ''}`} />
                      <span>{post.likes_count || 0}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void openComments(post.id)}
                      className="min-h-[34px] px-3 rounded-xl bg-[#121212] border border-white/15 hover:border-white/40 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{post.comments_count || 0}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleShare(post)}
                    className="min-h-[34px] px-3 rounded-xl bg-[#121212] border border-white/15 hover:border-white/40 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Compose / Edit Modal */}
      {composerOpen && (
        <div
          role="dialog"
          aria-label={editingPost ? 'Edit Shayari' : 'Write Shayari'}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleSave(e)}
            className="w-full max-w-md rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                {editingPost ? 'Edit Shayari' : 'Publish Shayari'}
              </h2>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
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
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              maxLength={100}
              placeholder="Title (optional)"
              className="w-full min-h-[42px] rounded-xl bg-[#141414] border border-white/20 px-3.5 text-sm text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white"
            />
            {!editingPost && (
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={catDraft}
                  onChange={(e) => setCatDraft(e.target.value)}
                  className="min-h-[40px] rounded-xl bg-[#141414] border border-white/20 px-3 text-xs text-white focus:outline-none"
                >
                  {SHAYARI_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={langDraft}
                  onChange={(e) => setLangDraft(e.target.value)}
                  className="min-h-[40px] rounded-xl bg-[#141414] border border-white/20 px-3 text-xs text-white focus:outline-none"
                >
                  {SHAYARI_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <textarea
              rows={5}
              maxLength={2000}
              required
              value={contentDraft}
              onChange={(e) => setContentDraft(e.target.value)}
              placeholder="Write your lines here…"
              className="w-full rounded-xl bg-[#141414] border border-white/20 px-3.5 py-3 text-sm text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white resize-none font-serif leading-relaxed"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl bg-white text-black text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Saving…' : editingPost ? 'Save Changes' : 'Publish'}
            </button>
          </form>
        </div>
      )}

      {/* Comments Modal */}
      {activeCommentsPostId && (
        <div
          role="dialog"
          aria-label="Shayari Comments"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5 space-y-3 max-h-[75vh] flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                Comments
              </h2>
              <button
                type="button"
                onClick={() => setActiveCommentsPostId(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2.5 min-h-[80px]">
              {commentsLoading ? (
                <div className="py-6 flex justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                </div>
              ) : comments.length === 0 ? (
                <p className="text-xs text-[#9A9A9A] text-center py-6">No comments yet.</p>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl bg-[#141414] border border-white/10 px-3 py-2.5 space-y-1"
                  >
                    <p className="text-[11px] font-bold text-white">
                      {c.author?.display_name || 'FLICK Member'}
                    </p>
                    <p className="text-xs text-[#E4E4E7]">{c.content}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={(e) => void handleAddComment(e)} className="flex gap-2 shrink-0">
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                maxLength={600}
                placeholder="Add a comment…"
                className="flex-1 min-h-[40px] rounded-xl bg-[#141414] border border-white/20 px-3 text-xs text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white"
              />
              <button
                type="submit"
                disabled={commentBusy || !commentDraft.trim()}
                className="min-h-[40px] px-3.5 rounded-xl bg-white text-black flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportingPostId && (
        <div
          role="dialog"
          aria-label="Report Shayari"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleReport(e)}
            className="w-full max-w-sm rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5 space-y-3"
          >
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Report Shayari
            </h2>
            <textarea
              rows={3}
              required
              minLength={3}
              maxLength={500}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Explain why you are reporting this post…"
              className="w-full rounded-xl bg-[#141414] border border-white/20 p-3 text-xs text-white placeholder:text-[#7A7A7A] focus:outline-none focus:border-white resize-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setReportingPostId(null)}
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
