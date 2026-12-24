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
  | 'privacy'
  | 'friends'
  | 'calls'
  | 'groups'
  | 'payments';

interface FaqItem {
  id: string;
  category: Exclude<HelpCategoryId, 'all'>;
  categoryLabel: string;
  question: string;
  answer: string;
}

const HELP_CATEGORIES: Array<{ id: HelpCategoryId; label: string }> = [
  { id: 'all', label: 'Frequently Asked Questions' },
  { id: 'account', label: 'Account & Login' },
  { id: 'privacy', label: 'Privacy & Security' },
  { id: 'friends', label: 'Friends & Messages' },
  { id: 'calls', label: 'Voice & Video Calls' },
  { id: 'groups', label: 'Groups' },
  { id: 'payments', label: 'Payments & Shards' },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'acc-1',
    category: 'account',
    categoryLabel: 'Account & Login',
    question: 'How do I change my email address?',
    answer:
      'Open Settings → Account Information → Email. Enter your new email, verify your current password, and click the confirmation link sent to your new inbox. Your email only updates after verification.',
  },
  {
    id: 'acc-2',
    category: 'account',
    categoryLabel: 'Account & Login',
    question: 'How do I update my mobile number?',
    answer:
      'Open Settings → Account Information → Mobile Number, pick your country code, enter your phone number, and verify the 6-digit SMS code sent by Firebase Authentication.',
  },
  {
    id: 'acc-3',
    category: 'account',
    categoryLabel: 'Account & Login',
    question: 'Why does my password show masked text?',
    answer:
      'FLICK CHAT never stores plaintext passwords. All passwords are encrypted and verified directly through Firebase Authentication.',
  },
  {
    id: 'priv-1',
    category: 'privacy',
    categoryLabel: 'Privacy & Security',
    question: 'How do I sign out of other devices?',
    answer:
      'Go to Settings → Active Sessions and select Sign Out All Sessions to revoke active refresh tokens across devices.',
  },
  {
    id: 'priv-2',
    category: 'privacy',
    categoryLabel: 'Privacy & Security',
    question: 'Who can see my online status and profile?',
    answer:
      'Control profile visibility and online presence inside Settings → Security & Privacy.',
  },
  {
    id: 'fr-1',
    category: 'friends',
    categoryLabel: 'Friends & Messages',
    question: 'Does changing my chat background change my profile banner?',
    answer:
      'No. Settings → Chat Background only customizes the background inside your chat conversations.',
  },
  {
    id: 'fr-2',
    category: 'friends',
    categoryLabel: 'Friends & Messages',
    question: 'How do I change my @username?',
    answer:
      'Open Settings → Account Information → Username. We check availability in real time and prevent duplicate usernames across FLICK CHAT.',
  },
  {
    id: 'call-1',
    category: 'calls',
    categoryLabel: 'Voice & Video Calls',
    question: 'Why is 4K or 6K quality locked?',
    answer:
      '2K is included on Free accounts. 4K requires the Basic Plan, and 6K requires the Shards Plan. Actual output always adapts to your device camera, encoder, and network speed.',
  },
  {
    id: 'call-2',
    category: 'calls',
    categoryLabel: 'Voice & Video Calls',
    question: 'Where can I view or clear my call history?',
    answer:
      'Open Settings → Call History to browse incoming, outgoing, and missed voice/video calls or clear your log.',
  },
  {
    id: 'grp-1',
    category: 'groups',
    categoryLabel: 'Groups',
    question: 'Why can’t I send messages in a group channel?',
    answer:
      'Some channels restrict posting to specific roles. Group owners and admins can edit channel permissions under Group Settings → Roles.',
  },
  {
    id: 'pay-1',
    category: 'payments',
    categoryLabel: 'Payments & Shards',
    question: 'What is included in Shards Basic and Shards?',
    answer:
      'Basic unlocks 550 MB uploads, custom emoji anywhere, and 4K quality presets. Shards unlocks 2 GB uploads, unlimited Super Reactions, full customization, and the highest streaming/call presets.',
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
