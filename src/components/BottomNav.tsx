import React from 'react';
import { motion } from 'motion/react';
import { Bell, Home, User } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useI18n } from '../lib/i18n';
import type { MainTab } from '../types/flick';

interface BottomNavProps {
  activeTab: MainTab;
  unreadNotifications: number;
  onSelectTab: (tab: MainTab) => void;
  reducedMotion: boolean;
}

const TABS: Array<{
  id: MainTab;
  labelKey: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'home', labelKey: 'nav.home', Icon: Home },
  { id: 'notification', labelKey: 'nav.notifications', Icon: Bell },
  { id: 'profile', labelKey: 'nav.profile', Icon: User },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  unreadNotifications,
  onSelectTab,
  reducedMotion,
}) => {
  const { t } = useI18n();

  return (
    <>
      {/* Desktop Left Navigation Rail (Strictly 3 tabs: Home, Notification, Profile) */}
      <aside
        aria-label={t('nav.primaryNavigation')}
        className="hidden lg:flex flex-col items-center w-24 shrink-0 bg-[#0A0A0A] light:bg-white border-e border-[#292929] light:border-black/10 py-5 justify-between z-30 transition-colors duration-200"
      >
        <div className="flex flex-col items-center gap-6 w-full">
          <BrandLogo size="md" showWordmark={false} />

          <nav className="flex flex-col gap-2 w-full px-2">
            {TABS.map(({ id, labelKey, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex flex-col items-center justify-center min-h-[62px] rounded-2xl px-1 transition-colors duration-150 cursor-pointer press-scale ${
                    active
                      ? 'text-white light:text-[#0A0A0A]'
                      : 'text-[#777777] light:text-[#666666] hover:text-white light:hover:text-[#0A0A0A] hover:bg-[#111111] light:hover:bg-[#F1F1F4]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-indicator"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 420, damping: 32 }
                      }
                      className="absolute inset-0 rounded-2xl bg-[#181818] light:bg-[#F1F1F4] border border-white/25 light:border-black/15"
                    />
                  )}
                  <div className="relative z-10">
                    <Icon
                      className={`w-[21px] h-[21px] transition-colors duration-150 ${
                        active ? 'text-white light:text-[#0A0A0A]' : ''
                      }`}
                      strokeWidth={active ? 2.2 : 1.85}
                    />
                    {id === 'notification' && unreadNotifications > 0 && (
                      <span className="absolute -top-1.5 -end-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white font-mono-tabular text-[10px] font-bold flex items-center justify-center ring-2 ring-[#0A0A0A] light:ring-white">
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    )}
                  </div>
                  <span
                    className={`relative z-10 mt-1.5 text-[11px] tracking-[0.01em] whitespace-nowrap transition-colors duration-150 ${
                      active ? 'text-white light:text-[#0A0A0A] font-semibold' : 'font-medium'
                    }`}
                  >
                    {t(labelKey)}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <span className="font-mono-tabular text-[10px] text-[#777777] light:text-[#666666] tracking-widest">
          F•C
        </span>
      </aside>

      {/* Mobile Rounded Floating Bottom Navigation Container (Strictly 3 tabs: Home, Notification, Profile) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pointer-events-none">
        <nav
          aria-label={t('nav.primaryNavigation')}
          className="pointer-events-auto max-w-md mx-auto rounded-[24px] bg-[#0A0A0A]/95 light:bg-white/95 backdrop-blur-xl border border-[#292929] light:border-black/12 px-2 shadow-lg light:shadow-[0_10px_28px_rgba(0,0,0,0.08)] transition-colors duration-200"
        >
          <div className="grid grid-cols-3 w-full h-[64px] items-center">
            {TABS.map(({ id, labelKey, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex flex-col items-center justify-center min-h-[50px] rounded-[18px] transition-colors duration-150 press-scale cursor-pointer ${
                    active
                      ? 'text-white light:text-[#0A0A0A]'
                      : 'text-[#777777] light:text-[#666666] hover:text-[#B3B3B3] light:hover:text-[#111111]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-nav-pill"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 440, damping: 32 }
                      }
                      className="absolute inset-x-1.5 inset-y-1 rounded-[16px] bg-[#181818] light:bg-[#F1F1F4] border border-white/25 light:border-black/15"
                    />
                  )}

                  <div className="relative z-10 flex items-center justify-center">
                    <Icon
                      className={`w-[21px] h-[21px] transition-transform duration-150 ${
                        active ? 'text-white light:text-[#0A0A0A] scale-[1.04]' : ''
                      }`}
                      strokeWidth={active ? 2.2 : 1.85}
                    />
                    {id === 'notification' && unreadNotifications > 0 && (
                      <span className="absolute -top-1.5 -end-2.5 z-20 min-w-[17px] h-[17px] px-1 rounded-full bg-white text-black light:bg-[#0A0A0A] light:text-white font-mono-tabular text-[10px] font-bold flex items-center justify-center ring-2 ring-[#0A0A0A] light:ring-white">
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    )}
                  </div>

                  <span
                    className={`relative z-10 mt-1 text-[11px] leading-none tracking-[0.01em] whitespace-nowrap transition-colors duration-150 ${
                      active ? 'text-white light:text-[#0A0A0A] font-semibold' : 'font-medium'
                    }`}
                  >
                    {t(labelKey)}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </>
  );
};
