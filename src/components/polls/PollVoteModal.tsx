import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { PollRecord } from '../../types/flick';
import * as api from '../../services/flickApi';
import { supabase } from '../../lib/supabase';
import { InlineRetryError, PollCardSkeleton } from '../PremiumLoader';
import PollCard from './PollCard';

export interface PollVoteModalProps {
  pollId: string | null;
  onClose: () => void;
  onVoted?: (poll: PollRecord) => void;
  onOpenConversation?: (conversationId: string, channelId?: string | null) => void;
}

export const PollVoteModal: React.FC<PollVoteModalProps> = ({
  pollId,
  onClose,
  onVoted,
  onOpenConversation,
}) => {
  const [poll, setPoll] = useState<PollRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pollId) {
      setPoll(null);
      setError(null);
      return;
    }
    let active = true;
    const load = () => {
      setLoading(true);
      setError(null);
      api
        .fetchPollById(pollId)
        .then((fetched) => {
          if (active) setPoll(fetched);
        })
        .catch((err) => {
          if (active) setError(err instanceof Error ? err.message : 'Unable to load poll');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    load();

    // Realtime subscription for live vote updates on the open poll
    const client = supabase;
    if (!client) {
      return () => {
        active = false;
      };
    }
    const channel = client
      .channel(`poll-live-${pollId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'polls', filter: `id=eq.${pollId}` },
        () => {
          api.fetchPollById(pollId).then((p) => { if (active) setPoll(p); }).catch(() => undefined);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'poll_votes', filter: `poll_id=eq.${pollId}` },
        () => {
          api.fetchPollById(pollId).then((p) => { if (active) setPoll(p); }).catch(() => undefined);
        }
      )
      .subscribe();

    return () => {
      active = false;
      client.removeChannel(channel).catch(() => undefined);
    };
  }, [pollId]);

  if (!pollId) return null;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Vote on Poll"
    >
      <div className="w-full max-w-md space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="text-xs font-extrabold uppercase tracking-wider text-white/75">
            {poll?.group_name ? `${poll.group_name} Poll` : poll?.scope === 'global' ? 'Official FLICK Poll' : 'Poll Voting'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-black/80 text-white hover:bg-white/15"
            aria-label="Close poll"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading && !poll ? (
          <PollCardSkeleton />
        ) : error && !poll ? (
          <InlineRetryError
            message={error}
            onRetry={() => {
              if (!pollId) return;
              setLoading(true);
              setError(null);
              api
                .fetchPollById(pollId)
                .then((fetched) => setPoll(fetched))
                .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load poll'))
                .finally(() => setLoading(false));
            }}
          />
        ) : (
          <PollCard
            pollId={pollId}
            initialPoll={poll}
            compact
            onPollUpdated={(updated) => setPoll(updated)}
            onVotedSuccess={(updated) => {
              setPoll(updated);
              onVoted?.(updated);
            }}
          />
        )}

        {poll?.conversation_id && onOpenConversation ? (
          <button
            type="button"
            onClick={() => {
              onOpenConversation(poll.conversation_id!, poll.channel_id);
              onClose();
            }}
            className="w-full rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
          >
            Open in {poll.scope === 'server' ? 'Server Channel' : 'Direct Message'}
          </button>
        ) : null}
      </div>
    </div>
  );
};

export default PollVoteModal;
