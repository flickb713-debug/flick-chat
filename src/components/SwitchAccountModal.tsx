import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { dedupeByKey } from '../lib/dedupe';
import { isSafeMediaUrl } from '../lib/validation';

import {
  checkAccountSlotSessionReady,
  DEFAULT_ACCOUNT_APP_NAME,
  readActiveAccountAppName,
  signOutAccountSlot,
} from '../lib/multiAccountAuth';

export interface SavedAccount {
  id: string;
  email: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  lastActiveAt?: string;
  firebaseUid?: string | null;
  appName?: string | null;
}

interface SwitchAccountModalProps {
  open: boolean;
  currentUserId: string;
  reducedMotion?: boolean;
  onClose: () => void;
  onSwitchAccount: (account: SavedAccount) => void;
  onAddAccount: () => void;
}

const STORAGE_KEY = 'flick_saved_accounts_v1';
const PENDING_HINT_KEY = 'flick_switch_account_hint';

/**
 * Strictly never stores passwords, tokens, or session credentials.
 * Only non-sensitive display metadata is saved so switching keeps sessions isolated.
 */
export function getSavedAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const sanitized = parsed
      .filter((a) => a && typeof a === 'object' && (a.id || a.email))
      .map((a) => ({
        id: String(a.id || a.email),
        email: String(a.email || ''),
        displayName: String(a.displayName || 'Player'),
        username: String(a.username || ''),
        avatarUrl: typeof a.avatarUrl === 'string' && isSafeMediaUrl(a.avatarUrl) ? a.avatarUrl : null,
        lastActiveAt: typeof a.lastActiveAt === 'string' ? a.lastActiveAt : undefined,
        firebaseUid: typeof a.firebaseUid === 'string' && a.firebaseUid.trim() ? a.firebaseUid.trim() : null,
        appName: typeof a.appName === 'string' && a.appName.trim() ? a.appName.trim() : DEFAULT_ACCOUNT_APP_NAME,
      }));
    return dedupeByKey(sanitized, (a) => a.id);
  } catch {
    return [];
  }
}

export function saveAccountToStorage(account: SavedAccount) {
  try {
    const safe: SavedAccount = {
      id: String(account.id),
      email: String(account.email || ''),
      displayName: String(account.displayName || 'Player'),
      username: String(account.username || ''),
      avatarUrl: account.avatarUrl && isSafeMediaUrl(account.avatarUrl) ? account.avatarUrl : null,
      lastActiveAt: new Date().toISOString(),
      firebaseUid: account.firebaseUid ?? null,
      appName: account.appName || readActiveAccountAppName(),
    };
    const accounts = getSavedAccounts();
    const idx = accounts.findIndex((a) => a.id === safe.id || (safe.email && a.email === safe.email));
    if (idx >= 0) {
      accounts[idx] = { ...accounts[idx], ...safe };
    } else {
      accounts.push(safe);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dedupeByKey(accounts, (a) => a.id).slice(0, 10)));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeAccountFromStorage(userIdOrEmail: string) {
  try {
    const accounts = getSavedAccounts().filter(
      (a) => a.id !== userIdOrEmail && a.email !== userIdOrEmail
    );
    localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore storage errors
  }
}

export function setSwitchAccountHint(email: string) {
  try {
    if (email.trim()) sessionStorage.setItem(PENDING_HINT_KEY, email.trim());
    else sessionStorage.removeItem(PENDING_HINT_KEY);
  } catch {
    // Ignore
  }
}

export function consumeSwitchAccountHint(): string | null {
  try {
    const val = sessionStorage.getItem(PENDING_HINT_KEY);
    if (val) sessionStorage.removeItem(PENDING_HINT_KEY);
    return val;
  } catch {
    return null;
  }
}

export const SwitchAccountModal: React.FC<SwitchAccountModalProps> = ({
  open,
  currentUserId,
  reducedMotion = false,
  onClose,
  onSwitchAccount,
  onAddAccount,
}) => {
  const [accounts, setAccounts] = useState<SavedAccount[]>(() => (open ? getSavedAccounts() : []));
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [sessionStatusMap, setSessionStatusMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    const list = getSavedAccounts();
    setAccounts(list);
    setConfirmRemoveId(null);
    void Promise.all(
      list.map(async (acc) => {
        const ready = acc.id === currentUserId
          ? true
          : await checkAccountSlotSessionReady(acc.appName);
        return [acc.id, ready] as const;
      })
    ).then((entries) => {
      if (!mounted) return;
      const next: Record<string, boolean> = {};
      for (const [id, ready] of entries) {
        next[id] = ready;
      }
      setSessionStatusMap(next);
    });
    return () => {
      mounted = false;
    };
  }, [open, currentUserId]);

  const handleConfirmRemove = (idOrEmail: string) => {
    const target = accounts.find((a) => a.id === idOrEmail || a.email === idOrEmail);
    if (target && target.id !== currentUserId && target.appName && target.appName !== DEFAULT_ACCOUNT_APP_NAME) {
      void signOutAccountSlot(target.appName);
    }
    removeAccountFromStorage(idOrEmail);
    setAccounts(getSavedAccounts());
    setConfirmRemoveId(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="switch-account-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Switch Account"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[24px] bg-[#000000] border-[1.5px] border-white p-5 sm:p-6 text-white shadow-2xl space-y-5 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/20 pb-4">
              <div className="flex items-center gap-3 min-w-0">
                <BrandLogo size="sm" showWordmark={false} />
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold tracking-wider text-white uppercase truncate">
                    Switch Account
                  </h2>
                  <p className="text-xs text-[#DADADA] truncate">
                    Isolated sessions · no passwords stored
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Switch Account"
                className="w-9 h-9 rounded-full bg-[#111111] border-[1.5px] border-white/40 hover:border-white flex items-center justify-center text-white cursor-pointer shrink-0 press-scale"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
              {accounts.map((acc) => {
                const isActive = acc.id === currentUserId;
                const pendingRemove = confirmRemoveId === acc.id;
                const handle = acc.username
                  ? `@${acc.username.replace(/^@+/, '')}`
                  : acc.email || 'saved account';

                return (
                  <div
                    key={acc.id}
                    className={`rounded-[20px] border-[1.5px] transition-colors ${
                      isActive
                        ? 'bg-[#111111] border-white'
                        : 'bg-[#0B0B0B] border-white/30 hover:border-white'
                    }`}
                  >
                    <div
                      onClick={() => {
                        if (!isActive && !pendingRemove) onSwitchAccount(acc);
                      }}
                      className={`flex items-center justify-between gap-3 p-3.5 ${
                        isActive ? 'cursor-default' : 'cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-[#111111] border-[1.5px] border-white/50 flex items-center justify-center overflow-hidden shrink-0">
                          {acc.avatarUrl ? (
                            <img
                              src={acc.avatarUrl}
                              alt={acc.displayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="font-display font-bold text-sm text-white">
                              {(acc.displayName || acc.username || 'F')[0].toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-display text-sm font-bold text-white truncate">
                              {acc.displayName}
                            </p>
                            {isActive ? (
                              <span className="px-2 py-0.5 rounded-full bg-white text-black font-bold text-[10px] uppercase tracking-wider shrink-0">
                                Active
                              </span>
                            ) : sessionStatusMap[acc.id] ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold text-[10px] uppercase tracking-wider shrink-0">
                                Ready
                              </span>
                            ) : sessionStatusMap[acc.id] === false ? (
                              <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/25 text-white/70 font-bold text-[10px] uppercase tracking-wider shrink-0">
                                Sign in needed
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-[#DADADA] truncate">{handle}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActive ? (
                          <span className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center">
                            <Check className="w-4 h-4 stroke-[2.6]" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmRemoveId(pendingRemove ? null : acc.id);
                            }}
                            aria-label={`Remove ${acc.displayName}`}
                            className="w-9 h-9 rounded-full border border-white/25 hover:border-white text-white/80 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                            title="Remove saved account"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {pendingRemove && !isActive && (
                      <div className="px-3.5 pb-3.5 pt-2 border-t border-white/15 flex items-center justify-between gap-2">
                        <span className="text-xs text-[#DADADA]">Remove from this device?</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            className="px-3 py-1.5 rounded-[14px] border border-white/40 text-xs font-semibold text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmRemove(acc.id)}
                            className="px-3 py-1.5 rounded-[14px] bg-white text-black text-xs font-bold cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {accounts.length === 0 && (
                <div className="rounded-[20px] border border-white/25 bg-[#0B0B0B] text-center py-8 px-4 text-xs text-[#DADADA]">
                  No saved accounts on this device yet.
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onAddAccount();
              }}
              className="w-full min-h-[48px] rounded-[20px] bg-white text-black font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer hover:bg-[#E5E5E5] transition press-scale"
            >
              <Plus className="w-4 h-4 stroke-[2.8]" />
              <span>Add Account</span>
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
