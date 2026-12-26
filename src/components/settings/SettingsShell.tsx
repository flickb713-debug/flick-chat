import React from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../lib/i18n';

export interface SettingsPageHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightSlot?: React.ReactNode;
  reducedMotion?: boolean;
}

export const SETTINGS_TAP_TRANSITION = {
  duration: 0.14,
  ease: [0.16, 1, 0.3, 1] as const,
};

export const SettingsPageFrame: React.FC<{
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightSlot?: React.ReactNode;
  reducedMotion?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, onBack, rightSlot, reducedMotion = false, children }) => {
  const { t } = useI18n();
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0.94, x: 10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
      className="min-h-full bg-[#000000] light:bg-[#F5F5F7] text-white light:text-[#0A0A0B]"
    >
      <div className="sticky top-0 z-20 bg-[#000000]/95 light:bg-white/95 backdrop-blur-md border-b border-white/15 light:border-black/10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <motion.button
            type="button"
            onClick={onBack}
            aria-label={t('common.back')}
            whileTap={reducedMotion ? undefined : { scale: 0.93 }}
            whileHover={reducedMotion ? undefined : { scale: 1.03 }}
            transition={SETTINGS_TAP_TRANSITION}
            className="min-h-[44px] min-w-[44px] -ms-1 px-2.5 rounded-[20px] border border-white/20 light:border-black/15 bg-[#111111] light:bg-[#EDEDF0] hover:bg-white/[0.10] light:hover:bg-black/[0.08] hover:border-white/35 light:hover:border-black/25 flex items-center justify-center text-white light:text-[#0A0A0B] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5 text-white light:text-[#0A0A0B] rtl-flip" />
          </motion.button>

          <div className="min-w-0 flex-1 text-center">
            <h1 className="font-display text-base sm:text-lg font-bold text-white light:text-[#0A0A0B] truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-[11px] font-medium text-[#DADADA] light:text-[#52525B] truncate">
                {subtitle}
              </p>
            )}
          </div>

          <div className="min-w-[44px] flex items-center justify-end shrink-0">
            {rightSlot ?? null}
          </div>
        </div>
      </div>

      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-28 space-y-4"
      >
        {children}
      </motion.div>
    </motion.div>
  );
};

export const SettingsCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`rounded-[24px] border border-white/20 bg-[#0B0B0B] light:border-black/10 light:bg-white ${
      className ? '' : 'p-4 sm:p-5'
    } ${className}`}
  >
    {children}
  </div>
);

export const SettingsBanner: React.FC<{
  tone?: 'info' | 'error' | 'success';
  message: string;
}> = ({ message }) => (
  <motion.div
    role="status"
    initial={{ opacity: 0, y: -6, scale: 0.98 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={SETTINGS_TAP_TRANSITION}
    className="rounded-[20px] border border-white/30 light:border-black/15 bg-[#111111] light:bg-white px-4 py-3 text-xs font-semibold text-white light:text-[#0A0A0B] leading-relaxed"
  >
    {message}
  </motion.div>
);

export const SettingsNavRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  valueText?: string;
  onClick: () => void;
  showDivider?: boolean;
}> = ({ icon, title, subtitle, valueText, onClick, showDivider = false }) => (
  <motion.button
    type="button"
    onClick={onClick}
    whileTap={{ scale: 0.97 }}
    transition={SETTINGS_TAP_TRANSITION}
    className={`w-full min-h-[60px] px-3.5 py-3 rounded-[18px] flex items-center gap-3.5 text-start hover:bg-white/[0.06] light:hover:bg-black/[0.04] active:bg-white/[0.10] light:active:bg-black/[0.08] transition-colors cursor-pointer group ${
      showDivider ? 'border-t border-white/[0.07] light:border-black/[0.07]' : ''
    }`}
  >
    <span className="w-10 h-10 rounded-[16px] border border-white/20 light:border-black/10 bg-[#111111] light:bg-[#F1F1F4] group-hover:border-white/35 light:group-hover:border-black/25 flex items-center justify-center text-white light:text-[#0A0A0B] transition-colors shrink-0">
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-semibold text-white light:text-[#0A0A0B] truncate">
        {title}
      </span>
      {subtitle && (
        <span className="block text-xs text-[#DADADA] light:text-[#52525B] truncate mt-0.5">
          {subtitle}
        </span>
      )}
    </span>
    {valueText && (
      <span className="text-xs font-semibold text-[#DADADA] light:text-[#52525B] truncate max-w-[110px] shrink-0">
        {valueText}
      </span>
    )}
    <ChevronRight className="w-4 h-4 text-white/75 light:text-black/55 group-hover:translate-x-0.5 group-hover:text-white light:group-hover:text-black transition-all shrink-0 rtl-flip" />
  </motion.button>
);

export const SettingsToggleRow: React.FC<{
  title: string;
  subtitle?: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
  disabled?: boolean;
}> = ({ title, subtitle, checked, onToggle, disabled = false }) => (
  <div className="min-h-[60px] py-2.5 flex items-center justify-between gap-4">
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold text-white light:text-[#0A0A0B]">{title}</p>
      {subtitle && (
        <p className="text-xs text-[#DADADA] light:text-[#52525B] mt-0.5 leading-relaxed">
          {subtitle}
        </p>
      )}
    </div>
    <motion.button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: 0.92 }}
      transition={SETTINGS_TAP_TRANSITION}
      onClick={() => onToggle(!checked)}
      className={`relative w-12 h-7 rounded-full border transition-colors shrink-0 cursor-pointer disabled:opacity-40 ${
        checked
          ? 'bg-white light:bg-[#0A0A0B] border-white/80 light:border-[#0A0A0B]'
          : 'bg-[#111111] light:bg-[#E4E4E7] border-white/25 light:border-black/15 hover:border-white/40 light:hover:border-black/30'
      }`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        className={`absolute top-0.5 start-0.5 w-5 h-5 rounded-full ${
          checked
            ? 'translate-x-5 rtl:-translate-x-5 bg-black light:bg-white'
            : 'translate-x-0 bg-white light:bg-[#0A0A0B]'
        }`}
      />
    </motion.button>
  </div>
);

export const SettingsSectionLabel: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <p
    className={`px-3 pt-3 pb-1 text-[11px] font-bold tracking-[0.14em] uppercase text-[#DADADA] light:text-[#52525B] ${className}`}
  >
    {children}
  </p>
);
