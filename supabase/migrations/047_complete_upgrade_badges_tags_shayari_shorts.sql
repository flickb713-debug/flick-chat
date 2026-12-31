-- 047_complete_upgrade_badges_tags_shayari_shorts.sql
-- Idempotent, non-destructive upgrade for:
--   1. Per-user custom tag background/text color overrides (preserving template defaults)
--   2. Tag assignment notification & congratulations popup tracking
--   3. Official Badges (owner-assigned only) & Server Badges (server-scoped)
--   4. Shayari & Shorts dedicated content tables (strictly separated from chat messages)
--   5. Performance indexes for fast Android APK startup and pagination
--   6. Security-invoker public.profiles_public view (zero private fields)

begin;

-- 1. Safe profile columns (idempotent across older DB snapshots)
alter table public.profiles
  add column if not exists equipped_decoration_id text,
  add column if not exists equipped_profile_effect_id text,
  add column if not exists is_staff boolean not null default false,
  add column if not exists staff_badge_label text,
  add column if not exists display_tag_type text default 'none',
  add column if not exists display_tag_label text,
  add column if not exists display_tag_bg text,
  add column if not exists display_tag_color text,
  add column if not exists display_tag_icon text,
  add column if not exists display_tag_show_icon boolean not null default true,
  add column if not exists display_tag_color_mode text not null default 'default',
  add column if not exists display_tag_preset_id uuid,
  add column if not exists display_tag_custom_bg text,
  add column if not exists display_tag_custom_text text,
  add column if not exists equipped_official_badge_id uuid,
  add column if not exists equipped_server_badge_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_display_tag_color_mode_check'
  ) then
    alter table public.profiles
      add constraint profiles_display_tag_color_mode_check
      check (display_tag_color_mode in ('default', 'custom'));
  end if;
end $$;

-- 2. Tag assignment events (powers one-time CONGRATULATIONS popup + deep link)
create table if not exists public.tag_assignment_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  tag_type text not null,
  tag_label text not null,
  bg_color text not null,
  text_color text not null,
  icon_key text,
  show_icon boolean not null default true,
  color_mode text not null default 'default' check (color_mode in ('default', 'custom')),
  notification_id uuid,
  idempotency_key text unique,
  popup_dismissed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_tag_assignment_events_user_pending
  on public.tag_assignment_events(user_id, created_at desc)
  where popup_dismissed_at is null;

alter table public.tag_assignment_events enable row level security;

drop policy if exists tag_assignment_events_select_own on public.tag_assignment_events;
create policy tag_assignment_events_select_own
  on public.tag_assignment_events for select
  to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists tag_assignment_events_update_own on public.tag_assignment_events;
create policy tag_assignment_events_update_own
  on public.tag_assignment_events for update
  to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

-- 3. Official Badges (owner-assigned only — users can read & equip their owned badges)
create table if not exists public.official_badges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  icon_key text not null default 'badge-check',
  bg_color text not null default '#FFFFFF',
  text_color text not null default '#0B0B0B',
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_official_badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  badge_id uuid not null references public.official_badges(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  unique (user_id, badge_id)
);

create index if not exists idx_user_official_badges_user
  on public.user_official_badges(user_id, assigned_at desc);

alter table public.official_badges enable row level security;
alter table public.user_official_badges enable row level security;

drop policy if exists official_badges_select_all on public.official_badges;
create policy official_badges_select_all
  on public.official_badges for select
  to authenticated
  using (is_active = true);

drop policy if exists user_official_badges_select_all on public.user_official_badges;
create policy user_official_badges_select_all
  on public.user_official_badges for select
  to authenticated
  using (true);

-- Seed core Official Badge catalog definitions (does NOT auto-assign to any user)
insert into public.official_badges (slug, name, description, icon_key, bg_color, text_color)
values
  ('verified_creator', 'Verified Creator', 'Awarded by FLICK CHAT to verified creators.', 'badge-check', '#0EA5E9', '#FFFFFF'),
  ('official_partner', 'Official Partner', 'Recognized official FLICK CHAT partner.', 'award', '#EAB308', '#0B0B0B'),
  ('early_supporter', 'Early Supporter', 'Honors early FLICK CHAT community members.', 'sparkles', '#FFFFFF', '#0B0B0B'),
  ('flick_staff', 'FLICK Staff', 'Official FLICK CHAT team member.', 'shield-check', '#16A34A', '#FFFFFF'),
  ('bug_hunter', 'Security Hunter', 'Recognized for responsible security reporting.', 'shield', '#7C3AED', '#FFFFFF')
on conflict (slug) do nothing;

-- 4. Server Badges (scoped strictly per conversation/server)
create table if not exists public.server_badges (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null,
  description text not null default '',
  icon_key text not null default 'star',
  bg_color text not null default '#2563EB',
  text_color text not null default '#FFFFFF',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_server_badges (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  badge_id uuid not null references public.server_badges(id) on delete cascade,
  awarded_by uuid references public.profiles(id) on delete set null,
  awarded_at timestamptz not null default now(),
  unique (user_id, badge_id)
);

create index if not exists idx_server_badges_conv
  on public.server_badges(conversation_id, created_at desc);
create index if not exists idx_user_server_badges_user
  on public.user_server_badges(user_id, awarded_at desc);

alter table public.server_badges enable row level security;
alter table public.user_server_badges enable row level security;

drop policy if exists server_badges_select_all on public.server_badges;
create policy server_badges_select_all
  on public.server_badges for select
  to authenticated
  using (true);

drop policy if exists user_server_badges_select_all on public.user_server_badges;
create policy user_server_badges_select_all
  on public.user_server_badges for select
  to authenticated
  using (true);

-- 5. Community Expressions animation flag
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'community_expressions'
  ) then
    alter table public.community_expressions
      add column if not exists is_animated boolean not null default false,
      add column if not exists mime_type text;
    create index if not exists idx_community_expressions_conv_kind
      on public.community_expressions(conversation_id, kind, created_at desc);
  end if;
end $$;

-- 6. Shayari Content System (strictly separate from chat messages & Shorts)
create table if not exists public.shayari_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text,
  content text not null check (char_length(content) between 3 and 2000),
  category text not null default 'General',
  language text not null default 'English',
  likes_count integer not null default 0,
  comments_count integer not null default 0,
  shares_count integer not null default 0,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shayari_likes (
  shayari_id uuid not null references public.shayari_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (shayari_id, user_id)
);

create table if not exists public.shayari_comments (
  id uuid primary key default gen_random_uuid(),
  shayari_id uuid not null references public.shayari_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 600),
  is_deleted boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.shayari_reports (
  id uuid primary key default gen_random_uuid(),
  shayari_id uuid not null references public.shayari_posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_shayari_posts_created
  on public.shayari_posts(created_at desc) where is_deleted = false;
create index if not exists idx_shayari_comments_post
  on public.shayari_comments(shayari_id, created_at asc) where is_deleted = false;

alter table public.shayari_posts enable row level security;
alter table public.shayari_likes enable row level security;
alter table public.shayari_comments enable row level security;
alter table public.shayari_reports enable row level security;

drop policy if exists shayari_posts_select_public on public.shayari_posts;
create policy shayari_posts_select_public
  on public.shayari_posts for select to authenticated
  using (is_deleted = false);

drop policy if exists shayari_posts_insert_own on public.shayari_posts;
create policy shayari_posts_insert_own
  on public.shayari_posts for insert to authenticated
  with check (author_id = public.get_my_profile_id());

drop policy if exists shayari_posts_update_own on public.shayari_posts;
create policy shayari_posts_update_own
  on public.shayari_posts for update to authenticated
  using (author_id = public.get_my_profile_id())
  with check (author_id = public.get_my_profile_id());

drop policy if exists shayari_likes_select_all on public.shayari_likes;
create policy shayari_likes_select_all
  on public.shayari_likes for select to authenticated using (true);

drop policy if exists shayari_likes_insert_own on public.shayari_likes;
create policy shayari_likes_insert_own
  on public.shayari_likes for insert to authenticated
  with check (user_id = public.get_my_profile_id());

drop policy if exists shayari_likes_delete_own on public.shayari_likes;
create policy shayari_likes_delete_own
  on public.shayari_likes for delete to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists shayari_comments_select_all on public.shayari_comments;
create policy shayari_comments_select_all
  on public.shayari_comments for select to authenticated
  using (is_deleted = false);

drop policy if exists shayari_comments_insert_own on public.shayari_comments;
create policy shayari_comments_insert_own
  on public.shayari_comments for insert to authenticated
  with check (author_id = public.get_my_profile_id());

drop policy if exists shayari_reports_insert_own on public.shayari_reports;
create policy shayari_reports_insert_own
  on public.shayari_reports for insert to authenticated
  with check (reporter_id = public.get_my_profile_id());

-- 7. Shorts Video Content System (strictly separate from chat messages & Shayari)
create table if not exists public.shorts_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  video_url text not null,
  thumbnail_url text,
  mime_type text not null default 'video/mp4',
  file_size bigint not null default 0,
  duration_seconds integer,
  views_count integer not null default 0,
  likes_count integer not null default 0,
  comments_count integer not null default 0,
  shares_count integer not null default 0,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shorts_likes (
  short_id uuid not null references public.shorts_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (short_id, user_id)
);

create table if not exists public.shorts_comments (
  id uuid primary key default gen_random_uuid(),
  short_id uuid not null references public.shorts_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 600),
  is_deleted boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.shorts_reports (
  id uuid primary key default gen_random_uuid(),
  short_id uuid not null references public.shorts_posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_shorts_posts_created
  on public.shorts_posts(created_at desc) where is_deleted = false;
create index if not exists idx_shorts_comments_post
  on public.shorts_comments(short_id, created_at asc) where is_deleted = false;

alter table public.shorts_posts enable row level security;
alter table public.shorts_likes enable row level security;
alter table public.shorts_comments enable row level security;
alter table public.shorts_reports enable row level security;

drop policy if exists shorts_posts_select_public on public.shorts_posts;
create policy shorts_posts_select_public
  on public.shorts_posts for select to authenticated
  using (is_deleted = false);

drop policy if exists shorts_posts_insert_own on public.shorts_posts;
create policy shorts_posts_insert_own
  on public.shorts_posts for insert to authenticated
  with check (author_id = public.get_my_profile_id());

drop policy if exists shorts_posts_update_own on public.shorts_posts;
create policy shorts_posts_update_own
  on public.shorts_posts for update to authenticated
  using (author_id = public.get_my_profile_id())
  with check (author_id = public.get_my_profile_id());

drop policy if exists shorts_likes_select_all on public.shorts_likes;
create policy shorts_likes_select_all
  on public.shorts_likes for select to authenticated using (true);

drop policy if exists shorts_likes_insert_own on public.shorts_likes;
create policy shorts_likes_insert_own
  on public.shorts_likes for insert to authenticated
  with check (user_id = public.get_my_profile_id());

drop policy if exists shorts_likes_delete_own on public.shorts_likes;
create policy shorts_likes_delete_own
  on public.shorts_likes for delete to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists shorts_comments_select_all on public.shorts_comments;
create policy shorts_comments_select_all
  on public.shorts_comments for select to authenticated
  using (is_deleted = false);

drop policy if exists shorts_comments_insert_own on public.shorts_comments;
create policy shorts_comments_insert_own
  on public.shorts_comments for insert to authenticated
  with check (author_id = public.get_my_profile_id());

drop policy if exists shorts_reports_insert_own on public.shorts_reports;
create policy shorts_reports_insert_own
  on public.shorts_reports for insert to authenticated
  with check (reporter_id = public.get_my_profile_id());

-- 8. Core Performance Indexes (safe existence checks)
create index if not exists idx_messages_conv_created_desc
  on public.messages(conversation_id, created_at desc);
create index if not exists idx_conversation_members_user_conv
  on public.conversation_members(user_id, conversation_id);

-- 9. Recreate security-invoker public.profiles_public view (no email/private columns)
drop view if exists public.profiles_public;
create view public.profiles_public
with (security_barrier = true, security_invoker = true) as
select
  p.id,
  p.username,
  p.display_name,
  p.avatar_url,
  p.bio,
  p.status,
  p.show_online_status,
  p.privacy_profile,
  p.equipped_decoration_id,
  p.equipped_profile_effect_id,
  coalesce(p.is_staff, false) as is_staff,
  p.staff_badge_label,
  coalesce(p.display_tag_type, 'none') as display_tag_type,
  p.display_tag_label,
  p.display_tag_bg,
  p.display_tag_color,
  p.display_tag_icon,
  coalesce(p.display_tag_show_icon, true) as display_tag_show_icon,
  coalesce(p.display_tag_color_mode, 'default') as display_tag_color_mode,
  p.display_tag_preset_id,
  p.display_tag_custom_bg,
  p.display_tag_custom_text,
  p.equipped_official_badge_id,
  p.equipped_server_badge_id,
  p.created_at
from public.profiles p;

revoke all on public.profiles_public from public, anon;
grant select on public.profiles_public to authenticated;

-- 10. Service role grants
grant all on public.tag_assignment_events to service_role;
grant all on public.official_badges to service_role;
grant all on public.user_official_badges to service_role;
grant all on public.server_badges to service_role;
grant all on public.user_server_badges to service_role;
grant all on public.shayari_posts to service_role;
grant all on public.shayari_likes to service_role;
grant all on public.shayari_comments to service_role;
grant all on public.shayari_reports to service_role;
grant all on public.shorts_posts to service_role;
grant all on public.shorts_likes to service_role;
grant all on public.shorts_comments to service_role;
grant all on public.shorts_reports to service_role;

notify pgrst, 'reload schema';

commit;
