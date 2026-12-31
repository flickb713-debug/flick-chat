import React from 'react';
import { Ban, Clock, LogOut, ShieldAlert } from 'lucide-react';
import type { PlatformBanNotice } from '../types/flick';

interface BanLockOverlayProps {
  ban: PlatformBanNotice;
  onSignOut: () => void | Promise<void>;
}

export const BanLockOverlay: React.FC<BanLockOverlayProps> = ({ ban, onSignOut }) => {
  const isTemp = ban.banType === 'temporary' && Boolean(ban.expiresAt);
  const formattedExpiry =
    isTemp && ban.expiresAt ? new Date(ban.expiresAt).toLocaleString() : null;

  return (
    <div
      className="min-h-screen w-full bg-[#000000] text-white flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ban-lock-title"
    >
      <div className="w-full max-w-md rounded-[28px] bg-[#0B0B0B] border-[1.5px] border-[#333333] p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/50 flex items-center justify-center shrink-0">
            <Ban className="w-6 h-6 text-[#F87171]" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#F87171]">
              {isTemp ? 'Temporary Account Suspension' : 'Account Banned'}
            </p>
            <h1 id="ban-lock-title" className="font-display text-xl font-extrabold text-white">
              Access Restricted
            </h1>
          </div>
        </div>

        <div className="rounded-2xl bg-[#111111] border border-[#222222] p-4 space-y-2.5 text-sm">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#DADADA] shrink-0 mt-0.5" />
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-[#9CA3AF]">
                Reason
              </p>
              <p className="text-white/95 leading-relaxed mt-0.5">
                {ban.reason || 'Your FLICK CHAT account has violated platform guidelines.'}
              </p>
            </div>
          </div>

          {formattedExpiry && (
            <div className="flex items-start gap-2.5 pt-2 border-t border-[#1F1F1F]">
              <Clock className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] uppercase tracking-wider font-bold text-[#9CA3AF]">
                  Restriction Expires
                </p>
                <p className="text-white/90 text-xs mt-0.5 font-mono">{formattedExpiry}</p>
              </div>
            </div>
          )}
        </div>

        <p className="text-xs text-[#9CA3AF] leading-relaxed">
          {isTemp
            ? 'Your account access will automatically restore once the suspension period ends.'
            : 'This restriction is active across all FLICK CHAT services. Contact support if you believe this was issued in error.'}
        </p>

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="w-full py-3 px-4 rounded-xl bg-white text-black font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#EAEAEA] transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
};
