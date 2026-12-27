export type MainTab = 'home' | 'notification' | 'profile';
export type HomeSection = 'friends' | 'chats' | 'groups' | 'discover';
export type UserStatus = 'online' | 'away' | 'dnd' | 'offline';
export type GenderOption = 'male' | 'female' | 'prefer_not_to_say';
export type PrivacyVisibility = 'public' | 'friends' | 'private';
export type GroupRole = 'owner' | 'admin' | 'moderator' | 'staff' | 'member';
export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'voice'
  | 'gif'
  | 'sticker'
  | 'file'
  | 'announcement'
  | 'system';

export type CommunityTemplateType =
  | 'create_my_own'
  | 'tiktok'
  | 'friends'
  | 'gaming'
  | 'school_club'
  | 'study_group'
  | 'artists_creators'
  | 'local_community'
  | 'private'
  | 'public'
  | 'custom'
  | 'tiktok_community'
  | 'friends_group'
  | 'gaming_community'
  | 'private_group'
  | 'public_community'
  | 'custom_community';

export type GroupPermissionKey =
  | 'manage_messages'
  | 'delete_messages'
  | 'pin_messages'
  | 'manage_members'
  | 'invite_members'
  | 'kick_members'
  | 'ban_members'
  | 'manage_channels'
  | 'create_channels'
  | 'delete_channels'
  | 'manage_categories'
  | 'manage_roles'
  | 'manage_invites'
  | 'manage_events'
  | 'manage_voice_rooms'
  | 'manage_automod'
  | 'manage_security'
  | 'manage_community'
  | 'manage_banner'
  | 'manage_logo'
  | 'edit_group_info'
  | 'manage_group_settings'
  | 'manage_announcements'
  | 'view_audit_log'
  | 'mute_members'
  // Extended canonical 28-permission keys
  | 'view_channels'
  | 'change_nicknames'
  | 'send_messages'
  | 'read_messages'
  | 'edit_messages'
  | 'attach_files'
  | 'embed_links'
  | 'add_reactions'
  | 'use_emojis'
  | 'connect_voice'
  | 'speak_voice'
  | 'voice_mute_members'
  | 'voice_deafen_members'
  | 'voice_move_members'
  | 'administrator'
  | 'manage_webhooks'
  | 'mention_everyone';

export type GroupPermissions = Record<GroupPermissionKey, boolean>;

export type GroupChannelType =
  | 'general'
  | 'text'
  | 'announcement'
  | 'media'
  | 'memes'
  | 'staff'
  | 'voice';

export interface NotificationPrefs {
  messages: boolean;
  friend_requests: boolean;
  group_invites: boolean;
  mentions: boolean;
  system: boolean;
}

export interface Profile {
  id: string;
  firebase_uid?: string | null;
  email?: string | null;
  username?: string | null;
  flick_id?: string;
  display_name: string;
  avatar_url: string | null;
  banner_url: string | null;
  bio: string;
  gender: GenderOption;
  date_of_birth?: string | null;
  country?: string | null;
  country_code?: string | null;
  status: UserStatus;
  favorite_games: string[];
  privacy_profile: PrivacyVisibility;
  show_online_status: boolean;
  notification_prefs: NotificationPrefs;
  push_token?: string | null;
  phone_number?: string | null;
  chat_background_url?: string | null;
  app_role?: 'user' | 'admin';
  coins?: number;
  shards?: number;
  equipped_decoration_id?: string | null;
  equipped_profile_effect_id?: string | null;
  last_coin_claim_at?: string | null;
  shards_tier?: ShardsTier;
  preferred_language?: string | null;
  theme_mode?: 'dark' | 'light' | null;
  last_seen_at: string;
  created_at: string;
}

export type ShardsTier = 'free' | 'basic' | 'shards';
export type ShardsBillingCycle = 'monthly' | 'yearly';

export interface ShardsPlanPricing {
  planId:
    | 'shards_monthly'
    | 'shards_yearly'
    | 'shards_basic_monthly'
    | 'shards_basic_yearly';
  tier: Exclude<ShardsTier, 'free'>;
  billingCycle: ShardsBillingCycle;
  name: string;
  durationLabel: string;
  uploadLimitBytes: number;
  benefits: string[];
  currency: string;
  countryCode: string;
  amountMinor: number | null;
  pricingConfigured: boolean;
  providerPriceId: string | null;
}

export interface ShardsConfigPayload {
  country: string;
  countryName?: string;
  currency: string;
  paymentProviderConfigured: boolean;
  paymentProviderName: string | null;
  gifProviderConfigured: boolean;
  gifProviderName: string | null;
  plans: ShardsPlanPricing[];
}

export interface UserSubscription {
  id: string | null;
  user_id: string;
  plan_id: string | null;
  tier: ShardsTier;
  billing_cycle: ShardsBillingCycle | null;
  status: 'active' | 'cancelled' | 'expired' | 'pending' | 'gifted' | 'free';
  started_at: string | null;
  expires_at: string | null;
  renew_at: string | null;
  provider: string;
  gifted_by: string | null;
}

export interface ShopGiftRecord {
  id: string;
  sender_id: string;
  recipient_id: string;
  gift_type: 'decoration' | 'profile_effect' | 'shards_plan';
  item_id: string;
  item_name: string;
  price_coins: number;
  payment_method?: 'coins' | 'payment_provider';
  currency?: string | null;
  amount_minor?: number | null;
  country_code?: string | null;
  duration_days?: number | null;
  message: string;
  status:
    | 'pending'
    | 'received'
    | 'completed'
    | 'pending_payment'
    | 'refunded'
    | 'cancelled';
  received_at?: string | null;
  created_at: string;
  sender?: Pick<
    Profile,
    'id' | 'display_name' | 'username' | 'avatar_url' | 'equipped_decoration_id'
  > | null;
  recipient?: Pick<
    Profile,
    'id' | 'display_name' | 'username' | 'avatar_url' | 'equipped_decoration_id'
  > | null;
}

export interface ShopGiftsPayload {
  gifts: ShopGiftRecord[];
  pendingReceived: ShopGiftRecord[];
  sentGifts: ShopGiftRecord[];
  receivedGifts: ShopGiftRecord[];
}

export interface CustomMediaItem {
  id: string;
  owner_id: string;
  kind: 'gif' | 'sticker';
  title: string;
  category: string;
  pack_name: string;
  url: string;
  mime_type: string;
  file_size: number;
  is_public: boolean;
  moderation_status: 'approved' | 'pending' | 'rejected';
  created_at: string;
}

export interface ShardsStatePayload {
  subscription: UserSubscription;
  effectiveTier: ShardsTier;
  uploadLimitBytes: number;
  uploadLimitLabel: string;
  entitlements: {
    customEmojiAnywhere: boolean;
    specialBadge: boolean;
    unlimitedSuperReactions: boolean;
    hdScreenSharing: boolean;
    profileCustomization: 'none' | 'basic' | 'full';
    premiumGifsAndStickers: boolean;
    customMediaUploads: boolean;
    giftSubscriptions: boolean;
  };
  gifts: ShopGiftRecord[];
  migration023Applied: boolean;
}

export type DecorationRarity =
  | 'common'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythic'
  | 'exclusive';

export interface AvatarDecoration {
  id: string;
  name: string;
  description: string;
  category: string;
  price_coins: number;
  rarity: DecorationRarity;
  is_trending: boolean;
  is_available: boolean;
  sort_order: number;
  accent_color: string;
  image_url?: string;
  created_at?: string;
}

export interface UserDecoration {
  id: string;
  user_id: string;
  decoration_id: string;
  purchase_price: number;
  purchased_at: string;
}

export type ProfileEffectId = 'bonsai_eternal' | 'spider_verse_hero' | 'venom_symbiote';

export interface ProfileEffect {
  id: ProfileEffectId | string;
  name: string;
  description: string;
  category: string;
  price_coins: number;
  rarity: DecorationRarity;
  badge?: string | null;
  accent_color: string;
  preview_key: string;
  is_available: boolean;
  sort_order: number;
  created_at?: string;
}

export interface UserProfileEffect {
  id: string;
  user_id: string;
  effect_id: string;
  purchase_price: number;
  purchased_at: string;
}

export interface ShopStatePayload {
  catalog: AvatarDecoration[];
  ownedDecorationIds: string[];
  ownedRecords: UserDecoration[];
  profileEffectsCatalog: ProfileEffect[];
  ownedProfileEffectIds: string[];
  ownedProfileEffectRecords: UserProfileEffect[];
  coins: number;
  shards: number;
  equippedDecorationId: string | null;
  equippedProfileEffectId: string | null;
  lastCoinClaimAt: string | null;
  nextCoinClaimAt: string | null;
  migration016Applied: boolean;
}

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted' | 'declined' | 'blocked';
  created_at: string;
  updated_at: string;
  peer?: Profile;
}

export interface GroupRoleDef {
  id: string;
  conversation_id: string;
  name: string;
  slug: string;
  description?: string;
  color: string;
  icon_emoji?: string | null;
  display_separately?: boolean;
  allow_mention?: boolean;
  position: number;
  is_system: boolean;
  permissions: GroupPermissions;
  member_count?: number;
  created_at: string;
  updated_at?: string;
}

export interface GroupCategory {
  id: string;
  conversation_id: string;
  name: string;
  description?: string;
  is_private?: boolean;
  permissions?: Record<string, unknown>;
  position: number;
  is_collapsed?: boolean;
  is_collapsed_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface GroupChannel {
  id: string;
  conversation_id: string;
  category_id?: string | null;
  name: string;
  slug: string;
  description: string;
  channel_type: GroupChannelType;
  position: number;
  is_private: boolean;
  allowed_roles: string[];
  is_readonly: boolean;
  slowmode_seconds?: number;
  notify_default?: 'all' | 'mentions' | 'none';
  sync_permissions?: boolean;
  permissions?: Record<string, boolean>;
  unread_count?: number;
  is_archived?: boolean;
  archived_at?: string | null;
  last_activity_at?: string;
  created_at: string;
  updated_at: string;
}

export interface CommunityEventRsvp {
  event_id: string;
  user_id: string;
  status: 'going' | 'interested';
  created_at: string;
  profile?: Profile;
}

export interface CommunityEvent {
  id: string;
  conversation_id: string;
  creator_id: string;
  title: string;
  description: string;
  location?: string;
  location_label: string;
  starts_at: string;
  ends_at?: string | null;
  status: 'scheduled' | 'cancelled' | 'completed';
  attendees_count?: number;
  attending_by_me?: boolean;
  attendees?: CommunityEventRsvp[];
  creator?: Profile;
  created_at: string;
  updated_at: string;
}

export interface CommunityBoost {
  id: string;
  conversation_id: string;
  user_id: string;
  created_at: string;
  profile?: Profile;
}

export interface CommunityExpression {
  id: string;
  conversation_id: string;
  created_by: string;
  kind: 'emoji' | 'sticker' | 'icon';
  name: string;
  url: string;
  media_url?: string;
  created_at: string;
}

export interface CommunityPoll {
  id: string;
  conversation_id: string;
  channel_id?: string | null;
  created_by: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  created_at: string;
}

export interface GroupInvite {
  id: string;
  conversation_id: string;
  token: string;
  created_by: string | null;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  is_revoked: boolean;
  created_at: string;
  creator?: Profile;
}

export interface GroupBan {
  id: string;
  conversation_id: string;
  user_id: string;
  banned_by: string | null;
  reason: string;
  created_at: string;
  profile?: Profile;
  banner?: Profile;
}

export interface GroupJoinRequest {
  id: string;
  conversation_id: string;
  user_id: string;
  message: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  profile?: Profile;
}

export interface GroupAuditLog {
  id: string;
  conversation_id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
  actor?: Profile;
}

export type ReportTargetType = 'user' | 'message' | 'group' | 'channel';
export type ReportWorkflowStatus =
  | 'open'
  | 'pending'
  | 'under_review'
  | 'reviewed'
  | 'resolved'
  | 'rejected'
  | 'dismissed';

export interface GroupReport {
  id: string;
  reporter_id: string;
  conversation_id?: string | null;
  target_user_id: string | null;
  target_message_id: string | null;
  target_channel_id?: string | null;
  target_type?: ReportTargetType;
  reason: string;
  description?: string;
  evidence_url?: string | null;
  status: ReportWorkflowStatus;
  resolution_note?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at?: string;
  reporter?: Profile;
  target_user?: Profile;
}

export interface GroupSecurityAlert {
  id: string;
  conversation_id: string;
  user_id: string | null;
  alert_type: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  details: Record<string, unknown>;
  status: 'open' | 'acknowledged' | 'resolved';
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  user?: Profile;
}

export interface DmMessageRequest {
  id: string;
  sender_id: string;
  recipient_id: string;
  source_group_id: string | null;
  conversation_id: string | null;
  initial_message: string;
  status: 'pending' | 'accepted' | 'declined' | 'blocked';
  created_at: string;
  updated_at: string;
  sender?: Profile;
  recipient?: Profile;
}

export interface AutoModConfig {
  block_links?: boolean;
  max_mentions?: number;
  duplicate_window_seconds?: number;
  spam_burst_limit?: number;
  spam_window_seconds?: number;
}

export interface SpeechAlertsConfig {
  enabled?: boolean;
  threshold_seconds?: number;
  notify_in_app?: boolean;
  notify_sound?: boolean;
}

export interface GroupDashboardStats {
  totalMembers: number;
  onlineMembers: number;
  totalMessages: number;
  messagesLast24h: number;
  pendingJoinRequests: number;
  openReportsCount: number;
  activeInvitesCount: number;
  channelCount: number;
}

export type ChannelNotifyLevel = 'all' | 'mentions' | 'nothing' | 'mute';

export interface ConversationMember {
  conversation_id: string;
  user_id: string;
  role: GroupRole;
  nickname?: string | null;
  is_verified?: boolean;
  verified_by?: string | null;
  verified_at?: string | null;
  custom_role_id?: string | null;
  additional_role_ids?: string[] | null;
  custom_role?: GroupRoleDef | null;
  joined_at: string;
  last_read_at: string;
  muted: boolean;
  muted_until?: string | null;
  muted_reason?: string | null;
  notify_level?: ChannelNotifyLevel;
  previous_notify_level?: 'all' | 'mentions' | 'nothing';
  hide_muted_channels?: boolean;
  speech_alerts_enabled?: boolean;
  is_restricted?: boolean;
  can_post_announcements?: boolean;
  profile?: Profile;
}

export type ChannelDetailsTab = 'members' | 'media' | 'pins' | 'threads' | 'links' | 'files';

export interface ChannelMemberItem {
  user_id: string;
  role: GroupRole;
  nickname?: string | null;
  is_verified?: boolean;
  verified_at?: string | null;
  custom_role_id?: string | null;
  additional_role_ids?: string[];
  joined_at: string;
  muted_until?: string | null;
  muted_reason?: string | null;
  is_restricted?: boolean;
  profile?: Profile;
  assigned_roles: GroupRoleDef[];
}

export interface ChannelThreadItem {
  id: string;
  conversation_id: string;
  channel_id: string;
  starter_message_id: string | null;
  title: string;
  reply_count: number;
  last_message_at: string;
  created_at: string;
  created_by: string | null;
  creator?: Profile;
  is_derived?: boolean;
}

export interface ChannelLinkItem {
  id: string;
  message_id: string;
  url: string;
  hostname: string;
  context: string;
  created_at: string;
  sender?: Profile;
}

export interface ChannelDetailsOverview {
  channel: GroupChannel;
  category: GroupCategory | null;
  member_count: number;
  my_notify_level: ChannelNotifyLevel;
  can_manage_channel: boolean;
  can_pin_messages: boolean;
  counts: {
    members: number;
    media: number;
    pins: number;
    threads: number;
    files: number;
  };
}

export interface ChannelDetailsResponse {
  tab: ChannelDetailsTab | 'overview';
  overview?: ChannelDetailsOverview;
  members?: ChannelMemberItem[];
  media?: Message[];
  pins?: Message[];
  threads?: ChannelThreadItem[];
  links?: ChannelLinkItem[];
  files?: Message[];
  roles?: GroupRoleDef[];
  total: number;
  hasMore: boolean;
}

export interface MemberDetailPermissions {
  canManage: boolean;
  canChangeNickname: boolean;
  canManageRoles: boolean;
  canVerify: boolean;
  canTimeout: boolean;
  canKick: boolean;
  canBan: boolean;
  canTransferOwnership: boolean;
  callerRank: number;
  targetRank: number;
  callerRole: GroupRole;
}

export interface MemberDetailProfileResponse {
  member: ChannelMemberItem;
  mutualGroups: Array<{ id: string; name: string; icon_url: string | null; member_count: number }>;
  friendshipStatus: 'none' | 'pending_outgoing' | 'pending_incoming' | 'accepted' | 'blocked';
  friendshipId: string | null;
  availableRoles: GroupRoleDef[];
  permissions: MemberDetailPermissions;
}

export interface Conversation {
  id: string;
  type: 'dm' | 'group';
  dm_pair_key: string | null;
  name: string | null;
  description: string;
  icon_url: string | null;
  banner_url: string | null;
  invite_code: string | null;
  is_public: boolean;
  voice_room_enabled: boolean;
  announcements_only: boolean;
  category?: string;
  is_verified?: boolean;
  is_featured?: boolean;
  require_approval?: boolean;
  discoverable?: boolean;
  accent_color?: string;
  icon_emoji?: string | null;
  community_type?: CommunityTemplateType | string;
  server_tag?: string | null;
  member_visibility?: 'public' | 'members' | 'staff';
  server_template?: string;
  theme_preset?: string;
  welcome_message?: string;
  welcome_templates?: string[];
  welcome_random_enabled?: boolean;
  member_rules?: string;
  allow_direct_messages?: boolean;
  allow_message_requests?: boolean;
  filter_unknown_members?: boolean;
  hide_muted_channels?: boolean;
  automod_enabled?: boolean;
  automod_blocked_words?: string[];
  automod_anti_spam?: boolean;
  automod_config?: AutoModConfig;
  speech_alerts_config?: SpeechAlertsConfig;
  security_verification_level?: 'none' | 'low' | 'medium' | 'high' | 'highest';
  security_join_protection?: boolean;
  security_suspicious_alerts?: boolean;
  boost_count?: number;
  boost_level?: number;
  community_enabled?: boolean;
  inactive_channel_id?: string | null;
  inactive_timeout_seconds?: number;
  inactive_warning_seconds?: number;
  inactive_auto_archive?: boolean;
  system_channel_id?: string | null;
  system_welcome_messages?: boolean;
  system_welcome_stickers?: boolean;
  system_boost_messages?: boolean;
  system_setup_tips?: boolean;
  show_boost_progress_bar?: boolean;
  privacy_level?: 'open' | 'approval' | 'invite_only';
  default_notifications?: 'all' | 'mentions' | 'none';
  slowmode_seconds?: number;
  member_count?: number;
  online_count?: number;
  is_member?: boolean;
  has_pending_request?: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  members?: ConversationMember[];
  categories?: GroupCategory[];
  channels?: GroupChannel[];
  roles?: GroupRoleDef[];
  peer?: Profile;
  last_message?: Message | null;
  unread_count?: number;
}

export interface GroupWorkspacePayload {
  group: Conversation;
  myPermissions: GroupPermissions;
  stats: GroupDashboardStats;
  roles: GroupRoleDef[];
  categories?: GroupCategory[];
  channels: GroupChannel[];
  events?: CommunityEvent[];
  boosts?: CommunityBoost[];
  expressions?: CommunityExpression[];
  invites: GroupInvite[];
  bans: GroupBan[];
  joinRequests: GroupJoinRequest[];
  reports: GroupReport[];
  securityAlerts?: GroupSecurityAlert[];
  auditLogs: GroupAuditLog[];
  permissionOverrides?: Array<{
    id: string;
    conversation_id: string;
    target_type: 'category' | 'channel';
    target_id: string;
    subject_type: 'role' | 'member';
    subject_id: string;
    overrides: Partial<Record<string, 'allow' | 'deny' | 'inherit'>>;
    created_at?: string;
    updated_at?: string;
  }>;
  migration009Applied: boolean;
  migration027Applied?: boolean;
  migration028Applied?: boolean;
}

export interface MessageReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface MessageRead {
  message_id: string;
  user_id: string;
  read_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  channel_id?: string | null;
  sender_id: string;
  content: string;
  message_type: MessageType;
  attachment_url: string | null;
  attachment_storage_ref?: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  duration_seconds?: number | null;
  waveform_peaks?: number[] | null;
  reply_to_id: string | null;
  pinned_at?: string | null;
  pinned_by?: string | null;
  forwarded_from_id?: string | null;
  forwarded_from_name?: string | null;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
  sender?: Profile;
  reply_to?: Message | null;
  reactions?: MessageReaction[];
  reads?: MessageRead[];
}

export interface VoiceParticipant {
  conversation_id: string;
  user_id: string;
  channel_id?: string | null;
  is_muted: boolean;
  is_deafened: boolean;
  joined_at: string;
  profile?: Profile;
  is_speaking?: boolean;
  is_screen_sharing?: boolean;
  connection_state?: 'connecting' | 'connected' | 'reconnecting';
}

export type NotificationType =
  | 'dm_message'
  | 'friend_request'
  | 'friend_accepted'
  | 'group_invite'
  | 'mention'
  | 'group_role'
  | 'voice_started'
  | 'system'
  | 'gift_received';

export interface NotificationMetadata {
  group_id?: string;
  group_name?: string;
  group_icon_url?: string | null;
  group_member_count?: number;
  inviter_id?: string;
  inviter_name?: string;
  inviter_avatar_url?: string | null;
  invite_token?: string;
  conversation_id?: string;
  channel_id?: string | null;
  message_id?: string;
  call_id?: string;
  status?: string;
  [key: string]: unknown;
}

export interface AppNotification {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  entity_id: string | null;
  metadata?: NotificationMetadata | null;
  is_read: boolean;
  created_at: string;
  actor?: Profile;
}

export interface InvitePreviewPayload {
  valid: boolean;
  status:
    | 'valid'
    | 'revoked'
    | 'expired'
    | 'exhausted'
    | 'not_found'
    | 'already_member'
    | 'banned'
    | 'invalid'
    | 'error';
  error?: string;
  invite?: {
    token: string;
    expires_at: string | null;
    max_uses: number | null;
    uses_count: number;
  };
  inviter?: {
    display_name: string;
    avatar_url: string | null;
  } | null;
  group?: {
    id: string;
    name: string;
    description: string;
    icon_url: string | null;
    banner_url: string | null;
    icon_emoji?: string | null;
    accent_color?: string | null;
    category?: string;
    is_verified?: boolean;
    is_public?: boolean;
    require_approval?: boolean;
    server_tag?: string | null;
    member_count: number;
  };
}

export interface CallSessionRecord {
  id: string;
  caller_id: string;
  callee_id: string;
  conversation_id?: string | null;
  call_type: 'voice' | 'video';
  status: 'ringing' | 'accepted' | 'declined' | 'cancelled' | 'missed' | 'ended';
  created_at: string;
  answered_at?: string | null;
  ended_at?: string | null;
  metadata?: Record<string, unknown>;
  caller?: Pick<Profile, 'id' | 'display_name' | 'username' | 'avatar_url'> | null;
}

export interface GamingEvent {
  id: string;
  title: string;
  game_title: string;
  description: string;
  starts_at: string;
  organizer_id: string;
  banner_url: string | null;
  created_at: string;
  organizer?: Profile;
}

export interface TeamRecruitment {
  id: string;
  title: string;
  game_title: string;
  roles_needed: string;
  rank_requirement: string;
  region: string;
  author_id: string;
  created_at: string;
  author?: Profile;
}

export interface CommunityAnnouncement {
  id: string;
  title: string;
  body: string;
  author_id: string;
  created_at: string;
  author?: Profile;
}

export interface MotionPreferences {
  reducedMotion: boolean;
  redGlowBorders: boolean;
  soundEffects: boolean;
}

export type DailyTaskStatus = 'pending' | 'completed' | 'claimed' | 'expired';

export interface DailyTaskRecord {
  id: string;
  user_id: string;
  task_date: string;
  task_index: number;
  task_type: 'rewarded_video';
  title: string;
  description: string;
  reward_coins: number;
  provider: string;
  placement_id: string;
  status: DailyTaskStatus;
  expires_at: string;
  completed_at: string | null;
  claimed_at: string | null;
  ad_session_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyTaskCompletionRecord {
  id: string;
  task_id: string;
  user_id: string;
  task_date: string;
  reward_coins: number;
  ad_session_id: string | null;
  transaction_id: string | null;
  idempotency_key: string;
  completed_at: string;
  claimed_at: string;
}

export interface CoinTransactionRecord {
  id: string;
  user_id: string;
  amount: number;
  balance_before: number;
  balance_after: number;
  tx_type:
    | 'rewarded_ad'
    | 'daily_task'
    | 'shop_purchase'
    | 'shop_gift'
    | 'daily_bonus'
    | 'admin_adjustment'
    | 'refund';
  source_type: string;
  source_id: string | null;
  idempotency_key: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface UnityRewardedAdsStatus {
  provider: 'unity_ads';
  androidGameId: string;
  rewardedPlacementId: string;
  orgCoreId: string;
  testMode: boolean;
  liveMonetizationEnabled: boolean;
  s2sConfigured: boolean;
  statsApiConfigured: boolean;
  supportsPause: boolean;
  requiresNativeAndroid: boolean;
}

export interface DailyLoginRewardState {
  rewardCoins: number;
  utcDate: string;
  lastClaimAt: string | null;
  claimedToday: boolean;
  canClaim: boolean;
  nextClaimAt: string;
  remainingMs: number;
}

export interface CoinCenterStatePayload {
  balance: number;
  karachiDate: string;
  nextResetAt: string;
  isAccountCreationDay: boolean;
  dailyQuota: number;
  tasks: DailyTaskRecord[];
  claimedHistory: DailyTaskCompletionRecord[];
  transactions: CoinTransactionRecord[];
  unityAds: UnityRewardedAdsStatus;
  migration032Applied: boolean;
  dailyLogin?: DailyLoginRewardState;
}

export interface CoinLeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  equippedDecorationId: string | null;
  coins: number;
  isCurrentUser: boolean;
}

export interface CoinLeaderboardPayload {
  entries: CoinLeaderboardEntry[];
  myPosition: CoinLeaderboardEntry;
  totalRanked: number;
  updatedAt: string;
}

export interface ChatStreakCalendarDay {
  date: string;
  iSent: boolean;
  peerSent: boolean;
  qualified: boolean;
  streakAfterDay: number | null;
}

export interface ChatStreakState {
  conversationId: string;
  currentStreak: number;
  bestStreak: number;
  lastQualifiedDate: string | null;
  streakStartedDate: string | null;
  isPurple: boolean;
  status: 'active' | 'pending_today' | 'broken' | 'inactive';
  todayDate: string;
  iSentToday: boolean;
  peerSentToday: boolean;
  qualifiedToday: boolean;
  historyDays: ChatStreakCalendarDay[];
  updatedAt: string;
}

