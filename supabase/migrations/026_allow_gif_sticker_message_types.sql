-- Migration 026: Allow 'gif' and 'sticker' in public.messages.message_type
-- Idempotent and non-destructive. Preserves all existing messages and RLS policies.

do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname
    from pg_constraint
    where conrelid = 'public.messages'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%message_type%'
  loop
    execute format('alter table public.messages drop constraint if exists %I', con_rec.conname);
  end loop;
end $$;

alter table public.messages
  add constraint messages_message_type_check
  check (
    message_type in (
      'text',
      'image',
      'video',
      'voice',
      'file',
      'gif',
      'sticker',
      'announcement',
      'system'
    )
  );
