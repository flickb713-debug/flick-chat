import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Coins,
  RefreshCw,
  Server,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  fetchOwnerBoostsOverview,
  type OwnerBoostsOverviewPayload,
} from '../../services/ownerApi';
import { FullPageLoader, InlineRetryError } from '../PremiumLoader';
import { ServerIcon } from '../ServerIcon';

const CARD = 'rounded-2xl border border-white/15 bg-[#0A0A0A] p-4 sm:p-5';
const INNER = 'rounded-xl border border-white/10 bg-[#111111] p-3.5';

export const OwnerBoostsSection: React.FC = () => {
  const [data, setData] = useState<OwnerBoostsOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'servers' | 'transactions' | 'grants'>('servers');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchOwnerBoostsOverview();
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load boost audit data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) {
    return <FullPageLoader label="Loading boost economy audit…" className="min-h-[260px]" />;
  }

  if (error && !data) {
    return <InlineRetryError message={error} onRetry={() => void load()} />;
  }

  if (!data) return null;

  const { metrics, servers, recentTransactions, monthlyGrants, migration056Applied } = data;
  const failedTxs = recentTransactions.filter((t) => t.status.toLowerCase() === 'failed');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <Zap className="h-4 w-4" />
              Boost Management & Economy Audit
            </h3>
            <p className="text-xs text-white/55 mt-0.5">
              Read-only audit of purchased boosts, Shards Plan 2-credit grants, annual monthly entitlements, and server levels.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-transparent px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {!migration056Applied ? (
          <div className="mt-3 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-xs text-white flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Migration 056 has not been applied yet. Monthly grant ledger history will populate once it is run.
            </span>
          </div>
        ) : null}

        {/* KPI Grid */}
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className={INNER}>
            <div className="text-[11px] uppercase tracking-wider text-white/50 font-semibold">
              Total Credits Issued
            </div>
            <div className="text-2xl font-extrabold text-white tabular-nums mt-1">
              {metrics.totalBoosts.toLocaleString()}
            </div>
            <div className="text-[10px] text-white/45 mt-0.5">
              {metrics.activeAllocatedBoosts.toLocaleString()} currently active on servers
            </div>
          </div>

          <div className={INNER}>
            <div className="text-[11px] uppercase tracking-wider text-white/50 font-semibold flex items-center gap-1">
              <Coins className="h-3 w-3" />
              Coin Purchases
            </div>
            <div className="text-2xl font-extrabold text-white tabular-nums mt-1">
              {metrics.totalPurchasedBoosts.toLocaleString()}
            </div>
            <div className="text-[10px] text-white/45 mt-0.5">
              Standard price: {metrics.standardCoinPrice.toLocaleString()} coins
            </div>
          </div>

          <div className={INNER}>
            <div className="text-[11px] uppercase tracking-wider text-white/50 font-semibold flex items-center gap-1">
              <Sparkles className="h-3 w-3" />
              Shards Plan Grants
            </div>
            <div className="text-2xl font-extrabold text-white tabular-nums mt-1">
              {metrics.freePlanBoostsGranted.toLocaleString()}
            </div>
            <div className="text-[10px] text-white/45 mt-0.5">2 free credits per plan</div>
          </div>

          <div className={INNER}>
            <div className="text-[11px] uppercase tracking-wider text-white/50 font-semibold flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              Annual Monthly
            </div>
            <div className="text-2xl font-extrabold text-white tabular-nums mt-1">
              {metrics.annualMonthlyBoostsGranted.toLocaleString()}
            </div>
            <div className="text-[10px] text-white/45 mt-0.5">
              {metrics.failedTransactions} failed tx recorded
            </div>
          </div>
        </div>
      </div>

      {/* Failed Transactions Alert */}
      {failedTxs.length > 0 ? (
        <div className="rounded-2xl border border-white/30 bg-[#121212] p-4 space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            Failed Transactions ({failedTxs.length})
          </div>
          {failedTxs.slice(0, 10).map((tx) => (
            <div
              key={tx.id}
              className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs flex flex-wrap justify-between gap-2"
            >
              <span className="text-white">
                {tx.user_label} • {tx.tx_type}
              </span>
              <span className="text-white/55">{new Date(tx.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      ) : null}

      {/* Tabs */}
      <div className={CARD}>
        <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3 mb-4">
          <button
            type="button"
            onClick={() => setTab('servers')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === 'servers' ? 'bg-white text-black' : 'border border-white/15 text-white/75 hover:bg-white/10'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            Server Levels ({servers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('transactions')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === 'transactions'
                ? 'bg-white text-black'
                : 'border border-white/15 text-white/75 hover:bg-white/10'
            }`}
          >
            <Coins className="h-3.5 w-3.5" />
            Transactions ({recentTransactions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('grants')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === 'grants' ? 'bg-white text-black' : 'border border-white/15 text-white/75 hover:bg-white/10'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            Monthly Entitlement Grants ({monthlyGrants.length})
          </button>
        </div>

        {tab === 'servers' ? (
          servers.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/50">No servers found.</div>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {servers.map((srv) => (
                <div
                  key={srv.id}
                  className={`${INNER} flex flex-wrap items-center justify-between gap-3`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl overflow-hidden bg-black border border-white/15 shrink-0 flex items-center justify-center">
                      <ServerIcon
                        serverId={srv.id}
                        serverName={srv.name}
                        customIconUrl={srv.icon_url}
                        className="w-full h-full flex items-center justify-center"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{srv.name}</div>
                      <div className="text-[11px] text-white/50 font-mono truncate">{srv.id}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs tabular-nums shrink-0">
                    <span className="rounded-lg border border-white/15 bg-black px-2.5 py-1 font-bold text-white">
                      {srv.boost_count} boosts
                    </span>
                    <span className="rounded-lg bg-white text-black px-2.5 py-1 font-extrabold">
                      L{srv.activated_level} active
                    </span>
                    {srv.eligible_level > srv.activated_level ? (
                      <span className="rounded-lg border border-white/25 bg-white/10 px-2 py-1 text-[10px] font-semibold text-white">
                        Eligible L{srv.eligible_level}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}

        {tab === 'transactions' ? (
          recentTransactions.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/50">No boost transactions recorded yet.</div>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {recentTransactions.map((tx) => (
                <div
                  key={tx.id}
                  className={`${INNER} flex flex-wrap items-center justify-between gap-2 text-xs`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white flex flex-wrap items-center gap-2">
                      <span>{tx.user_label}</span>
                      <span className="text-[10px] uppercase rounded border border-white/15 bg-black px-1.5 py-0.5 text-white/75">
                        {tx.tx_type}
                      </span>
                      {tx.server_name ? (
                        <span className="text-[11px] text-white/55">→ {tx.server_name}</span>
                      ) : null}
                    </div>
                    <div className="text-[10px] text-white/45 mt-0.5">
                      {new Date(tx.created_at).toLocaleString()} • status: {tx.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums shrink-0">
                    {typeof tx.amount_coins === 'number' && tx.amount_coins > 0 ? (
                      <span className="text-white/75">-{tx.amount_coins.toLocaleString()} coins</span>
                    ) : null}
                    <span className="rounded-full bg-white text-black px-2.5 py-0.5 text-[11px] font-bold">
                      {tx.boost_delta >= 0 ? `+${tx.boost_delta}` : tx.boost_delta}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}

        {tab === 'grants' ? (
          monthlyGrants.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/50">
              No entitlement grant records yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {monthlyGrants.map((g) => (
                <div
                  key={g.id}
                  className={`${INNER} flex flex-wrap items-center justify-between gap-2 text-xs`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white flex flex-wrap items-center gap-2">
                      <span>{g.user_label}</span>
                      <span className="text-[10px] uppercase rounded border border-white/15 bg-black px-1.5 py-0.5 text-white/75">
                        {g.source_type}
                      </span>
                      {g.billing_month ? (
                        <span className="text-[10px] font-mono text-white/60">
                          {g.billing_month}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[10px] text-white/45 font-mono mt-0.5 truncate max-w-md">
                      {g.source_ref} • {new Date(g.granted_at).toLocaleString()}
                    </div>
                  </div>
                  <span className="rounded-full bg-white text-black px-2.5 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                    +{g.credits_granted} credits
                  </span>
                </div>
              ))}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
};

export default OwnerBoostsSection;
