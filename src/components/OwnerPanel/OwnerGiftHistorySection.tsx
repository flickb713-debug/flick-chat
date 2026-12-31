import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Gift, Loader2, RefreshCw, Search } from 'lucide-react';
import * as ownerApi from '../../services/ownerApi';
import type { ShardsPlanGiftRecord, ShardsPlanGiftStatus } from '../../types/flick';

const STATUS_LABELS: Record<ShardsPlanGiftStatus, string> = {
  successfully_gifted: 'Successfully Gifted',
  active: 'Active',
  expired: 'Expired',
  revoked: 'Revoked',
};

interface OwnerGiftHistorySectionProps {
  onConfirmDialog: (cfg: {
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }) => void;
  onToast: (msg: string) => void;
  initialGifts?: ShardsPlanGiftRecord[];
}

export const OwnerGiftHistorySection: React.FC<OwnerGiftHistorySectionProps> = ({
  onConfirmDialog,
  onToast,
  initialGifts,
}) => {
  const [gifts, setGifts] = useState<ShardsPlanGiftRecord[]>(initialGifts ?? []);
  const [loading, setLoading] = useState(!initialGifts);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ownerApi.fetchOwnerShardsGiftHistory({
        status: statusFilter,
        q: search.trim() || undefined,
      });
      setGifts(res.gifts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load gift history.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    if (initialGifts) return;
    void loadHistory();
  }, [loadHistory, initialGifts]);

  const formatDt = (iso: string | null | undefined) => {
    if (!iso) return 'Never / Permanent';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[12px] bg-white text-black flex items-center justify-center">
              <Gift className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">Gift History</h2>
              <p className="text-xs text-[#DADADA]">
                Audit trail of all Shards Plans gifted to users by verified owners.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadHistory()}
            className="min-h-[38px] px-3.5 rounded-[14px] bg-black border-[1.5px] border-white text-xs font-semibold text-white inline-flex items-center gap-1.5 hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#BDBDBD] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search username, user ID, plan, or transaction ID..."
              className="w-full min-h-[40px] pl-9 pr-3.5 rounded-[16px] bg-black border-[1.5px] border-white/45 focus:border-white text-xs text-white placeholder:text-[#BDBDBD] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter gift status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[40px] px-3.5 rounded-[16px] bg-black border-[1.5px] border-white/45 text-xs text-white focus:outline-none focus:border-white"
          >
            <option value="all">All Statuses</option>
            <option value="successfully_gifted">Successfully Gifted</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="revoked">Revoked</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-[18px] bg-[#0B0B0B] border-[1.5px] border-white px-4 py-3 text-xs text-white">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-8 flex items-center justify-center gap-2 text-xs text-[#DADADA]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading Gift History...</span>
        </div>
      ) : gifts.length === 0 ? (
        <div className="rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-8 text-center text-xs text-[#DADADA]">
          No Shards Plan gifts recorded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {gifts.map((g) => {
            const statusLabel = STATUS_LABELS[g.status] || g.status;
            const revocable = g.status === 'active' || g.status === 'successfully_gifted';
            return (
              <div
                key={g.id}
                className="rounded-[22px] bg-[#0B0B0B] border-[1.5px] border-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display text-sm font-bold text-white">
                        {g.plan_name}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-[10px] bg-white text-black text-[10px] font-bold uppercase">
                        {statusLabel}
                      </span>
                    </div>
                    <p className="text-xs text-[#DADADA] mt-0.5">
                      Recipient: <span className="font-semibold text-white">@{g.recipient_username}</span>
                    </p>
                  </div>

                  <div className="text-right font-mono text-xs text-white shrink-0">
                    {Number(g.shards_quantity).toLocaleString()} Shards
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] bg-black rounded-[14px] border border-white/25 p-3">
                  <div>
                    <span className="text-[#BDBDBD]">Recipient ID: </span>
                    <span className="font-mono text-white break-all">{g.recipient_id}</span>
                  </div>
                  <div>
                    <span className="text-[#BDBDBD]">Gifted by: </span>
                    <span className="text-white font-semibold">{g.gifted_by_username}</span>
                  </div>
                  <div>
                    <span className="text-[#BDBDBD]">Gift date: </span>
                    <span className="font-mono text-white">{formatDt(g.created_at)}</span>
                  </div>
                  <div>
                    <span className="text-[#BDBDBD]">Expiry date: </span>
                    <span className="font-mono text-white">{formatDt(g.expires_at)}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-[#BDBDBD]">Transaction ID: </span>
                    <span className="font-mono text-white break-all">{g.transaction_id}</span>
                  </div>
                </div>

                {g.gift_message && (
                  <p className="text-xs text-[#DADADA] italic">
                    Message: &ldquo;{g.gift_message}&rdquo;
                  </p>
                )}

                {revocable && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        onConfirmDialog({
                          title: 'Revoke Gifted Shards Plan?',
                          message: `Revoke "${g.plan_name}" from @${g.recipient_username}? Active gifted tier entitlements will end immediately.`,
                          confirmLabel: 'Revoke Gift',
                          onConfirm: async () => {
                            await ownerApi.revokeOwnerShardsGift(g.id, 'Revoked by Owner');
                            onToast('Gifted plan revoked.');
                            await loadHistory();
                          },
                        })
                      }
                      className="min-h-[34px] px-3 rounded-[12px] bg-black border border-white/45 hover:border-white text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Revoke</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
