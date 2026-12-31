import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Ban, Check, Loader2, ShieldCheck, X } from 'lucide-react';
import type { OfficialBadge, ServerBadge } from '../types/flick';
import { TagIconGlyph } from './ProfileTagBadge';
import { ServerIcon } from './ServerIcon';
import { ServerTagBadge } from './ServerTagBadge';

interface BadgeSelectorSheetProps {
  open: boolean;
  mode: 'official' | 'server';
  officialBadges: OfficialBadge[];
  serverBadges: ServerBadge[];
  equippedId: string | null;
  loading?: boolean;
  saving?: boolean;
  error?: string | null;
  reducedMotion?: boolean;
  onClose: () => void;
  onRetry?: () => void;
  onEquip: (badgeId: string | null) => Promise<void>;
}

export const BadgeSelectorSheet: React.FC<BadgeSelectorSheetProps> = ({
  open,
  mode,
  officialBadges,
  serverBadges,
  equippedId,
  loading = false,
  saving = false,
  error = null,
  reducedMotion = false,
  onClose,
  onRetry,
  onEquip,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const items = mode === 'official' ? officialBadges : serverBadges;
  const title = mode === 'official' ? 'Official Badges' : 'Server Badges';
  const subtitle =
    mode === 'official'
      ? 'Badges assigned exclusively by the FLICK CHAT team.'
      : 'Badges you have earned from servers and communities.';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key={`badge-sheet-${mode}`}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-[180] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={() => !saving && onClose()}
        >
          <motion.div
            initial={reducedMotion ? false : { y: 28, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reducedMotion ? undefined : { y: 24, opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[82vh] rounded-t-[26px] sm:rounded-[26px] bg-[#0B0B0E] border border-white/20 text-white flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-white shrink-0" />
                  <span>{title}</span>
                </h2>
                <p className="text-[11px] text-[#A1A1AA] mt-0.5">{subtitle}</p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {error && (
                <div className="rounded-xl bg-[#1A1A1E] border border-white/25 px-3.5 py-2.5 text-xs text-white flex items-center justify-between gap-3">
                  <span className="flex-1 min-w-0">{error}</span>
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="px-3 py-1 rounded-lg bg-white text-black text-[11px] font-bold shrink-0 cursor-pointer hover:bg-neutral-200"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}

              {loading && items.length === 0 ? (
                <div className="py-10 flex flex-col items-center gap-2 text-xs text-[#A1A1AA]">
                  <Loader2 className="w-5 h-5 animate-spin text-white" />
                  <span>Loading {title.toLowerCase()}…</span>
                </div>
              ) : (
                <>
                  {/* None / Unequip Option */}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void onEquip(null)}
                    className={`w-full min-h-[58px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                      !equippedId
                        ? 'bg-white text-black border-white'
                        : 'bg-[#131317] text-white border-white/12 hover:border-white/35'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          !equippedId ? 'bg-black/10 text-black' : 'bg-[#0A0A0D] text-[#8E8E98]'
                        }`}
                      >
                        <Ban className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">None</p>
                        <p
                          className={`text-[11px] truncate ${
                            !equippedId ? 'text-black/70' : 'text-[#A1A1AA]'
                          }`}
                        >
                          Hide {mode} badge on your profile
                        </p>
                      </div>
                    </div>
                    {!equippedId && <Check className="w-4 h-4 shrink-0" />}
                  </button>

                  {items.length === 0 ? (
                    <div className="rounded-2xl bg-[#131317] border border-white/10 p-6 text-center space-y-1.5">
                      <p className="text-sm font-semibold text-white">
                        No {mode === 'official' ? 'Official' : 'Server'} Badges Yet
                      </p>
                      <p className="text-xs text-[#A1A1AA] leading-relaxed">
                        {mode === 'official'
                          ? 'Official Badges can only be assigned by the FLICK CHAT Owner.'
                          : 'Participate in servers and communities to earn Server Badges.'}
                      </p>
                    </div>
                  ) : (
                    items.map((badge) => {
                      const active = equippedId === badge.id;
                      const serverBadge = mode === 'server' ? (badge as ServerBadge) : null;
                      const isServerTag = serverBadge?.source === 'server_tag';
                      const serverName = serverBadge?.server_name;
                      return (
                        <button
                          key={badge.id}
                          type="button"
                          disabled={saving}
                          onClick={() => void onEquip(badge.id)}
                          className={`w-full min-h-[64px] px-3.5 py-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                            active
                              ? 'bg-[#1D1D24] border-white'
                              : 'bg-[#131317] border-white/12 hover:border-white/35'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isServerTag && serverBadge ? (
                              <div className="w-12 h-12 rounded-2xl bg-[#0A0A0D] border border-white/15 flex items-center justify-center shrink-0 overflow-hidden p-1.5">
                                {serverBadge.server_tag_icon_url ? (
                                  <ServerIcon
                                    serverId={serverBadge.conversation_id ?? serverBadge.id}
                                    serverName={serverBadge.server_name || serverBadge.name}
                                    customIconUrl={serverBadge.server_tag_icon_url}
                                    presetIconKey={serverBadge.server_tag_icon_key}
                                    className="w-full h-full flex items-center justify-center"
                                  />
                                ) : (
                                  <ServerTagBadge
                                    serverId={serverBadge.conversation_id ?? serverBadge.id}
                                    serverName={serverBadge.server_name || serverBadge.name}
                                    label={serverBadge.server_tag || serverBadge.name}
                                    iconKey={serverBadge.server_tag_icon_key}
                                    iconUrl={null}
                                    bgColor={serverBadge.server_tag_bg_color ?? serverBadge.bg_color}
                                    textColor={serverBadge.server_tag_text_color ?? serverBadge.text_color}
                                    size="md"
                                    sizeConfig={serverBadge.server_tag_size_config}
                                    className="!px-1 !py-0.5 !border-0 !bg-transparent"
                                  />
                                )}
                              </div>
                            ) : (
                              <div
                                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border border-white/15"
                                style={{
                                  backgroundColor: badge.bg_color || '#FFFFFF',
                                  color: badge.text_color || '#0B0B0B',
                                }}
                              >
                                <TagIconGlyph iconKey={badge.icon_key || 'badge-check'} className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                {isServerTag && serverBadge ? (
                                  <ServerTagBadge
                                    serverId={serverBadge.conversation_id ?? serverBadge.id}
                                    serverName={serverBadge.server_name || serverBadge.name}
                                    label={serverBadge.server_tag || serverBadge.name}
                                    iconKey={serverBadge.server_tag_icon_key}
                                    iconUrl={serverBadge.server_tag_icon_url}
                                    bgColor={serverBadge.server_tag_bg_color ?? serverBadge.bg_color}
                                    textColor={serverBadge.server_tag_text_color ?? serverBadge.text_color}
                                    size="lg"
                                    sizeConfig={serverBadge.server_tag_size_config}
                                  />
                                ) : (
                                  <p className="text-sm font-semibold text-white truncate">
                                    {badge.name}
                                  </p>
                                )}
                              </div>
                              <p className="text-[11px] text-[#A1A1AA] line-clamp-1 mt-0.5">
                                {serverName ? `${serverName} · ` : ''}
                                {badge.description || (isServerTag ? 'Server tag' : 'Verified badge')}
                              </p>
                            </div>
                          </div>
                          {active && (
                            <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
