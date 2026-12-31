-- Migration 051: Server Tag Custom Size Configuration
-- Adds nullable JSONB column on public.conversations to store persisted Server Tag
-- preset/custom sizing (Small, Medium, Large, scale %, width, height, icon size,
-- text size, horizontal padding, and vertical padding).
--
-- Idempotent & safe to re-run. Preserves all existing data and RLS policies.

alter table public.conversations
  add column if not exists server_tag_size_config jsonb null;

comment on column public.conversations.server_tag_size_config is
  'Optional clamped Server Tag size config: { preset, scale, width, height, iconSize, textSize, paddingX, paddingY }';

-- Force PostgREST schema cache reload so the new column is immediately visible to the API.
notify pgrst, 'reload schema';
