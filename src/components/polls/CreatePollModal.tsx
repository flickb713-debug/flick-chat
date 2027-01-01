import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, Plus, Trash2, X } from 'lucide-react';
import type { GroupChannel, Message, PollIconSelection, PollRecord } from '../../types/flick';
import * as api from '../../services/flickApi';
import { ButtonLoader } from '../PremiumLoader';
import { PollIconDisplay } from './PollIconDisplay';
import {
  PollIconPickerPopover,
  type JoinedServerSummary,
} from './PollIconPickerPopover';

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
  return `opt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyRow(): OptionDraftRow {
  return { id: makeRowId(), label: '', icon: null };
}

export interface CreatePollModalProps {
  isOpen: boolean;
  conversationId: string;
  channelId?: string | null;
  channels?: GroupChannel[];
  contextLabel: string;
  isGroup: boolean;
  joinedServers?: JoinedServerSummary[];
  onClose: () => void;
  onCreated: (payload: { poll: PollRecord; message?: Message | null }) => void;
}

export const CreatePollModal: React.FC<CreatePollModalProps> = ({
  isOpen,
  conversationId,
  channelId,
  channels,
  contextLabel,
  isGroup,
  joinedServers,
  onClose,
  onCreated,
}) => {
  const selectableChannels = useMemo(
    () => (channels ?? []).filter((ch) => ch.channel_type !== 'voice'),
    [channels]
  );
  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    channelId || selectableChannels[0]?.id || ''
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [pollIcon, setPollIcon] = useState<PollIconSelection>(DEFAULT_POLL_ICON);
  const [rows, setRows] = useState<OptionDraftRow[]>(() => [
    createEmptyRow(),
    createEmptyRow(),
  ]);
  const [openPickerTarget, setOpenPickerTarget] = useState<string | null>(null); // 'header' | row.id | null
  const [allowMultipleChoice, setAllowMultipleChoice] = useState(false);
  const [expiresInMinutes, setExpiresInMinutes] = useState<number>(0);
  const [previewMode, setPreviewMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedServers, setLoadedServers] = useState<JoinedServerSummary[]>([]);
  const fetchedServersRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedChannelId(channelId || selectableChannels[0]?.id || '');
  }, [isOpen, channelId, selectableChannels]);

  // Load real joined servers when not supplied by parent so Server Emoji tab works everywhere
  useEffect(() => {
    if (!isOpen) return;
    if (joinedServers && joinedServers.length > 0) return;
    if (fetchedServersRef.current) return;
    fetchedServersRef.current = true;
    api
      .fetchBoostEligibleServers()
      .then((list) => {
        setLoadedServers(
          list.map((s) => ({
            id: s.id,
            name: s.name,
            icon_url: s.icon_url,
          }))
        );
      })
      .catch(() => {
        fetchedServersRef.current = false;
      });
  }, [isOpen, joinedServers]);

  const availableServers = useMemo<JoinedServerSummary[]>(
    () => (joinedServers && joinedServers.length > 0 ? joinedServers : loadedServers),
    [joinedServers, loadedServers]
  );

  if (!isOpen) return null;

  const filledRows = rows.filter((r) => r.label.trim().length > 0);
  const canSubmit = title.trim().length > 0 && filledRows.length >= MIN_OPTIONS && !submitting;

  const handleAddOption = () => {
    if (rows.length >= MAX_OPTIONS) return;
    setRows((prev) => [...prev, createEmptyRow()]);
  };

  const handleRemoveOption = (rowId: string) => {
    if (rows.length <= MIN_OPTIONS) return;
    setRows((prev) => prev.filter((r) => r.id !== rowId));
    setOpenPickerTarget((prev) => (prev === rowId ? null : prev));
  };

  const handleUpdateLabel = (rowId: string, nextLabel: string) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, label: nextLabel } : r)));
  };

  const handleUpdateRowIcon = (rowId: string, selection: PollIconSelection) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, icon: selection } : r)));
    setOpenPickerTarget(null);
  };

  const handleResetAndClose = () => {
    if (submitting) return;
    setTitle('');
    setDescription('');
    setPollIcon(DEFAULT_POLL_ICON);
    setRows([createEmptyRow(), createEmptyRow()]);
    setOpenPickerTarget(null);
    setAllowMultipleChoice(false);
    setExpiresInMinutes(0);
    setPreviewMode(false);
    setError(null);
    onClose();
  };

  const handlePublish = async () => {
    if (!title.trim()) {
      setError('Please enter a poll name or question.');
      return;
    }
    if (filledRows.length < MIN_OPTIONS) {
      setError(`Please add at least ${MIN_OPTIONS} poll options.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const targetChannelId = isGroup
        ? selectedChannelId || channelId || null
        : null;
      const result = await api.createPoll({
        conversationId,
        channelId: targetChannelId,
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
        expiresInMinutes: expiresInMinutes > 0 ? expiresInMinutes : null,
        scope: isGroup ? 'server' : 'dm',
      });
      onCreated({ poll: result.poll, message: result.message });
      handleResetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create poll.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0A0A0A] text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold tracking-tight text-white">Create Poll</h3>
            <p className="truncate text-xs text-white/55">
              Posting to {isGroup ? 'server channel' : 'direct message'} · {contextLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/75 transition hover:bg-white/10 hover:text-white"
            aria-label="Close create poll modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {previewMode ? (
            <div className="rounded-2xl border border-white/15 bg-[#121212] p-4">
              <div className="mb-3 flex items-center gap-3">
                <PollIconDisplay
                  iconEmoji={pollIcon.iconEmoji}
                  iconUrl={pollIcon.iconUrl}
                  iconKind={pollIcon.iconKind}
                  alt={title.trim() || 'Poll icon'}
                />
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-white">{title.trim() || 'Untitled Poll'}</h4>
                  {description.trim() ? (
                    <p className="text-xs text-white/65">{description.trim()}</p>
                  ) : null}
                </div>
              </div>
              <div className="space-y-2">
                {(filledRows.length > 0
                  ? filledRows
                  : [
                      { id: 'pv-1', label: 'Poll option 1', icon: null },
                      { id: 'pv-2', label: 'Poll option 2', icon: null },
                    ]
                ).map((opt) => (
                  <div
                    key={opt.id}
                    className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-black px-3 py-2.5 text-xs font-semibold text-white/90"
                  >
                    {opt.icon ? (
                      <PollIconDisplay
                        iconEmoji={opt.icon.iconEmoji}
                        iconUrl={opt.icon.iconUrl}
                        iconKind={opt.icon.iconKind}
                        sizeClass="h-6 w-6 rounded-lg"
                        textClass="text-sm"
                        alt={opt.label}
                      />
                    ) : null}
                    <span className="truncate">{opt.label}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-white/60">
                <span>Total Votes: 0</span>
                <span className="rounded-lg bg-white px-2.5 py-1 text-[10px] font-extrabold uppercase text-black">
                  Vote Now
                </span>
              </div>
            </div>
          ) : (
            <>
              {/* Target Server Channel selector */}
              {isGroup && selectableChannels.length > 0 && (
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                    Target Channel
                  </label>
                  <select
                    value={selectedChannelId}
                    onChange={(e) => setSelectedChannelId(e.target.value)}
                    aria-label="Target server channel"
                    className="h-10 w-full rounded-xl border border-white/15 bg-black px-3.5 text-xs font-medium text-white focus:border-white focus:outline-none"
                  >
                    {selectableChannels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Poll Header Icon + Name */}
              <div className="flex items-end gap-3">
                <div className="relative shrink-0">
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                    Icon
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenPickerTarget((prev) => (prev === 'header' ? null : 'header'))
                    }
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-black transition hover:border-white/40"
                    aria-label="Choose poll icon"
                  >
                    <PollIconDisplay
                      iconEmoji={pollIcon.iconEmoji}
                      iconUrl={pollIcon.iconUrl}
                      iconKind={pollIcon.iconKind}
                      sizeClass="h-9 w-9 border-0 bg-transparent rounded-lg"
                      textClass="text-xl"
                      alt="Selected poll icon"
                    />
                  </button>
                  <PollIconPickerPopover
                    isOpen={openPickerTarget === 'header'}
                    joinedServers={availableServers}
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
                    Poll Name / Question
                  </label>
                  <input
                    type="text"
                    value={title}
                    maxLength={180}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="What should we play or plan next?"
                    className="w-full rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-white/60">
                  Description (Optional)
                </label>
                <textarea
                  value={description}
                  maxLength={1000}
                  rows={2}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Add extra details or context..."
                  className="w-full resize-none rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white focus:outline-none"
                />
              </div>

              {/* Poll Options: Horizontal [ + Icon ] [ Poll option N input ] [ Delete ] */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/60">
                    POLL OPTIONS ({rows.length}/{MAX_OPTIONS})
                  </label>
                  <span className="text-[10px] font-medium text-white/40">
                    Tap + to add emoji or custom icon
                  </span>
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
                          {/* Left + Icon Picker Trigger */}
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
                              title="Add emoji, server emoji, or custom icon"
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
                              joinedServers={availableServers}
                              selected={row.icon}
                              onSelect={(sel) => handleUpdateRowIcon(row.id, sel)}
                              onClose={() => setOpenPickerTarget(null)}
                              align="left"
                            />
                          </div>

                          {/* Middle Rounded Black Option Input */}
                          <input
                            type="text"
                            value={row.label}
                            maxLength={180}
                            onChange={(e) => handleUpdateLabel(row.id, e.target.value)}
                            placeholder={`Poll option ${idx + 1}`}
                            className="h-11 min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3.5 text-sm text-white placeholder:text-white/35 transition focus:border-white focus:outline-none"
                          />

                          {/* Right Delete / Trash Icon */}
                          <button
                            type="button"
                            disabled={!canDelete}
                            onClick={() => handleRemoveOption(row.id)}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-black text-white/60 transition hover:border-white/35 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-25"
                            aria-label={`Delete poll option ${idx + 1}`}
                            title={canDelete ? 'Remove option' : `Minimum ${MIN_OPTIONS} options required`}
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
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-dashed border-white/25 bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-white/85 transition hover:border-white/50 hover:bg-white/[0.06]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add New Poll Option
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/15 bg-white/[0.03] px-3 py-2.5 text-xs">
                  <span className="font-semibold text-white/85">Allow multiple choices</span>
                  <input
                    type="checkbox"
                    checked={allowMultipleChoice}
                    onChange={(e) => setAllowMultipleChoice(e.target.checked)}
                    className="h-4 w-4 accent-white"
                  />
                </label>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-white/[0.03] px-3 py-2.5 text-xs">
                  <span className="font-semibold text-white/85">Duration</span>
                  <select
                    value={expiresInMinutes}
                    onChange={(e) => setExpiresInMinutes(Number(e.target.value))}
                    className="rounded-lg border border-white/15 bg-black px-2 py-1 text-xs text-white focus:outline-none"
                  >
                    <option value={0}>No limit</option>
                    <option value={60}>1 hour</option>
                    <option value={360}>6 hours</option>
                    <option value={1440}>24 hours</option>
                    <option value={4320}>3 days</option>
                    <option value={10080}>7 days</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {error ? (
            <div className="rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs text-white">
              {error}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={() => setPreviewMode((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10"
          >
            <Eye className="h-3.5 w-3.5" />
            {previewMode ? 'Edit Poll' : 'Preview'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetAndClose}
              className="rounded-xl border border-white/15 bg-transparent px-4 py-2 text-xs font-semibold text-white/80 hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handlePublish}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? <ButtonLoader className="text-black" label="Publishing" /> : 'Publish Poll'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreatePollModal;
