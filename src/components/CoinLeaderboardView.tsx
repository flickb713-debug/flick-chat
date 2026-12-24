import React from 'react';
import { ArrowLeft, Coins, Crown, Medal, RefreshCw, Trophy } from 'lucide-react';
import type { CoinLeaderboardPayload } from '../types/flick';
import { formatCoins } from '../data/shopCatalog';
import { dedupeByKey } from '../lib/dedupe';
import { Avatar } from './Avatar';

interface CoinLeaderboardViewProps {
  data: CoinLeaderboardPayload | null;
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onRetry: () => void;
}

export const CoinLeaderboardView: React.FC<CoinLeaderboardViewProps> = ({
  data,
  loading,
  error,
  onBack,
  onRetry,
}) => {
  return (
    <div className="flex flex-col h-full w-full bg-[#000000] text-white overflow-hidden">
      {/* Header */}
      <header className="px-4 sm:px-6 py-3.5 border-b border-white/20 bg-[#000000]/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Coin Center"
            className="min-h-[44px] min-w-[44px] rounded-[18px] bg-[#0B0B0B] border border-white/25 hover:border-white/60 text-white flex items-center justify-center cursor-pointer press-scale transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold text-white truncate">
              Coin Leaderboard
            </h1>
            <p className="text-xs text-[#A3A3A3] truncate">
              Global coin rankings
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          aria-label="Refresh leaderboard"
          className="min-h-[44px] min-w-[44px] rounded-[18px] bg-[#0B0B0B] border border-white/25 hover:border-white/60 text-white flex items-center justify-center cursor-pointer press-scale disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 text-white ${loading ? 'animate-spin' : ''}`} />
        </button>
      </header>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-24">
        <div className="max-w-2xl mx-auto space-y-5">
          {loading && !data ? (
            <div className="space-y-3" aria-label="Loading leaderboard">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-[72px] rounded-[22px] bg-[#0B0B0B] border border-white/15 fc-skeleton"
                />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-[24px] bg-[#0B0B0B] border border-white/30 p-8 text-center space-y-4">
              <Trophy className="w-8 h-8 text-white/70 mx-auto" />
              <div className="space-y-1">
                <p className="font-display text-base font-bold text-white">
                  Could not load leaderboard
                </p>
                <p className="text-xs text-[#BDBDBD]">{error}</p>
              </div>
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[44px] px-5 rounded-[18px] bg-[#111111] border border-white text-xs font-bold text-white cursor-pointer press-scale"
              >
                Try Again
              </button>
            </div>
          ) : !data || data.entries.length === 0 ? (
            <div className="rounded-[24px] bg-[#0B0B0B] border border-white/25 p-10 text-center space-y-2">
              <Trophy className="w-8 h-8 text-white/60 mx-auto" />
              <p className="font-display text-base font-bold text-white">No rankings yet</p>
              <p className="text-xs text-[#A3A3A3]">
                Complete daily tasks in Coin Center to climb the leaderboard.
              </p>
            </div>
          ) : (
            <>
              {/* Current User Sticky Position Card */}
              <section
                aria-label="Your Leaderboard Position"
                className="rounded-[24px] bg-[#111111] border border-white/60 p-4 sm:p-5 flex items-center justify-between gap-3 shadow-[0_14px_34px_rgba(0,0,0,0.85)]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="min-w-[44px] h-[44px] rounded-[16px] bg-white text-black font-mono-tabular font-bold text-sm flex items-center justify-center shrink-0">
                    #{data.myPosition.rank}
                  </div>
                  <Avatar
                    src={data.myPosition.avatarUrl}
                    name={data.myPosition.displayName}
                    size="sm"
                    shape="circle"
                    decorationId={data.myPosition.equippedDecorationId}
                  />
                  <div className="min-w-0">
                    <p className="font-display text-sm sm:text-base font-bold text-white truncate">
                      {data.myPosition.displayName} · You
                    </p>
                    <p className="text-xs text-[#BDBDBD] font-mono-tabular truncate">
                      @{data.myPosition.username}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 font-mono-tabular text-sm font-bold text-white shrink-0">
                  <Coins className="w-4 h-4 text-amber-400" />
                  <span>{formatCoins(data.myPosition.coins)}</span>
                </div>
              </section>

              {/* Rankings List */}
              <section aria-label="Top coin earners" className="space-y-2.5">
                {dedupeByKey(data.entries, (entry) => entry.userId).map((entry) => {
                  const isTopThree = entry.rank <= 3;
                  return (
                    <div
                      key={entry.userId}
                      className={`rounded-[22px] p-4 border flex items-center justify-between gap-3 transition-colors ${
                        entry.isCurrentUser
                          ? 'bg-[#111111] border-white/60'
                          : isTopThree
                          ? 'bg-[#0B0B0B] border-white/35'
                          : 'bg-[#0B0B0B] border-white/18'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`min-w-[38px] h-[38px] rounded-[14px] flex items-center justify-center font-mono-tabular text-xs font-bold shrink-0 ${
                            entry.rank === 1
                              ? 'bg-amber-400 text-black'
                              : entry.rank === 2
                              ? 'bg-zinc-200 text-black'
                              : entry.rank === 3
                              ? 'bg-amber-700 text-white'
                              : 'bg-[#151515] border border-white/20 text-white'
                          }`}
                        >
                          {entry.rank === 1 ? (
                            <Crown className="w-4 h-4" />
                          ) : entry.rank <= 3 ? (
                            <Medal className="w-4 h-4" />
                          ) : (
                            `#${entry.rank}`
                          )}
                        </div>

                        <Avatar
                          src={entry.avatarUrl}
                          name={entry.displayName}
                          size="sm"
                          shape="circle"
                          decorationId={entry.equippedDecorationId}
                        />

                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold text-white truncate">
                            {entry.displayName}
                            {entry.isCurrentUser ? ' (You)' : ''}
                          </p>
                          <p className="text-xs text-[#A3A3A3] font-mono-tabular truncate">
                            @{entry.username}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 font-mono-tabular text-xs sm:text-sm font-bold text-white shrink-0">
                        <Coins className="w-4 h-4 text-amber-400" />
                        <span>{formatCoins(entry.coins)}</span>
                      </div>
                    </div>
                  );
                })}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
