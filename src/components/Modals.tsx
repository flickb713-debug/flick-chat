import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeCheck,
  Ban,
  CalendarPlus,
  Check,
  Copy,
  Flag,
  Forward,
  Hash,
  Lock,
  MessageSquare,
  Search,
  Send,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { isSafeMediaUrl } from '../lib/validation';
import { extractApiErrorMessage } from '../services/flickApi';
import type { Conversation, Friendship, Message, Profile } from '../types/flick';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  reducedMotion: boolean;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  reducedMotion,
  children,
}) => {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#111111] border border-[#292929] overflow-hidden"
          >
            <div className="sm:hidden w-10 h-1 bg-[#292929] rounded-full mx-auto mt-3" />
            <div className="px-5 py-4 border-b border-[#292929] flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">{title}</h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#B3B3B3] hover:text-white hover:bg-[#181818] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 smooth-scroll-y">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface AddFriendModalProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  currentUserId: string;
  friendships: Friendship[];
  onSearchFlickId: (query: string) => Promise<Profile[]>;
  onSendRequest: (targetUserId: string) => Promise<void>;
  onRespondRequest: (friendshipId: string, action: 'accepted' | 'declined') => Promise<void>;
}

export const AddFriendModal: React.FC<AddFriendModalProps> = ({
  open,
  onClose,
  reducedMotion,
  currentUserId,
  friendships,
  onSearchFlickId,
  onSendRequest,
  onRespondRequest,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const incoming = friendships.filter(
    (f) => f.status === 'pending' && f.addressee_id === currentUserId
  );

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setFeedback(null);
    try {
      const found = await onSearchFlickId(query);
      const others = found.filter((p) => p.id !== currentUserId);
      setResults(others);
      if (others.length === 0) {
        setFeedback('No player found with that name or username.');
      }
    } catch (err) {
      setFeedback(extractApiErrorMessage(err, 'Search failed.'));
    } finally {
      setSearching(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Add Friend" reducedMotion={reducedMotion}>
      <div className="space-y-5">
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#B3B3B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or username"
              className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="min-h-[44px] px-4 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {searching ? 'Searching...' : 'Search'}
          </button>
        </form>

        {feedback && <p className="text-xs text-[#B3B3B3]">{feedback}</p>}

        {results.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#B3B3B3]">Matching Profiles</p>
            {results.map((player) => {
              const existing = friendships.find(
                (f) => f.requester_id === player.id || f.addressee_id === player.id
              );
              return (
                <div
                  key={player.id}
                  className="p-3.5 rounded-[18px] bg-[#181818] border border-[#292929] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={player.avatar_url} name={player.display_name} status={player.status} showStatus />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{player.display_name}</p>
                      <p className="text-xs font-mono-tabular text-[#B3B3B3]">
                        {player.username ? `@${player.username}` : player.status}
                      </p>
                    </div>
                  </div>

                  {existing ? (
                    <span className="text-xs text-[#B3B3B3] capitalize px-2">{existing.status}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await onSendRequest(player.id);
                        setFeedback(`Friend request sent to ${player.display_name}.`);
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-white hover:bg-[#E5E5E5] text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer press-scale"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {incoming.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-[#292929]">
            <p className="text-xs font-semibold text-[#B3B3B3]">Incoming Requests ({incoming.length})</p>
            {incoming.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-xl bg-[#181818] border border-[#292929] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={req.peer?.avatar_url} name={req.peer?.display_name || 'Player'} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{req.peer?.display_name}</p>
                    {req.peer?.username && (
                      <p className="text-xs font-mono-tabular text-[#B3B3B3]">@{req.peer.username}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void onRespondRequest(req.id, 'accepted')}
                    className="min-h-[36px] px-3 rounded-lg fc-btn-primary text-xs font-bold cursor-pointer"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => void onRespondRequest(req.id, 'declined')}
                    className="min-h-[36px] px-3 rounded-lg bg-black border border-[#292929] text-[#B3B3B3] hover:text-white text-xs cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

interface FriendProfileModalProps {
  profile: Profile | null;
  friendship?: Friendship;
  onClose: () => void;
  reducedMotion: boolean;
  onStartDm: (userId: string) => Promise<void>;
  onRemoveFriend: (friendshipId: string) => Promise<void>;
  onBlockUser: (userId: string) => Promise<void>;
  onReportUser: (userId: string, reason: string) => Promise<void>;
}

export const FriendProfileModal: React.FC<FriendProfileModalProps> = ({
  profile,
  friendship,
  onClose,
  reducedMotion,
  onStartDm,
  onRemoveFriend,
  onBlockUser,
  onReportUser,
}) => {
  const [copied, setCopied] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState('');

  const isAcceptedFriend = friendship?.status === 'accepted';
  const detailsHidden =
    profile &&
    ((profile.privacy_profile === 'private') ||
      (profile.privacy_profile === 'friends' && !isAcceptedFriend));

  return (
    <ModalShell
      open={Boolean(profile)}
      onClose={onClose}
      title="Player Profile"
      reducedMotion={reducedMotion}
    >
      {profile && (
        <div className="space-y-4">
          {isSafeMediaUrl(profile.banner_url) && !detailsHidden && (
            <div className="h-24 rounded-xl overflow-hidden border border-[#292929]">
              <img
                src={profile.banner_url!}
                alt="Profile banner"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          )}

          <div className="flex items-center gap-4">
            <Avatar
              src={profile.avatar_url}
              name={profile.display_name}
              size="xl"
              status={profile.show_online_status ? profile.status : undefined}
              showStatus={profile.show_online_status}
            />
            <div className="min-w-0">
              <h4 className="font-display text-xl font-bold text-white truncate">
                {profile.display_name}
              </h4>
              {profile.username && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(profile.username!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="mt-1 inline-flex items-center gap-1.5 font-mono-tabular text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
                >
                  <span>@{profile.username}</span>
                  {copied ? <Check className="w-3.5 h-3.5 text-white" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
              <p className="text-xs text-[#777777] mt-1">
                Joined {new Date(profile.created_at).toLocaleDateString()}
              </p>
            </div>
          </div>

          {detailsHidden ? (
            <div className="p-4 rounded-xl bg-black border border-[#292929] text-xs text-[#B3B3B3]">
              This player&apos;s bio and favorite games are hidden by their privacy settings.
            </div>
          ) : (
            <>
              <div className="p-3.5 rounded-xl bg-black border border-[#292929]">
                <p className="text-xs text-[#777777] mb-1">Bio</p>
                <p className="text-sm text-white">{profile.bio || 'No bio set yet.'}</p>
              </div>
              {profile.favorite_games?.length > 0 && (
                <div>
                  <p className="text-xs text-[#777777] mb-1">Favorite Games</p>
                  <p className="text-sm text-white">{profile.favorite_games.join(' · ')}</p>
                </div>
              )}
            </>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            {isAcceptedFriend && (
              <button
                type="button"
                onClick={async () => {
                  await onStartDm(profile.id);
                  onClose();
                }}
                className="flex-1 min-h-[44px] px-4 rounded-xl fc-btn-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                Personal Chat
              </button>
            )}

            {isAcceptedFriend && friendship && (
              <button
                type="button"
                onClick={async () => {
                  await onRemoveFriend(friendship.id);
                  onClose();
                }}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#181818] border border-[#292929] text-[#B3B3B3] hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <UserMinus className="w-4 h-4" />
                Unfriend
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                await onBlockUser(profile.id);
                onClose();
              }}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#181818] border border-[#FF3333]/35 hover:bg-[#FF3333]/10 text-[#FF3333] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Ban className="w-4 h-4" />
              Block
            </button>

            <button
              type="button"
              onClick={() => setReporting((v) => !v)}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#181818] border border-[#292929] text-[#B3B3B3] hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Flag className="w-4 h-4" />
              Report
            </button>
          </div>

          {reporting && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (reportReason.trim().length < 4) return;
                await onReportUser(profile.id, reportReason);
                setReporting(false);
                setReportReason('');
              }}
              className="pt-2 space-y-2 border-t border-[#292929]"
            >
              <input
                type="text"
                required
                minLength={4}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Reason for reporting..."
                className="w-full min-h-[40px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-white"
              />
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl fc-btn-primary text-xs font-semibold cursor-pointer"
              >
                Submit Report
              </button>
            </form>
          )}
        </div>
      )}
    </ModalShell>
  );
};

const GROUP_CREATE_CATEGORIES = [
  'Gaming',
  'Esports',
  'FPS',
  'MOBA',
  'RPG',
  'Battle Royale',
  'Streaming',
  'Community',
] as const;

const GROUP_ACCENT_SWATCHES = ['#DC2626', '#FF3333', '#FFFFFF', '#F59E0B', '#10B981', '#38BDF8'];

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  onCreateGroup: (params: {
    name: string;
    description: string;
    isPublic: boolean;
    iconFile?: File | null;
    bannerFile?: File | null;
    presetBanner?: string | null;
    category?: string;
    requireApproval?: boolean;
    accentColor?: string;
  }) => Promise<void>;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  open,
  onClose,
  reducedMotion,
  onCreateGroup,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Gaming');
  const [accentColor, setAccentColor] = useState('#DC2626');
  const [isPublic, setIsPublic] = useState(true);
  const [requireApproval, setRequireApproval] = useState(false);
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [presetBanner, setPresetBanner] = useState(
    '/src/assets/images/group_banner_arena_1796905960334.jpg'
  );
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string | null>(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!iconFile) {
      setIconPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(iconFile);
    setIconPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [iconFile]);

  useEffect(() => {
    if (!bannerFile) {
      setBannerPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(bannerFile);
    setBannerPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [bannerFile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Group name must be at least 2 characters.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreateGroup({
        name: name.trim(),
        description: description.trim(),
        isPublic,
        iconFile,
        bannerFile,
        presetBanner: bannerFile ? null : presetBanner,
        category,
        requireApproval,
        accentColor,
      });
      setName('');
      setDescription('');
      setCategory('Gaming');
      setRequireApproval(false);
      setIconFile(null);
      setBannerFile(null);
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to create group.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Create Community Group" reducedMotion={reducedMotion}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-[#FF3333]/10 border border-[#FF3333]/50 text-xs text-[#FF3333]">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs text-[#B3B3B3] mb-1.5">Group Name</label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={48}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Obsidian Scrim Unit"
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1.5">Community Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white focus:outline-none focus:border-[#DC2626]"
            >
              {GROUP_CREATE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1.5">Accent Theme</label>
            <div className="min-h-[42px] px-2.5 rounded-xl bg-black border border-[#292929] flex items-center gap-2">
              {GROUP_ACCENT_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Select accent ${swatch}`}
                  onClick={() => setAccentColor(swatch)}
                  className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                    accentColor === swatch ? 'border-white scale-110' : 'border-transparent opacity-75'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs text-[#B3B3B3] mb-1.5">Group Information</label>
          <textarea
            rows={2}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Squad schedule, rank goals, voice rules"
            className="w-full p-3 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="p-3 rounded-xl bg-black border border-[#292929] text-xs text-[#B3B3B3] cursor-pointer hover:border-white/50">
            <span className="block font-semibold text-white mb-1.5">Group Logo</span>
            {iconPreviewUrl ? (
              <div className="flex items-center gap-2">
                <img
                  src={iconPreviewUrl}
                  alt="Selected group logo preview"
                  className="w-8 h-8 rounded-lg object-cover border border-[#292929] shrink-0"
                />
                <span className="truncate block text-white">{iconFile?.name}</span>
              </div>
            ) : (
              <span className="truncate block">Upload PNG/JPG</span>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                setError(null);
                setIconFile(e.target.files?.[0] ?? null);
              }}
            />
          </label>

          <label className="p-3 rounded-xl bg-black border border-[#292929] text-xs text-[#B3B3B3] cursor-pointer hover:border-white/50">
            <span className="block font-semibold text-white mb-1.5">Group Banner</span>
            {bannerPreviewUrl ? (
              <div className="flex items-center gap-2">
                <img
                  src={bannerPreviewUrl}
                  alt="Selected group banner preview"
                  className="w-12 h-8 rounded-lg object-cover border border-[#292929] shrink-0"
                />
                <span className="truncate block text-white">{bannerFile?.name}</span>
              </div>
            ) : (
              <span className="truncate block">Or preset below</span>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                setError(null);
                setBannerFile(e.target.files?.[0] ?? null);
              }}
            />
          </label>
        </div>

        {!bannerFile && (
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { label: 'Arena', url: '/src/assets/images/group_banner_arena_1796905960334.jpg' },
              { label: 'Hangar', url: '/src/assets/images/group_banner_hangar_1796905959717.jpg' },
            ].map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => setPresetBanner(preset.url)}
                className={`relative h-16 rounded-xl overflow-hidden border cursor-pointer ${
                  presetBanner === preset.url ? 'border-[#DC2626] ring-1 ring-[#DC2626]/50' : 'border-[#292929] opacity-65'
                }`}
              >
                <img
                  src={preset.url}
                  alt={preset.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-x-0 bottom-0 bg-black/80 text-[10px] py-0.5 text-center text-white">
                  {preset.label}
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <label className="flex items-center justify-between p-3 rounded-xl bg-black border border-[#292929] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Discoverable Public Group</p>
              <p className="text-xs text-[#B3B3B3]">Show in Discover gaming communities</p>
            </div>
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="w-5 h-5 accent-[#DC2626]"
            />
          </label>

          <label className="flex items-center justify-between p-3 rounded-xl bg-black border border-[#292929] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Require Moderator Approval</p>
              <p className="text-xs text-[#B3B3B3]">Review new join requests before granting access</p>
            </div>
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="w-5 h-5 accent-[#DC2626]"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[46px] rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white font-semibold text-sm cursor-pointer press-scale disabled:opacity-50"
        >
          {submitting ? 'Creating Community...' : 'Create Group'}
        </button>
      </form>
    </ModalShell>
  );
};

interface JoinGroupModalProps {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  publicGroups: Conversation[];
  onJoinByCode: (
    codeOrId: string
  ) => Promise<void | { pending?: boolean; message?: string }>;
}

export const JoinGroupModal: React.FC<JoinGroupModalProps> = ({
  open,
  onClose,
  reducedMotion,
  publicGroups,
  onJoinByCode,
}) => {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const attemptJoin = async (target: string) => {
    setJoining(true);
    setError(null);
    setNotice(null);
    try {
      const result = await onJoinByCode(target);
      if (result && result.pending) {
        setNotice(result.message || 'Join request sent! Waiting for moderator approval.');
        setCode('');
        return;
      }
      setCode('');
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to join group.'));
    } finally {
      setJoining(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    await attemptJoin(code.trim());
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Join Group" reducedMotion={reducedMotion}>
      <div className="space-y-5">
        <form onSubmit={handleJoin} className="flex gap-2">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Invite Code (e.g. FLK-XXXXXX)"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm font-mono-tabular text-white placeholder:font-sans placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
          />
          <button
            type="submit"
            disabled={joining}
            className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold cursor-pointer press-scale disabled:opacity-50"
          >
            {joining ? 'Joining...' : 'Join'}
          </button>
        </form>

        {error && (
          <div className="p-3 rounded-xl bg-[#FF3333]/10 border border-[#FF3333]/40 text-xs text-[#FF3333]">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-[#10B981]/10 border border-[#10B981]/40 text-xs text-[#6EE7B7]">
            {notice}
          </div>
        )}

        {publicGroups.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-[#292929]">
            <p className="text-xs font-semibold text-[#B3B3B3]">Public Gaming Communities</p>
            {publicGroups.map((g) => (
              <div
                key={g.id}
                className="p-3.5 rounded-[18px] bg-[#181818] border border-[#292929] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={g.icon_url} name={g.name || 'Group'} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{g.name}</p>
                      {g.is_verified && (
                        <BadgeCheck className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-[#B3B3B3] truncate">
                      {g.category ? `${g.category} · ` : ''}
                      {g.description || 'Public group'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => void attemptJoin(g.invite_code || g.id)}
                  className="min-h-[36px] px-3 rounded-xl bg-white text-black hover:bg-[#E5E5E5] text-xs font-semibold cursor-pointer press-scale shrink-0"
                >
                  {g.require_approval ? 'Request' : 'Join'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

export {
  GroupSettingsModal,
  type GroupSettingsModalProps,
  type GroupSettingsSectionId,
} from './GroupSettingsModal';

interface DiscoverCreateModalProps {
  open: boolean;
  kind: 'event' | 'recruitment' | 'announcement' | null;
  onClose: () => void;
  reducedMotion: boolean;
  onCreateEvent: (p: {
    title: string;
    gameTitle: string;
    description: string;
    startsAt: string;
  }) => Promise<void>;
  onCreateRecruitment: (p: {
    title: string;
    gameTitle: string;
    rolesNeeded: string;
    rankRequirement: string;
    region: string;
  }) => Promise<void>;
  onCreateAnnouncement: (p: { title: string; body: string }) => Promise<void>;
}

export const DiscoverCreateModal: React.FC<DiscoverCreateModalProps> = ({
  open,
  kind,
  onClose,
  reducedMotion,
  onCreateEvent,
  onCreateRecruitment,
  onCreateAnnouncement,
}) => {
  const [title, setTitle] = useState('');
  const [gameTitle, setGameTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [rolesNeeded, setRolesNeeded] = useState('');
  const [rankReq, setRankReq] = useState('Any Rank');
  const [region, setRegion] = useState('Global');
  const [submitting, setSubmitting] = useState(false);

  const modalTitle =
    kind === 'event'
      ? 'Host Gaming Event'
      : kind === 'recruitment'
      ? 'Post Team Recruitment'
      : 'Post Community Announcement';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (kind === 'event') {
        await onCreateEvent({
          title,
          gameTitle,
          description,
          startsAt: new Date(startsAt || Date.now() + 86400000).toISOString(),
        });
      } else if (kind === 'recruitment') {
        await onCreateRecruitment({
          title,
          gameTitle,
          rolesNeeded,
          rankRequirement: rankReq,
          region,
        });
      } else if (kind === 'announcement') {
        await onCreateAnnouncement({ title, body: description });
      }
      setTitle('');
      setGameTitle('');
      setDescription('');
      setRolesNeeded('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell open={open && Boolean(kind)} onClose={onClose} title={modalTitle} reducedMotion={reducedMotion}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs text-[#B3B3B3] mb-1">Title</label>
          <input
            type="text"
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
          />
        </div>

        {(kind === 'event' || kind === 'recruitment') && (
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1">Game Title</label>
            <input
              type="text"
              required
              value={gameTitle}
              onChange={(e) => setGameTitle(e.target.value)}
              placeholder="e.g. Valorant, Counter-Strike 2, Apex Legends"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
          </div>
        )}

        {kind === 'event' && (
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1">Start Date & Time</label>
            <input
              type="datetime-local"
              required
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
            />
          </div>
        )}

        {kind === 'recruitment' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={rolesNeeded}
              onChange={(e) => setRolesNeeded(e.target.value)}
              placeholder="Roles (e.g. IGL, Flex)"
              className="min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
            <input
              type="text"
              value={rankReq}
              onChange={(e) => setRankReq(e.target.value)}
              placeholder="Rank Requirement"
              className="min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
            <input
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="Region"
              className="min-h-[42px] px-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-white"
            />
          </div>
        )}

        {(kind === 'event' || kind === 'announcement') && (
          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1">Details</label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-3 rounded-xl bg-black border border-[#292929] text-sm text-white focus:outline-none focus:border-white"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[44px] rounded-xl fc-btn-primary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <CalendarPlus className="w-4 h-4" />
          {submitting ? 'Publishing...' : 'Publish'}
        </button>
      </form>
    </ModalShell>
  );
};

export const MediaLightboxModal: React.FC<{
  media: { url: string; alt: string } | null;
  onClose: () => void;
}> = ({ media, onClose }) => {
  if (!media) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image preview"
        className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-[#181818] border border-[#292929] text-white flex items-center justify-center cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
      <img
        src={media.url}
        alt={media.alt}
        referrerPolicy="no-referrer"
        onClick={(e) => e.stopPropagation()}
        className="max-w-full max-h-[88vh] rounded-2xl object-contain"
      />
    </div>
  );
};

interface ForwardMessageModalProps {
  open: boolean;
  message: Message | null;
  conversations: Conversation[];
  onClose: () => void;
  onForward: (targetConversationId: string, targetChannelId?: string | null) => Promise<void>;
  reducedMotion: boolean;
}

export const ForwardMessageModal: React.FC<ForwardMessageModalProps> = ({
  open,
  message,
  conversations,
  onClose,
  onForward,
  reducedMotion,
}) => {
  const [search, setSearch] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<string>('');
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [forwarding, setForwarding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredConversations = conversations.filter((conv) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const label =
      conv.type === 'group' ? conv.name || 'Group' : conv.peer?.display_name || 'Player';
    return label.toLowerCase().includes(q);
  });

  const selectedConv = conversations.find((c) => c.id === selectedConvId) ?? null;
  const targetChannels = (selectedConv?.channels ?? []).filter(
    (ch) => ch.channel_type !== 'voice' && !ch.is_readonly
  );

  useEffect(() => {
    if (!open) {
      setSearch('');
      setSelectedConvId('');
      setSelectedChannelId('');
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!selectedConv || selectedConv.type !== 'group') {
      setSelectedChannelId('');
      return;
    }
    const first = (selectedConv.channels ?? []).find(
      (ch) => ch.channel_type !== 'voice' && !ch.is_readonly
    );
    setSelectedChannelId(first?.id ?? '');
  }, [selectedConv]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConvId) return;
    setForwarding(true);
    setError(null);
    try {
      await onForward(selectedConvId, selectedChannelId || null);
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Unable to forward message.'));
    } finally {
      setForwarding(false);
    }
  };

  return (
    <ModalShell
      open={open && Boolean(message)}
      onClose={onClose}
      title="Forward Message"
      reducedMotion={reducedMotion}
    >
      {message && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="p-3 rounded-xl bg-black border border-[#292929]">
            <p className="text-[11px] font-semibold text-[#DC2626] flex items-center gap-1.5 mb-1">
              <Forward className="w-3.5 h-3.5" />
              Message Preview
            </p>
            <p className="text-xs text-white line-clamp-3">
              {message.content ||
                message.attachment_name ||
                (message.attachment_url ? 'Media attachment' : 'Message')}
            </p>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats or communities..."
              className="w-full min-h-[40px] pl-10 pr-3 rounded-xl bg-black border border-[#292929] text-xs text-white placeholder:text-[#777777] focus:outline-none focus:border-[#DC2626]"
            />
          </div>

          <div className="max-h-56 smooth-scroll-y space-y-1.5">
            {filteredConversations.length === 0 ? (
              <p className="text-xs text-[#777777] py-4 text-center">No matching conversations.</p>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = conv.id === selectedConvId;
                const title =
                  conv.type === 'group'
                    ? conv.name || 'Community'
                    : conv.peer?.display_name || 'Friend';
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#DC2626]/15 border-[#DC2626] text-white'
                        : 'bg-[#181818] border-[#292929] text-white hover:border-white/30'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        src={conv.type === 'group' ? conv.icon_url : conv.peer?.avatar_url}
                        name={title}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{title}</p>
                        <p className="text-[10px] text-[#777777] uppercase">
                          {conv.type === 'group' ? `${conv.members?.length ?? 1} members` : 'Direct Message'}
                        </p>
                      </div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#DC2626] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {selectedConv?.type === 'group' && targetChannels.length > 0 && (
            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1.5">Target Channel</label>
              <div className="flex flex-wrap gap-1.5">
                {targetChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setSelectedChannelId(ch.id)}
                    className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                      selectedChannelId === ch.id
                        ? 'bg-[#DC2626] border-[#DC2626] text-white'
                        : 'bg-black border-[#292929] text-[#B3B3B3] hover:text-white'
                    }`}
                  >
                    {ch.is_private ? <Lock className="w-3 h-3" /> : <Hash className="w-3 h-3" />}
                    <span>{ch.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <p className="text-xs text-[#FF3333]">{error}</p>}

          <button
            type="submit"
            disabled={!selectedConvId || forwarding}
            className="w-full min-h-[44px] rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <Send className="w-4 h-4" />
            {forwarding ? 'Forwarding...' : 'Forward Message'}
          </button>
        </form>
      )}
    </ModalShell>
  );
};
