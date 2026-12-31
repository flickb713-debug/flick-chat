import React, { useEffect, useMemo, useState } from 'react';
import { BarChart2, Check, Clock, Lock, Users } from 'lucide-react';
import type { PollRecord } from '../../types/flick';
import * as api from '../../services/flickApi';
import { ButtonLoader, InlineRetryError, PollCardSkeleton } from '../PremiumLoader';
import { PollIconDisplay } from './PollIconDisplay';

export interface PollCardProps {
  pollId?: string | null;
  initialPoll?: PollRecord | null;
  compact?: boolean;
  showVoteNowButton?: boolean;
  onOpenVoteModal?: (pollId: string) => void;
  onPollUpdated?: (poll: PollRecord) => void;
  onVotedSuccess?: (poll: PollRecord) => void;
}

function formatExpiryLabel(expiresAt: string | null): string | null {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return 'Ended';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m left`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h left`;
  const days = Math.floor(hrs / 24);
  return `${days}d left`;
}

export const PollCard: React.FC<PollCardProps> = ({
  pollId,
  initialPoll,
  compact = false,
  showVoteNowButton = false,
  onOpenVoteModal,
  onPollUpdated,
  onVotedSuccess,
}) => {
  const [poll, setPoll] = useState<PollRecord | null>(initialPoll ?? null);
  const [loading, setLoading] = useState<boolean>(!initialPoll && Boolean(pollId));
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialPoll?.my_option_ids ?? []);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialPoll) {
      setPoll(initialPoll);
      setSelectedIds(initialPoll.my_option_ids ?? []);
      setLoading(false);
    }
  }, [initialPoll]);

  useEffect(() => {
    const targetId = pollId || initialPoll?.id;
    if (!targetId) return;
    if (initialPoll && initialPoll.options && initialPoll.options.length > 0) return;
    let active = true;
    setLoading(true);
    setError(null);
    api
      .fetchPollById(targetId)
      .then((fetched) => {
        if (!active) return;
        setPoll(fetched);
        setSelectedIds(fetched.my_option_ids ?? []);
        onPollUpdated?.(fetched);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load poll');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pollId, initialPoll?.id]);

  const totalVotes = useMemo(() => {
    if (!poll) return 0;
    const sum = (poll.options || []).reduce((acc, opt) => acc + Number(opt.vote_count || 0), 0);
    return Math.max(Number(poll.total_votes || 0), sum);
  }, [poll]);

  const isClosed = poll ? poll.status !== 'active' : false;
  const hasVoted = Boolean(poll?.has_voted);
  const showResults = hasVoted || isClosed;
  const expiryLabel = formatExpiryLabel(poll?.expires_at ?? null);

  const toggleOption = (optionId: string) => {
    if (!poll || hasVoted || isClosed || submitting) return;
    if (poll.allow_multiple_choice) {
      setSelectedIds((prev) =>
        prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]
      );
    } else {
      setSelectedIds([optionId]);
    }
  };

  const handleSubmitVote = async () => {
    if (!poll || selectedIds.length === 0 || submitting || hasVoted || isClosed) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.submitPollVote(poll.id, selectedIds);
      setPoll(result.poll);
      setSelectedIds(result.poll.my_option_ids ?? selectedIds);
      onPollUpdated?.(result.poll);
      onVotedSuccess?.(result.poll);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to submit vote';
      setError(msg);
      // Refresh latest poll state on conflict/duplicate vote
      if (msg.toLowerCase().includes('already voted') || msg.toLowerCase().includes('closed')) {
        api
          .fetchPollById(poll.id)
          .then((latest) => {
            setPoll(latest);
            setSelectedIds(latest.my_option_ids ?? []);
            onPollUpdated?.(latest);
          })
          .catch(() => undefined);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <PollCardSkeleton />;
  }

  if (error && !poll) {
    return (
      <InlineRetryError
        message={error}
        onRetry={() => {
          const targetId = pollId || initialPoll?.id;
          if (!targetId) return;
          setLoading(true);
          setError(null);
          api
            .fetchPollById(targetId)
            .then((fetched) => {
              setPoll(fetched);
              setSelectedIds(fetched.my_option_ids ?? []);
              onPollUpdated?.(fetched);
            })
            .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load poll'))
            .finally(() => setLoading(false));
        }}
      />
    );
  }

  if (!poll) return null;

  return (
    <div
      className={`w-full ${compact ? '' : 'max-w-md'} rounded-2xl border border-white/15 bg-[#0F0F0F] p-4 text-white shadow-lg`}
      data-testid={`poll-card-${poll.id}`}
    >
      {/* Header */}
      <div className="flex items-start gap-3">
        <PollIconDisplay
          iconEmoji={poll.icon_emoji || '📊'}
          iconUrl={poll.icon_url}
          iconKind={poll.icon_kind}
          alt={poll.title}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-sm font-bold text-white leading-snug break-words">{poll.title}</h4>
            <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white/70">
              {poll.scope === 'global' ? 'Official' : poll.scope === 'server' ? 'Server Poll' : 'DM Poll'}
            </span>
          </div>
          {poll.description ? (
            <p className="mt-1 text-xs text-white/65 leading-relaxed break-words">{poll.description}</p>
          ) : null}
        </div>
      </div>

      {/* Options */}
      {!showVoteNowButton ? (
        <div className="mt-3.5 space-y-2">
          {(poll.options || []).map((opt) => {
            const count = Number(opt.vote_count || 0);
            const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
            const isSelected = selectedIds.includes(opt.id);
            const isMyVote = (poll.my_option_ids || []).includes(opt.id);

            return (
              <button
                key={opt.id}
                type="button"
                disabled={hasVoted || isClosed || submitting}
                onClick={() => toggleOption(opt.id)}
                className={`relative w-full overflow-hidden rounded-xl border px-3 py-2.5 text-left transition ${
                  isSelected || isMyVote
                    ? 'border-white bg-white/10'
                    : 'border-white/12 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.06]'
                } ${hasVoted || isClosed ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]'}`}
              >
                {showResults ? (
                  <div
                    className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-300 ${
                      isMyVote ? 'bg-white/20' : 'bg-white/10'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                ) : null}
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border ${
                        isSelected || isMyVote
                          ? 'border-white bg-white text-black'
                          : 'border-white/35 bg-transparent'
                      }`}
                    >
                      {(isSelected || isMyVote) && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    {(opt.icon_url || opt.icon_emoji) ? (
                      <PollIconDisplay
                        iconEmoji={opt.icon_emoji}
                        iconUrl={opt.icon_url}
                        iconKind={opt.icon_kind}
                        sizeClass="h-6 w-6 rounded-lg border-white/10"
                        textClass="text-sm"
                        alt={opt.label}
                      />
                    ) : null}
                    <span className="truncate text-xs font-semibold text-white">{opt.label}</span>
                  </div>
                  {showResults ? (
                    <span className="shrink-0 text-[11px] font-bold tabular-nums text-white/85">
                      {pct}% · {count}
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      {error ? (
        <div className="mt-2.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[11px] text-white/90">
          {error}
        </div>
      ) : null}

      {/* Footer stats + actions */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-white/60">
          <span className="inline-flex items-center gap-1 tabular-nums text-white/85">
            <BarChart2 className="h-3.5 w-3.5" />
            Total Votes: {totalVotes}
          </span>
          {poll.allow_multiple_choice ? (
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3" />
              Multi-choice
            </span>
          ) : null}
          {isClosed ? (
            <span className="inline-flex items-center gap-1 text-white/75">
              <Lock className="h-3 w-3" />
              Closed
            </span>
          ) : expiryLabel ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {expiryLabel}
            </span>
          ) : null}
        </div>

        {showVoteNowButton ? (
          <button
            type="button"
            onClick={() => onOpenVoteModal?.(poll.id)}
            className="rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold uppercase tracking-wide text-black transition hover:bg-neutral-200 active:scale-[0.98]"
          >
            {hasVoted || isClosed ? 'View Results' : 'VOTE NOW'}
          </button>
        ) : !hasVoted && !isClosed ? (
          <button
            type="button"
            disabled={selectedIds.length === 0 || submitting}
            onClick={handleSubmitVote}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold uppercase tracking-wide text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
          >
            {submitting ? <ButtonLoader className="text-black" label="Voting" /> : 'Vote Now'}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white">
            <Check className="h-3.5 w-3.5" />
            {hasVoted ? 'Voted' : 'Closed'}
          </span>
        )}
      </div>
    </div>
  );
};

export default PollCard;
