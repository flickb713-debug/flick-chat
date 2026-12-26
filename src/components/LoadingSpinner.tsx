import React from 'react';
import { AlertCircle, Lock, RefreshCw, SearchX } from 'lucide-react';

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<SpinnerSize, string> = {
  xs: 'w-4 h-4 border-[2px]',
  sm: 'w-5 h-5 border-[2px]',
  md: 'w-8 h-8 border-[2.5px]',
  lg: 'w-11 h-11 border-[3px]',
  xl: 'w-14 h-14 border-[3.5px]',
};

interface LoadingSpinnerProps {
  size?: SpinnerSize;
  fullScreen?: boolean;
  label?: string;
  showLabel?: boolean;
  inverted?: boolean;
  className?: string;
  reducedMotion?: boolean;
}

export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  size = 'md',
  fullScreen = false,
  label = 'Loading',
  showLabel = false,
  inverted = false,
  className = '',
  reducedMotion = false,
}) => {
  const spinner = (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`inline-flex flex-col items-center justify-center gap-3 ${className}`}
    >
      <span className="relative inline-flex items-center justify-center">
        <span
          aria-hidden="true"
          className={`rounded-full ${
            inverted
              ? 'border-black/20 border-t-black border-r-black/75'
              : 'border-[#262626] light:border-black/15 border-t-white border-r-white/75 light:border-t-[#0A0A0A] light:border-r-[#0A0A0A]/70'
          } ${SIZE_CLASSES[size]} ${
            reducedMotion ? 'animate-pulse' : 'animate-spin motion-reduce:animate-pulse'
          }`}
        />
      </span>
      {showLabel ? (
        <span className="text-xs font-medium text-[#A3A3A3] light:text-[#555555] tracking-wide">
          {label}
        </span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="min-h-dvh w-full bg-[#050505] light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] flex items-center justify-center p-6">
        {spinner}
      </div>
    );
  }

  return spinner;
};

export type AsyncStateKind =
  | 'loading'
  | 'empty'
  | 'error'
  | 'permission_denied'
  | 'not_found';

interface AsyncStateViewProps {
  kind: AsyncStateKind;
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  fullHeight?: boolean;
  reducedMotion?: boolean;
  action?: React.ReactNode;
}

export const AsyncStateView: React.FC<AsyncStateViewProps> = ({
  kind,
  title,
  message,
  onRetry,
  retryLabel = 'Retry',
  fullHeight = false,
  reducedMotion = false,
  action,
}) => {
  if (kind === 'loading') {
    return (
      <div
        className={`w-full flex items-center justify-center p-6 bg-[#050505] light:bg-[#F5F5F7] ${
          fullHeight ? 'min-h-[52vh] flex-1' : 'min-h-[160px]'
        }`}
      >
        <LoadingSpinner size="lg" label={title || 'Loading'} reducedMotion={reducedMotion} />
      </div>
    );
  }

  const icon =
    kind === 'permission_denied' ? (
      <Lock className="w-6 h-6 text-[#A3A3A3]" />
    ) : kind === 'not_found' ? (
      <SearchX className="w-6 h-6 text-[#A3A3A3]" />
    ) : (
      <AlertCircle className="w-6 h-6 text-[#A3A3A3]" />
    );

  const defaultTitle =
    kind === 'permission_denied'
      ? 'Permission required'
      : kind === 'not_found'
      ? 'Not found'
      : kind === 'error'
      ? 'Unable to load'
      : 'Nothing here yet';

  return (
    <div
      className={`w-full flex items-center justify-center p-6 ${
        fullHeight ? 'min-h-[52vh] flex-1' : ''
      }`}
    >
      <div className="w-full max-w-sm rounded-[22px] bg-[#111111] light:bg-white border border-[#292929] light:border-black/12 p-6 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-[#181818] light:bg-[#F1F1F4] border border-white/10 light:border-black/10 flex items-center justify-center mx-auto">
          {icon}
        </div>
        <h3 className="font-display text-base font-bold text-white light:text-[#0A0A0A]">
          {title || defaultTitle}
        </h3>
        {message && (
          <p className="text-xs text-[#A3A3A3] light:text-[#555555] leading-relaxed">
            {message}
          </p>
        )}
        <div className="pt-1 flex items-center justify-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[40px] px-4 rounded-xl bg-white text-black light:bg-[#0A0A0A] light:text-white hover:opacity-90 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{retryLabel}</span>
            </button>
          )}
          {action}
        </div>
      </div>
    </div>
  );
};
