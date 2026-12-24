import React, { useMemo, useState } from 'react';
import { CheckSquare, Search, Square, X } from 'lucide-react';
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
    onChange({ ...permissions, ...allTrue });
  };

  const handleDisableAll = () => {
    if (disabled) return;
    const allFalse = buildAllPermissionsValue(false);
    onChange({ ...permissions, ...allFalse });
  };

  const enabledCount = PERMISSION_CATALOG.filter((p) => Boolean(permissions[p.key])).length;

  return (
    <div className="space-y-3">
      {/* Search + Select All / Disable All toolbar */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 text-[#A0A0A0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search permissions..."
            aria-label="Search permissions"
            className="w-full h-11 rounded-[16px] bg-[#151515] border border-[#303030] pl-10 pr-9 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#A0A0A0] hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
          <span className="text-xs text-[#A0A0A0] tabular-nums">
            {enabledCount} of {PERMISSION_CATALOG.length} enabled
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={handleSelectAll}
              className="h-8 px-3 rounded-[12px] bg-[#151515] border border-[#303030] hover:border-white/40 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Select All
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleDisableAll}
              className="h-8 px-3 rounded-[12px] bg-[#151515] border border-[#303030] hover:border-white/40 text-xs font-medium text-[#A0A0A0] hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              Disable All
            </button>
          </div>
        </div>
      </div>

      {/* Category Sections */}
      {filteredCatalog.length === 0 ? (
        <div className="rounded-[20px] bg-[#151515] border border-[#303030] px-4 py-8 text-center text-xs text-[#A0A0A0]">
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
                className="rounded-[20px] bg-[#151515] border border-[#303030] overflow-hidden"
              >
                <div className="px-4 py-2.5 border-b border-[#303030] flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0]">
                    {CATEGORY_TITLES[category]}
                  </h4>
                  <span className="text-[11px] text-[#777777] tabular-nums">
                    {items.filter((i) => Boolean(permissions[i.key])).length}/{items.length}
                  </span>
                </div>
                <div className="divide-y divide-[#303030]">
                  {items.map((perm) => {
                    const enabled = Boolean(permissions[perm.key]);
                    return (
                      <button
                        key={perm.key}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        disabled={disabled}
                        onClick={() => {
                          if (disabled) return;
                          const nextVal = !enabled;
                          if (onToggleOne) {
                            void onToggleOne(perm.key, nextVal);
                          } else {
                            onChange({ ...permissions, [perm.key]: nextVal });
                          }
                        }}
                        className={`w-full ${
                          compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
                        } flex items-center justify-between gap-4 text-left transition-colors ${
                          disabled
                            ? 'opacity-55 cursor-not-allowed'
                            : 'hover:bg-[#1E1E1E] cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white flex items-center gap-2">
                            <span>{perm.label}</span>
                            {perm.dangerous && (
                              <span className="text-[10px] text-[#A0A0A0] font-normal">
                                High access
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#A0A0A0] mt-0.5 leading-snug">
                            {perm.description}
                          </div>
                        </div>
                        <span
                          aria-hidden="true"
                          className={`w-11 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors duration-200 ${
                            enabled ? 'bg-white justify-end' : 'bg-[#1E1E1E] border border-[#303030] justify-start'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full transition-colors duration-200 ${
                              enabled ? 'bg-black' : 'bg-neutral-400'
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
