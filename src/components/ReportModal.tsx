import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  ImagePlus,
  Loader2,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import * as api from '../services/flickApi';
import type { ReportTargetType } from '../types/flick';

export interface ReportModalProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  currentUserId: string;
  targetType: ReportTargetType;
  targetLabel?: string;
  targetUserId?: string | null;
  targetMessageId?: string | null;
  targetChannelId?: string | null;
  reducedMotion: boolean;
  onSubmitted?: () => Promise<void> | void;
}

const REPORT_REASONS = [
  'Spam or unwanted promotion',
  'Harassment, bullying, or hate speech',
  'Inappropriate or explicit content',
  'Scam, phishing, or malicious links',
  'Impersonation or false identity',
  'Violates community rules',
];

export const ReportModal: React.FC<ReportModalProps> = ({
  open,
  onClose,
  groupId,
  currentUserId,
  targetType,
  targetLabel,
  targetUserId,
  targetMessageId,
  targetChannelId,
  reducedMotion,
  onSubmitted,
}) => {
  const { t } = useI18n();
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [description, setDescription] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (open) {
      setReason(REPORT_REASONS[0]);
      setDescription('');
      setEvidenceUrl('');
      setUploadingEvidence(false);
      setSubmitting(false);
      setError(null);
      setDone(false);
    }
  }, [open, targetType, targetUserId, targetMessageId, targetChannelId]);

  const handleUploadEvidence = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingEvidence(true);
    setError(null);
    try {
      const publicUrl = await api.uploadPublicAsset('group-assets', currentUserId, file);
      setEvidenceUrl(publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload evidence screenshot.');
    } finally {
      setUploadingEvidence(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !reason.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.submitGroupReport(groupId, {
        target_type: targetType,
        target_user_id: targetUserId ?? null,
        target_message_id: targetMessageId ?? null,
        target_channel_id: targetChannelId ?? null,
        reason: reason.trim(),
        description: description.trim() || undefined,
        evidence_url: evidenceUrl.trim() || null,
      });
      setDone(true);
      await onSubmitted?.();
      window.setTimeout(() => onClose(), 1100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t('report.title')}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) onClose();
          }}
          className="fixed inset-0 z-[96] bg-black/80 light:bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            className="w-full sm:max-w-md max-h-[90vh] flex flex-col bg-[#0a0a0c] light:bg-zinc-50 border border-[#2a2a2e] light:border-zinc-200 rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl"
          >
            <header className="px-4 py-3.5 border-b border-[#222226] light:border-zinc-200 flex items-center justify-between gap-2 bg-[#0e0e11] light:bg-white shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 light:text-red-600 flex items-center justify-center shrink-0">
                  <Flag className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold text-white light:text-zinc-900 truncate">
                    {t('report.title')}
                  </h2>
                  {targetLabel && (
                    <p className="text-xs text-zinc-400 light:text-zinc-600 truncate">
                      {targetLabel}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-[#16161a] light:bg-zinc-100 border border-[#2c2c32] light:border-zinc-200 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            {done ? (
              <div className="p-8 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-white light:text-zinc-900">
                  {t('report.submittedTitle')}
                </p>
                <p className="text-xs text-zinc-400 light:text-zinc-600 max-w-xs">
                  {t('report.submittedDesc')}
                </p>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 overflow-y-auto p-4 space-y-4">
                {error && (
                  <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 light:text-red-700 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-300 light:text-zinc-700">
                    {t('report.reasonLabel')}
                  </label>
                  <div className="space-y-1.5">
                    {REPORT_REASONS.map((item) => {
                      const active = reason === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setReason(item)}
                          className={`w-full min-h-[42px] px-3.5 rounded-2xl border text-start text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-black border-white light:bg-zinc-900 light:text-white light:border-zinc-900'
                              : 'bg-[#121216] light:bg-white border-[#25252b] light:border-zinc-200 text-zinc-200 light:text-zinc-800 hover:border-white/30'
                          }`}
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="fc-report-desc"
                    className="block text-xs font-semibold text-zinc-300 light:text-zinc-700"
                  >
                    {t('report.detailsLabel')}
                  </label>
                  <textarea
                    id="fc-report-desc"
                    rows={3}
                    maxLength={800}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t('report.detailsPlaceholder')}
                    className="w-full p-3 rounded-2xl bg-[#121216] light:bg-white border border-[#2a2a2e] light:border-zinc-300 text-sm text-white light:text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-white/40 resize-none"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-300 light:text-zinc-700">
                      {t('report.evidenceLabel')}
                    </label>
                    <label className="min-h-[34px] px-3 rounded-xl bg-[#16161a] light:bg-zinc-200 border border-[#2c2c32] light:border-zinc-300 text-xs font-medium text-white light:text-zinc-900 inline-flex items-center gap-1.5 cursor-pointer">
                      {uploadingEvidence ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      <span>{t('report.uploadScreenshot')}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={uploadingEvidence}
                        onChange={(e) => void handleUploadEvidence(e)}
                      />
                    </label>
                  </div>
                  {evidenceUrl && (
                    <div className="relative rounded-2xl overflow-hidden border border-[#2c2c32] light:border-zinc-300 bg-[#121216]">
                      <img
                        src={evidenceUrl}
                        alt="Report evidence"
                        className="max-h-36 w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setEvidenceUrl('')}
                        aria-label={t('common.remove')}
                        className="absolute top-2 end-2 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onClose}
                    className="min-h-[42px] px-4 rounded-2xl border border-[#2e2e34] light:border-zinc-300 text-xs font-semibold text-zinc-300 light:text-zinc-700 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || uploadingEvidence}
                    className="min-h-[42px] px-5 rounded-2xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('report.submitBtn')}</span>
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
