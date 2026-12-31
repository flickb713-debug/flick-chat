import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BarChart2, Eye, Globe, Lock, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import type { PollIconSelection, PollRecord } from '../../types/flick';
import * as api from '../../services/flickApi';
import { ButtonLoader, PollCardSkeleton } from '../PremiumLoader';
import { PollIconDisplay } from '../polls/PollIconDisplay';
import {
  PollIconPickerPopover,
  type JoinedServerSummary,
} from '../polls/PollIconPickerPopover';

interface OptionDraftRow {
  id: string;
  label: string;
  icon: PollIconSelection | null;
}

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

const DEFAULT_POLL_ICON: PollIconSelection = {
  iconKind: 'emoji',
  iconEmoji: '📊',
  iconUrl: null,
  iconServerId: null,
};

function makeRowId(): string {
  return `owner-opt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyRow(): OptionDraftRow {
  return { id: makeRowId(), label: '', icon: null };
}

const CARD = 'rounded-2xl border border-white/15 bg-[#0A0A0A] p-4 sm:p-5';
const INNER_CARD = 'rounded-xl border border-white/10 bg-[#111111] p-3.5';
const INPUT_CLS =
  'w-full rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white focus:outline-none';
const BTN_PRIMARY =
  'rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold uppercase tracking-wide text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40';
const BTN_OUTLINE =
  'rounded-xl border border-white/20 bg-transparent px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-40';

export interface OwnerPollsSectionProps {
  servers: Array<{ id: string; name: string; icon_url?: string | null }>;
  onNotify?: (message: string) => void;
}

export const OwnerPollsSection: React.FC<OwnerPollsSectionProps> = ({ servers, onNotify }) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [pollIcon, setPollIcon] = useState<PollIconSelection>(DEFAULT_POLL_ICON);
  const [rows, setRows] = useState<OptionDraftRow[]>(() => [
    createEmptyRow(),
    createEmptyRow(),
  ]);
  const [openPickerTarget, setOpenPickerTarget] = useState<string | null>(null);
  const [scope, setScope] = useState<'global' | 'server'>('global');
  const [selectedServerId, setSelectedServerId] = useState<string>(servers[0]?.id || '');
  const [allowMultipleChoice, setAllowMultipleChoice] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [polls, setPolls] = useState<PollRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [joinedServers, setJoinedServers] = useState<JoinedServerSummary[]>(
    servers.map((s) => ({ id: s.id, name: s.name, icon_url: s.icon_url ?? null }))
  );

  const loadOwnerPolls = async () => {
    setLoadingList(true);
    try {
      const list = await api.fetchOwnerPolls();
      setPolls(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load owner polls.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadOwnerPolls();
    // Hydrate actual joined servers for the owner's Server Emoji picker
    api
      .fetchBoostEligibleServers()
      .then((list) => {
        if (list.length > 0) {
          setJoinedServers(
            list.map((s) => ({ id: s.id, name: s.name, icon_url: s.icon_url }))
          );
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!selectedServerId && servers.length > 0) {
      setSelectedServerId(servers[0].id);
    }
  }, [servers, selectedServerId]);

  const filledRows = rows.filter((r) => r.label.trim().length > 0);

  const handleReset = () => {
    setTitle('');
    setDescription('');
    setPollIcon(DEFAULT_POLL_ICON);
    setRows([createEmptyRow(), createEmptyRow()]);
    setOpenPickerTarget(null);
    setAllowMultipleChoice(false);
    setPreviewMode(false);
    setError(null);
  };

  const handleAddOption = () => {
    if (rows.length >= MAX_OPTIONS) return;
    setRows((prev) => [...prev, createEmptyRow()]);
  };

  const handleRemoveOption = (rowId: string) => {
    if (rows.length <= MIN_OPTIONS) return;
    setRows((prev) => prev.filter((r) => r.id !== rowId));
    setOpenPickerTarget((prev) => (prev === rowId ? null : prev));
  };

  const handlePublish = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!title.trim()) {
      setError('Poll Name is required before publishing.');
      return;
    }
    if (filledRows.length < MIN_OPTIONS) {
      setError(`Add at least ${MIN_OPTIONS} poll options before publishing.`);
      return;
    }
    if (scope === 'server' && !selectedServerId) {
      setError('Select a destination server before publishing.');
      return;
    }
    setPublishing(true);
    try {
      const res = await api.createOwnerPoll({
        scope,
        conversationId: scope === 'server' ? selectedServerId : null,
        title: title.trim(),
        description: description.trim(),
        iconEmoji: pollIcon.iconEmoji || '📊',
        iconUrl: pollIcon.iconUrl || null,
        iconKind: pollIcon.iconKind || 'emoji',
        iconServerId: pollIcon.iconServerId || null,
        options: filledRows.map((r) => ({
          label: r.label.trim(),
          iconEmoji: r.icon?.iconEmoji || null,
          iconUrl: r.icon?.iconUrl || null,
          iconKind: r.icon?.iconKind || null,
          iconServerId: r.icon?.iconServerId || null,
        })),
        allowMultipleChoice,
      });
      setPolls((prev) => [res.poll, ...prev]);
      const msg = `Published poll to ${res.recipientCount} users (${res.notificationsCreated} in-app, ${res.pushSent} push sent).`;
      setSuccessMsg(msg);
      onNotify?.(msg);
      handleReset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish poll.');
    } finally {
      setPublishing(false);
    }
  };

  const handleClosePoll = async (pollId: string) => {
    try {
      const updated = await api.closePoll(pollId);
      setPolls((prev) => prev.map((p) => (p.id === pollId ? updated : p)));
      onNotify?.('Poll closed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close poll.');
    }
  };

  const handleDeletePoll = async (pollId: string) => {
    try {
      await api.deletePoll(pollId);
      setPolls((prev) => prev.filter((p) => p.id !== pollId));
      onNotify?.('Poll deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete poll.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Create Poll Form */}
      <div className={CARD}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-white">Create Poll</h3>
            <p className="text-xs text-white/55">
              Publish official polls to all FLICK CHAT users or a specific server.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPreviewMode((p) => !p)}
            className={`${BTN_OUTLINE} inline-flex items-center gap-1.5`}
          >
            <Eye className="h-3.5 w-3.5" />
            {previewMode ? 'Edit' : 'Preview poll'}
          </button>
        </div>

        {previewMode ? (
          <div className={INNER_CARD}>
            <div className="flex items-start gap-3">
              <PollIconDisplay
                iconEmoji={pollIcon.iconEmoji}
                iconUrl={pollIcon.iconUrl}
                iconKind={pollIcon.iconKind}
                alt={title.trim() || 'Poll icon'}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white">{title.trim() || 'Poll Name'}</div>
                <p className="mt-1 text-xs text-white/65">{description.trim() || 'Poll description'}</p>
              </div>
            </div>
            <div className="mt-3 space-y-2">
              {(filledRows.length > 0
                ? filledRows
                : [
                    { id: 'pv1', label: 'Poll option 1', icon: null },
                    { id: 'pv2', label: 'Poll option 2', icon: null },
                  ]
              ).map((o) => (
                <div
                  key={o.id}
                  className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white/85"
                >
                  {o.icon ? (
                    <PollIconDisplay
                      iconEmoji={o.icon.iconEmoji}
                      iconUrl={o.icon.iconUrl}
                      iconKind={o.icon.iconKind}
                      sizeClass="h-6 w-6 rounded-lg"
                      textClass="text-sm"
                      alt={o.label}
                    />
                  ) : null}
                  <span className="truncate">{o.label}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-xs text-white/65">
              <span>Total Votes: 0</span>
              <span className="rounded-lg bg-white px-3 py-1 text-[10px] font-extrabold uppercase text-black">
                VOTE NOW
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex items-end gap-2.5">
                <div className="relative shrink-0">
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                    Icon
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenPickerTarget((prev) => (prev === 'header' ? null : 'header'))
                    }
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black transition hover:border-white/40"
                    aria-label="Choose poll icon"
                  >
                    <PollIconDisplay
                      iconEmoji={pollIcon.iconEmoji}
                      iconUrl={pollIcon.iconUrl}
                      iconKind={pollIcon.iconKind}
                      sizeClass="h-8 w-8 border-0 bg-transparent rounded-lg"
                      textClass="text-lg"
                      alt="Selected poll icon"
                    />
                  </button>
                  <PollIconPickerPopover
                    isOpen={openPickerTarget === 'header'}
                    joinedServers={joinedServers}
                    selected={pollIcon}
                    onSelect={(sel) => {
                      setPollIcon(sel);
                      setOpenPickerTarget(null);
                    }}
                    onClose={() => setOpenPickerTarget(null)}
                    align="left"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                    Poll Name
                  </label>
                  <input
                    type="text"
                    value={title}
                    maxLength={180}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Enter poll name"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                  Destination
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setScope('global')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold transition ${
                      scope === 'global'
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-black text-white/75 hover:border-white/40'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" />
                    App-wide Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope('server')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold transition ${
                      scope === 'server'
                        ? 'border-white bg-white text-black'
                        : 'border-white/15 bg-black text-white/75 hover:border-white/40'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    Selected Server
                  </button>
                </div>
              </div>
            </div>

            {scope === 'server' ? (
              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                  Select Server
                </label>
                <select
                  value={selectedServerId}
                  onChange={(e) => setSelectedServerId(e.target.value)}
                  className={INPUT_CLS}
                >
                  {servers.length === 0 ? (
                    <option value="">No servers available</option>
                  ) : (
                    servers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : null}

            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                Description
              </label>
              <textarea
                value={description}
                maxLength={1000}
                rows={2}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain what users are voting on..."
                className={`${INPUT_CLS} resize-none`}
              />
            </div>

            {/* Poll Options: Horizontal [ + Icon ] [ Poll option N input ] [ Delete ] */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-white/60">
                  POLL OPTIONS ({rows.length}/{MAX_OPTIONS})
                </label>
                <span className="text-[10px] text-white/40">Tap + for server/basic/custom icon</span>
              </div>
              <div className="space-y-2.5">
                <AnimatePresence initial={false}>
                  {rows.map((row, idx) => {
                    const pickerOpen = openPickerTarget === row.id;
                    const canDelete = rows.length > MIN_OPTIONS;
                    return (
                      <motion.div
                        key={row.id}
                        layout
                        initial={{ opacity: 0, y: -6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.97 }}
                        transition={{ duration: 0.16, ease: 'easeOut' }}
                        className="relative flex items-center gap-2"
                      >
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenPickerTarget((prev) => (prev === row.id ? null : row.id))
                            }
                            className={`flex h-11 w-11 items-center justify-center rounded-xl border transition ${
                              pickerOpen || row.icon
                                ? 'border-white/45 bg-[#121212] text-white'
                                : 'border-white/15 bg-black text-white/65 hover:border-white/40 hover:text-white'
                            }`}
                            aria-label={`Choose icon for poll option ${idx + 1}`}
                          >
                            {row.icon ? (
                              <PollIconDisplay
                                iconEmoji={row.icon.iconEmoji}
                                iconUrl={row.icon.iconUrl}
                                iconKind={row.icon.iconKind}
                                sizeClass="h-8 w-8 border-0 bg-transparent rounded-lg"
                                textClass="text-lg"
                                alt={`Option ${idx + 1} icon`}
                              />
                            ) : (
                              <Plus className="h-4 w-4" />
                            )}
                          </button>
                          <PollIconPickerPopover
                            isOpen={pickerOpen}
                            joinedServers={joinedServers}
                            selected={row.icon}
                            onSelect={(sel) => {
                              setRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, icon: sel } : r))
                              );
                              setOpenPickerTarget(null);
                            }}
                            onClose={() => setOpenPickerTarget(null)}
                            align="left"
                          />
                        </div>

                        <input
                          type="text"
                          value={row.label}
                          maxLength={180}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, label: e.target.value } : r))
                            )
                          }
                          placeholder={`Poll option ${idx + 1}`}
                          className="h-11 min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3.5 text-sm text-white placeholder:text-white/35 focus:border-white focus:outline-none"
                        />

                        <button
                          type="button"
                          disabled={!canDelete}
                          onClick={() => handleRemoveOption(row.id)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-black text-white/60 transition hover:border-white/35 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-25"
                          aria-label={`Delete poll option ${idx + 1}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
              {rows.length < MAX_OPTIONS ? (
                <button
                  type="button"
                  onClick={handleAddOption}
                  className={`${BTN_OUTLINE} mt-3 inline-flex items-center gap-1.5 border-dashed`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add New Poll Option
                </button>
              ) : null}
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-white/85">Allow multiple selections</span>
              <input
                type="checkbox"
                checked={allowMultipleChoice}
                onChange={(e) => setAllowMultipleChoice(e.target.checked)}
                className="h-4 w-4 accent-white"
              />
            </label>
          </div>
        )}

        {error ? (
          <div className="mt-3 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-xs text-white">
            {error}
          </div>
        ) : null}
        {successMsg ? (
          <div className="mt-3 rounded-xl border border-white/30 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white">
            {successMsg}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
          <button type="button" onClick={handleReset} disabled={publishing} className={BTN_OUTLINE}>
            Cancel
          </button>
          <button
            type="button"
            onClick={handlePublish}
            disabled={publishing}
            className={`${BTN_PRIMARY} inline-flex items-center gap-2`}
          >
            {publishing ? <ButtonLoader className="text-black" label="Publishing" /> : 'PUBLIC'}
          </button>
        </div>
      </div>

      {/* Published Polls List */}
      <div className={CARD}>
        <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-3">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-white">
            Published Owner Polls
          </h3>
          <button
            type="button"
            onClick={loadOwnerPolls}
            className={`${BTN_OUTLINE} inline-flex items-center gap-1.5 py-1.5`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loadingList ? (
          <div className="space-y-3">
            <PollCardSkeleton />
            <PollCardSkeleton />
          </div>
        ) : polls.length === 0 ? (
          <div className="py-8 text-center text-xs text-white/50">
            No official polls published yet.
          </div>
        ) : (
          <div className="space-y-3">
            {polls.map((poll) => (
              <div key={poll.id} className={INNER_CARD}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <PollIconDisplay
                      iconEmoji={poll.icon_emoji}
                      iconUrl={poll.icon_url}
                      iconKind={poll.icon_kind}
                      sizeClass="h-10 w-10"
                      textClass="text-lg"
                      alt={poll.title}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white">{poll.title}</span>
                        <span className="rounded-md border border-white/15 bg-black px-1.5 py-0.5 text-[10px] font-bold uppercase text-white/70">
                          {poll.scope === 'global' ? 'App-wide' : poll.group_name || 'Server'}
                        </span>
                        <span className="rounded-md border border-white/15 bg-black px-1.5 py-0.5 text-[10px] font-bold uppercase text-white/80">
                          {poll.status}
                        </span>
                      </div>
                      {poll.description ? (
                        <p className="mt-0.5 text-xs text-white/60">{poll.description}</p>
                      ) : null}
                      <div className="mt-1.5 flex items-center gap-3 text-[11px] font-semibold text-white/70 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <BarChart2 className="h-3.5 w-3.5" />
                          Total Votes: {poll.total_votes}
                        </span>
                        <span>{poll.options?.length || 0} options</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {poll.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => handleClosePoll(poll.id)}
                        className={`${BTN_OUTLINE} inline-flex items-center gap-1 py-1.5`}
                      >
                        <Lock className="h-3 w-3" />
                        Close
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleDeletePoll(poll.id)}
                      className={`${BTN_OUTLINE} inline-flex items-center gap-1 py-1.5`}
                      aria-label="Delete poll"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                {poll.options && poll.options.length > 0 ? (
                  <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {poll.options.map((opt) => (
                      <div
                        key={opt.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {(opt.icon_url || opt.icon_emoji) ? (
                            <PollIconDisplay
                              iconEmoji={opt.icon_emoji}
                              iconUrl={opt.icon_url}
                              iconKind={opt.icon_kind}
                              sizeClass="h-5 w-5 rounded-md border-white/10"
                              textClass="text-xs"
                              alt={opt.label}
                            />
                          ) : null}
                          <span className="truncate text-white/85">{opt.label}</span>
                        </div>
                        <span className="ml-2 shrink-0 font-bold tabular-nums text-white/70">
                          {opt.vote_count}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default OwnerPollsSection;
