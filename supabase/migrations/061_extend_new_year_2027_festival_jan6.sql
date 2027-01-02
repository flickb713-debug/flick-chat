-- Migration 061: Extend Flick Chat New Year 2027 Festival end date from Jan 3 to Jan 6, 2027
-- Safe, idempotent migration: preserves any custom Owner-set end dates while updating the Jan 3 default.

ALTER TABLE IF EXISTS public.new_year_festival_config
  ALTER COLUMN end_date SET DEFAULT '2027-01-06T23:59:59.999Z';

UPDATE public.new_year_festival_config
SET
  end_date = '2027-01-06T23:59:59.999Z',
  updated_at = now()
WHERE id = 'ny_2027'
  AND end_date = '2027-01-03T23:59:59.999Z';

NOTIFY pgrst, 'reload schema';
