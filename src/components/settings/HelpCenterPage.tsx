import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Loader2, Search } from 'lucide-react';
import { submitSupportRequest } from '../../services/flickApi';
import {
  SETTINGS_TAP_TRANSITION,
  SettingsBanner,
  SettingsCard,
  SettingsPageFrame,
} from './SettingsShell';

type HelpCategoryId =
  | 'all'
  | 'account'
  | 'friends'
  | 'messages'
  | 'calls'
  | 'groups'
  | 'media'
  | 'decorations'
  | 'official_badges'
  | 'server_badges'
  | 'coins'
  | 'plans'
  | 'privacy'
  | 'notifications'
  | 'troubleshooting';

interface FaqItem {
  id: string;
  category: Exclude<HelpCategoryId, 'all'>;
  categoryLabel: string;
  question: string;
  answer: string;
}

const HELP_CATEGORIES: Array<{ id: HelpCategoryId; label: string }> = [
  { id: 'all', label: 'All Topics' },
  { id: 'account', label: 'Account and Login' },
  { id: 'friends', label: 'Friends' },
  { id: 'messages', label: 'Messages' },
  { id: 'calls', label: 'Voice and Video Calls' },
  { id: 'groups', label: 'Groups and Servers' },
  { id: 'media', label: 'Media Uploads' },
  { id: 'decorations', label: 'Avatar Decorations' },
  { id: 'official_badges', label: 'Official Badges' },
  { id: 'server_badges', label: 'Server Badges' },
  { id: 'coins', label: 'Coins and Shards' },
  { id: 'plans', label: 'Subscription Plans' },
  { id: 'privacy', label: 'Privacy and Security' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'acc-1',
    category: 'account',
    categoryLabel: 'Account and Login',
    question: 'How do I change my email address or mobile number?',
    answer:
      'Open Settings → Account Information. Email updates require password verification and inbox confirmation. Phone updates require a 6-digit SMS code sent by Firebase Authentication.',
  },
  {
    id: 'acc-2',
    category: 'account',
    categoryLabel: 'Account and Login',
    question: 'How do I add another account without losing my current login?',
    answer:
      'Open Profile → Switch Account → Add Account. Your current session stays safe, and tapping Back or cancelling Google sign-in returns you to your active account.',
  },
  {
    id: 'fr-1',
    category: 'friends',
    categoryLabel: 'Friends',
    question: 'How do I add or find friends?',
    answer:
      'Open Profile → Friends or Add Friends, search by @username, and send a request. Accepted friends appear automatically in your DM list.',
  },
  {
    id: 'msg-1',
    category: 'messages',
    categoryLabel: 'Messages',
    question: 'Does changing my chat background affect my profile banner?',
    answer:
      'No. Settings → Chat Background only changes your conversation background and never modifies your profile banner.',
  },
  {
    id: 'msg-2',
    category: 'messages',
    categoryLabel: 'Messages',
    question: 'Can I send server emojis and stickers in Direct Messages?',
    answer:
      'Static server emojis can be used in DMs on Basic or Shards plans. Animated server emojis are blocked in DMs. Sending server stickers in DMs requires the Shards plan.',
  },
  {
    id: 'call-1',
    category: 'calls',
    categoryLabel: 'Voice and Video Calls',
    question: 'Why is 4K or 6K quality locked?',
    answer:
      '2K is included on Free accounts. 4K requires Basic, and 6K requires Shards. Actual output adapts to your camera, encoder, and network connection.',
  },
  {
    id: 'grp-1',
    category: 'groups',
    categoryLabel: 'Groups and Servers',
    question: 'How do Server Tags and custom emojis work?',
    answer:
      'Group owners and admins open Group Settings → Server Tag to set a server name, tag label, one of 5 icons, or a custom square-cropped icon.',
  },
  {
    id: 'med-1',
    category: 'media',
    categoryLabel: 'Media Uploads',
    question: 'How do I send multiple files at once?',
    answer:
      'Tap the + attachment button and select multiple images, videos, or documents. Each file shows its own rounded card with progress, cancel, retry, and remove buttons.',
  },
  {
    id: 'dec-1',
    category: 'decorations',
    categoryLabel: 'Avatar Decorations',
    question: 'Why do some animations slow down on older phones?',
    answer:
      'Avatar decorations use GPU-friendly transforms and automatically simplify when Reduced Motion is enabled in Settings → Appearance.',
  },
  {
    id: 'ob-1',
    category: 'official_badges',
    categoryLabel: 'Official Badges',
    question: 'How do I get an Official Badge?',
    answer:
      'Official Badges are granted exclusively by authorized FLICK CHAT Owners. Once assigned, they appear under Profile → Official Badges where you can equip or unequip them.',
  },
  {
    id: 'sb-1',
    category: 'server_badges',
    categoryLabel: 'Server Badges',
    question: 'What is the difference between Official Badges and Server Badges?',
    answer:
      'Official Badges represent platform-wide owner verification. Server Badges are earned inside specific groups or servers and stay strictly separate from Official Badges.',
  },
  {
    id: 'coin-1',
    category: 'coins',
    categoryLabel: 'Coins and Shards',
    question: 'How are Coins synchronized across devices?',
    answer:
      'Your verified balance loads immediately from cache and re-verifies with the backend server in real time so fake or stale zero balances never appear.',
  },
  {
    id: 'plan-1',
    category: 'plans',
    categoryLabel: 'Subscription Plans',
    question: 'What upload limits come with Free, Basic, and Shards?',
    answer:
      'Free supports up to 100 MB per upload. Basic supports 550 MB and custom emoji anywhere. Shards supports 2 GB, full profile customization, and server stickers in DMs.',
  },
  {
    id: 'priv-1',
    category: 'privacy',
    categoryLabel: 'Privacy and Security',
    question: 'How do I sign out of other devices?',
    answer:
      'Open Settings → Active Sessions, review your Current Device details, and tap Sign Out Other Sessions to revoke refresh tokens on all other devices.',
  },
  {
    id: 'notif-1',
    category: 'notifications',
    categoryLabel: 'Notifications',
    question: 'Why did I not receive a tag or message push notification?',
    answer:
      'Check Settings → Notifications to verify push alerts are enabled and confirm system notification permission is allowed in Android App Settings.',
  },
  {
    id: 'trb-1',
    category: 'troubleshooting',
    categoryLabel: 'Troubleshooting',
    question: 'What should I do if an upload or message fails?',
    answer:
      'Tap the Retry button right on the failed attachment or expression card. If errors continue, submit a detailed report using Report a Problem below.',
  },
];

export const HelpCenterPage: React.FC<{
  reducedMotion?: boolean;
  onBack: () => void;
}> = ({ reducedMotion = false, onBack }) => {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<HelpCategoryId>('all');
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [supportMode, setSupportMode] = useState<'none' | 'bug' | 'contact'>('none');
  const [ticketCategory, setTicketCategory] = useState<
    'account' | 'privacy' | 'friends' | 'calls' | 'groups' | 'payments' | 'bug' | 'other'
  >('bug');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredFaqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FAQ_ITEMS.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [query, activeCategory]);

  const handleSubmit = async () => {
    setError(null);
    setNotice(null);
    if (subject.trim().length < 3) {
      setError('Enter a short subject (at least 3 characters).');
      return;
    }
    if (message.trim().length < 10) {
      setError('Describe your issue in at least 10 characters.');
      return;
    }
    setBusy(true);
    try {
      await submitSupportRequest({
        category: supportMode === 'bug' ? 'bug' : ticketCategory,
        subject: subject.trim(),
        message: message.trim(),
      });
      setSubject('');
      setMessage('');
      setSupportMode('none');
      setNotice('Your request has been submitted to FLICK CHAT Support.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit support request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPageFrame
      title="Help Center"
      subtitle="Search FAQs or contact support"
      onBack={onBack}
      reducedMotion={reducedMotion}
    >
      {notice && <SettingsBanner message={notice} />}
      {error && <SettingsBanner tone="error" message={error} />}

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-white/80 absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help articles…"
          className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] pl-11 pr-4 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
        />
      </div>

      {/* Category Filter Buttons */}
      <div className="flex flex-wrap gap-2">
        {HELP_CATEGORIES.map((cat) => (
          <motion.button
            key={cat.id}
            type="button"
            whileTap={{ scale: 0.95 }}
            transition={SETTINGS_TAP_TRANSITION}
            onClick={() => setActiveCategory(cat.id)}
            className={`min-h-[40px] px-4 rounded-[18px] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeCategory === cat.id
                ? 'bg-white text-black border border-white/80'
                : 'bg-[#0B0B0B] text-white border border-white/20 hover:bg-[#111111] hover:border-white/35'
            }`}
          >
            {cat.label}
          </motion.button>
        ))}
      </div>

      {/* FAQ List */}
      <div className="space-y-3">
        {filteredFaqs.length === 0 ? (
          <SettingsCard className="text-center py-10 text-xs text-[#DADADA]">
            No matching help articles found. Try another search or contact support below.
          </SettingsCard>
        ) : (
          filteredFaqs.map((faq) => {
            const open = openFaqId === faq.id;
            return (
              <div
                key={faq.id}
                className="rounded-[24px] border border-white/20 bg-[#0B0B0B] overflow-hidden"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  transition={SETTINGS_TAP_TRANSITION}
                  onClick={() => setOpenFaqId(open ? null : faq.id)}
                  className="w-full px-4 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#111111] transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-[#DADADA] mb-0.5">
                      {faq.categoryLabel}
                    </p>
                    <p className="text-sm font-semibold text-white">{faq.question}</p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-white/80 shrink-0 transition-transform duration-200 ${
                      open ? 'rotate-180' : ''
                    }`}
                  />
                </motion.button>
                <AnimatePresence>
                  {open && (
                    <motion.div
                      initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="px-4 pb-4 text-xs text-[#DADADA] bg-[#111111] leading-relaxed border-t border-white/10 pt-3 overflow-hidden"
                    >
                      {faq.answer}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })
        )}
      </div>

      {/* Report a Problem & Contact Support */}
      <div className="grid grid-cols-2 gap-3 pt-1">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={() => {
            setSupportMode('bug');
            setTicketCategory('bug');
            setNotice(null);
            setError(null);
          }}
          className={`min-h-[48px] rounded-[22px] text-sm font-semibold transition-colors cursor-pointer ${
            supportMode === 'bug'
              ? 'bg-white text-black border border-white/80'
              : 'bg-[#111111] text-white border border-white/20 hover:bg-white/[0.10] hover:border-white/35'
          }`}
        >
          Report a Problem
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={SETTINGS_TAP_TRANSITION}
          onClick={() => {
            setSupportMode('contact');
            setTicketCategory('account');
            setNotice(null);
            setError(null);
          }}
          className={`min-h-[48px] rounded-[22px] text-sm font-semibold transition-colors cursor-pointer ${
            supportMode === 'contact'
              ? 'bg-white text-black border border-white/80'
              : 'bg-[#111111] text-white border border-white/20 hover:bg-white/[0.10] hover:border-white/35'
          }`}
        >
          Contact Support
        </motion.button>
      </div>

      <AnimatePresence>
        {supportMode !== 'none' && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 6 }}
            transition={SETTINGS_TAP_TRANSITION}
          >
            <SettingsCard className="space-y-4">
              <h2 className="text-base font-bold text-white">
                {supportMode === 'bug' ? 'Report a Problem' : 'Contact Support'}
              </h2>
              {supportMode === 'contact' && (
                <select
                  value={ticketCategory}
                  onChange={(e) => setTicketCategory(e.target.value as typeof ticketCategory)}
                  className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 text-sm text-white focus:outline-none transition-colors"
                >
                  <option value="account">Account &amp; Login</option>
                  <option value="privacy">Privacy &amp; Security</option>
                  <option value="friends">Friends &amp; Messages</option>
                  <option value="calls">Voice &amp; Video Calls</option>
                  <option value="groups">Groups</option>
                  <option value="payments">Payments &amp; Shards</option>
                  <option value="other">Other</option>
                </select>
              )}
              <input
                type="text"
                maxLength={120}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject"
                className="w-full min-h-[48px] rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none transition-colors"
              />
              <textarea
                rows={4}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what happened or how we can help…"
                className="w-full rounded-[20px] border border-white/25 focus:border-white/55 bg-[#111111] px-4 py-3 text-sm text-white placeholder:text-[#BDBDBD] focus:outline-none resize-none transition-colors"
              />
              <div className="grid grid-cols-2 gap-3">
                <motion.button
                  type="button"
                  disabled={busy}
                  whileTap={{ scale: 0.97 }}
                  transition={SETTINGS_TAP_TRANSITION}
                  onClick={() => setSupportMode('none')}
                  className="min-h-[48px] rounded-[22px] border border-white/20 bg-[#111111] text-sm font-semibold text-white hover:bg-white/[0.10] hover:border-white/35 transition-colors cursor-pointer disabled:opacity-40"
                >
                  Cancel
                </motion.button>
                <motion.button
                  type="button"
                  disabled={busy}
                  whileTap={{ scale: 0.97 }}
                  transition={SETTINGS_TAP_TRANSITION}
                  onClick={() => void handleSubmit()}
                  className="min-h-[48px] rounded-[22px] border border-white/80 bg-white text-black text-sm font-semibold hover:bg-white/90 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Submit</span>
                </motion.button>
              </div>
            </SettingsCard>
          </motion.div>
        )}
      </AnimatePresence>
    </SettingsPageFrame>
  );
};
