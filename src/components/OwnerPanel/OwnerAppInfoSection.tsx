import React, { useEffect, useState } from 'react';
import { Calendar, Cpu, Info, Package, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import {
  calculateAppAge,
  formatBuildTimestamp,
  resolveFullAppBuildMetadata,
  type AppBuildMetadata,
} from '../../lib/appBuildInfo';
import { authApiFetch } from '../../lib/authFetch';

const CARD = 'rounded-[24px] bg-[#0B0B0B] border-[1.5px] border-white p-5';
const INNER = 'rounded-[16px] bg-[#111111] border border-white/20 p-3.5';

export const OwnerAppInfoSection: React.FC = () => {
  const [meta, setMeta] = useState<AppBuildMetadata | null>(null);
  const [loading, setLoading] = useState(true);

  const loadInfo = async () => {
    setLoading(true);
    try {
      let serverInfo: Partial<AppBuildMetadata> | null = null;
      try {
        const res = await authApiFetch('/api/app/info');
        if (res.ok) {
          serverInfo = (await res.json()) as Partial<AppBuildMetadata>;
        }
      } catch {
        // Offline or server unavailable; fall back to native/compile-time metadata
      }
      const resolved = await resolveFullAppBuildMetadata(serverInfo);
      setMeta(resolved);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInfo();
  }, []);

  const age = calculateAppAge(meta?.launchDateIso ?? null);

  return (
    <section className={`${CARD} space-y-4`} aria-label="Application Information">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white text-black flex items-center justify-center shrink-0">
            <Info className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Application Information
            </h2>
            <p className="text-[11px] text-[#BDBDBD] truncate">
              Verified build metadata, release history, and real app age.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadInfo()}
          disabled={loading}
          aria-label="Refresh application information"
          className="min-h-[38px] px-3 rounded-xl border border-white/30 bg-[#141414] hover:bg-white/10 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Application Age Banner */}
      <div className={`${INNER} flex flex-wrap items-center justify-between gap-3`}>
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-white" />
            Application Age
          </p>
          <p className="font-display text-lg sm:text-xl font-bold text-white">
            {age.available ? age.label : 'Launch date not configured'}
          </p>
          <p className="text-[11px] text-[#A1A1AA]">
            Original Launch Date:{' '}
            <span className="text-white font-mono">
              {meta?.launchDateIso ? meta.launchDateIso : 'Unavailable (set VITE_APP_LAUNCH_DATE)'}
            </span>
          </p>
        </div>
        {age.available && (
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD]">Total Days</p>
            <p className="font-mono text-lg font-bold text-white">
              {age.totalDays.toLocaleString()}
            </p>
          </div>
        )}
      </div>

      {/* Metadata Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        <div className={INNER}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
            <Smartphone className="w-3 h-3 text-white" />
            Application Name
          </p>
          <p className="mt-1 font-bold text-white">{meta?.appName || 'FLICK CHAT'}</p>
        </div>

        <div className={INNER}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
            <Package className="w-3 h-3 text-white" />
            APK Package Name
          </p>
          <p className="mt-1 font-mono font-semibold text-white break-all">
            {meta?.packageName || 'com.flickchat.app'}
          </p>
        </div>

        <div className={INNER}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
            <ShieldCheck className="w-3 h-3 text-white" />
            Current App Version
          </p>
          <p className="mt-1 font-mono font-semibold text-white">
            v{meta?.versionName || '1.0.2'}
            {meta?.versionCode ? ` (code ${meta.versionCode})` : ''}
          </p>
        </div>

        <div className={INNER}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD]">
            Installed APK Version
          </p>
          <p className="mt-1 font-mono font-semibold text-white">
            {meta?.platform === 'android'
              ? `v${meta.versionName}${meta.versionCode ? ` (${meta.versionCode})` : ''}`
              : 'Web Browser (No APK)'}
          </p>
        </div>

        <div className={INNER}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD]">
            Latest APK Build Date &amp; Time
          </p>
          <p className="mt-1 font-mono font-semibold text-white">
            {formatBuildTimestamp(meta?.buildTimestamp)}
          </p>
        </div>

        <div className={INNER}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD] flex items-center gap-1.5">
            <Cpu className="w-3 h-3 text-white" />
            Latest Build Number / ID
          </p>
          <p className="mt-1 font-mono font-semibold text-white">
            {meta?.buildNumber
              ? `#${meta.buildNumber}${meta.buildId ? ` · ID ${meta.buildId}` : ''}`
              : meta?.buildId || 'Unavailable'}
          </p>
        </div>

        <div className={`${INNER} sm:col-span-2 lg:col-span-2`}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD]">
            Git Commit SHA
          </p>
          <p className="mt-1 font-mono text-[11px] text-white break-all">
            {meta?.gitCommitSha || 'Unavailable'}
          </p>
        </div>

        <div className={INNER}>
          <p className="text-[10px] uppercase tracking-wider text-[#BDBDBD]">
            Release Notes
          </p>
          <p className="mt-1 text-[11px] text-[#E4E4E7]">
            {meta?.releaseNotes || 'No release notes published for this build.'}
          </p>
        </div>
      </div>
    </section>
  );
};
