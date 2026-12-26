import React from 'react';

export interface SkeletonProps {
  className?: string;
}

export const SkeletonBlock: React.FC<SkeletonProps> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`fc-skeleton rounded-xl bg-[#171717] light:bg-[#E4E4E7] ${className}`}
  />
);

export const ListRowSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-2.5" aria-hidden="true">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="flex items-center gap-3.5 p-3.5 rounded-[20px] bg-[#0B0B0B] light:bg-white border border-white/10 light:border-black/10"
      >
        <div className="fc-skeleton w-11 h-11 rounded-full shrink-0 bg-[#171717] light:bg-[#E4E4E7]" />
        <div className="flex-1 min-w-0 space-y-2">
          <div className="fc-skeleton h-3.5 w-2/5 rounded-md bg-[#171717] light:bg-[#E4E4E7]" />
          <div className="fc-skeleton h-3 w-3/4 rounded-md bg-[#171717] light:bg-[#E4E4E7]" />
        </div>
        <div className="fc-skeleton h-8 w-16 rounded-xl shrink-0 bg-[#171717] light:bg-[#E4E4E7]" />
      </div>
    ))}
  </div>
);

export const FullViewSkeleton: React.FC<{ label?: string }> = ({ label = 'Loading view' }) => (
  <div
    role="status"
    aria-label={label}
    className="fixed inset-0 z-50 flex flex-col bg-[#000000] light:bg-[#F5F5F7] text-white light:text-[#0A0A0B]"
  >
    <span className="sr-only">{label}</span>

    {/* Header Bar Skeleton */}
    <div className="h-16 px-4 sm:px-6 border-b border-white/10 light:border-black/10 flex items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-3">
        <div className="fc-skeleton w-10 h-10 rounded-[16px] bg-[#171717] light:bg-[#E4E4E7]" />
        <div className="space-y-1.5">
          <div className="fc-skeleton h-4 w-32 rounded-md bg-[#171717] light:bg-[#E4E4E7]" />
          <div className="fc-skeleton h-2.5 w-20 rounded-md bg-[#171717] light:bg-[#E4E4E7]" />
        </div>
      </div>
      <div className="fc-skeleton h-9 w-24 rounded-xl bg-[#171717] light:bg-[#E4E4E7]" />
    </div>

    {/* Content Area Skeleton */}
    <div className="flex-1 overflow-hidden px-4 sm:px-8 py-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="rounded-[24px] p-5 bg-[#0B0B0B] light:bg-white border border-white/10 light:border-black/10 space-y-3">
          <div className="fc-skeleton h-5 w-48 rounded-lg bg-[#171717] light:bg-[#E4E4E7]" />
          <div className="fc-skeleton h-3.5 w-full rounded-md bg-[#171717] light:bg-[#E4E4E7]" />
          <div className="fc-skeleton h-3.5 w-2/3 rounded-md bg-[#171717] light:bg-[#E4E4E7]" />
          <div className="pt-2 flex gap-2.5">
            <div className="fc-skeleton h-10 w-32 rounded-xl bg-[#171717] light:bg-[#E4E4E7]" />
            <div className="fc-skeleton h-10 w-24 rounded-xl bg-[#171717] light:bg-[#E4E4E7]" />
          </div>
        </div>

        <ListRowSkeleton rows={4} />
      </div>
    </div>
  </div>
);
