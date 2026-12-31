import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSystem } from '../components/settings/SettingsSystem';
import { AccountInformationPage } from '../components/settings/AccountInformationPage';
import { AppLogoPage, ChatBackgroundPage } from '../components/settings/PersonalizationPages';
import { StreamingQualityPage, VideoCallQualityPage } from '../components/settings/QualityAndCallPages';
import { HelpCenterPage } from '../components/settings/HelpCenterPage';
import { CategoryManagementPage } from '../components/CategoryManagementPage';
import { BrandLogo } from '../components/BrandLogo';
import {
  isQualityTierUnlocked,
  getAppLogo,
  setAppLogo,
  getChatBackground,
  setChatBackground,
  getEffectiveVideoConstraints,
  setVideoCallQuality,
} from '../lib/appPreferences';
import {
  findCountryDialOption,
  formatE164Phone,
  isValidE164Phone,
} from '../data/countryDialCodes';
import type { MotionPreferences, Profile, ShardsStatePayload } from '../types/flick';

const BASE_PROFILE: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'flickhero',
  display_name: 'Flick Hero',
  bio: 'Testing settings',
  avatar_url: null,
  banner_url: null,
  status: 'online',
  favorite_games: ['Valorant'],
  privacy_profile: 'public',
  show_online_status: true,
  notification_prefs: {
    messages: true,
    friend_requests: true,
    group_invites: true,
    mentions: true,
    system: true,
  },
  gender: 'prefer_not_to_say',
  country: 'Pakistan',
  country_code: 'PK',
  phone_number: '+923001234567',
  coins: 1000,
  last_seen_at: new Date().toISOString(),
  created_at: '2025-01-15T10:00:00.000Z',
};

const MOTION: MotionPreferences = {
  reducedMotion: false,
  redGlowBorders: false,
  soundEffects: true,
};

function makeShards(tier: 'free' | 'basic' | 'shards'): ShardsStatePayload {
  return {
    effectiveTier: tier,
    subscription: {
      id: tier === 'free' ? null : 'sub-test',
      user_id: BASE_PROFILE.id,
      plan_id: tier === 'free' ? null : `plan-${tier}`,
      tier,
      billing_cycle: tier === 'free' ? null : 'monthly',
      status: tier === 'free' ? 'free' : 'active',
      started_at: tier === 'free' ? null : '2025-01-01T00:00:00.000Z',
      expires_at: tier === 'free' ? null : '2027-12-31T00:00:00.000Z',
      renew_at: null,
      provider: 'manual',
      gifted_by: null,
    },
    uploadLimitBytes: 10 * 1024 * 1024,
    uploadLimitLabel: '10 MB',
    entitlements: {
      customEmojiAnywhere: tier !== 'free',
      specialBadge: tier === 'shards',
      unlimitedSuperReactions: tier === 'shards',
      hdScreenSharing: tier !== 'free',
      profileCustomization: tier === 'shards' ? 'full' : tier === 'basic' ? 'basic' : 'none',
      premiumGifsAndStickers: tier !== 'free',
      customMediaUploads: tier !== 'free',
      giftSubscriptions: tier !== 'free',
    },
    gifts: [],
    migration023Applied: true,
  };
}

describe('FLICK CHAT Settings Rebuild', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });
  });

  it('renders main Settings hub with all 5 required categories and pure black monochrome palette', () => {
    const html = renderToStaticMarkup(
      <SettingsSystem
        profile={BASE_PROFILE}
        blockedFriendships={[]}
        motionPrefs={MOTION}
        shardsState={makeShards('free')}
        onClose={vi.fn()}
        onProfileUpdated={vi.fn()}
        onUpdateMotionPrefs={vi.fn()}
        onSaveCountry={async () => {}}
        onSavePrivacy={async () => {}}
        onSaveNotificationPrefs={async () => {}}
        onSavePushToken={async () => {}}
        onChangePassword={async () => {}}
        onUnblockUser={async () => {}}
        onRequestLogout={vi.fn()}
        onDeleteAccount={async () => {}}
      />
    );

    expect(html).toContain('Account');
    expect(html).toContain('Personalization');
    expect(html).toContain('Messaging');
    expect(html).toContain('Calling &amp; Streaming');
    expect(html).toContain('Support');

    expect(html).toContain('Account Information');
    expect(html).toContain('App Logo');
    expect(html).toContain('Chat Background');
    expect(html).toContain('Video Call Quality');
    expect(html).toContain('Streaming Quality');
    expect(html).toContain('Call History');
    expect(html).toContain('Help Center');
    expect(html).not.toContain('Edit Profile');

    // Enforce zero forbidden crimson/red/blue accents inside Settings hub
    expect(html).not.toMatch(/#DC2626|#EF4444|#38BDF8|#FF2829/i);
  });

  it('renders Account Information with all 8 distinct profile fields', () => {
    const html = renderToStaticMarkup(
      <AccountInformationPage
        profile={BASE_PROFILE}
        onBack={vi.fn()}
        onOpenChangeName={vi.fn()}
        onOpenChangeUsername={vi.fn()}
        onOpenChangeEmail={vi.fn()}
        onOpenChangePhone={vi.fn()}
        onOpenChangePassword={vi.fn()}
        onSaveCountry={async () => {}}
      />
    );

    expect(html).toContain('Account Name');
    expect(html).toContain('Username');
    expect(html).toContain('@flickhero');
    expect(html).toContain('Country');
    expect(html).toContain('Pakistan');
    expect(html).toContain('Password');
    expect(html).toContain('Email');
    expect(html).toContain('Mobile Number');
    expect(html).toContain('Account Creation Date');
    expect(html).toContain('Firebase UID');
  });

  it('renders separate App Logo page with 4 options, Apply Logo and Restore Default', () => {
    const html = renderToStaticMarkup(<AppLogoPage onBack={vi.fn()} />);
    expect(html).toContain('Default FLICK CHAT Logo');
    expect(html).toContain('Alternative Logo 1');
    expect(html).toContain('Alternative Logo 2');
    expect(html).toContain('Alternative Logo 3');
    expect(html).toContain('Apply Logo');
    expect(html).toContain('Restore Default');
  });

  it('renders separate Chat Background page with Default Black and Custom Background controls', () => {
    const html = renderToStaticMarkup(<ChatBackgroundPage onBack={vi.fn()} />);
    expect(html).toContain('Customize Chat Background');
    expect(html).toContain('Default Black');
    expect(html).toContain('Custom Background');
    expect(html).toContain('Save');
    expect(html).toContain('Cancel');
  });

  it('enforces real tier entitlements for Video Call and Streaming quality presets', () => {
    expect(isQualityTierUnlocked('free', 'free')).toBe(true);
    expect(isQualityTierUnlocked('basic', 'free')).toBe(false);
    expect(isQualityTierUnlocked('shards', 'free')).toBe(false);
    expect(isQualityTierUnlocked('basic', 'basic')).toBe(true);
    expect(isQualityTierUnlocked('shards', 'basic')).toBe(false);
    expect(isQualityTierUnlocked('shards', 'shards')).toBe(true);

    const videoFreeHtml = renderToStaticMarkup(
      <VideoCallQualityPage shardsState={makeShards('free')} onBack={vi.fn()} onOpenShards={vi.fn()} />
    );
    expect(videoFreeHtml).toContain('2K');
    expect(videoFreeHtml).toContain('Free');
    expect(videoFreeHtml).toContain('4K');
    expect(videoFreeHtml).toContain('Basic Plan');
    expect(videoFreeHtml).toContain('6K');
    expect(videoFreeHtml).toContain('Shards Plan');

    const streamFreeHtml = renderToStaticMarkup(
      <StreamingQualityPage shardsState={makeShards('free')} onBack={vi.fn()} onOpenShards={vi.fn()} />
    );
    expect(streamFreeHtml).toContain('6K HD');
    expect(streamFreeHtml).toContain('Shards Plan');
  });

  it('renders Help Center with searchable FAQ categories and support form', () => {
    const html = renderToStaticMarkup(<HelpCenterPage onBack={vi.fn()} />);
    expect(html).toContain('Help Center');
    expect(html).toContain('Account and Login');
    expect(html).toContain('Privacy and Security');
    expect(html).toContain('Friends');
    expect(html).toContain('Messages');
    expect(html).toContain('Voice and Video Calls');
    expect(html).toContain('Groups and Servers');
    expect(html).toContain('Coins and Shards');
    expect(html).toContain('Report a Problem');
    expect(html).toContain('Contact Support');
  });

  it('persists logo, chat background, and video quality preferences and supports alternate BrandLogo variants', () => {
    setAppLogo('alt2');
    expect(getAppLogo()).toBe('alt2');
    const altHtml = renderToStaticMarkup(<BrandLogo variantOverride="alt2" showWordmark={false} />);
    expect(altHtml).toContain('FLICK CHAT Bold Crest');

    const ringHtml = renderToStaticMarkup(<BrandLogo variantOverride="alt1" showWordmark={false} />);
    expect(ringHtml).toContain('FLICK CHAT Ring Emblem');

    const studioHtml = renderToStaticMarkup(<BrandLogo variantOverride="alt3" showWordmark={false} />);
    expect(studioHtml).toContain('FLICK CHAT Studio Mark');

    setChatBackground({ mode: 'custom', url: 'https://example.com/bg.webp' });
    expect(getChatBackground()).toEqual({ mode: 'custom', url: 'https://example.com/bg.webp' });
    setChatBackground({ mode: 'default', url: null });
    expect(getChatBackground()).toEqual({ mode: 'default', url: null });

    setVideoCallQuality('4k');
    const constraints = getEffectiveVideoConstraints('user');
    expect(constraints.width).toEqual({ ideal: 3840 });
    expect(constraints.height).toEqual({ ideal: 2160 });
  });

  it('auto-selects dialing code by country and validates E.164 phone numbers', () => {
    const pk = findCountryDialOption('PK', 'Pakistan');
    expect(pk.dialCode).toBe('+92');
    expect(formatE164Phone(pk.dialCode, '0300 123 4567')).toBe('+923001234567');
    expect(isValidE164Phone('+923001234567')).toBe(true);
    expect(isValidE164Phone('123')).toBe(false);
  });

  it('renders unified single-box Settings hub with softened white borders, rounded corners, and no harsh white row dividers', () => {
    const html = renderToStaticMarkup(
      <SettingsSystem
        profile={BASE_PROFILE}
        blockedFriendships={[]}
        motionPrefs={MOTION}
        shardsState={makeShards('free')}
        onClose={vi.fn()}
        onProfileUpdated={vi.fn()}
        onUpdateMotionPrefs={vi.fn()}
        onSaveCountry={async () => {}}
        onSavePrivacy={async () => {}}
        onSaveNotificationPrefs={async () => {}}
        onSavePushToken={async () => {}}
        onChangePassword={async () => {}}
        onUnblockUser={async () => {}}
        onRequestLogout={vi.fn()}
        onDeleteAccount={async () => {}}
      />
    );

    expect(html).toContain('bg-[#000000]');
    expect(html).toContain('bg-[#0B0B0B]');
    expect(html).toContain('bg-[#111111]');
    expect(html).toContain('border-white/20');
    expect(html).toContain('rounded-[24px]');
    expect(html).toContain('text-[#DADADA]');
    expect(html).toContain('Log Out');
    expect(html).not.toContain('border-[1.5px] border-white');
    expect(html).not.toContain('divide-y-[1.5px] divide-white');
    // Only ONE outer SettingsCard wraps all categories and Log Out together
    expect(html.match(/rounded-\[24px\] border border-white\/20 bg-\[#0B0B0B\]/g)?.length).toBe(1);
  });

  it('renders CategoryManagementPage channel boxes without bottom divide-y lines', () => {
    const html = renderToStaticMarkup(
      <CategoryManagementPage
        groupId="grp-1"
        category={{
          id: 'cat-1',
          conversation_id: 'grp-1',
          name: 'Text Channels',
          description: undefined,
          position: 0,
          is_private: false,
          is_collapsed_default: false,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        }}
        channels={[
          {
            id: 'ch-1',
            conversation_id: 'grp-1',
            category_id: 'cat-1',
            name: 'general',
            slug: 'general',
            description: 'General chat',
            channel_type: 'text',
            is_private: false,
            is_readonly: false,
            allowed_roles: ['owner', 'admin', 'member'],
            position: 0,
            slowmode_seconds: 0,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'ch-2',
            conversation_id: 'grp-1',
            category_id: 'cat-1',
            name: 'clips',
            slug: 'clips',
            description: '',
            channel_type: 'media',
            is_private: false,
            is_readonly: false,
            allowed_roles: ['owner', 'admin', 'member'],
            position: 1,
            slowmode_seconds: 0,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          },
        ]}
        permissionOverrides={[]}
        canManage={true}
        reducedMotion={true}
        onBack={vi.fn()}
        onOpenChannel={vi.fn()}
      />
    );

    expect(html).toContain('Channels in Text Channels');
    expect(html).toContain('general');
    expect(html).toContain('clips');
    expect(html).not.toContain('divide-y');
    expect(html).not.toContain('border-b border-[#26262A]');
  });
});

