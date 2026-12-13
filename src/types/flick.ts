export type MainTab = 'home' | 'notification' | 'profile';
export type HomeSection = 'friends' | 'chats' | 'groups' | 'discover';
export type UserStatus = 'online' | 'away' | 'dnd' | 'offline';
export type GenderOption = 'male' | 'female' | 'prefer_not_to_say';
export type PrivacyVisibility = 'public' | 'friends' | 'private';
export type GroupRole = 'owner' | 'admin' | 'moderator' | 'member';
export type MessageType = 'text' | 'image' | 'video' | 'voice' | 'announcement' | 'system';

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
  flick_id: string;
  display_name: string;
  avatar_url: string | null;
  banner_url: string | null;
  bio: string;
  gender: GenderOption;
  status: UserStatus;
  favorite_games: string[];
  privacy_profile: PrivacyVisibility;
  show_online_status: boolean;
  notification_prefs: NotificationPrefs;
  push_token?: string | null;
  app_role?: 'user' | 'admin';
  last_seen_at: string;
  created_at: string;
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

export interface ConversationMember {
  conversation_id: string;
  user_id: string;
  role: GroupRole;
  joined_at: string;
  last_read_at: string;
  muted: boolean;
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
  created_by: string | null;
  created_at: string;
  updated_at: string;
  members?: ConversationMember[];
  peer?: Profile;
  last_message?: Message | null;
  unread_count?: number;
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
  sender_id: string;
  content: string;
  message_type: MessageType;
  attachment_url: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  duration_seconds?: number | null;
  reply_to_id: string | null;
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
