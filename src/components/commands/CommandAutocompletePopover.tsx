import React, { useEffect, useRef } from 'react';
import {
  Ban,
  BarChart3,
  Coins,
  HelpCircle,
  Megaphone,
  UserMinus,
} from 'lucide-react';
import type {
  EconomyCommandDef,
  SlashCommandDef,
  SlashCommandName,
} from '../../lib/commandRegistry';
import { OFFICIAL_BOT_AVATAR_URL, OFFICIAL_BOT_NAME } from '../../lib/officialBot';

function getSlashIcon(name: SlashCommandName): React.ReactNode {
  switch (name) {
    case 'ban':
      return <Ban className="w-4 h-4 text-rose-400" />;
    case 'kick':
      return <UserMinus className="w-4 h-4 text-amber-400" />;
    case 'help':
      return <HelpCircle className="w-4 h-4 text-sky-400" />;
    case 'announce':
      return <Megaphone className="w-4 h-4 text-white" />;
    case 'poll':
      return <BarChart3 className="w-4 h-4 text-emerald-400" />;
  }
}

export interface CommandAutocompletePopoverProps {
  mode: 'slash' | 'economy';
  slashItems: SlashCommandDef[];
  economyItems: EconomyCommandDef[];
  activeIndex: number;
  onHoverIndex: (index: number) => void;
  onSelectSlash: (cmd: SlashCommandDef) => void;
  onSelectEconomy: (cmd: EconomyCommandDef) => void;
  onClose: () => void;
}

export const CommandAutocompletePopover: React.FC<CommandAutocompletePopoverProps> = ({
  mode,
  slashItems,
  economyItems,
  activeIndex,
  onHoverIndex,
  onSelectSlash,
  onSelectEconomy,
  onClose,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const count = mode === 'slash' ? slashItems.length : economyItems.length;
  if (count === 0) return null;

  return (
    <div
      ref={rootRef}
      role="listbox"
      aria-label={mode === 'slash' ? 'Slash command suggestions' : 'Economy command suggestions'}
      className="mb-2 overflow-hidden rounded-2xl border border-white/15 bg-[#0C0C0F] text-white shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2 text-[11px] text-neutral-400">
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'slash' ? (
            <>
              <img
                src={OFFICIAL_BOT_AVATAR_URL}
                alt={OFFICIAL_BOT_NAME}
                className="h-4 w-4 rounded-full object-cover shrink-0"
              />
              <span className="font-semibold text-white truncate">{OFFICIAL_BOT_NAME}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">Slash Commands</span>
            </>
          ) : (
            <>
              <Coins className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span className="font-semibold text-white truncate">Server Economy</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">Uses ? prefix</span>
            </>
          )}
        </div>
        <span className="text-[10px] text-neutral-500 whitespace-nowrap shrink-0">
          ↑↓ Navigate · Enter Select · Esc Close
        </span>
      </div>

      <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
        {mode === 'slash'
          ? slashItems.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.name}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => onHoverIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelectSlash(item);
                  }}
                  className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors flex items-center gap-3 cursor-pointer ${
                    selected ? 'bg-white/12 text-white' : 'hover:bg-white/8 text-neutral-200'
                  }`}
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/60">
                    {getSlashIcon(item.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white whitespace-nowrap">
                        {item.command}
                      </span>
                      <span className="text-[11px] text-neutral-500 truncate">
                        {item.category} · {item.requiredPermissionLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-neutral-400">
                      {item.description}
                    </p>
                  </div>
                  <span className="hidden sm:inline text-[10px] font-medium text-neutral-500 whitespace-nowrap shrink-0">
                    {item.botIdentity}
                  </span>
                </button>
              );
            })
          : economyItems.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.name}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => onHoverIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelectEconomy(item);
                  }}
                  className={`w-full rounded-xl px-3 py-2 text-left transition-colors flex items-center gap-3 cursor-pointer ${
                    selected ? 'bg-white/12 text-white' : 'hover:bg-white/8 text-neutral-200'
                  }`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/60">
                    <Coins className="w-3.5 h-3.5 text-amber-300" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white whitespace-nowrap">
                        {item.command}
                      </span>
                      <span className="text-[11px] text-neutral-500 truncate">
                        {item.usage}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-neutral-400">{item.description}</p>
                  </div>
                  <span className="hidden sm:inline text-[10px] text-neutral-500 whitespace-nowrap shrink-0">
                    Economy · {item.requiredPermissionLabel}
                  </span>
                </button>
              );
            })}
      </div>
    </div>
  );
};
