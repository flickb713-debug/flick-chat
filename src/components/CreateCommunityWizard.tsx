import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { buildCanonicalInviteUrl } from '../lib/inviteLinks';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Clapperboard,
  Copy,
  Eye,
  Gamepad2,
  Globe,
  GraduationCap,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Palette,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { CommunityTemplateType, Friendship } from '../types/flick';
import { dedupeByKey } from '../lib/dedupe';
import * as api from '../services/flickApi';

export interface CreateCommunitySubmitParams {
  name: string;
  description: string;
  isPublic: boolean;
  communityType: CommunityTemplateType;
  category: string;
  iconEmoji: string | null;
  memberVisibility: 'all' | 'admins' | 'hidden';
  defaultNotifications: 'all' | 'mentions' | 'none';
  iconFile?: File | null;
  bannerFile?: File | null;
}

export interface CreatedCommunityResult {
  conversationId: string;
  inviteCode?: string | null;
  inviteLink?: string | null;
}

interface CommunityTemplateOption {
  id: CommunityTemplateType;
  title: string;
  description: string;
  category: string;
  defaultPublic: boolean;
  defaultEmoji: string;
  starterPreview: string;
  icon: React.FC<{ className?: string }>;
}

export const DISCORD_SERVER_TEMPLATES: CommunityTemplateOption[] = [
  {
    id: 'gaming',
    title: 'Gaming',
    description: 'Squad lobbies, tournaments, clips, and live voice rooms.',
    category: 'Gaming',
    defaultPublic: true,
    defaultEmoji: '🎮',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Gamepad2,
  },
  {
    id: 'school_club',
    title: 'School Club',
    description: 'Announcements, events, member info, and club hangouts.',
    category: 'School Club',
    defaultPublic: false,
    defaultEmoji: '🎓',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: GraduationCap,
  },
  {
    id: 'study_group',
    title: 'Study Group',
    description: 'Notes, homework help, Q&A channels, and study voice calls.',
    category: 'Study Group',
    defaultPublic: false,
    defaultEmoji: '📚',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: BookOpen,
  },
  {
    id: 'friends',
    title: 'Friends',
    description: 'A cozy hangout for daily chats, memes, and voice calls.',
    category: 'Friends',
    defaultPublic: false,
    defaultEmoji: '👋',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Users,
  },
  {
    id: 'artists_creators',
    title: 'Artists & Creators',
    description: 'Showcase art, share reels, feedback rooms, and collabs.',
    category: 'Artists & Creators',
    defaultPublic: true,
    defaultEmoji: '🎨',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Palette,
  },
  {
    id: 'local_community',
    title: 'Local Community',
    description: 'Meetups, neighborhood updates, photos, and local voice rooms.',
    category: 'Local Community',
    defaultPublic: true,
    defaultEmoji: '📍',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: MapPin,
  },
];

export const COMMUNITY_TEMPLATES: CommunityTemplateOption[] = [
  {
    id: 'tiktok',
    title: 'TikTok-style Community',
    description: 'Short clips, creator updates, trends, and viral chat rooms.',
    category: 'TikTok',
    defaultPublic: true,
    defaultEmoji: '🎬',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Clapperboard,
  },
  {
    id: 'friends',
    title: 'Friends Group Chat',
    description: 'A close-knit hangout for daily chats, media, and voice calls.',
    category: 'Friends',
    defaultPublic: false,
    defaultEmoji: '👋',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Users,
  },
  {
    id: 'gaming',
    title: 'Gaming Community',
    description: 'Squad lobbies, tournament news, clips, and live voice rooms.',
    category: 'Gaming',
    defaultPublic: true,
    defaultEmoji: '🎮',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Gamepad2,
  },
  {
    id: 'private',
    title: 'Private Group',
    description: 'Invite-only space with full control over access and privacy.',
    category: 'Private',
    defaultPublic: false,
    defaultEmoji: '🔒',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Lock,
  },
  {
    id: 'public',
    title: 'Public Community',
    description: 'Discoverable hub open to everyone who shares your interest.',
    category: 'Public',
    defaultPublic: true,
    defaultEmoji: '🌐',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: Globe,
  },
  {
    id: 'custom',
    title: 'Custom Community',
    description: 'Start clean and configure every channel, role, and rule yourself.',
    category: 'Custom',
    defaultPublic: false,
    defaultEmoji: '✦',
    starterPreview: 'Information · Text · Voice · 9 channels',
    icon: SlidersHorizontal,
  },
];

const CREATE_MY_OWN_TEMPLATE: CommunityTemplateOption = {
  id: 'create_my_own',
  title: 'CREATE MY OWN',
  description: 'Build a completely custom server with your own rules, roles, and channels.',
  category: 'Custom',
  defaultPublic: true,
  defaultEmoji: '✦',
  starterPreview: 'Information · Text · Voice · Owner + Admin + Mod + Member',
  icon: Sparkles,
};

const ICON_PRESETS = ['⚡', '🎮', '🎓', '📚', '👋', '🎨', '📍', '🎬', '🔥', '🛡️', '✦', '👑'];

export function CreateCommunityWizard({
  onClose,
  onCreate,
  onFinish,
  onInviteFriend,
  onOpenJoinServer,
  friends = [],
}: {
  onClose: () => void;
  onCreate: (params: CreateCommunitySubmitParams) => Promise<CreatedCommunityResult | void>;
  onFinish?: (conversationId: string) => Promise<void> | void;
  onInviteFriend?: (conversationId: string, friendUserId: string) => Promise<void>;
  onOpenJoinServer?: () => void;
  friends?: Friendship[];
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedTemplate, setSelectedTemplate] = useState<CommunityTemplateType>('create_my_own');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [memberVisibility, setMemberVisibility] = useState<'all' | 'admins' | 'hidden'>('all');
  const [defaultNotifications, setDefaultNotifications] = useState<'all' | 'mentions' | 'none'>('all');
  const [iconEmoji, setIconEmoji] = useState<string>('✦');
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 3 — Add Some People
  const [createdResult, setCreatedResult] = useState<CreatedCommunityResult | null>(null);
  const [inviteSearch, setInviteSearch] = useState('');
  const [invitedFriendIds, setInvitedFriendIds] = useState<string[]>([]);
  const [invitingFriendId, setInvitingFriendId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteExpiryHours, setInviteExpiryHours] = useState<number>(168);
  const [inviteMaxUses, setInviteMaxUses] = useState<string>('');
  const [activeInviteId, setActiveInviteId] = useState<string | null>(null);
  const [inviteActionBusy, setInviteActionBusy] = useState(false);
  const [inviteFeedback, setInviteFeedback] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const allTemplates = useMemo(
    () => [CREATE_MY_OWN_TEMPLATE, ...DISCORD_SERVER_TEMPLATES, ...COMMUNITY_TEMPLATES],
    []
  );
  const currentTemplate =
    allTemplates.find((t) => t.id === selectedTemplate) ?? CREATE_MY_OWN_TEMPLATE;

  const acceptedFriends = useMemo(() => {
    const q = inviteSearch.trim().toLowerCase();
    return dedupeByKey(
      friends
        .filter((f) => f.status === 'accepted' && f.peer)
        .filter((f) => {
          if (!q) return true;
          const p = f.peer!;
          return (
            p.display_name.toLowerCase().includes(q) ||
            (p.username || '').toLowerCase().includes(q)
          );
        }),
      (f) => f.peer!.id
    );
  }, [friends, inviteSearch]);

  const activeInviteUrl = useMemo(() => {
    if (createdResult?.inviteLink) return createdResult.inviteLink;
    if (createdResult?.inviteCode) return buildCanonicalInviteUrl(createdResult.inviteCode);
    return createdResult?.conversationId
      ? buildCanonicalInviteUrl(createdResult.conversationId.slice(0, 8))
      : '';
  }, [createdResult]);

  const handleSelectTemplate = (tpl: CommunityTemplateOption, advanceImmediately = false) => {
    setSelectedTemplate(tpl.id);
    setIsPublic(tpl.defaultPublic);
    setIconEmoji(tpl.defaultEmoji);
    setError(null);
    if (advanceImmediately) {
      setStep(2);
    }
  };

  const handleFilePick = (
    file: File | null,
    setter: (f: File | null) => void,
    previewSetter: (url: string | null) => void
  ) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, or WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be 5 MB or smaller.');
      return;
    }
    setError(null);
    setter(file);
    previewSetter(URL.createObjectURL(file));
  };

  const handleRemoveLogo = () => {
    setIconFile(null);
    setIconPreview(null);
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  const handleRemoveBanner = () => {
    setBannerFile(null);
    setBannerPreview(null);
    if (bannerInputRef.current) bannerInputRef.current.value = '';
  };

  const handleSubmit = async () => {
    if (name.trim().length < 2) {
      setError('Please enter a server name of at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await onCreate({
        name: name.trim(),
        description: description.trim(),
        isPublic,
        communityType: selectedTemplate,
        category: currentTemplate.category,
        iconEmoji: iconFile ? null : iconEmoji,
        memberVisibility,
        defaultNotifications,
        iconFile,
        bannerFile,
      });
      if (result && result.conversationId) {
        setCreatedResult(result);
        setStep(3);
      } else {
        onClose();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to create server and initialize default channels. Please retry.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!activeInviteUrl) return;
    try {
      await navigator.clipboard.writeText(activeInviteUrl);
      setCopiedLink(true);
      setInviteFeedback('Invite link copied.');
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setInviteFeedback('Copy failed — long press the link to copy.');
    }
  };

  const handleShareInvite = async () => {
    if (!activeInviteUrl) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `Join ${name.trim() || 'my server'} on FLICK CHAT`,
          text: `Come hang out in ${name.trim() || 'my server'} on FLICK CHAT!`,
          url: activeInviteUrl,
        });
      } else {
        await handleCopyInvite();
      }
    } catch {
      // User dismissed share sheet
    }
  };

  const handleGenerateInvite = async () => {
    if (!createdResult?.conversationId) return;
    setInviteActionBusy(true);
    setInviteFeedback(null);
    try {
      const maxUsesNum = Number(inviteMaxUses);
      const inv = await api.createGroupInvite(createdResult.conversationId, {
        maxUses: Number.isFinite(maxUsesNum) && maxUsesNum > 0 ? Math.round(maxUsesNum) : null,
        expiresInHours: inviteExpiryHours > 0 ? inviteExpiryHours : null,
      });
      setActiveInviteId(inv.id);
      setCreatedResult((prev) =>
        prev
          ? {
              ...prev,
              inviteCode: inv.token,
              inviteLink: buildCanonicalInviteUrl(inv.token),
            }
          : prev
      );
      setInviteFeedback('New invite link generated.');
    } catch (err) {
      setInviteFeedback(err instanceof Error ? err.message : 'Unable to generate invite link.');
    } finally {
      setInviteActionBusy(false);
    }
  };

  const handleRevokeInvite = async () => {
    if (!createdResult?.conversationId || !activeInviteId) return;
    setInviteActionBusy(true);
    setInviteFeedback(null);
    try {
      await api.revokeGroupInvite(createdResult.conversationId, activeInviteId);
      setActiveInviteId(null);
      setCreatedResult((prev) => (prev ? { ...prev, inviteCode: null, inviteLink: null } : prev));
      setInviteFeedback('Invite link revoked.');
    } catch (err) {
      setInviteFeedback(err instanceof Error ? err.message : 'Unable to revoke invite.');
    } finally {
      setInviteActionBusy(false);
    }
  };

  const handleInviteFriendClick = async (friendUserId: string) => {
    if (!createdResult?.conversationId || !onInviteFriend) return;
    setInvitingFriendId(friendUserId);
    setInviteFeedback(null);
    try {
      await onInviteFriend(createdResult.conversationId, friendUserId);
      setInvitedFriendIds((prev) => (prev.includes(friendUserId) ? prev : [...prev, friendUserId]));
      setInviteFeedback('Invitation sent.');
    } catch (err) {
      setInviteFeedback(err instanceof Error ? err.message : 'Unable to invite friend.');
    } finally {
      setInvitingFriendId(null);
    }
  };

  const handleComplete = async () => {
    if (createdResult?.conversationId && onFinish) {
      await onFinish(createdResult.conversationId);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.08] bg-[#070708] shrink-0">
        <button
          type="button"
          onClick={() => {
            if (step === 1) onClose();
            else if (step === 2) {
              setError(null);
              setStep(1);
            } else {
              void handleComplete();
            }
          }}
          className="h-11 px-3 rounded-[14px] flex items-center gap-2 text-sm text-neutral-300 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0 whitespace-nowrap"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">{step === 1 ? 'Close' : step === 3 ? 'Done' : 'Back'}</span>
        </button>

        <div className="flex items-center gap-1.5" aria-label={`Step ${step} of 3`}>
          {[1, 2, 3].map((dot) => (
            <span
              key={dot}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                step === dot ? 'w-7 bg-white' : step > dot ? 'w-3 bg-neutral-400' : 'w-3 bg-white/15'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => (step === 3 ? void handleComplete() : onClose())}
          className="h-11 w-11 rounded-[14px] flex items-center justify-center text-[#A0A0A0] hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          aria-label="Close create server"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-2xl mx-auto">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.22 }}
                className="space-y-5"
              >
                <div className="text-center">
                  <p className="text-xs font-medium text-[#A0A0A0] mb-1.5">
                    What would you like to create?
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                    Create Your Server
                  </h2>
                  <p className="text-sm text-[#A0A0A0] mt-2 max-w-md mx-auto leading-relaxed">
                    Your server is where you and your friends hang out. Make yours and start talking.
                  </p>
                </div>

                {/* CREATE MY OWN prominent rounded card */}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  onClick={() => handleSelectTemplate(CREATE_MY_OWN_TEMPLATE, true)}
                  className={`w-full p-4 rounded-[22px] border flex items-center justify-between gap-3.5 text-left transition cursor-pointer ${
                    selectedTemplate === 'create_my_own'
                      ? 'bg-[#18181C] text-white border-white/35 hover:border-white/50'
                      : 'bg-[#121215] text-white border-white/[0.09] hover:bg-[#18181C] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0 ${
                        selectedTemplate === 'create_my_own'
                          ? 'bg-white text-black'
                          : 'bg-white/10 text-white'
                      }`}
                    >
                      <Sparkles className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-[15px] tracking-tight">CREATE MY OWN</div>
                      <div className="text-xs mt-0.5 truncate text-[#A0A0A0]">
                        Full customization with default roles and 9 starter channels
                      </div>
                    </div>
                  </div>
                  <ChevronRight
                    className={`w-5 h-5 shrink-0 ${
                      selectedTemplate === 'create_my_own' ? 'text-white' : 'text-neutral-500'
                    }`}
                  />
                </motion.button>

                {/* Start from a template */}
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A0A0A0] px-1 mb-2.5">
                    Start From a Template
                  </p>
                  <div className="rounded-[22px] bg-[#121215] border border-white/[0.09] p-2 space-y-1.5 overflow-hidden">
                    {DISCORD_SERVER_TEMPLATES.map((tpl) => {
                      const Icon = tpl.icon;
                      const active = selectedTemplate === tpl.id;
                      return (
                        <motion.button
                          key={tpl.id}
                          type="button"
                          whileTap={{ scale: 0.99 }}
                          onClick={() => handleSelectTemplate(tpl, false)}
                          className={`w-full px-3.5 py-3 rounded-[16px] border flex items-center justify-between gap-3.5 text-left transition cursor-pointer ${
                            active
                              ? 'bg-white/[0.12] border-white/30 text-white'
                              : 'border-transparent text-white hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <span
                              className={`w-11 h-11 rounded-[15px] flex items-center justify-center shrink-0 transition ${
                                active
                                  ? 'bg-white text-black'
                                  : 'bg-[#1A1A1E] border border-white/[0.08] text-white'
                              }`}
                            >
                              <Icon className="w-5 h-5" />
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-[15px] leading-tight">{tpl.title}</div>
                              <div className="text-xs mt-0.5 line-clamp-1 text-[#A0A0A0]">
                                {tpl.description}
                              </div>
                            </div>
                          </div>
                          {active ? (
                            <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <ChevronRight className="w-4 h-4 text-[#A0A0A0] shrink-0" />
                          )}
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                {/* Additional starter presets (collapsed by default) */}
                <details className="rounded-[20px] bg-[#121215] border border-white/[0.09] overflow-hidden group">
                  <summary className="px-4 py-3.5 text-xs font-semibold text-[#A0A0A0] cursor-pointer list-none flex items-center justify-between hover:bg-white/[0.04] hover:text-white transition-colors">
                    <span>More Community Presets</span>
                    <ChevronRight className="w-4 h-4 text-[#A0A0A0] transition-transform group-open:rotate-90" />
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 border-t border-white/[0.06]">
                    {COMMUNITY_TEMPLATES.map((tpl) => {
                      const Icon = tpl.icon;
                      const active = selectedTemplate === tpl.id;
                      return (
                        <motion.button
                          key={tpl.id}
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          onClick={() => handleSelectTemplate(tpl, false)}
                          className={`p-3 rounded-[16px] border text-left flex items-center gap-3 transition cursor-pointer ${
                            active
                              ? 'bg-white/[0.12] text-white border-white/30'
                              : 'bg-[#0B0B0D] text-white border-white/[0.08] hover:border-white/20'
                          }`}
                        >
                          <span
                            className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
                              active ? 'bg-white text-black' : 'bg-white/10 text-white'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold truncate">{tpl.title}</span>
                            <span className="block text-[11px] truncate text-[#A0A0A0]">
                              {tpl.category}
                            </span>
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </details>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.22 }}
                className="space-y-4"
              >
                <div className="text-center mb-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A0A0A0]">
                    {currentTemplate.title}
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight mt-1">
                    Customize Your Server
                  </h2>
                  <p className="text-sm text-[#A0A0A0] mt-1.5 max-w-md mx-auto">
                    Give your new server a personality with a name and icon. You can always change it later.
                  </p>
                </div>

                {/* Server Logo Upload Preview */}
                <div className="rounded-[22px] bg-[#121215] border border-white/[0.09] overflow-hidden">
                  <div className="relative h-28 bg-[#16161C] flex items-center justify-center overflow-hidden">
                    {bannerPreview ? (
                      <img
                        src={bannerPreview}
                        alt="Server banner preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center text-neutral-500">
                        <ImagePlus className="w-5 h-5 mx-auto mb-1" />
                        <span className="text-[11px]">Optional Banner</span>
                      </div>
                    )}
                    <div className="absolute right-3 bottom-3 flex items-center gap-1.5">
                      {bannerPreview && (
                        <button
                          type="button"
                          onClick={handleRemoveBanner}
                          aria-label="Remove banner"
                          className="h-9 w-9 rounded-[12px] bg-black/80 border border-white/15 text-white flex items-center justify-center hover:bg-black cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => bannerInputRef.current?.click()}
                        className="h-9 px-3 rounded-[12px] bg-black/80 border border-white/15 text-white text-xs font-medium hover:bg-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        {bannerPreview ? 'Replace' : 'Banner'}
                      </button>
                    </div>
                    <input
                      ref={bannerInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleFilePick(e.target.files?.[0] ?? null, setBannerFile, setBannerPreview)
                      }
                    />
                  </div>

                  <div className="px-4 pb-4 -mt-9 flex flex-col items-center text-center">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="relative w-24 h-24 rounded-full border-4 border-[#0E0E12] bg-[#1A1A22] flex items-center justify-center text-3xl overflow-hidden cursor-pointer group"
                      aria-label="Upload Server Logo"
                    >
                      {iconPreview ? (
                        <img
                          src={iconPreview}
                          alt="Server logo preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{iconEmoji}</span>
                      )}
                      <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                        <Camera className="w-5 h-5 text-white" />
                      </span>
                    </button>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleFilePick(e.target.files?.[0] ?? null, setIconFile, setIconPreview)
                      }
                    />

                    <div className="flex items-center gap-2 mt-3">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="h-9 px-3.5 rounded-full bg-white text-black text-xs font-semibold hover:bg-neutral-200 transition cursor-pointer flex items-center gap-1.5"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        {iconPreview ? 'Replace Image' : 'Upload Logo'}
                      </button>
                      {iconPreview && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          className="h-9 px-3.5 rounded-full bg-white/10 text-white text-xs font-semibold hover:bg-white/20 transition cursor-pointer flex items-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="w-full mt-4 pt-3 border-t border-white/[0.06]">
                      <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                        {ICON_PRESETS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => {
                              setIconEmoji(em);
                              setIconFile(null);
                              setIconPreview(null);
                            }}
                            className={`h-9 rounded-[12px] border text-base flex items-center justify-center transition cursor-pointer ${
                              !iconFile && iconEmoji === em
                                ? 'bg-white/[0.14] text-white border-white/40'
                                : 'bg-black border-white/[0.08] text-white hover:border-white/20'
                            }`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Server Name & Description */}
                <div className="rounded-[22px] bg-[#121215] border border-white/[0.09] p-4 space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-2">
                      Server Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={48}
                      placeholder="e.g., Night Owls Hub"
                      autoFocus
                      className="w-full h-12 rounded-[14px] bg-black border border-white/[0.1] px-3.5 text-white text-sm placeholder:text-neutral-500 focus:outline-none focus:border-white/40"
                    />
                    <div className="text-[11px] text-neutral-500 text-right mt-1 tabular-nums">
                      {name.trim().length}/48
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-2">
                      Description
                    </label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      maxLength={300}
                      rows={3}
                      placeholder="Tell members what your server is about..."
                      className="w-full rounded-[14px] bg-black border border-white/[0.1] p-3.5 text-white text-sm placeholder:text-neutral-500 focus:outline-none focus:border-white/40 resize-none"
                    />
                    <div className="text-[11px] text-neutral-500 text-right mt-1 tabular-nums">
                      {description.length}/300
                    </div>
                  </div>
                </div>

                {/* Privacy & Defaults */}
                <div className="rounded-[22px] bg-[#121215] border border-white/[0.09] p-4 space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setIsPublic(true)}
                      className={`h-12 px-3 rounded-[14px] border flex items-center justify-center gap-2 text-xs font-semibold transition cursor-pointer ${
                        isPublic
                          ? 'bg-white/[0.14] text-white border-white/40'
                          : 'bg-black text-neutral-300 border-white/[0.08] hover:border-white/20'
                      }`}
                    >
                      <Globe className="w-4 h-4" />
                      Public
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPublic(false)}
                      className={`h-12 px-3 rounded-[14px] border flex items-center justify-center gap-2 text-xs font-semibold transition cursor-pointer ${
                        !isPublic
                          ? 'bg-white/[0.14] text-white border-white/40'
                          : 'bg-black text-neutral-300 border-white/[0.08] hover:border-white/20'
                      }`}
                    >
                      <Lock className="w-4 h-4" />
                      Private
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-1.5">
                        <Eye className="w-3.5 h-3.5" />
                        Member Visibility
                      </div>
                      <select
                        value={memberVisibility}
                        onChange={(e) => setMemberVisibility(e.target.value as 'all' | 'admins' | 'hidden')}
                        className="w-full h-11 rounded-[14px] bg-black border border-white/[0.1] px-3 text-xs text-white focus:outline-none focus:border-white/40"
                      >
                        <option value="all">All Members</option>
                        <option value="admins">Admins & Staff Only</option>
                        <option value="hidden">Hidden</option>
                      </select>
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-1.5">
                        <Bell className="w-3.5 h-3.5" />
                        Default Notifications
                      </div>
                      <select
                        value={defaultNotifications}
                        onChange={(e) =>
                          setDefaultNotifications(e.target.value as 'all' | 'mentions' | 'none')
                        }
                        className="w-full h-11 rounded-[14px] bg-black border border-white/[0.1] px-3 text-xs text-white focus:outline-none focus:border-white/40"
                      >
                        <option value="all">All Messages</option>
                        <option value="mentions">Only @mentions</option>
                        <option value="none">Muted by Default</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Starter Structure Preview */}
                <div className="rounded-[20px] bg-[#0C0C0E] border border-white/[0.08] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] mb-2">
                    Created Automatically
                  </div>
                  <div className="text-xs text-neutral-300 space-y-1">
                    <div>INFORMATION · rules, welcome</div>
                    <div>TEXT CHANNELS · general, announcements, chat, media, memes</div>
                    <div>VOICE CHANNELS · Voice Room 1, Voice Room 2</div>
                  </div>
                </div>
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="step-3"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.22 }}
                className="space-y-4"
              >
                <div className="text-center">
                  <div className="w-16 h-16 rounded-[20px] bg-[#16161C] border border-white/[0.1] mx-auto mb-3 flex items-center justify-center text-3xl overflow-hidden">
                    {iconPreview ? (
                      <img src={iconPreview} alt={name} className="w-full h-full object-cover" />
                    ) : (
                      <span>{iconEmoji}</span>
                    )}
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                    Add Some People
                  </h2>
                  <p className="text-sm text-[#A0A0A0] mt-1.5">
                    {name.trim() || 'Your server'} is ready with default categories and channels. Share your link or invite friends.
                  </p>
                </div>

                {/* Invite Link Card */}
                <div className="rounded-[22px] bg-[#121215] border border-white/[0.09] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5" />
                      Community Invite Link
                    </span>
                    {activeInviteId && (
                      <button
                        type="button"
                        onClick={handleRevokeInvite}
                        disabled={inviteActionBusy}
                        className="text-[11px] font-semibold text-[#A0A0A0] hover:text-white cursor-pointer"
                      >
                        Revoke Link
                      </button>
                    )}
                  </div>

                  <div className="h-12 rounded-[14px] bg-black border border-white/[0.1] px-3.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-white truncate">
                      {activeInviteUrl || 'No active link — generate one below'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      disabled={!activeInviteUrl}
                      className="h-11 rounded-[14px] bg-white text-black text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-neutral-200 disabled:opacity-50 transition cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      {copiedLink ? 'Copied' : 'Copy Invite Link'}
                    </button>
                    <button
                      type="button"
                      onClick={handleShareInvite}
                      disabled={!activeInviteUrl}
                      className="h-11 rounded-[14px] bg-white/10 text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-white/20 disabled:opacity-50 transition cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      Share Link
                    </button>
                  </div>

                  {/* Expiry & Max Uses Settings */}
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/[0.06]">
                    <div>
                      <label className="block text-[10px] uppercase tracking-wider text-neutral-500 mb-1">
                        Expires In
                      </label>
                      <select
                        value={inviteExpiryHours}
                        onChange={(e) => setInviteExpiryHours(Number(e.target.value))}
                        className="w-full h-10 rounded-[12px] bg-black border border-white/[0.1] px-2.5 text-xs text-white focus:outline-none"
                      >
                        <option value={1}>1 hour</option>
                        <option value={24}>24 hours</option>
                        <option value={168}>7 days</option>
                        <option value={720}>30 days</option>
                        <option value={0}>Never</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase tracking-wider text-neutral-500 mb-1">
                        Max Uses
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        placeholder="Unlimited"
                        value={inviteMaxUses}
                        onChange={(e) => setInviteMaxUses(e.target.value)}
                        className="w-full h-10 rounded-[12px] bg-black border border-white/[0.1] px-2.5 text-xs text-white placeholder:text-neutral-600 focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateInvite}
                    disabled={inviteActionBusy}
                    className="w-full h-10 rounded-[12px] border border-white/[0.12] text-xs font-semibold text-neutral-200 hover:bg-white/10 transition cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${inviteActionBusy ? 'animate-spin' : ''}`} />
                    Generate Custom Invite Link
                  </button>
                </div>

                {/* Invite Friends */}
                <div className="rounded-[22px] bg-[#121215] border border-white/[0.09] p-4 space-y-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A0A0] flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5" />
                    Invite Friends
                  </div>
                  <div className="relative">
                    <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={inviteSearch}
                      onChange={(e) => setInviteSearch(e.target.value)}
                      placeholder="Search friends..."
                      className="w-full h-11 rounded-[14px] bg-black border border-white/[0.1] pl-9 pr-3 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/40"
                    />
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-1.5">
                    {acceptedFriends.length === 0 ? (
                      <div className="py-6 text-center text-xs text-neutral-500">
                        {friends.length === 0
                          ? 'No friends added yet. Share the invite link above!'
                          : 'No matching friends found.'}
                      </div>
                    ) : (
                      acceptedFriends.map((f) => {
                        const peer = f.peer!;
                        const invited = invitedFriendIds.includes(peer.id);
                        return (
                          <div
                            key={f.id}
                            className="py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-full bg-[#1C1C24] overflow-hidden flex items-center justify-center text-xs font-semibold text-white shrink-0">
                                {peer.avatar_url ? (
                                  <img
                                    src={peer.avatar_url}
                                    alt={peer.display_name}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  peer.display_name.slice(0, 1).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-white truncate">
                                  {peer.display_name}
                                </div>
                                {peer.username && (
                                  <div className="text-[11px] text-neutral-500 truncate">
                                    @{peer.username}
                                  </div>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={invited || invitingFriendId === peer.id || !onInviteFriend}
                              onClick={() => handleInviteFriendClick(peer.id)}
                              className={`h-9 px-3.5 rounded-full text-xs font-semibold transition cursor-pointer shrink-0 ${
                                invited
                                  ? 'bg-white/10 text-neutral-300'
                                  : 'bg-white text-black hover:bg-neutral-200'
                              }`}
                            >
                              {invited
                                ? 'Invited'
                                : invitingFriendId === peer.id
                                ? '...'
                                : 'Invite'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {inviteFeedback && (
                  <div className="rounded-[14px] bg-white/10 px-3.5 py-2.5 text-xs text-white text-center">
                    {inviteFeedback}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <div className="mt-4 rounded-[16px] border border-white/25 bg-white/10 px-4 py-3 text-xs text-white flex items-center justify-between gap-3">
              <span>{error}</span>
              {step === 2 && (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={saving}
                  className="px-3 py-1.5 rounded-full bg-white text-black font-semibold shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer CTA */}
      <div className="px-4 sm:px-6 py-4 border-t border-white/[0.08] bg-[#000000] shrink-0">
        <div className="max-w-2xl mx-auto">
          {step === 1 && (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="w-full h-12 rounded-[18px] bg-white text-black font-semibold text-sm flex items-center justify-center gap-2 hover:bg-neutral-200 transition cursor-pointer"
              >
                Continue
                <ArrowRight className="w-4 h-4" />
              </button>
              {onOpenJoinServer && (
                <div className="pt-1 space-y-1.5 text-center">
                  <p className="text-xs font-semibold text-[#A0A0A0]">Have an invite already?</p>
                  <button
                    type="button"
                    onClick={onOpenJoinServer}
                    className="w-full h-11 rounded-[18px] bg-[#121215] hover:bg-[#1A1A1E] border border-white/[0.1] hover:border-white/25 text-white font-semibold text-sm transition cursor-pointer"
                  >
                    Join a Server
                  </button>
                </div>
              )}
            </div>
          )}
          {step === 2 && (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="w-full h-12 rounded-[18px] bg-white text-black font-semibold text-sm flex items-center justify-center gap-2 hover:bg-neutral-200 disabled:opacity-60 transition cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating Server...
                </>
              ) : (
                'Create Server'
              )}
            </button>
          )}
          {step === 3 && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void handleComplete()}
                className="h-12 rounded-[18px] bg-white/10 text-white font-semibold text-sm hover:bg-white/20 transition cursor-pointer"
              >
                Skip
              </button>
              <button
                type="button"
                onClick={() => void handleComplete()}
                className="h-12 rounded-[18px] bg-white text-black font-semibold text-sm hover:bg-neutral-200 transition cursor-pointer"
              >
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
