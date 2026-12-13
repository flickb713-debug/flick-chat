import React from 'react';
import { motion } from 'motion/react';
import { Bell, Home, User } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { MainTab } from '../types/flick';

interface BottomNavProps {
  activeTab: MainTab;
  unreadNotifications: number;
  onSelectTab: (tab: MainTab) => void;
  reducedMotion: boolean;
}

const TABS: Array<{
  id: MainTab;
  label: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'notification', label: 'Notification', Icon: Bell },
  { id: 'profile', label: 'Profile', Icon: User },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  unreadNotifications,
  onSelectTab,
  reducedMotion,
}) => {
  return (
    <>
      {/* Desktop Left Navigation Rail (Strictly 3 tabs: Home, Notification, Profile) */}
      <aside
        aria-label="Primary Navigation"
        className="hidden lg:flex flex-col items-center w-24 shrink-0 bg-[#0A0A0A] border-r border-[#292929] py-5 justify-between z-30"
      >
        <div className="flex flex-col items-center gap-6 w-full">
          <BrandLogo size="md" showWordmark={false} />

          <nav className="flex flex-col gap-2 w-full px-2">
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex flex-col items-center justify-center min-h-[62px] rounded-2xl px-1 transition-colors duration-150 cursor-pointer press-scale ${
                    active ? 'text-white' : 'text-[#777777] hover:text-white hover:bg-[#111111]'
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
                      className="absolute inset-0 rounded-2xl bg-[#181818] border border-white/25"
                    />
                  )}
                  <div className="relative z-10">
                    <Icon
                      className={`w-[21px] h-[21px] transition-colors duration-150 ${
                        active ? 'text-white' : ''
                      }`}
                      strokeWidth={active ? 2.2 : 1.85}
                    />
                    {id === 'notification' && unreadNotifications > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-white text-black font-mono-tabular text-[10px] font-bold flex items-center justify-center ring-2 ring-[#0A0A0A]">
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    )}
                  </div>
                  <span
                    className={`relative z-10 mt-1.5 text-[11px] tracking-[0.01em] whitespace-nowrap transition-colors duration-150 ${
                      active ? 'text-white font-semibold' : 'font-medium'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <span className="font-mono-tabular text-[10px] text-[#777777] tracking-widest">
          F•C
        </span>
      </aside>

      {/* Mobile Rounded Floating Bottom Navigation Container (Strictly 3 tabs: Home, Notification, Profile) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pointer-events-none">
        <nav
          aria-label="Primary Navigation"
          className="pointer-events-auto max-w-md mx-auto rounded-[24px] bg-[#0A0A0A]/95 backdrop-blur-xl border border-[#292929] px-2"
        >
          <div className="grid grid-cols-3 w-full h-[64px] items-center">
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex flex-col items-center justify-center min-h-[50px] rounded-[18px] transition-colors duration-150 press-scale cursor-pointer ${
                    active ? 'text-white' : 'text-[#777777] hover:text-[#B3B3B3]'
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
                      className="absolute inset-x-1.5 inset-y-1 rounded-[16px] bg-[#181818] border border-white/25"
                    />
                  )}

                  <div className="relative z-10 flex items-center justify-center">
                    <Icon
                      className={`w-[21px] h-[21px] transition-transform duration-150 ${
                        active ? 'text-white scale-[1.04]' : ''
                      }`}
                      strokeWidth={active ? 2.2 : 1.85}
                    />
                    {id === 'notification' && unreadNotifications > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 z-20 min-w-[17px] h-[17px] px-1 rounded-full bg-white text-black font-mono-tabular text-[10px] font-bold flex items-center justify-center ring-2 ring-[#0A0A0A]">
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    )}
                  </div>

                  <span
                    className={`relative z-10 mt-1 text-[11px] leading-none tracking-[0.01em] whitespace-nowrap transition-colors duration-150 ${
                      active ? 'text-white font-semibold' : 'font-medium'
                    }`}
                  >
                    {label}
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
