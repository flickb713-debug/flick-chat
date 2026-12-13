import React from 'react';
import { ChevronRight } from 'lucide-react';

export interface NavBoxCardProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  rightSlot?: React.ReactNode;
  className?: string;
}

export const NavBoxCard: React.FC<NavBoxCardProps> = ({
  icon,
  title,
  subtitle,
  onClick,
  active = false,
  danger = false,
  rightSlot,
  className = '',
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`group w-full min-h-[72px] px-4 py-3.5 rounded-[20px] border text-left flex items-center justify-between gap-3.5 cursor-pointer press-scale transition-all duration-150 ${
      active
        ? 'bg-[#181818] border-white/45'
        : danger
        ? 'bg-[#111111] border-[#FF3333]/35 hover:border-[#FF3333]/70 hover:bg-[#181818]'
        : 'bg-[#111111] border-[#292929] hover:border-white/35 hover:bg-[#181818]'
    } ${className}`}
  >
    <div className="flex items-center gap-3.5 min-w-0">
      <div
        className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
          active
            ? 'bg-white border-white text-black'
            : danger
            ? 'bg-[#FF3333]/10 border-[#FF3333]/40 text-[#FF3333]'
            : 'bg-[#181818] border-[#292929] text-white group-hover:border-white/35'
        }`}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <p
          className={`text-[15px] font-semibold leading-tight tracking-tight truncate ${
            danger ? 'text-[#FF3333]' : 'text-white'
          }`}
        >
          {title}
        </p>
        <p className="text-xs text-[#B3B3B3] mt-1 truncate">{subtitle}</p>
      </div>
    </div>

    <div className="flex items-center gap-2 shrink-0">
      {rightSlot}
      <span
        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
          active
            ? 'bg-white/15 text-white'
            : 'bg-[#181818] text-[#777777] group-hover:text-white group-hover:bg-[#222222]'
        }`}
      >
        <ChevronRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
      </span>
    </div>
  </button>
);
