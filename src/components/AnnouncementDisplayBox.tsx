import React, { useState } from 'react';
import { AlertCircle, Download, ExternalLink, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  isValidAnnouncementDownloadUrl,
  normalizeAnnouncementText,
  type AnnouncementRecord,
} from '../lib/announcementUrl';
import { openExternalValidatedUrl } from '../lib/capacitorBridge';
import { BrandLogo } from './BrandLogo';

export interface AnnouncementDisplayBoxProps {
  announcement: AnnouncementRecord;
  mode?: 'inline' | 'modal';
  reducedMotion?: boolean;
  onDismiss?: () => void;
}

export const AnnouncementDisplayBox: React.FC<AnnouncementDisplayBoxProps> = ({
  announcement,
  mode = 'inline',
  reducedMotion = false,
  onDismiss,
}) => {
  const [linkError, setLinkError] = useState<string | null>(null);
  const { title, description, version, downloadUrl } = normalizeAnnouncementText(announcement);
  const hasValidUrl = isValidAnnouncementDownloadUrl(downloadUrl);

  const handleDownloadClick = async () => {
    setLinkError(null);
    if (!hasValidUrl) {
      setLinkError(
        'This update does not have a valid download link configured yet. Please check back shortly.'
      );
      return;
    }
    const opened = await openExternalValidatedUrl(downloadUrl);
    if (!opened) {
      setLinkError('Unable to open the download link on this device.');
    }
  };

  const cardContent = (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: mode === 'modal' ? 14 : 8, scale: mode === 'modal' ? 0.97 : 1 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reducedMotion ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
      transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
      onClick={(e) => e.stopPropagation()}
      data-testid="announcement-display-box"
      className="relative w-full max-w-lg rounded-[26px] bg-[#0B0B0B] border-[1.5px] border-white text-white p-5 sm:p-6 shadow-[0_24px_70px_rgba(0,0,0,0.92)] space-y-4"
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size="sm" showWordmark={false} />
          <p className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-[0.14em] text-white leading-snug">
            FLICK CHAT – NEW UPDATES ANNOUNCEMENT
          </p>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close announcement"
            className="w-8 h-8 rounded-[10px] bg-[#151515] border border-white/25 hover:border-white flex items-center justify-center text-white cursor-pointer shrink-0 transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="h-px bg-white/15" />

      {/* Title & Description */}
      <div className="space-y-2">
        <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight leading-snug">
          {title || 'New FLICK CHAT Update'}
        </h2>
        <p className="text-xs sm:text-sm text-[#D4D4D8] leading-relaxed whitespace-pre-line">
          {description || 'A new update is available with improvements and fixes.'}
        </p>
      </div>

      {/* Version Badge */}
      {version && (
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-[#141414] border border-white/25 text-xs font-mono font-semibold text-white">
          <span>Version: {version}</span>
        </div>
      )}

      {/* Link Error */}
      {linkError && (
        <div
          role="alert"
          className="rounded-[14px] bg-[#181818] border border-white/50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-white"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{linkError}</span>
        </div>
      )}

      {/* Primary Action */}
      <button
        type="button"
        onClick={() => void handleDownloadClick()}
        aria-label="DOWNLOAD NOW"
        className="w-full min-h-[48px] px-5 rounded-[16px] bg-white hover:bg-[#E5E5E5] text-black font-display text-sm font-bold uppercase tracking-[0.12em] inline-flex items-center justify-center gap-2 cursor-pointer press-scale transition"
      >
        <Download className="w-4 h-4" />
        <span>DOWNLOAD NOW</span>
        <ExternalLink className="w-3.5 h-3.5 opacity-75" />
      </button>
    </motion.div>
  );

  if (mode === 'modal') {
    return (
      <AnimatePresence>
        <motion.div
          key="announcement-modal-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          onClick={onDismiss}
          className="fixed inset-0 z-[220] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="FLICK CHAT – NEW UPDATES ANNOUNCEMENT"
        >
          {cardContent}
        </motion.div>
      </AnimatePresence>
    );
  }

  return cardContent;
};
