-- ============================================================
-- meal_entries — one row per planned meal (app flag af_meals_v2)
--
-- NOT YET RUN. Paste into Supabase Dashboard -> SQL Editor and run.
-- Safe to re-run: every step is "if not exists" / "or replace" /
-- "on conflict do nothing".
--
-- Why: meals live inside households.data (keys "meals" / "nextWeekMeals",
-- one object per week). Two devices editing the same day in the same window
-- lose one edit. Here each meal is its own row, so adding or changing one
-- never rewrites another.
--
-- Row id is deterministic: household_id || ':' || meal_date || ':' || slot.
-- One cell = one row: two devices writing the same meal converge on one row
-- (last write wins for that meal only), and the backfill can't duplicate.
--
-- Schema notes (July security audit): household_id is TEXT, same as
-- households.id and household_members.household_id — no casts anywhere.
-- Legacy households.data meals are NOT modified by anything in this file.
-- ============================================================
-- 1. Table
create table if not exists public.meal_entries (
  id           text primary key,
  household_id text not null references public.households(id) on delete cascade,
  meal_date    date not null,
  slot         text not null check (slot in ('breakfast','lunch','dinner','notes')),
  text         text not null default '',
  recipe_id    text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_by   uuid default auth.uid(),
  constraint meal_entries_cell_unique unique (household_id, meal_date, slot)
);
create index if not exists meal_entries_household_date_idx on public.meal_entries (household_id, meal_date);
-- 2. RLS — household members only (same membership rule as households_member_access)
alter table public.meal_entries enable row level security;
drop policy if exists "meal_entries_member_select" on public.meal_entries;
create policy "meal_entries_member_select" on public.meal_entries
  for select using (household_id in (select household_id from public.household_members where user_id = auth.uid()));
drop policy if exists "meal_entries_member_insert" on public.meal_entries;
create policy "meal_entries_member_insert" on public.meal_entries
  for insert with check (household_id in (select household_id from public.household_members where user_id = auth.uid()));
drop policy if exists "meal_entries_member_update" on public.meal_entries;
create policy "meal_entries_member_update" on public.meal_entries
  for update using (household_id in (select household_id from public.household_members where user_id = auth.uid()))
  with check (household_id in (select household_id from public.household_members where user_id = auth.uid()));
drop policy if exists "meal_entries_member_delete" on public.meal_entries;
create policy "meal_entries_member_delete" on public.meal_entries
  for delete using (household_id in (select household_id from public.household_members where user_id = auth.uid()));
-- 3. RPCs — same pattern as shopping_add_item: SECURITY DEFINER, fixed
--    search_path, and the membership check inside the write itself.
-- meal_add_entry: insert only; if the meal already exists, do nothing
-- (used by the backfill — never overwrites a meal planned since).
CREATE OR REPLACE FUNCTION public.meal_add_entry(p_household_id text, p_meal_date date, p_slot text, p_text text, p_recipe_id text)
 RETURNS SETOF meal_entries
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $FIX$ insert into public.meal_entries (id, household_id, meal_date, slot, text, recipe_id, created_by, updated_by, created_at, updated_at) select p_household_id || ':' || to_char(p_meal_date, 'YYYY-MM-DD') || ':' || p_slot, p_household_id, p_meal_date, p_slot, coalesce(p_text, ''), nullif(p_recipe_id, ''), auth.uid(), auth.uid(), now(), now() where exists (select 1 from public.household_members where household_id = p_household_id and user_id = auth.uid()) on conflict (id) do nothing returning *; $FIX$;
-- meal_set_entry: add or change one meal (the normal edit).
CREATE OR REPLACE FUNCTION public.meal_set_entry(p_household_id text, p_meal_date date, p_slot text, p_text text, p_recipe_id text)
 RETURNS SETOF meal_entries
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $FIX$ insert into public.meal_entries (id, household_id, meal_date, slot, text, recipe_id, created_by, updated_by, created_at, updated_at) select p_household_id || ':' || to_char(p_meal_date, 'YYYY-MM-DD') || ':' || p_slot, p_household_id, p_meal_date, p_slot, coalesce(p_text, ''), nullif(p_recipe_id, ''), auth.uid(), auth.uid(), now(), now() where exists (select 1 from public.household_members where household_id = p_household_id and user_id = auth.uid()) on conflict (id) do update set text = excluded.text, recipe_id = excluded.recipe_id, updated_by = auth.uid(), updated_at = now() returning *; $FIX$;
-- meal_delete_entry: remove one meal.
CREATE OR REPLACE FUNCTION public.meal_delete_entry(p_household_id text, p_meal_date date, p_slot text)
 RETURNS SETOF meal_entries
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $FIX$ delete from public.meal_entries where id = p_household_id || ':' || to_char(p_meal_date, 'YYYY-MM-DD') || ':' || p_slot and household_id = p_household_id and exists (select 1 from public.household_members where household_id = p_household_id and user_id = auth.uid()) returning *; $FIX$;
revoke execute on function public.meal_add_entry(text, date, text, text, text) from public, anon;
revoke execute on function public.meal_set_entry(text, date, text, text, text) from public, anon;
revoke execute on function public.meal_delete_entry(text, date, text) from public, anon;
grant execute on function public.meal_add_entry(text, date, text, text, text) to authenticated;
grant execute on function public.meal_set_entry(text, date, text, text, text) to authenticated;
grant execute on function public.meal_delete_entry(text, date, text) to authenticated;
-- 4. Realtime: publication + REPLICA IDENTITY FULL (so DELETE events carry the whole row)
alter table public.meal_entries replica identity full;
DO $FIX$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'meal_entries') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.meal_entries; END IF; END $FIX$;
-- 5. One-time backfill from households.data -> rows. Idempotent: the
--    deterministic id + "on conflict do nothing" means re-running adds
--    nothing, and a meal already planned on the new path is never touched.
--    "meals" is the week starting data->>'mealsWeekOf' (a Sunday,
--    YYYY-MM-DD); "nextWeekMeals" is the week after. households.data is
--    only READ here.
insert into public.meal_entries (id, household_id, meal_date, slot, text, created_at, updated_at)
select h.id || ':' || to_char(d.meal_date, 'YYYY-MM-DD') || ':' || s.slot, h.id, d.meal_date, s.slot, btrim(d.day_obj ->> s.slot), now(), now()
from public.households h
cross join lateral (
  select ((h.data ->> 'mealsWeekOf')::date + (array_position(array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'], e.key) - 1) + w.week_offset) as meal_date, e.value as day_obj
  from (values ('meals', 0), ('nextWeekMeals', 7)) as w(src_key, week_offset)
  cross join lateral jsonb_each(case when jsonb_typeof(h.data -> w.src_key) = 'object' then h.data -> w.src_key else '{}'::jsonb end) as e(key, value)
  where e.key = any(array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])
    and jsonb_typeof(e.value) = 'object'
) d
cross join (values ('breakfast'), ('lunch'), ('dinner'), ('notes')) as s(slot)
where (h.data ->> 'mealsWeekOf') ~ '^\d{4}-\d{2}-\d{2}$'
  and jsonb_typeof(d.day_obj -> s.slot) = 'string'
  and btrim(d.day_obj ->> s.slot) <> ''
on conflict (id) do nothing;
-- 6. Checks (read-only) — run after:
-- select count(*) from public.meal_entries;
-- select household_id, count(*) from public.meal_entries group by 1 order by 2 desc;
-- select tablename from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'meal_entries';
-- select relreplident from pg_class where relname = 'meal_entries';   -- 'f' = FULL
-- select polname from pg_policy where polrelid = 'public.meal_entries'::regclass;
