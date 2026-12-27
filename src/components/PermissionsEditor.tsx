import React, { useMemo, useState } from 'react';
import { CheckSquare, Lock, Search, Square, X } from 'lucide-react';
import {
  PERMISSION_CATALOG,
  PERMISSION_CATEGORIES,
  buildAllPermissionsValue,
  type CanonicalPermissionKey,
  type PermissionCategoryId,
} from '../lib/rolePermissions';
import type { GroupPermissions } from '../types/flick';

export interface PermissionsEditorProps {
  permissions: Partial<GroupPermissions>;
  disabled?: boolean;
  onChange: (next: Partial<GroupPermissions>) => void;
  onToggleOne?: (key: CanonicalPermissionKey, enabled: boolean) => void | Promise<void>;
  compact?: boolean;
  everyonePermissions?: Partial<GroupPermissions>;
  lockedKeys?: Partial<Record<CanonicalPermissionKey, string>>;
}

const CATEGORY_TITLES: Record<PermissionCategoryId, string> = {
  GENERAL: 'General',
  MEMBERS: 'Members',
  MESSAGES: 'Messages',
  VOICE: 'Voice',
  ADVANCED: 'Advanced',
};

export const PermissionsEditor: React.FC<PermissionsEditorProps> = ({
  permissions,
  disabled = false,
  onChange,
  onToggleOne,
  compact = false,
  everyonePermissions,
  lockedKeys,
}) => {
  const [query, setQuery] = useState('');

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PERMISSION_CATALOG;
    return PERMISSION_CATALOG.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [query]);

  const handleSelectAll = () => {
    if (disabled) return;
    const allTrue = buildAllPermissionsValue(true);
    const next: Partial<GroupPermissions> = { ...permissions };
    for (const perm of PERMISSION_CATALOG) {
      if (lockedKeys?.[perm.key]) continue;
      next[perm.key] = allTrue[perm.key];
    }
    onChange(next);
  };

  const handleDisableAll = () => {
    if (disabled) return;
    const allFalse = buildAllPermissionsValue(false);
    const next: Partial<GroupPermissions> = { ...permissions };
    for (const perm of PERMISSION_CATALOG) {
      if (lockedKeys?.[perm.key]) continue;
      next[perm.key] = allFalse[perm.key];
    }
    onChange(next);
  };

  const enabledCount = PERMISSION_CATALOG.filter(
    (p) => Boolean(permissions[p.key] || everyonePermissions?.[p.key])
  ).length;

  return (
    <div className="space-y-3">
      {/* Search + Select All / Disable All toolbar */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 text-[#A0A0A0] light:text-neutral-500 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search permissions..."
            aria-label="Search permissions"
            className="w-full h-11 rounded-[16px] bg-[#151515] light:bg-neutral-100 border border-[#303030] light:border-black/15 ps-10 pe-9 text-sm text-white light:text-black placeholder:text-neutral-500 focus:outline-none focus:border-white light:focus:border-black"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#A0A0A0] hover:text-white light:hover:text-black absolute end-2 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
          <span className="text-xs text-[#A0A0A0] light:text-neutral-600 tabular-nums">
            {enabledCount} of {PERMISSION_CATALOG.length} active
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={handleSelectAll}
              className="h-8 px-3 rounded-[12px] bg-[#151515] light:bg-neutral-100 border border-[#303030] light:border-black/15 hover:border-white/40 light:hover:border-black/30 text-xs font-medium text-white light:text-black flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Select All
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleDisableAll}
              className="h-8 px-3 rounded-[12px] bg-[#151515] light:bg-neutral-100 border border-[#303030] light:border-black/15 hover:border-white/40 light:hover:border-black/30 text-xs font-medium text-[#A0A0A0] light:text-neutral-600 hover:text-white light:hover:text-black flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              Disable All
            </button>
          </div>
        </div>
      </div>

      {/* Category Sections */}
      {filteredCatalog.length === 0 ? (
        <div className="rounded-[20px] bg-[#151515] light:bg-neutral-100 border border-[#303030] light:border-black/15 px-4 py-8 text-center text-xs text-[#A0A0A0] light:text-neutral-600">
          No permissions match &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <div className="space-y-3">
          {PERMISSION_CATEGORIES.map((category) => {
            const items = filteredCatalog.filter((p) => p.category === category);
            if (items.length === 0) return null;
            return (
              <section
                key={category}
                className="rounded-[20px] bg-[#151515] light:bg-neutral-50 border border-[#303030] light:border-black/10 overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-[#303030] light:border-black/10 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] light:text-neutral-600">
                    {CATEGORY_TITLES[category]}
                  </h4>
                  <span className="text-[11px] text-[#777777] light:text-neutral-500 tabular-nums">
                    {items.filter((i) => Boolean(permissions[i.key] || everyonePermissions?.[i.key])).length}/
                    {items.length}
                  </span>
                </div>
                <div className="divide-y divide-[#303030] light:divide-black/10">
                  {items.map((perm) => {
                    const directEnabled = Boolean(permissions[perm.key]);
                    const inheritedFromEveryone = Boolean(everyonePermissions?.[perm.key]);
                    const lockReason = lockedKeys?.[perm.key];
                    const rowDisabled = disabled || Boolean(lockReason);

                    return (
                      <button
                        key={perm.key}
                        type="button"
                        role="switch"
                        aria-checked={directEnabled}
                        disabled={rowDisabled}
                        onClick={() => {
                          if (rowDisabled) return;
                          const nextVal = !directEnabled;
                          if (onToggleOne) {
                            void onToggleOne(perm.key, nextVal);
                          } else {
                            onChange({ ...permissions, [perm.key]: nextVal });
                          }
                        }}
                        className={`w-full ${
                          compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
                        } flex items-center justify-between gap-4 text-start transition-colors ${
                          rowDisabled
                            ? 'opacity-55 cursor-not-allowed'
                            : 'hover:bg-[#1E1E1E] light:hover:bg-neutral-100 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white light:text-black flex flex-wrap items-center gap-2">
                            <span>{perm.label}</span>
                            {perm.dangerous && (
                              <span className="text-[10px] text-[#A0A0A0] light:text-neutral-500 font-normal">
                                High access
                              </span>
                            )}
                            {inheritedFromEveryone && !directEnabled && (
                              <span className="text-[10px] text-neutral-300 light:text-neutral-700 font-medium">
                                Inherited from @everyone
                              </span>
                            )}
                            {lockReason && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400 light:text-neutral-600 font-normal">
                                <Lock className="w-2.5 h-2.5" />
                                {lockReason}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#A0A0A0] light:text-neutral-600 mt-0.5 leading-snug">
                            {perm.description}
                          </div>
                        </div>
                        <span
                          aria-hidden="true"
                          className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors duration-200 ${
                            directEnabled
                              ? 'bg-white light:bg-black justify-end'
                              : inheritedFromEveryone
                              ? 'bg-white/25 light:bg-black/20 border border-white/30 light:border-black/25 justify-start'
                              : 'bg-[#1E1E1E] light:bg-neutral-200 border border-[#303030] light:border-black/15 justify-start'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full transition-colors duration-200 ${
                              directEnabled
                                ? 'bg-black light:bg-white'
                                : 'bg-neutral-400 light:bg-neutral-500'
                            }`}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
