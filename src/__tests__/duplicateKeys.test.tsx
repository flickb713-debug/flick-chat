import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_COUNTRIES } from '../data/countries';
import { COUNTRY_DIAL_OPTIONS } from '../data/countryDialCodes';
import { DEFAULT_AVATAR_DECORATIONS, DEFAULT_PROFILE_EFFECTS } from '../data/shopCatalog';
import { ShopView } from '../components/ShopView';
import { NotificationsView } from '../components/NotificationsView';
import { CoinCenterView } from '../components/CoinCenterView';
import { ChangeAvatarDecorationSheet } from '../components/ChangeAvatarDecorationSheet';
import { ChangeProfileEffectSheet } from '../components/ChangeProfileEffectSheet';
import { CategoryManagementPage } from '../components/CategoryManagementPage';
import { ChannelPermissionsModal } from '../components/ChannelPermissionsModal';
import { SwitchAccountModal } from '../components/SwitchAccountModal';
import { CallHistoryPage } from '../components/settings/QualityAndCallPages';
import { SecurityPrivacyPage } from '../components/settings/ExtraSettingsPages';
import { HomeWorkspace } from '../components/HomeWorkspace';
import { AnimatedAvatarDecoration } from '../components/AnimatedAvatarDecoration';
import { GroupSettingsModal } from '../components/GroupSettingsModal';
import { VoiceRoomView } from '../components/VoiceRoomView';
import { GiftModal } from '../components/GiftModal';
import type {
  AppNotification,
  CoinCenterStatePayload,
  Conversation,
  ConversationMember,
  Friendship,
  GroupCategory,
  GroupChannel,
  GroupPermissions,
  GroupRoleDef,
  Profile,
  VoiceParticipant,
} from '../types/flick';

const BASE_PROFILE: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  firebase_uid: 'uid-1',
  email: 'player@example.com',
  username: 'player1',
  display_name: 'Player One',
  bio: '',
  gender: 'prefer_not_to_say',
  avatar_url: null,
  banner_url: null,
  status: 'online',
  favorite_games: [],
  privacy_profile: 'public',
  show_online_status: true,
  notification_prefs: {
    messages: true,
    friend_requests: true,
    group_invites: true,
    mentions: true,
    system: true,
  },
  coins: 5000,
  last_seen_at: '2026-01-01T00:00:00.000Z',
  created_at: '2026-01-01T00:00:00.000Z',
};

const PEER_PROFILE: Profile = {
  ...BASE_PROFILE,
  id: '00000000-0000-4000-8000-000000000002',
  firebase_uid: 'uid-2',
  username: 'player2',
  display_name: 'Player Two',
};

const EMPTY_PERMS: GroupPermissions = {
  manage_messages: false,
  delete_messages: false,
  pin_messages: false,
  manage_members: false,
  invite_members: false,
  kick_members: false,
  ban_members: false,
  manage_channels: false,
  manage_roles: false,
  edit_group_info: false,
  manage_group_settings: false,
  manage_announcements: false,
  view_audit_log: false,
  mute_members: false,
  manage_community: false,
  manage_banner: false,
  manage_logo: false,
  create_channels: false,
  delete_channels: false,
  manage_categories: false,
  manage_invites: false,
  manage_events: false,
  manage_voice_rooms: false,
  manage_automod: false,
  manage_security: false,
  view_channels: true,
  change_nicknames: false,
  send_messages: true,
  read_messages: true,
  edit_messages: true,
  attach_files: true,
  embed_links: true,
  add_reactions: true,
  use_emojis: true,
  connect_voice: true,
  speak_voice: true,
  voice_mute_members: false,
  voice_deafen_members: false,
  voice_move_members: false,
  administrator: false,
  manage_webhooks: false,
  mention_everyone: false,
};

describe('Duplicate React Key Protection & Winter Collection Animations', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  function assertNoDuplicateKeyWarning() {
    const dupKeyLogs = errorSpy.mock.calls.filter((args: unknown[]) =>
      args.some(
        (arg: unknown) =>
          typeof arg === 'string' &&
          (arg.includes('same key') || arg.includes('unique "key" prop'))
      )
    );
    expect(dupKeyLogs).toEqual([]);
  }

  it('has strictly unique IDs and sort orders in static catalogs', () => {
    expect(new Set(DEFAULT_AVATAR_DECORATIONS.map((d) => d.id)).size).toBe(
      DEFAULT_AVATAR_DECORATIONS.length
    );
    expect(new Set(DEFAULT_AVATAR_DECORATIONS.map((d) => d.sort_order)).size).toBe(
      DEFAULT_AVATAR_DECORATIONS.length
    );
    expect(new Set(DEFAULT_PROFILE_EFFECTS.map((e) => e.id)).size).toBe(
      DEFAULT_PROFILE_EFFECTS.length
    );
    expect(new Set(ALL_COUNTRIES.map((c) => c.code)).size).toBe(ALL_COUNTRIES.length);
    expect(new Set(COUNTRY_DIAL_OPTIONS.map((c) => c.code)).size).toBe(
      COUNTRY_DIAL_OPTIONS.length
    );
  });

  it('renders all 7 Winter Collection premium animation layers in animated mode and clean static frames when reduced', () => {
    const expectedMarkers: Record<string, string[]> = {
      frozen_icicles: ['fc-dec-motion-icicles', 'fc-fx-icicle-cracks', 'fc-fx-icicle-shard'],
      christmas_wreath: ['fc-dec-motion-wreath', 'fc-fx-wreath-bulb', 'fc-fx-wreath-halo'],
      snow_forest: ['fc-dec-motion-forest', 'fc-fx-forest-dusk', 'fc-fx-forest-fog', 'fc-fx-forest-flash'],
      cozy_winter: ['fc-dec-motion-cozy', 'fc-fx-cozy-orbit', 'fc-fx-cozy-item'],
      snow_queen: ['fc-dec-motion-snowqueen', 'fc-fx-queen-walker', 'fc-fx-queen-trail'],
      frozen_glass: ['fc-dec-motion-frozenglass', 'fc-fx-glass-cracks', 'fc-fx-glass-shard'],
      snowman_party: ['fc-dec-motion-snowman', 'fc-fx-snowman-trio', 'fc-fx-party-man-1', 'fc-fx-party-man-2', 'fc-fx-party-man-3'],
    };

    for (const [decId, markers] of Object.entries(expectedMarkers)) {
      const expectedExt = decId === 'christmas_wreath' ? 'png' : 'webp';
      const animatedHtml = renderToStaticMarkup(
        <AnimatedAvatarDecoration
          avatarUrl="https://cdn.example.com/user.png"
          decorationId={decId}
          size={96}
          animated
          name="Player One"
        />
      );
      expect(animatedHtml).toContain(`/assets/decorations/${decId}.${expectedExt}`);
      expect(animatedHtml).toContain('fc-dec-animated');
      for (const marker of markers) {
        expect(animatedHtml).toContain(marker);
      }

      const staticHtml = renderToStaticMarkup(
        <AnimatedAvatarDecoration
          avatarUrl="https://cdn.example.com/user.png"
          decorationId={decId}
          size={96}
          animated={false}
          name="Player One"
        />
      );
      expect(staticHtml).toContain('fc-dec-static');
      expect(staticHtml).toContain(`/assets/decorations/${decId}.${expectedExt}`);
      expect(staticHtml).not.toContain('fc-fx-icicle-shard');
      expect(staticHtml).not.toContain('fc-fx-glass-shard');
      expect(staticHtml).not.toContain('fc-fx-queen-walker');
      expect(staticHtml).not.toContain('fc-fx-snowman-trio');
    }

    assertNoDuplicateKeyWarning();
  });

  it('renders core views without duplicate key warnings even when given duplicate rows', () => {
    const dupCatalog = [...DEFAULT_AVATAR_DECORATIONS, ...DEFAULT_AVATAR_DECORATIONS];
    const dupEffects = [...DEFAULT_PROFILE_EFFECTS, ...DEFAULT_PROFILE_EFFECTS];
    const dupDecIds = [DEFAULT_AVATAR_DECORATIONS[0]!.id, DEFAULT_AVATAR_DECORATIONS[0]!.id];
    const dupEffIds = [DEFAULT_PROFILE_EFFECTS[0]!.id, DEFAULT_PROFILE_EFFECTS[0]!.id];

    const dupFriends: Friendship[] = [
      {
        id: 'f1',
        requester_id: BASE_PROFILE.id,
        addressee_id: PEER_PROFILE.id,
        status: 'accepted',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        peer: PEER_PROFILE,
      },
      {
        id: 'f1',
        requester_id: BASE_PROFILE.id,
        addressee_id: PEER_PROFILE.id,
        status: 'accepted',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        peer: PEER_PROFILE,
      },
    ];

    const dupConv: Conversation = {
      id: 'c1',
      name: 'Alpha Squad',
      type: 'group',
      dm_pair_key: null,
      description: 'Test',
      icon_url: null,
      banner_url: null,
      invite_code: 'ALPHA1',
      is_public: true,
      voice_room_enabled: true,
      announcements_only: false,
      created_by: BASE_PROFILE.id,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      members: [],
      channels: [],
      unread_count: 0,
      last_message: null,
    };

    const dupNotif: AppNotification = {
      id: 'n1',
      user_id: BASE_PROFILE.id,
      actor_id: PEER_PROFILE.id,
      type: 'dm_message',
      title: 'Ping',
      body: 'Hello',
      entity_id: 'c1',
      is_read: false,
      created_at: '2026-01-01T00:00:00Z',
      actor: PEER_PROFILE,
    };

    const dupCoinState: CoinCenterStatePayload = {
      balance: 5000,
      karachiDate: '2026-12-24',
      nextResetAt: '2026-12-25T00:00:00Z',
      isAccountCreationDay: false,
      dailyQuota: 10,
      migration032Applied: true,
      tasks: [
        {
          id: 't1',
          user_id: 'u1',
          task_date: '2026-12-24',
          task_index: 1,
          task_type: 'rewarded_video',
          title: 'Daily Watch',
          description: 'Watch a rewarded ad',
          reward_coins: 250,
          provider: 'unity_ads',
          placement_id: 'test',
          status: 'pending',
          expires_at: '2026-12-25T00:00:00Z',
          ad_session_id: null,
          completed_at: null,
          claimed_at: null,
          created_at: '2026-12-24T00:00:00Z',
          updated_at: '2026-12-24T00:00:00Z',
        },
        {
          id: 't1',
          user_id: 'u1',
          task_date: '2026-12-24',
          task_index: 1,
          task_type: 'rewarded_video',
          title: 'Daily Watch',
          description: 'Watch a rewarded ad',
          reward_coins: 250,
          provider: 'unity_ads',
          placement_id: 'test',
          status: 'pending',
          expires_at: '2026-12-25T00:00:00Z',
          ad_session_id: null,
          completed_at: null,
          claimed_at: null,
          created_at: '2026-12-24T00:00:00Z',
          updated_at: '2026-12-24T00:00:00Z',
        },
      ],
      claimedHistory: [],
      transactions: [],
      unityAds: {
        provider: 'unity_ads',
        androidGameId: 'test',
        rewardedPlacementId: 'test',
        orgCoreId: 'test',
        testMode: true,
        liveMonetizationEnabled: false,
        s2sConfigured: false,
        statsApiConfigured: false,
        supportsPause: true,
        requiresNativeAndroid: false,
      },
    };

    const dupCategory: GroupCategory = {
      id: 'cat1',
      conversation_id: 'c1',
      name: 'General',
      position: 0,
      is_private: false,
      is_collapsed_default: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };

    const dupChannel: GroupChannel = {
      id: 'ch1',
      conversation_id: 'c1',
      category_id: 'cat1',
      name: 'chat',
      slug: 'chat',
      description: '',
      channel_type: 'text',
      position: 0,
      is_private: false,
      is_readonly: false,
      allowed_roles: ['member'],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };

    const dupMember: ConversationMember = {
      conversation_id: 'c1',
      user_id: PEER_PROFILE.id,
      role: 'member',
      joined_at: '2026-01-01T00:00:00Z',
      last_read_at: '2026-01-01T00:00:00Z',
      muted: false,
      profile: PEER_PROFILE,
    };

    const dupRole: GroupRoleDef = {
      id: 'role1',
      conversation_id: 'c1',
      name: 'Admin',
      slug: 'admin',
      color: '#FFFFFF',
      position: 1,
      is_system: true,
      permissions: EMPTY_PERMS,
      created_at: '2026-01-01T00:00:00Z',
    };

    renderToStaticMarkup(
      <ShopView
        profile={BASE_PROFILE}
        catalog={dupCatalog}
        coins={5000}
        ownedDecorationIds={dupDecIds}
        equippedDecorationId={null}
        lastCoinClaimAt={null}
        reducedMotion
        onClose={() => {}}
        onPurchase={async () => {}}
        onEquip={async () => {}}
        onClaimCoins={async () => ({ awarded: 0, coins: 5000, nextClaimAt: '' })}
      />
    );

    renderToStaticMarkup(
      <NotificationsView
        notifications={[dupNotif, dupNotif]}
        reducedMotion
        onMarkRead={async () => {}}
        onMarkAllRead={async () => {}}
        onClearAll={async () => {}}
        onOpenEntity={() => {}}
        onOpenPreferences={() => {}}
        onAcceptFriendFromNotif={async () => {}}
        onDeclineFriendFromNotif={async () => {}}
      />
    );

    renderToStaticMarkup(
      <CoinCenterView
        currentBalance={5000}
        initialState={dupCoinState}
        reducedMotion
        onClose={() => {}}
        onBalanceUpdated={() => {}}
      />
    );

    renderToStaticMarkup(
      <ChangeAvatarDecorationSheet
        open
        profile={BASE_PROFILE}
        catalog={dupCatalog}
        ownedDecorationIds={dupDecIds}
        equippedDecorationId={null}
        reducedMotion
        onClose={() => {}}
        onSave={async () => {}}
        onOpenShop={() => {}}
      />
    );

    renderToStaticMarkup(
      <ChangeProfileEffectSheet
        open
        profile={BASE_PROFILE}
        catalog={dupEffects}
        ownedEffectIds={dupEffIds}
        equippedEffectId={null}
        reducedMotion
        onClose={() => {}}
        onSave={async () => {}}
        onOpenShop={() => {}}
      />
    );

    renderToStaticMarkup(
      <CategoryManagementPage
        groupId="c1"
        category={dupCategory}
        channels={[dupChannel, dupChannel]}
        permissionOverrides={[
          {
            id: 'ov1',
            conversation_id: 'c1',
            target_type: 'category',
            target_id: 'cat1',
            subject_type: 'role',
            subject_id: 'member',
            overrides: { send_messages: 'allow' },
          },
          {
            id: 'ov1',
            conversation_id: 'c1',
            target_type: 'category',
            target_id: 'cat1',
            subject_type: 'role',
            subject_id: 'member',
            overrides: { send_messages: 'allow' },
          },
        ]}
        canManage
        reducedMotion
        onBack={() => {}}
        onOpenChannel={() => {}}
      />
    );

    renderToStaticMarkup(
      <ChannelPermissionsModal
        open
        onClose={() => {}}
        groupId="c1"
        targetType="channel"
        target={dupChannel}
        roles={[dupRole, dupRole]}
        members={[dupMember, dupMember]}
        overrides={[]}
        isOwner
        currentUserId={BASE_PROFILE.id}
      />
    );

    renderToStaticMarkup(
      <SwitchAccountModal
        open
        currentUserId={BASE_PROFILE.id}
        reducedMotion
        onClose={() => {}}
        onSwitchAccount={() => {}}
        onAddAccount={() => {}}
      />
    );

    renderToStaticMarkup(<CallHistoryPage onBack={() => {}} reducedMotion />);

    renderToStaticMarkup(
      <SecurityPrivacyPage
        profile={BASE_PROFILE}
        blockedFriendships={dupFriends}
        reducedMotion
        onBack={() => {}}
        onSavePrivacy={async () => {}}
        onUnblockUser={async () => {}}
        onOpenChangePassword={() => {}}
        onDeleteAccount={async () => {}}
      />
    );

    renderToStaticMarkup(
      <HomeWorkspace
        currentUser={BASE_PROFILE}
        friendships={dupFriends}
        conversations={[dupConv, dupConv]}
        publicGroups={[dupConv, dupConv]}
        recommendedPlayers={[PEER_PROFILE, PEER_PROFILE]}
        gamingEvents={[]}
        teamRecruitments={[]}
        communityAnnouncements={[]}
        unreadNotifications={0}
        activeConversationId={null}
        messagesByConv={{}}
        loadingMessages={false}
        hasMoreByConv={{}}
        typingUsersByConv={{}}
        voiceByConv={{}}
        activeVoiceConvId={null}
        isMuted={false}
        isDeafened={false}
        isSpeaking={false}
        reducedMotion
        redGlowBorders={false}
        onSelectConversation={() => {}}
        onJumpToNotifications={() => {}}
        onJumpToProfile={() => {}}
        onOpenAddFriend={() => {}}
        onOpenCreateGroup={() => {}}
        onOpenJoinGroup={() => {}}
        onOpenDiscoverCreate={() => {}}
        onOpenFriendProfile={() => {}}
        onStartDm={async () => {}}
        onSendFriendRequest={async () => {}}
        onRespondFriendRequest={async () => {}}
        onLoadOlderMessages={async () => {}}
        onSendMessage={async () => {}}
        onEditMessage={async () => {}}
        onDeleteMessage={async () => {}}
        onToggleReaction={async () => {}}
        onTypingSignal={() => {}}
        onOpenGroupSettings={() => {}}
        onJoinPublicGroup={async () => {}}
        onJoinVoice={async () => {}}
        onLeaveVoice={async () => {}}
        onToggleMute={() => {}}
        onToggleDeafen={() => {}}
        onPreviewMedia={() => {}}
      />
    );

    assertNoDuplicateKeyWarning();
  });

  it('renders GroupSettingsModal, VoiceRoomView, and GiftModal without duplicate key warnings', () => {
    const groupConv: Conversation = {
      id: 'g1',
      name: 'Beta Clan',
      type: 'group',
      dm_pair_key: null,
      description: 'Regression test group',
      icon_url: null,
      banner_url: null,
      invite_code: 'BETA01',
      is_public: true,
      voice_room_enabled: true,
      announcements_only: false,
      created_by: BASE_PROFILE.id,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      members: [],
      channels: [],
      unread_count: 0,
      last_message: null,
    };

    // Always-mounted closed state (exact state mounted in App.tsx on startup)
    renderToStaticMarkup(
      <GroupSettingsModal
        open={false}
        onClose={() => {}}
        reducedMotion
        group={null}
        currentUserId={BASE_PROFILE.id}
        friends={[]}
        onInviteFriend={async () => {}}
        onUpdateGroup={async () => {}}
        onChangeRole={async () => {}}
        onKickMember={async () => {}}
        onLeaveGroup={async () => {}}
      />
    );

    // Open state
    renderToStaticMarkup(
      <GroupSettingsModal
        open
        onClose={() => {}}
        reducedMotion
        group={groupConv}
        currentUserId={BASE_PROFILE.id}
        friends={[]}
        onInviteFriend={async () => {}}
        onUpdateGroup={async () => {}}
        onChangeRole={async () => {}}
        onKickMember={async () => {}}
        onLeaveGroup={async () => {}}
      />
    );

    const voiceChannel: GroupChannel = {
      id: 'vc1',
      conversation_id: 'g1',
      category_id: 'cat1',
      name: 'Lounge',
      slug: 'lounge',
      description: '',
      channel_type: 'voice',
      position: 0,
      is_private: false,
      is_readonly: false,
      allowed_roles: ['member'],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };

    const dupVoiceParticipant: VoiceParticipant = {
      conversation_id: 'g1',
      user_id: PEER_PROFILE.id,
      is_muted: false,
      is_deafened: false,
      is_speaking: false,
      joined_at: '2026-01-01T00:00:00Z',
      profile: PEER_PROFILE,
    };

    renderToStaticMarkup(
      <VoiceRoomView
        channel={voiceChannel}
        groupName="Beta Clan"
        currentUser={BASE_PROFILE}
        participants={[dupVoiceParticipant, dupVoiceParticipant]}
        isJoined
        isMuted={false}
        isDeafened={false}
        isSpeaking={false}
        onBack={() => {}}
        onJoinVoice={() => {}}
        onLeaveVoice={() => {}}
        onToggleMute={() => {}}
        onToggleDeafen={() => {}}
        onToggleScreenShare={() => {}}
        onOpenChannelChat={() => {}}
        onOpenInvite={() => {}}
      />
    );

    const dupCatalog = [...DEFAULT_AVATAR_DECORATIONS.slice(0, 2), ...DEFAULT_AVATAR_DECORATIONS.slice(0, 2)];
    renderToStaticMarkup(
      <GiftModal
        open
        mode="coins"
        currentUserId={BASE_PROFILE.id}
        itemName={DEFAULT_AVATAR_DECORATIONS[0]!.name}
        itemId={DEFAULT_AVATAR_DECORATIONS[0]!.id}
        catalogItems={dupCatalog}
        priceLabel="500 Coins"
        priceCoins={500}
        userCoins={5000}
        reducedMotion
        initialRecipients={[
          { id: PEER_PROFILE.id, display_name: PEER_PROFILE.display_name, username: PEER_PROFILE.username },
          { id: PEER_PROFILE.id, display_name: PEER_PROFILE.display_name, username: PEER_PROFILE.username },
        ]}
        onClose={() => {}}
        onConfirmGift={async () => {}}
      />
    );

    assertNoDuplicateKeyWarning();
  });
});
