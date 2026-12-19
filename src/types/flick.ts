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
  | 'file'
  | 'announcement'
  | 'system';

export type GroupPermissionKey =
  | 'manage_messages'
  | 'delete_messages'
  | 'pin_messages'
  | 'manage_members'
  | 'invite_members'
  | 'kick_members'
  | 'ban_members'
  | 'manage_channels'
  | 'manage_roles'
  | 'edit_group_info'
  | 'manage_group_settings'
  | 'manage_announcements'
  | 'view_audit_log'
  | 'mute_members';

export type GroupPermissions = Record<GroupPermissionKey, boolean>;

export type GroupChannelType =
  | 'general'
  | 'text'
  | 'announcement'
  | 'media'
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
  status: UserStatus;
  favorite_games: string[];
  privacy_profile: PrivacyVisibility;
  show_online_status: boolean;
  notification_prefs: NotificationPrefs;
  push_token?: string | null;
  app_role?: 'user' | 'admin';
  coins?: number;
  shards?: number;
  equipped_decoration_id?: string | null;
  equipped_profile_effect_id?: string | null;
  last_coin_claim_at?: string | null;
  last_seen_at: string;
  created_at: string;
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
  color: string;
  position: number;
  is_system: boolean;
  permissions: GroupPermissions;
  created_at: string;
}

export interface GroupChannel {
  id: string;
  conversation_id: string;
  name: string;
  slug: string;
  description: string;
  channel_type: GroupChannelType;
  position: number;
  is_private: boolean;
  allowed_roles: string[];
  is_readonly: boolean;
  unread_count?: number;
  created_at: string;
  updated_at: string;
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

export interface GroupReport {
  id: string;
  reporter_id: string;
  conversation_id?: string | null;
  target_user_id: string | null;
  target_message_id: string | null;
  reason: string;
  status: 'open' | 'reviewed' | 'resolved';
  resolution_note?: string | null;
  resolved_by?: string | null;
  created_at: string;
  reporter?: Profile;
  target_user?: Profile;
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

export interface ConversationMember {
  conversation_id: string;
  user_id: string;
  role: GroupRole;
  custom_role_id?: string | null;
  custom_role?: GroupRoleDef | null;
  joined_at: string;
  last_read_at: string;
  muted: boolean;
  muted_until?: string | null;
  muted_reason?: string | null;
  notify_level?: 'all' | 'mentions' | 'mute';
  can_post_announcements?: boolean;
  profile?: Profile;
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
  channels: GroupChannel[];
  invites: GroupInvite[];
  bans: GroupBan[];
  joinRequests: GroupJoinRequest[];
  reports: GroupReport[];
  auditLogs: GroupAuditLog[];
  migration009Applied: boolean;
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
  is_muted: boolean;
  is_deafened: boolean;
  joined_at: string;
  profile?: Profile;
  is_speaking?: boolean;
}

export type NotificationType =
  | 'dm_message'
  | 'friend_request'
  | 'friend_accepted'
  | 'group_invite'
  | 'mention'
  | 'group_role'
  | 'voice_started'
  | 'system';

export interface AppNotification {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  entity_id: string | null;
  is_read: boolean;
  created_at: string;
  actor?: Profile;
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
