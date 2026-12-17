-- ============================================================================
-- FLICK CHAT: Migration 010 — Date of Birth & Hardened Auth Profile Fields
--
-- Non-destructive migration:
--   1. Adds `date_of_birth` column to `public.profiles` if missing.
--   2. Enforces valid past date range (>= 1900-01-01 and <= current_date).
--   3. Preserves strict privacy: `date_of_birth` is readable/editable ONLY by
--      the owning user via `public.profiles` and NEVER exposed in `profiles_public`.
-- ============================================================================

alter table public.profiles add column if not exists date_of_birth date;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_date_of_birth_range'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_date_of_birth_range
      check (
        date_of_birth is null
        or (date_of_birth >= date '1900-01-01' and date_of_birth <= current_date)
      );
  end if;
end $$;

notify pgrst, 'reload schema';
