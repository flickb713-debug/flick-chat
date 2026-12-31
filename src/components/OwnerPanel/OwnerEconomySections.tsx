import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Coins,
  Copy,
  Edit3,
  Gem,
  Gift,
  Plus,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import { dedupeById } from '../../lib/dedupe';
import * as ownerApi from '../../services/ownerApi';

export const OWNER_CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
export const OWNER_INNER = 'rounded-[18px] bg-[#111111] border border-white/35 p-3.5';
export const OWNER_INPUT =
  'min-h-[42px] px-3.5 rounded-[18px] bg-[#000000] border-[1.5px] border-white/55 focus:border-white text-xs text-white placeholder:text-[#BDBDBD] focus:outline-none w-full';
export const OWNER_BTN_PRIMARY =
  'min-h-[42px] px-4 rounded-[18px] bg-white text-black font-bold text-xs uppercase tracking-wider hover:bg-[#E5E5E5] transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';
export const OWNER_BTN_OUTLINE =
  'min-h-[42px] px-4 rounded-[18px] bg-[#0B0B0B] border-[1.5px] border-white text-white font-semibold text-xs hover:bg-white/10 transition cursor-pointer disabled:opacity-45 press-scale inline-flex items-center justify-center gap-1.5';

export interface SelectedOwnerUser {
  id: string;
  username?: string | null;
  display_name?: string | null;
  email?: string | null;
  coins?: number;
  shards?: number;
  account_status?: string | null;
  created_at?: string | null;
}

export interface ConfirmDialogPayload {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

export const CopyIdButton: React.FC<{ value: string; onCopied: (msg: string) => void }> = ({ value, onCopied }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          onCopied('User ID copied.');
          setTimeout(() => setCopied(false), 1600);
        } catch {
          onCopied('Unable to copy ID.');
        }
      }}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] border border-white/30 text-[10px] text-white hover:bg-white/10 cursor-pointer"
      title="Copy User ID"
    >
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
};

interface UserPickerProps {
  selectedUser: SelectedOwnerUser | null;
  onSelect: (user: SelectedOwnerUser | null) => void;
  label?: string;
}

export const OwnerUserPicker: React.FC<UserPickerProps> = ({
  selectedUser,
  onSelect,
  label = 'Search & Select User',
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SelectedOwnerUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string | null>(null);

  const runSearch = useCallback(async (q: string) => {
    setSearching(true);
    setSearchErr(null);
    try {
      const res = await ownerApi.fetchOwnerUsers({ q, page: 1, limit: 12 });
      setResults(dedupeById(res.users ?? []));
    } catch (err) {
      setSearchErr(err instanceof Error ? err.message : 'Unable to search users.');
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    void runSearch('');
  }, [runSearch]);

  if (selectedUser) {
    return (
      <div className={`${OWNER_INNER} space-y-2`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#BDBDBD]">Selected User</p>
            <p className="font-display text-sm font-bold text-white truncate">
              {selectedUser.display_name || 'Player'}{' '}
              <span className="font-sans text-xs font-normal text-[#DADADA]">
                @{selectedUser.username || 'unknown'}
              </span>
            </p>
            <p className="font-mono text-[11px] text-[#DADADA] break-all">ID: {selectedUser.id}</p>
            {selectedUser.email && (
              <p className="text-[11px] text-[#DADADA] truncate">{selectedUser.email}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="w-8 h-8 rounded-[12px] border border-white/40 flex items-center justify-center text-white hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label="Change selected user"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <span className="px-2.5 py-1 rounded-[12px] bg-[#000000] border border-white/30 text-[11px] font-mono text-white">
            Coins: {Number(selectedUser.coins ?? 0).toLocaleString()}
          </span>
          <span className="px-2.5 py-1 rounded-[12px] bg-[#000000] border border-white/30 text-[11px] font-mono text-white">
            Shards: {Number(selectedUser.shards ?? 0).toLocaleString()}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">{label}</label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#DADADA]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runSearch(query);
              }
            }}
            placeholder="Search username, email, or exact user ID..."
            className={`${OWNER_INPUT} pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => void runSearch(query)}
          disabled={searching}
          className={OWNER_BTN_OUTLINE}
        >
          {searching ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Search'}
        </button>
      </div>
      {searchErr && <p className="text-xs text-white border border-white/50 rounded-[14px] px-3 py-2 bg-[#111111]">{searchErr}</p>}
      <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
        {searching && results.length === 0 ? (
          <p className="text-xs text-[#DADADA] py-3 text-center">Searching accounts...</p>
        ) : results.length === 0 ? (
          <p className="text-xs text-[#DADADA] py-3 text-center">No matching registered users found.</p>
        ) : (
          results.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => onSelect(u)}
              className="w-full text-left px-3.5 py-2.5 rounded-[16px] bg-[#111111] border border-white/25 hover:border-white transition flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  {u.display_name || 'Player'}{' '}
                  <span className="font-normal text-[#DADADA]">@{u.username || 'unknown'}</span>
                </p>
                <p className="font-mono text-[10px] text-[#BDBDBD] truncate">{u.id}</p>
              </div>
              <div className="text-right shrink-0 font-mono text-[10px] text-[#DADADA]">
                <div>{Number(u.coins ?? 0).toLocaleString()} C</div>
                <div>{Number(u.shards ?? 0).toLocaleString()} S</div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

interface CurrencyGrantSectionProps {
  currency: 'coins' | 'shards';
  initialMode?: 'grant' | 'deduct';
  initialUser?: SelectedOwnerUser | null;
  onConsumeInitialUser?: () => void;
  onConfirmDialog: (payload: ConfirmDialogPayload) => void;
  onToast: (msg: string) => void;
  onMigration038Missing: () => void;
  onGranted?: (tx: any) => void;
}

const PRESETS = [100, 500, 1000, 5000, 10000];

export const OwnerCurrencyGrantSection: React.FC<CurrencyGrantSectionProps> = ({
  currency,
  initialMode = 'grant',
  initialUser,
  onConsumeInitialUser,
  onConfirmDialog,
  onToast,
  onMigration038Missing,
  onGranted,
}) => {
  const isCoins = currency === 'coins';
  const label = isCoins ? 'Coins' : 'Shards';
  const Icon = isCoins ? Coins : Gem;

  const [mode, setMode] = useState<'grant' | 'deduct'>(isCoins ? initialMode : 'grant');
  useEffect(() => {
    if (isCoins) setMode(initialMode);
  }, [isCoins, initialMode]);
  const isDeduct = isCoins && mode === 'deduct';

  const [selectedUser, setSelectedUser] = useState<SelectedOwnerUser | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeIdempotencyKey(isCoins ? 'coin' : 'shard'));
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<any | null>(null);

  useEffect(() => {
    if (initialUser) {
      setSelectedUser(initialUser);
      setIdempotencyKey(makeIdempotencyKey(isCoins ? 'coin' : 'shard'));
      onConsumeInitialUser?.();
    }
  }, [initialUser, isCoins, onConsumeInitialUser]);

  const parsedAmount = Number(amountInput);
  const validAmount = Number.isInteger(parsedAmount) && parsedAmount >= 1 && parsedAmount <= 10_000_000;
  const currentSelectedCoins = Number(selectedUser?.coins ?? 0);
  const projectedBalance = selectedUser
    ? isDeduct
      ? currentSelectedCoins - (validAmount ? parsedAmount : 0)
      : currentSelectedCoins + (validAmount ? parsedAmount : 0)
    : 0;
  const wouldGoNegative = isDeduct && Boolean(selectedUser) && validAmount && projectedBalance < 0;

  const handleRequestConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedUser) {
      setErrorMsg('Please search and select a registered user first.');
      return;
    }
    if (!validAmount) {
      setErrorMsg(`Enter a whole ${label.toLowerCase()} amount between 1 and 10,000,000.`);
      return;
    }
    if (isDeduct && wouldGoNegative) {
      setErrorMsg(
        `Cannot deduct ${parsedAmount.toLocaleString()} coins from balance of ${currentSelectedCoins.toLocaleString()} (negative balances are blocked).`
      );
      return;
    }
    if (isDeduct && reason.trim().length < 2) {
      setErrorMsg('A reason is required when deducting coins.');
      return;
    }
    const currentKey = idempotencyKey;
    onConfirmDialog({
      title: isDeduct ? `Confirm Deduct Coins` : `Confirm Give ${label}`,
      message: isDeduct
        ? `Deduct ${parsedAmount.toLocaleString()} coins from @${selectedUser.username || selectedUser.display_name || 'user'} (${selectedUser.id})? New balance: ${projectedBalance.toLocaleString()} Coins. Reason: ${reason.trim()}`
        : `Send ${parsedAmount.toLocaleString()} ${label.toLowerCase()} to @${selectedUser.username || selectedUser.display_name || 'user'} (${selectedUser.id})? This atomic transaction is logged in the audit ledger.`,
      confirmLabel: isDeduct ? `Deduct ${parsedAmount.toLocaleString()} Coins` : `Give ${parsedAmount.toLocaleString()} ${label}`,
      onConfirm: async () => {
        if (submitting) return;
        setSubmitting(true);
        setErrorMsg(null);
        try {
          const res = isDeduct
            ? await ownerApi.deductOwnerCoins({
                userId: selectedUser.id,
                amount: parsedAmount,
                reason: reason.trim(),
                idempotencyKey: currentKey,
              })
            : isCoins
            ? await ownerApi.grantOwnerCoins({
                userId: selectedUser.id,
                amount: parsedAmount,
                reason: reason.trim() || undefined,
                idempotencyKey: currentKey,
              })
            : await ownerApi.grantOwnerShards({
                userId: selectedUser.id,
                amount: parsedAmount,
                reason: reason.trim() || undefined,
                idempotencyKey: currentKey,
              });

          const tx = res.transaction;
          setLastTx({ ...tx, replayed: res.replayed, username: selectedUser.username, isDeduct });
          setSelectedUser((prev) =>
            prev
              ? {
                  ...prev,
                  coins: isCoins ? Number(tx.balanceAfter) : prev.coins,
                  shards: !isCoins ? Number(tx.balanceAfter) : prev.shards,
                }
              : prev
          );
          setAmountInput('');
          setReason('');
          setIdempotencyKey(makeIdempotencyKey(isDeduct ? 'coin_deduct' : isCoins ? 'coin' : 'shard'));
          onToast(
            res.replayed
              ? `Duplicate request blocked — transaction already processed.`
              : isDeduct
              ? `Deducted ${parsedAmount.toLocaleString()} coins successfully.`
              : `Granted ${parsedAmount.toLocaleString()} ${label.toLowerCase()} successfully.`
          );
          onGranted?.(tx);
        } catch (err) {
          const msg = err instanceof Error ? err.message : `Failed to process ${label.toLowerCase()} transaction.`;
          if (msg.includes('038_owner_economy_and_shard_plans')) {
            onMigration038Missing();
          }
          setErrorMsg(msg);
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-[14px] bg-white text-black flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold uppercase">
              {isDeduct ? 'Deduct Coins' : `Give ${label}`}
            </h2>
            <p className="text-xs text-[#DADADA]">
              Server-authorized atomic balance ledger with duplicate prevention, negative-balance guard, and audit logging.
            </p>
          </div>
        </div>
        {isCoins && (
          <div className="flex gap-1.5 p-1 rounded-[12px] bg-[#111111] border border-white/25">
            <button
              type="button"
              onClick={() => {
                setMode('grant');
                setErrorMsg(null);
              }}
              className={`px-3.5 py-1.5 rounded-[8px] text-xs font-bold uppercase cursor-pointer transition ${
                mode === 'grant' ? 'bg-white text-black' : 'text-[#BDBDBD] hover:text-white'
              }`}
            >
              Give Coins
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('deduct');
                setErrorMsg(null);
              }}
              className={`px-3.5 py-1.5 rounded-[8px] text-xs font-bold uppercase cursor-pointer transition ${
                mode === 'deduct' ? 'bg-white text-black' : 'text-[#BDBDBD] hover:text-white'
              }`}
            >
              Deduct Coins
            </button>
          </div>
        )}
      </div>

      <form onSubmit={handleRequestConfirm} className={`${OWNER_CARD} space-y-5`}>
        <OwnerUserPicker
          selectedUser={selectedUser}
          onSelect={(u) => {
            setSelectedUser(u);
            setIdempotencyKey(makeIdempotencyKey(isCoins ? 'coin' : 'shard'));
            setLastTx(null);
            setErrorMsg(null);
          }}
        />

        <div className="space-y-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
            {label} Amount
          </label>
          <input
            type="number"
            min={1}
            max={10000000}
            step={1}
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value);
              setIdempotencyKey(makeIdempotencyKey(isCoins ? 'coin' : 'shard'));
            }}
            placeholder={`Enter ${label.toLowerCase()} amount (e.g. 500)`}
            className={OWNER_INPUT}
          />
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setAmountInput(String(preset));
                  setIdempotencyKey(makeIdempotencyKey(isCoins ? 'coin' : 'shard'));
                }}
                className="px-3 py-1.5 rounded-[14px] bg-[#111111] border border-white/30 hover:border-white text-[11px] font-mono text-white cursor-pointer"
              >
                {isDeduct ? '-' : '+'}{preset.toLocaleString()}
              </button>
            ))}
          </div>
          {selectedUser && validAmount && (
            <p className={`text-xs font-mono tabular-nums ${wouldGoNegative ? 'text-[#F87171]' : 'text-[#DADADA]'}`}>
              Balance preview: {currentSelectedCoins.toLocaleString()} → {projectedBalance.toLocaleString()} {label}
              {wouldGoNegative ? ' (blocked: cannot go negative)' : ''}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#DADADA]">
            Reason {isDeduct ? '(Required)' : '(Optional)'}
          </label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            required={isDeduct}
            placeholder={
              isDeduct
                ? 'e.g. Refund reversal, exploit correction, duplicate grant...'
                : 'e.g. Tournament prize, bug compensation, welcome bonus...'
            }
            className={OWNER_INPUT}
          />
        </div>

        <div className={`${OWNER_INNER} flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#DADADA]`}>
          <span>Idempotency Protection Key</span>
          <span className="font-mono text-white truncate max-w-[260px]">{idempotencyKey}</span>
        </div>

        {errorMsg && (
          <div className="rounded-[18px] border-[1.5px] border-white bg-[#111111] px-4 py-3 text-xs text-white">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedUser(null);
              setAmountInput('');
              setReason('');
              setErrorMsg(null);
              setIdempotencyKey(makeIdempotencyKey(isDeduct ? 'coin_deduct' : isCoins ? 'coin' : 'shard'));
            }}
            className={OWNER_BTN_OUTLINE}
          >
            Reset
          </button>
          <button
            type="submit"
            disabled={!selectedUser || !validAmount || wouldGoNegative || submitting}
            className={OWNER_BTN_PRIMARY}
          >
            <Gift className="w-4 h-4" />
            {submitting
              ? 'Processing...'
              : isDeduct
              ? 'Confirm Deduct Coins'
              : `Confirm Give ${label}`}
          </button>
        </div>
      </form>

      {lastTx && (
        <div className={`${OWNER_CARD} space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold uppercase">
              {lastTx.replayed ? 'Duplicate Prevented' : 'Transaction Completed'}
            </h3>
            <span className="px-2.5 py-0.5 rounded-[12px] bg-white text-black text-[10px] font-bold uppercase">
              {lastTx.status}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className={OWNER_INNER}>
              <p className="text-[10px] uppercase text-[#BDBDBD]">Recipient</p>
              <p className="font-bold text-white truncate">@{lastTx.username || 'user'}</p>
            </div>
            <div className={OWNER_INNER}>
              <p className="text-[10px] uppercase text-[#BDBDBD]">
                {lastTx.isDeduct ? 'Deducted' : 'Granted'}
              </p>
              <p className="font-mono font-bold text-white">
                {lastTx.isDeduct ? '-' : '+'}
                {Math.abs(Number(lastTx.amount)).toLocaleString()} {label}
              </p>
            </div>
            <div className={OWNER_INNER}>
              <p className="text-[10px] uppercase text-[#BDBDBD]">Before</p>
              <p className="font-mono text-white">{Number(lastTx.balanceBefore).toLocaleString()}</p>
            </div>
            <div className={OWNER_INNER}>
              <p className="text-[10px] uppercase text-[#BDBDBD]">New Balance</p>
              <p className="font-mono font-bold text-white">{Number(lastTx.balanceAfter).toLocaleString()}</p>
            </div>
          </div>
          <p className="font-mono text-[10px] text-[#BDBDBD]">
            TX ID: {lastTx.id} · {formatDate(lastTx.createdAt)}
          </p>
        </div>
      )}
    </div>
  );
};

export const OwnerCoinReportsCard: React.FC<{
  report: import('../../types/flick').CoinReportSummary | null;
  recentTransactions?: Array<Record<string, any>>;
  loading?: boolean;
  onRefresh?: () => void;
}> = ({ report, recentTransactions = [], loading = false, onRefresh }) => (
  <div className={`${OWNER_CARD} space-y-4`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="font-display text-sm font-bold uppercase text-white">Coin Transaction Reports</h3>
        <p className="text-[11px] text-[#BDBDBD]">
          Live ledger totals across circulation, rewards, shop purchases, admin grants, and admin deductions.
        </p>
      </div>
      {onRefresh && (
        <button type="button" onClick={onRefresh} disabled={loading} className={OWNER_BTN_OUTLINE}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Report
        </button>
      )}
    </div>
    {!report ? (
      <p className="text-xs text-[#DADADA]">Coin report loading or unavailable.</p>
    ) : (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        {[
          { label: 'Circulation', value: report.totalCirculation },
          { label: 'Total Credits', value: report.creditsTotal },
          { label: 'Total Debits', value: report.debitsTotal },
          { label: 'Transactions', value: report.transactionsCount },
          { label: 'Admin Grants', value: report.adminGrantsTotal },
          { label: 'Admin Deducts', value: report.adminDeductsTotal },
          { label: 'Rewards Earned', value: report.rewardsTotal },
          { label: 'Purchases Spent', value: report.purchasesTotal },
        ].map((kpi) => (
          <div key={kpi.label} className={OWNER_INNER}>
            <p className="text-[10px] uppercase text-[#BDBDBD]">{kpi.label}</p>
            <p className="font-mono-tabular text-base font-bold text-white mt-0.5">
              {Number(kpi.value ?? 0).toLocaleString()}
            </p>
          </div>
        ))}
      </div>
    )}
    {recentTransactions.length > 0 && (
      <div className="space-y-1.5 pt-2 border-t border-white/15">
        <p className="text-[10px] font-bold uppercase text-[#BDBDBD]">Recent Coin Ledger Events</p>
        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
          {recentTransactions.slice(0, 15).map((tx, idx) => {
            const amt = Number(tx.amount ?? 0);
            return (
              <div
                key={String(tx.id ?? idx)}
                className={`${OWNER_INNER} flex items-center justify-between gap-2 text-xs`}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">
                    {tx.reason || tx.tx_type || 'transaction'}
                  </p>
                  <p className="font-mono text-[10px] text-[#BDBDBD] truncate">
                    {tx.tx_type} · {formatDate(tx.created_at)}
                  </p>
                </div>
                <span className={`font-mono-tabular font-bold shrink-0 ${amt >= 0 ? 'text-[#22C55E]' : 'text-[#F87171]'}`}>
                  {amt >= 0 ? `+${amt.toLocaleString()}` : amt.toLocaleString()} C
                </span>
              </div>
            );
          })}
        </div>
      </div>
    )}
  </div>
);

interface ShardPlansSectionProps {
  onConfirmDialog: (payload: ConfirmDialogPayload) => void;
  onToast: (msg: string) => void;
  onMigration038Missing: () => void;
}

export const OwnerShardPlansSection: React.FC<ShardPlansSectionProps> = ({
  onConfirmDialog,
  onToast,
  onMigration038Missing,
}) => {
  const [plans, setPlans] = useState<ownerApi.ShardRewardPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [migrationMissing, setMigrationMissing] = useState(false);

  const [editing, setEditing] = useState<{
    id?: string;
    name: string;
    description: string;
    shards_amount: string;
    bonus_shards: string;
    display_order: string;
    is_active: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const [assigningPlan, setAssigningPlan] = useState<ownerApi.ShardRewardPlan | null>(null);
  const [assignUser, setAssignUser] = useState<SelectedOwnerUser | null>(null);
  const [assignReason, setAssignReason] = useState('');
  const [assignKey, setAssignKey] = useState(() => makeIdempotencyKey('plan'));
  const [assignBusy, setAssignBusy] = useState(false);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await ownerApi.fetchOwnerShardPlans();
      setPlans(dedupeById(res.plans ?? []));
      if (res.migration038Applied === false) {
        setMigrationMissing(true);
        onMigration038Missing();
      } else {
        setMigrationMissing(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load shard plans.');
    } finally {
      setLoading(false);
    }
  }, [onMigration038Missing]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || saving) return;
    setErrorMsg(null);
    const shardsAmount = Number(editing.shards_amount);
    const bonusShards = editing.bonus_shards.trim() === '' ? 0 : Number(editing.bonus_shards);
    const displayOrder = editing.display_order.trim() === '' ? 0 : Number(editing.display_order);

    if (editing.name.trim().length < 2) {
      setErrorMsg('Plan name must be at least 2 characters.');
      return;
    }
    if (!Number.isInteger(shardsAmount) || shardsAmount < 1) {
      setErrorMsg('Shard quantity must be a positive whole number.');
      return;
    }
    if (!Number.isInteger(bonusShards) || bonusShards < 0) {
      setErrorMsg('Bonus shards must be 0 or greater.');
      return;
    }
    if (!Number.isInteger(displayOrder)) {
      setErrorMsg('Display order must be a whole number.');
      return;
    }

    setSaving(true);
    try {
      if (editing.id) {
        await ownerApi.updateOwnerShardPlan(editing.id, {
          name: editing.name.trim(),
          description: editing.description.trim(),
          shards_amount: shardsAmount,
          bonus_shards: bonusShards,
          display_order: displayOrder,
          is_active: editing.is_active,
        });
        onToast('Shard plan updated.');
      } else {
        await ownerApi.createOwnerShardPlan({
          name: editing.name.trim(),
          description: editing.description.trim(),
          shards_amount: shardsAmount,
          bonus_shards: bonusShards,
          display_order: displayOrder,
          is_active: editing.is_active,
        });
        onToast('Shard plan created.');
      }
      setEditing(null);
      await loadPlans();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save shard plan.';
      if (msg.includes('038_owner_economy_and_shard_plans')) {
        setMigrationMissing(true);
        onMigration038Missing();
      }
      setErrorMsg(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold uppercase">Shards Plans</h2>
          <p className="text-xs text-[#DADADA]">
            Create, edit, activate/deactivate, delete, and manually assign shard reward packages.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            setEditing({
              name: '',
              description: '',
              shards_amount: '',
              bonus_shards: '0',
              display_order: String(plans.length + 1),
              is_active: true,
            })
          }
          className={OWNER_BTN_PRIMARY}
        >
          <Plus className="w-4 h-4" /> New Plan
        </button>
      </div>

      {migrationMissing && (
        <div className="rounded-[20px] border-[1.5px] border-white bg-[#111111] px-4 py-3 text-xs text-white">
          Apply <span className="font-mono font-bold">supabase/migrations/038_owner_economy_and_shard_plans.sql</span> in Supabase SQL Editor to store and assign shard reward plans.
        </div>
      )}

      {errorMsg && (
        <div className="rounded-[20px] border-[1.5px] border-white bg-[#111111] px-4 py-3 text-xs text-white flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {editing && (
        <form onSubmit={handleSave} className={`${OWNER_CARD} space-y-4`}>
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold uppercase">
              {editing.id ? 'Edit Shard Plan' : 'Create Shard Plan'}
            </h3>
            <button type="button" onClick={() => setEditing(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-[#DADADA]">Plan Name</label>
              <input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="e.g. Starter Shard Pack"
                className={OWNER_INPUT}
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-[#DADADA]">Display Order</label>
              <input
                type="number"
                value={editing.display_order}
                onChange={(e) => setEditing({ ...editing, display_order: e.target.value })}
                className={OWNER_INPUT}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-[#DADADA]">Shard Quantity</label>
              <input
                type="number"
                min={1}
                step={1}
                value={editing.shards_amount}
                onChange={(e) => setEditing({ ...editing, shards_amount: e.target.value })}
                placeholder="e.g. 500"
                className={OWNER_INPUT}
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase text-[#DADADA]">Bonus Shards</label>
              <input
                type="number"
                min={0}
                step={1}
                value={editing.bonus_shards}
                onChange={(e) => setEditing({ ...editing, bonus_shards: e.target.value })}
                placeholder="e.g. 100"
                className={OWNER_INPUT}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase text-[#DADADA]">Description (Optional)</label>
            <input
              value={editing.description}
              onChange={(e) => setEditing({ ...editing, description: e.target.value })}
              placeholder="Short summary for internal reference..."
              className={OWNER_INPUT}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
            <input
              type="checkbox"
              checked={editing.is_active}
              onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
              className="w-4 h-4 accent-white"
            />
            Plan Active
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className={OWNER_BTN_OUTLINE}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={OWNER_BTN_PRIMARY}>
              {saving ? 'Saving...' : 'Save Plan'}
            </button>
          </div>
        </form>
      )}

      {assigningPlan && (
        <div className={`${OWNER_CARD} space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold uppercase">
                Assign Plan: {assigningPlan.name}
              </h3>
              <p className="text-xs text-[#DADADA]">
                Total reward: {(assigningPlan.shards_amount + assigningPlan.bonus_shards).toLocaleString()} Shards ({assigningPlan.shards_amount.toLocaleString()} base + {assigningPlan.bonus_shards.toLocaleString()} bonus)
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAssigningPlan(null);
                setAssignUser(null);
                setAssignReason('');
              }}
              className="cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <OwnerUserPicker selectedUser={assignUser} onSelect={setAssignUser} label="Select Recipient User" />
          <input
            value={assignReason}
            onChange={(e) => setAssignReason(e.target.value)}
            placeholder="Optional assignment reason..."
            className={OWNER_INPUT}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setAssigningPlan(null);
                setAssignUser(null);
                setAssignReason('');
              }}
              className={OWNER_BTN_OUTLINE}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!assignUser || assignBusy}
              onClick={() => {
                if (!assignUser || !assigningPlan) return;
                const total = assigningPlan.shards_amount + assigningPlan.bonus_shards;
                const planRef = assigningPlan;
                const userRef = assignUser;
                const keyRef = assignKey;
                onConfirmDialog({
                  title: 'Confirm Shard Plan Assignment',
                  message: `Assign "${planRef.name}" (${total.toLocaleString()} total shards) to @${userRef.username || userRef.display_name || 'user'} (${userRef.id})?`,
                  confirmLabel: `Assign ${total.toLocaleString()} Shards`,
                  onConfirm: async () => {
                    setAssignBusy(true);
                    try {
                      const res = await ownerApi.assignOwnerShardPlan(planRef.id, {
                        userId: userRef.id,
                        reason: assignReason.trim() || undefined,
                        idempotencyKey: keyRef,
                      });
                      onToast(
                        res.replayed
                          ? 'Duplicate prevented — plan already assigned for this request.'
                          : `Assigned ${planRef.name} (+${total.toLocaleString()} shards) to @${userRef.username || 'user'}.`
                      );
                      setAssigningPlan(null);
                      setAssignUser(null);
                      setAssignReason('');
                      setAssignKey(makeIdempotencyKey('plan'));
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Unable to assign shard plan.');
                    } finally {
                      setAssignBusy(false);
                    }
                  },
                });
              }}
              className={OWNER_BTN_PRIMARY}
            >
              <Gift className="w-4 h-4" />
              {assignBusy ? 'Assigning...' : 'Assign Reward'}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 rounded-[18px] border border-white/20 fc-skeleton" />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <div className={`${OWNER_CARD} text-center text-xs text-[#DADADA] py-8`}>
          No shard reward plans created yet. Click <strong>New Plan</strong> to create your first plan.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {plans.map((plan) => {
            const total = Number(plan.shards_amount) + Number(plan.bonus_shards);
            return (
              <div key={plan.id} className={`${OWNER_CARD} space-y-3 flex flex-col justify-between`}>
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-white truncate">{plan.name}</p>
                      <p className="text-[11px] text-[#BDBDBD]">Order #{plan.display_order}</p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-[12px] text-[10px] font-bold uppercase shrink-0 ${
                        plan.is_active ? 'bg-white text-black' : 'bg-[#111111] border border-white/40 text-white'
                      }`}
                    >
                      {plan.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  {plan.description && (
                    <p className="text-xs text-[#DADADA] leading-relaxed">{plan.description}</p>
                  )}
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className={OWNER_INNER}>
                      <p className="text-[10px] uppercase text-[#BDBDBD]">Base</p>
                      <p className="font-mono font-bold text-white">{Number(plan.shards_amount).toLocaleString()}</p>
                    </div>
                    <div className={OWNER_INNER}>
                      <p className="text-[10px] uppercase text-[#BDBDBD]">Bonus</p>
                      <p className="font-mono font-bold text-white">+{Number(plan.bonus_shards).toLocaleString()}</p>
                    </div>
                    <div className={OWNER_INNER}>
                      <p className="text-[10px] uppercase text-[#BDBDBD]">Total</p>
                      <p className="font-mono font-bold text-white">{total.toLocaleString()}</p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-white/15">
                  <button
                    type="button"
                    onClick={() => {
                      setAssigningPlan(plan);
                      setAssignKey(makeIdempotencyKey('plan'));
                    }}
                    className={OWNER_BTN_PRIMARY}
                  >
                    <Gift className="w-3.5 h-3.5" /> Assign
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        id: plan.id,
                        name: plan.name,
                        description: plan.description || '',
                        shards_amount: String(plan.shards_amount),
                        bonus_shards: String(plan.bonus_shards),
                        display_order: String(plan.display_order),
                        is_active: plan.is_active,
                      })
                    }
                    className={OWNER_BTN_OUTLINE}
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await ownerApi.updateOwnerShardPlan(plan.id, { is_active: !plan.is_active });
                        onToast(plan.is_active ? 'Plan deactivated.' : 'Plan activated.');
                        await loadPlans();
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Unable to toggle plan.');
                      }
                    }}
                    className={OWNER_BTN_OUTLINE}
                  >
                    {plan.is_active ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
                    {plan.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onConfirmDialog({
                        title: 'Delete Shard Plan',
                        message: `Delete "${plan.name}"? Existing transaction records remain preserved in the ledger.`,
                        confirmLabel: 'Delete Plan',
                        onConfirm: async () => {
                          await ownerApi.deleteOwnerShardPlan(plan.id);
                          onToast('Shard plan deleted.');
                          await loadPlans();
                        },
                      })
                    }
                    className={OWNER_BTN_OUTLINE}
                    aria-label={`Delete ${plan.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface TransactionsSectionProps {
  onMigration038Missing: () => void;
}

export const OwnerTransactionsSection: React.FC<TransactionsSectionProps> = ({
  onMigration038Missing,
}) => {
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [typeFilter, setTypeFilter] = useState<'all' | 'coins' | 'shards'>('all');
  const [userFilter, setUserFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await ownerApi.fetchOwnerTransactions({
        type: typeFilter,
        user: userFilter,
        from: fromDate,
        to: toDate,
        page,
        limit: 25,
      });
      setItems(dedupeById(res.transactions ?? []));
      setTotal(Number(res.total ?? 0));
      setTotalPages(Number(res.totalPages ?? 1));
      if (res.migration038Applied === false) onMigration038Missing();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load transactions.');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, userFilter, fromDate, toDate, page, onMigration038Missing]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold uppercase">Transaction History ({total})</h2>
          <p className="text-xs text-[#DADADA]">Unified coin and shard ledger with server-side filters.</p>
        </div>
        <button type="button" onClick={() => void loadTransactions()} className={OWNER_BTN_OUTLINE}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className={`${OWNER_CARD} space-y-3`}>
        <div className="flex flex-wrap gap-2">
          {(['all', 'coins', 'shards'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTypeFilter(t);
                setPage(1);
              }}
              className={typeFilter === t ? OWNER_BTN_PRIMARY : OWNER_BTN_OUTLINE}
            >
              {t === 'all' ? 'All' : t === 'coins' ? 'Coins' : 'Shards'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            value={userFilter}
            onChange={(e) => {
              setUserFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by username, email, or user ID..."
            className={OWNER_INPUT}
          />
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className={OWNER_INPUT}
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className={OWNER_INPUT}
          />
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-[20px] border-[1.5px] border-white bg-[#111111] px-4 py-3 text-xs text-white">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-[18px] border border-white/20 fc-skeleton" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className={`${OWNER_CARD} text-center text-xs text-[#DADADA] py-8`}>
          No matching transactions found.
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((tx) => (
            <div key={tx.id} className={`${OWNER_CARD} p-4 space-y-2`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    {tx.userDisplayName || 'User'}{' '}
                    <span className="font-normal text-[#DADADA]">
                      @{tx.userUsername || String(tx.userId || '').slice(0, 8)}
                    </span>
                  </p>
                  <p className="font-mono text-[10px] text-[#BDBDBD] truncate">
                    {tx.txType} · {formatDate(tx.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {tx.coinAmount !== 0 && (
                    <span className="px-2.5 py-1 rounded-[12px] bg-white text-black font-mono text-[11px] font-bold">
                      {tx.coinAmount > 0 ? `+${Number(tx.coinAmount).toLocaleString()}` : Number(tx.coinAmount).toLocaleString()} Coins
                    </span>
                  )}
                  {tx.shardAmount !== 0 && (
                    <span className="px-2.5 py-1 rounded-[12px] bg-[#111111] border border-white text-white font-mono text-[11px] font-bold">
                      {tx.shardAmount > 0 ? `+${Number(tx.shardAmount).toLocaleString()}` : Number(tx.shardAmount).toLocaleString()} Shards
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-[10px] border border-white/40 text-[10px] uppercase text-[#DADADA]">
                    {tx.status || 'completed'}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#DADADA] pt-1 border-t border-white/10">
                <span className="truncate">Reason: {tx.reason || '—'}</span>
                <span className="font-mono shrink-0">Admin: {tx.adminLabel || 'System'}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className={OWNER_BTN_OUTLINE}
        >
          Previous
        </button>
        <span className="text-xs text-[#DADADA]">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => setPage((p) => p + 1)}
          className={OWNER_BTN_OUTLINE}
        >
          Next
        </button>
      </div>
    </div>
  );
};
