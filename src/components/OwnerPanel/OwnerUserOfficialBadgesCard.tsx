import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import {
  assignOwnerOfficialBadge,
  fetchOwnerOfficialBadges,
  revokeOwnerOfficialBadge,
} from '../../services/ownerApi';
import { authApiFetch } from '../../lib/authFetch';
import type { OfficialBadge } from '../../types/flick';
import { TagIconGlyph } from '../ProfileTagBadge';

interface OwnerUserOfficialBadgesCardProps {
  userId: string;
  canManage: boolean;
  onToast?: (msg: string) => void;
}

/**
 * Allows the Owner to assign and revoke MULTIPLE Official Badges per user
 * independently without overwriting previous assignments.
 */
export const OwnerUserOfficialBadgesCard: React.FC<OwnerUserOfficialBadgesCardProps> = ({
  userId,
  canManage,
  onToast,
}) => {
  const [catalog, setCatalog] = useState<OfficialBadge[]>([]);
  const [assignedIds, setAssignedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, userRes] = await Promise.all([
        fetchOwnerOfficialBadges(),
        authApiFetch(`/api/owner/users/${encodeURIComponent(userId)}/official-badges`),
      ]);
      const userJson = (await userRes.json().catch(() => ({}))) as {
        assignedBadges?: Array<{ id: string }>;
        error?: string;
      };
      if (!userRes.ok) {
        throw new Error(userJson.error || 'Unable to load assigned Official Badges.');
      }
      setCatalog(Array.isArray(catRes.badges) ? catRes.badges : []);
      setAssignedIds(
        new Set(
          (Array.isArray(userJson.assignedBadges) ? userJson.assignedBadges : [])
            .map((b) => String(b.id))
            .filter(Boolean)
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Official Badges.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleBadge = async (badge: OfficialBadge) => {
    if (!canManage || busyId) return;
    setBusyId(badge.id);
    setError(null);
    try {
      if (assignedIds.has(badge.id)) {
        await revokeOwnerOfficialBadge(userId, badge.id);
        setAssignedIds((prev) => {
          const next = new Set(prev);
          next.delete(badge.id);
          return next;
        });
        onToast?.(`Removed "${badge.name}" badge.`);
      } else {
        await assignOwnerOfficialBadge(userId, badge.id);
        setAssignedIds((prev) => {
          const next = new Set(prev);
          next.add(badge.id);
          return next;
        });
        onToast?.(`Assigned "${badge.name}" badge.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Official Badge.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-[18px] bg-[#0F0F12] border border-white/15 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-white inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Official Badges ({assignedIds.size} Assigned)</span>
        </p>
      </div>

      {error && (
        <p className="text-[11px] text-white bg-[#1D1D22] border border-white/25 rounded-lg px-2.5 py-1.5">
          {error}
        </p>
      )}

      {loading ? (
        <div className="py-3 flex items-center gap-2 text-xs text-[#A1A1AA]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Loading official badges…</span>
        </div>
      ) : catalog.length === 0 ? (
        <p className="text-xs text-[#A1A1AA]">No official badges found in catalog.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {catalog.map((badge) => {
            const assigned = assignedIds.has(badge.id);
            const busy = busyId === badge.id;
            return (
              <button
                key={badge.id}
                type="button"
                disabled={!canManage || busy}
                onClick={() => void handleToggleBadge(badge)}
                className={`w-full px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition cursor-pointer disabled:opacity-50 ${
                  assigned
                    ? 'bg-white text-black border-white'
                    : 'bg-[#17171C] text-white border-white/15 hover:border-white/40'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 border border-black/15"
                    style={{
                      backgroundColor: badge.bg_color || '#FFFFFF',
                      color: badge.text_color || '#0B0B0B',
                    }}
                  >
                    <TagIconGlyph iconKey={badge.icon_key || 'badge-check'} className="w-3.5 h-3.5" />
                  </span>
                  <span className="text-xs font-semibold truncate">{badge.name}</span>
                </span>
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : assigned ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold shrink-0">
                    <Check className="w-3 h-3" />
                    <Trash2 className="w-3 h-3 opacity-60" />
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold opacity-70 shrink-0">Assign</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
