import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AtSign,
  Bell,
  CheckCheck,
  Gift,
  Info,
  MessageSquare,
  Radio,
  Settings,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';
import { dedupeById } from '../lib/dedupe';
import { formatRelativeTime } from '../lib/validation';
import { useI18n } from '../lib/i18n';
import type { AppNotification } from '../types/flick';

type NotifCategory =
  | 'all'
  | 'messages'
  | 'friend_requests'
  | 'group_invitations'
  | 'mentions'
  | 'system';

interface NotificationsViewProps {
  notifications: AppNotification[];
  reducedMotion: boolean;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onOpenEntity: (notif: AppNotification) => void;
  onOpenPreferences: () => void;
  onAcceptFriendFromNotif: (friendshipId: string, notifId: string) => Promise<void>;
  onDeclineFriendFromNotif: (friendshipId: string, notifId: string) => Promise<void>;
}

const CATEGORIES: Array<{ id: NotifCategory; labelKey: string }> = [
  { id: 'all', labelKey: 'notif.all' },
  { id: 'messages', labelKey: 'notif.messages' },
  { id: 'friend_requests', labelKey: 'notif.friendRequests' },
  { id: 'group_invitations', labelKey: 'notif.groupInvitations' },
  { id: 'mentions', labelKey: 'notif.mentions' },
  { id: 'system', labelKey: 'notif.system' },
];

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  reducedMotion,
  onMarkRead,
  onMarkAllRead,
  onClearAll,
  onOpenEntity,
  onOpenPreferences,
  onAcceptFriendFromNotif,
  onDeclineFriendFromNotif,
}) => {
  const { t } = useI18n();
  const [category, setCategory] = useState<NotifCategory>('all');

  const filtered = useMemo(() => {
    return dedupeById(
      notifications.filter((n) => {
        if (category === 'all') return true;
        if (category === 'messages') return n.type === 'dm_message';
        if (category === 'friend_requests')
          return n.type === 'friend_request' || n.type === 'friend_accepted';
        if (category === 'group_invitations') return n.type === 'group_invite';
        if (category === 'mentions') return n.type === 'mention';
        if (category === 'system')
          return (
            n.type === 'system' ||
            n.type === 'group_role' ||
            n.type === 'voice_started' ||
            n.type === 'gift_received'
          );
        return true;
      })
    );
  }, [notifications, category]);

  const getIcon = (type: AppNotification['type']) => {
    switch (type) {
      case 'gift_received':
        return <Gift className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'friend_request':
        return <UserPlus className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'friend_accepted':
        return <UserCheck className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'group_invite':
        return <Users className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'mention':
        return <AtSign className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'voice_started':
        return <Radio className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
      case 'group_role':
        return <Shield className="w-4 h-4 text-[#B3B3B3] light:text-[#555555]" />;
      case 'system':
        return <Info className="w-4 h-4 text-[#B3B3B3] light:text-[#555555]" />;
      default:
        return <MessageSquare className="w-4 h-4 text-white light:text-[#0A0A0A]" />;
    }
  };

  return (
    <div className="h-full smooth-scroll-y px-4 sm:px-8 py-6 pb-28 lg:pb-8 bg-black light:bg-[#F5F5F7] text-white light:text-[#0A0A0A] transition-colors duration-200">
      <div className="max-w-3xl mx-auto space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#292929] light:border-black/10 pb-4">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" showWordmark={false} />
            <div>
              <h1 className="font-display text-2xl font-bold tracking-wide">
                {t('notif.title')}
              </h1>
              <p className="text-xs text-[#B3B3B3] light:text-[#555555] mt-0.5">
                {t('notif.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {notifications.some((n) => !n.is_read) && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                className="min-h-[38px] px-3 rounded-xl bg-[#111111] light:bg-white border border-[#292929] light:border-black/15 hover:border-white/40 light:hover:border-black/35 text-xs font-medium flex items-center gap-1.5 cursor-pointer press-scale"
              >
                <CheckCheck className="w-4 h-4" />
                {t('notif.markAllRead')}
              </button>
            )}

            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => void onClearAll()}
                className="min-h-[38px] px-3 rounded-xl bg-[#111111] light:bg-white border border-[#292929] light:border-black/15 hover:border-white/45 light:hover:border-black/35 text-xs font-medium text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] flex items-center gap-1.5 cursor-pointer press-scale"
              >
                <Trash2 className="w-4 h-4" />
                {t('notif.clear')}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenPreferences}
              aria-label={t('notif.preferences')}
              className="min-h-[38px] px-3 rounded-xl bg-[#111111] light:bg-white border border-[#292929] light:border-black/15 hover:border-white/40 light:hover:border-black/35 text-xs font-medium text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] flex items-center gap-1.5 cursor-pointer press-scale"
            >
              <Settings className="w-4 h-4" />
              {t('notif.preferences')}
            </button>
          </div>
        </header>

        {/* Categories Bar */}
        <div className="flex items-center gap-1.5 smooth-scroll-x pb-1">
          {CATEGORIES.map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-white border-white text-black light:bg-[#0A0A0A] light:border-[#0A0A0A] light:text-white'
                    : 'bg-[#111111] border-[#292929] text-[#B3B3B3] hover:text-white light:bg-white light:border-black/12 light:text-[#555555] light:hover:text-[#0A0A0A]'
                }`}
              >
                {t(c.labelKey)}
              </button>
            );
          })}
        </div>

        {filtered.length === 0 ? (
          <div className="py-16 text-center rounded-[24px] bg-[#111111] light:bg-white border border-[#292929] light:border-black/10 space-y-2">
            <Bell className="w-8 h-8 text-[#777777] mx-auto" />
            <p className="font-display text-base font-semibold">{t('notif.caughtUp')}</p>
            <p className="text-xs text-[#B3B3B3] light:text-[#555555]">
              {t('notif.caughtUpBody')}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((notif, idx) => (
              <motion.article
                key={notif.id}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: reducedMotion ? 0 : 0.18,
                  delay: reducedMotion ? 0 : Math.min(idx * 0.03, 0.2),
                }}
                className={`p-4 rounded-[20px] border transition-colors ${
                  notif.is_read
                    ? 'bg-[#111111] border-[#292929] light:bg-white light:border-black/10'
                    : 'bg-[#181818] border-white/40 light:bg-white light:border-[#0A0A0A]/40'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  {notif.actor ? (
                    <Avatar
                      src={notif.actor.avatar_url}
                      name={notif.actor.display_name}
                      size="md"
                      decorationId={notif.actor.equipped_decoration_id}
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/12 flex items-center justify-center shrink-0">
                      {getIcon(notif.type)}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold truncate flex items-center gap-2">
                        {!notif.is_read && (
                          <span className="w-2 h-2 rounded-full bg-white light:bg-[#0A0A0A] shrink-0" />
                        )}
                        <span className="truncate">
                          {notif.type === 'friend_accepted' && notif.actor?.display_name
                            ? notif.actor.display_name
                            : notif.title}
                        </span>
                      </h2>
                      <span className="text-[11px] font-mono-tabular text-[#777777] light:text-[#666666] shrink-0">
                        {formatRelativeTime(notif.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-[#B3B3B3] light:text-[#555555] mt-1 leading-relaxed">
                      {notif.type === 'friend_accepted'
                        ? t('notif.friendRequestAccepted')
                        : notif.body}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {notif.type === 'friend_request' && notif.entity_id && !notif.is_read && (
                        <>
                          <button
                            type="button"
                            onClick={() => void onAcceptFriendFromNotif(notif.entity_id!, notif.id)}
                            className="min-h-[34px] px-3 rounded-lg fc-btn-primary text-xs font-bold cursor-pointer"
                          >
                            {t('notif.accept')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeclineFriendFromNotif(notif.entity_id!, notif.id)}
                            className="min-h-[34px] px-3 rounded-lg bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/15 text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] text-xs cursor-pointer"
                          >
                            {t('notif.reject')}
                          </button>
                        </>
                      )}

                      {notif.type === 'friend_accepted' && (notif.actor_id || notif.entity_id) && (
                        <button
                          type="button"
                          onClick={() => {
                            void onMarkRead(notif.id);
                            onOpenEntity(notif);
                          }}
                          className="min-h-[34px] px-3.5 rounded-lg bg-[#18181D] light:bg-[#F1F1F4] hover:bg-[#222229] light:hover:bg-[#E4E4EA] border border-white/25 light:border-black/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-colors"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{t('home.message')}</span>
                        </button>
                      )}

                      {(notif.type === 'gift_received' ||
                        (notif.type === 'system' &&
                          notif.title.toLowerCase().includes('gift'))) && (
                        <button
                          type="button"
                          onClick={() => {
                            void onMarkRead(notif.id);
                            onOpenEntity(notif);
                          }}
                          className="min-h-[34px] px-3.5 rounded-lg bg-white text-black light:bg-[#0A0A0A] light:text-white hover:opacity-90 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer press-scale transition-opacity"
                        >
                          <Gift className="w-3.5 h-3.5" />
                          <span>{t('notif.openGift')}</span>
                        </button>
                      )}

                      {(notif.type === 'dm_message' ||
                        notif.type === 'group_invite' ||
                        notif.type === 'mention' ||
                        notif.type === 'voice_started' ||
                        notif.type === 'group_role') &&
                        notif.entity_id && (
                          <button
                            type="button"
                            onClick={() => {
                              void onMarkRead(notif.id);
                              onOpenEntity(notif);
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-black light:bg-[#F1F1F4] border border-[#292929] light:border-black/15 hover:border-white/45 light:hover:border-black/35 text-xs font-medium cursor-pointer press-scale"
                          >
                            {t('common.open')}
                          </button>
                        )}

                      {!notif.is_read && (
                        <button
                          type="button"
                          onClick={() => void onMarkRead(notif.id)}
                          className="min-h-[34px] px-2.5 text-xs text-[#B3B3B3] light:text-[#555555] hover:text-white light:hover:text-[#0A0A0A] cursor-pointer"
                        >
                          {t('notif.markAsRead')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </motion.article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
