import React from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  FolderOpen,
  Hash,
  Image as ImageIcon,
  Lock,
  Megaphone,
  SmilePlus,
  Users,
  Volume2,
} from 'lucide-react';
import { dedupeById } from '../lib/dedupe';
import { AsyncStateView } from './LoadingSpinner';
import type { GroupCategory, GroupChannel, VoiceParticipant } from '../types/flick';

interface CategoryChannelsViewProps {
  category: GroupCategory;
  channels: GroupChannel[];
  activeChannelId?: string | null;
  voiceParticipants?: VoiceParticipant[];
  unreadByChannel?: Record<string, number>;
  reducedMotion: boolean;
  onBack: () => void;
  onSelectChannel: (channel: GroupChannel) => void;
}

function renderChannelIcon(ch: GroupChannel) {
  switch (ch.channel_type) {
    case 'announcement':
      return <Megaphone className="w-4 h-4 shrink-0" />;
    case 'media':
      return <ImageIcon className="w-4 h-4 shrink-0" />;
    case 'memes':
      return <SmilePlus className="w-4 h-4 shrink-0" />;
    case 'staff':
      return <Lock className="w-4 h-4 shrink-0" />;
    case 'voice':
      return <Volume2 className="w-4 h-4 shrink-0" />;
    default:
      return <Hash className="w-4 h-4 shrink-0" />;
  }
}

export const CategoryChannelsView: React.FC<CategoryChannelsViewProps> = ({
  category,
  channels,
  activeChannelId,
  voiceParticipants = [],
  unreadByChannel = {},
  reducedMotion,
  onBack,
  onSelectChannel,
}) => {
  const orderedChannels = React.useMemo(() => {
    return dedupeById(channels).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [channels]);

  return (
    <motion.section
      key={`cat-view-${category.id}`}
      initial={reducedMotion ? false : { opacity: 0, x: 10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, x: 10 }}
      transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`${category.name} channels`}
      className="flex flex-col flex-1 min-w-0 h-full bg-[#0E0E10] text-white overflow-hidden"
    >
      <header className="px-4 sm:px-6 py-3.5 bg-[#0B0B0D] border-b border-white/[0.07] flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to server channels"
          className="min-h-[42px] min-w-[42px] rounded-2xl bg-[#18181B] border border-white/[0.09] hover:border-white/25 text-white flex items-center justify-center cursor-pointer press-scale shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-neutral-300 shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
              {category.name}
            </h2>
            {category.is_private && (
              <Lock className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-label="Private category" />
            )}
          </div>
          <p className="text-xs text-neutral-400 truncate mt-0.5">
            {orderedChannels.length} {orderedChannels.length === 1 ? 'channel' : 'channels'}
            {category.description ? ` · ${category.description}` : ''}
          </p>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
        {orderedChannels.length === 0 ? (
          <AsyncStateView
            kind="empty"
            title="No channels in this category"
            message="There are currently no visible channels inside this category."
            fullHeight
          />
        ) : (
          <div className="max-w-3xl mx-auto space-y-2 pb-8">
            {orderedChannels.map((ch) => {
              const isSelected = activeChannelId === ch.id;
              const unread = unreadByChannel[ch.id] ?? 0;
              const voiceCount =
                ch.channel_type === 'voice'
                  ? voiceParticipants.filter((vp) => !vp.channel_id || vp.channel_id === ch.id).length
                  : 0;

              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onSelectChannel(ch)}
                  className={`w-full px-4 py-3.5 rounded-2xl border flex items-center gap-3.5 text-left cursor-pointer transition-colors press-scale ${
                    isSelected
                      ? 'bg-[#1D1D22] border-white/30 text-white'
                      : 'bg-[#161618] border-white/[0.08] hover:border-white/25 hover:bg-[#1B1B1F] text-white'
                  }`}
                >
                  <div className="w-10 h-10 rounded-2xl bg-[#0B0B0D] border border-white/[0.09] flex items-center justify-center text-white shrink-0">
                    {renderChannelIcon(ch)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-white truncate">
                        {ch.name}
                      </span>
                      {ch.is_private && (
                        <Lock
                          className="w-3.5 h-3.5 text-neutral-400 shrink-0"
                          aria-label="Private channel"
                        />
                      )}
                      {ch.is_readonly && (
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-medium text-neutral-300 shrink-0">
                          Read-only
                        </span>
                      )}
                    </div>
                    {ch.description ? (
                      <p className="text-xs text-neutral-400 truncate mt-0.5">
                        {ch.description}
                      </p>
                    ) : (
                      <p className="text-[11px] text-neutral-500 capitalize mt-0.5">
                        {ch.channel_type} channel
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {voiceCount > 0 && (
                      <span className="px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-mono-tabular font-bold inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {voiceCount}
                      </span>
                    )}
                    {unread > 0 && (
                      <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-white text-black font-mono-tabular text-[11px] font-bold flex items-center justify-center">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </motion.section>
  );
};
