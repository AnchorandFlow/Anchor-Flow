-- ============================================================
-- household_backups: tiered retention + shrink guard + restore
--
-- NOT YET RUN ON LIVE. Paste into Supabase Dashboard -> SQL Editor and run
-- only after sign-off. Safe to re-run: "if not exists" / "or replace" /
-- "drop ... if exists" throughout.
--
-- Guarantees:
--   * One transaction (begin ... commit): if any statement fails, nothing
--     in this file takes effect.
--   * Existing backup rows are never deleted or changed: they are labelled
--     tier 'legacy' and pruning never touches that tier. Their data is not
--     modified. Clear them by hand later if you want the space back.
--   * A backup can never block a household save: the whole trigger body
--     catches any error, logs a warning and lets the save go through (a
--     failed backup is skipped; nothing it half-wrote is kept).
--   * households.data is never modified except by af_restore_key, which you
--     run by hand.
--
-- Why: the old trigger kept only the 5 newest saves per household, and every
-- sync is a save — the Dec 9 meals wipe had rolled out of the backups within
-- minutes. This keeps, per household:
--   recent  the last 20 saves
--   daily   the first save of each day, for 30 days
--   weekly  the first save of each week, for 12 weeks
--   guard   the version from just BEFORE a save that emptied (or mostly
--           emptied) a watched key, for 30 days, plus a row in
--           household_guard_log. The save itself is never blocked.
-- "Day" / "week" use the household's own time zone (familyProfile.timezone)
-- when it is a valid name, else UTC. Weeks start Monday (Postgres default).
-- A watched key counts as "mostly emptied" when it had at least 3 filled-in
-- text values and the save left fewer than half of them.
--
-- Schema notes: household_id is TEXT, same as households.id — no casts on ids.
-- ============================================================
begin;
-- 1. Columns + guard log
-- Existing rows get 'legacy' (the column's value at the moment it is added);
-- new rows default to 'recent'. Re-running skips the add, so rows are never
-- relabelled.
alter table public.household_backups add column if not exists tier text not null default 'legacy';
alter table public.household_backups alter column tier set default 'recent';
alter table public.household_backups add column if not exists guard_keys text[];
alter table public.household_backups drop constraint if exists household_backups_tier_check;
alter table public.household_backups add constraint household_backups_tier_check check (tier in ('legacy','recent','daily','weekly','guard'));
create index if not exists household_backups_household_tier_idx on public.household_backups (household_id, tier, created_at desc);
create table if not exists public.household_guard_log (
  id bigserial primary key,
  household_id text not null references public.households(id) on delete cascade,
  backup_id uuid references public.household_backups(id) on delete set null,
  key text not null,
  old_count integer not null,
  new_count integer not null,
  created_at timestamptz not null default now()
);
create index if not exists household_guard_log_household_idx on public.household_guard_log (household_id, created_at desc);
alter table public.household_guard_log enable row level security;
-- No client policies: service role / SQL editor only, like household_backups.
-- 2. Content count: how many filled-in text values a key holds. Keys that
--    start with "_" (sync stamps such as meals' _at / _wk) are ignored, so an
--    empty meals week counts 0 even though every day still has a stamp.
create or replace function public.af_content_count(j jsonb) returns integer
language plpgsql immutable
set search_path to 'public'
as $FIX$
declare
  n integer := 0;
  k text;
  v jsonb;
begin
  if j is null then return 0; end if;
  case jsonb_typeof(j)
    when 'string' then
      if btrim(j #>> '{}') <> '' then return 1; end if;
      return 0;
    when 'object' then
      for k, v in select * from jsonb_each(j) loop
        if left(k, 1) <> '_' then n := n + public.af_content_count(v); end if;
      end loop;
      return n;
    when 'array' then
      for v in select * from jsonb_array_elements(j) loop
        n := n + public.af_content_count(v);
      end loop;
      return n;
    else
      return 0;
  end case;
end;
$FIX$;
-- 3. The trigger function (same name the existing triggers call).
create or replace function public.backup_household_data() returns trigger
language plpgsql security definer
set search_path to 'public'
as $FIX$
declare
  tz text := 'UTC';
  local_now timestamp;
  first_of_day boolean;
  first_of_week boolean;
  new_tier text;
  guard_id uuid;
  gkeys text[] := '{}';
  k text;
  oc integer;
  nc integer;
  watched text[] := array['meals','nextWeekMeals','monthMeals','exhale_buckets','lighthouse','tidepoolChildren','people','travel','celebrations'];
begin
  -- Everything below is inside one protected block: any error is logged as a
  -- warning and the save itself goes through untouched (see the end).
  begin
  begin
    tz := coalesce(nullif(new.data -> 'familyProfile' ->> 'timezone', ''), 'UTC');
    local_now := now() at time zone tz;
  exception when others then
    tz := 'UTC';
    local_now := now() at time zone 'UTC';
  end;
  -- Shrink guard: keep the version from before this save (never blocks it).
  if tg_op = 'UPDATE' then
    foreach k in array watched loop
      oc := public.af_content_count(old.data -> k);
      nc := public.af_content_count(new.data -> k);
      if oc >= 3 and nc * 2 < oc then
        gkeys := gkeys || k;
      end if;
    end loop;
    if coalesce(array_length(gkeys, 1), 0) > 0 then
      insert into public.household_backups (household_id, data, tier, guard_keys)
      values (old.id, old.data, 'guard', gkeys)
      returning id into guard_id;
      foreach k in array gkeys loop
        insert into public.household_guard_log (household_id, backup_id, key, old_count, new_count)
        values (old.id, guard_id, k, public.af_content_count(old.data -> k), public.af_content_count(new.data -> k));
      end loop;
      raise log 'household shrink guard: household % keys % (snapshot %)', old.id, gkeys, guard_id;
    end if;
  end if;
  -- Tier for this save: first of the week, else first of the day, else recent.
  select not exists (
    select 1 from public.household_backups b
    where b.household_id = new.id and b.tier = 'weekly'
      and (b.created_at at time zone tz) >= date_trunc('week', local_now)
  ) into first_of_week;
  select not exists (
    select 1 from public.household_backups b
    where b.household_id = new.id and b.tier in ('daily','weekly')
      and (b.created_at at time zone tz) >= date_trunc('day', local_now)
  ) into first_of_day;
  new_tier := case when first_of_week then 'weekly' when first_of_day then 'daily' else 'recent' end;
  insert into public.household_backups (household_id, data, tier)
  values (new.id, new.data, new_tier);
  -- Prune: keep the 20 newest saves, dailies 30 days, weeklies 12 weeks,
  -- guards 30 days. 'legacy' rows (from before this file) are never pruned.
  -- Everything else for this household goes.
  delete from public.household_backups b
  where b.household_id = new.id
    and b.tier <> 'legacy'
    and b.id not in (
      select r.id from public.household_backups r
      where r.household_id = new.id and r.tier not in ('guard','legacy')
      order by r.created_at desc
      limit 20
    )
    and not (b.tier in ('daily','weekly') and b.created_at > now() - interval '30 days')
    and not (b.tier = 'weekly' and b.created_at > now() - interval '12 weeks')
    and not (b.tier = 'guard' and b.created_at > now() - interval '30 days');
  exception when others then
    -- Never block the save: this block's own writes are rolled back, the
    -- household row is saved as normal.
    raise warning 'household backup skipped for %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return new;
end;
$FIX$;
-- The two existing triggers (insert, and update when data changed) already
-- call backup_household_data(); recreated here so this file stands alone.
drop trigger if exists trg_backup_household_data_insert on public.households;
create trigger trg_backup_household_data_insert
  after insert on public.households
  for each row
  execute function public.backup_household_data();
drop trigger if exists trg_backup_household_data_update on public.households;
create trigger trg_backup_household_data_update
  after update on public.households
  for each row
  when (new.data is distinct from old.data)
  execute function public.backup_household_data();
-- 4. Restore helpers — SQL editor / service role only (see docs/RESTORE.md).
-- af_list_snapshots: one household's snapshots, newest first, with counts.
create or replace function public.af_list_snapshots(p_household_id text)
returns table (backup_id uuid, saved_at timestamptz, tier text, guard_keys text[], meals integer, next_week_meals integer, month_meals integer, exhale_open integer, people integer, size_kb integer)
language sql stable security definer
set search_path to 'public'
as $FIX$
  select b.id, b.created_at, b.tier, b.guard_keys,
    public.af_content_count(b.data -> 'meals'),
    public.af_content_count(b.data -> 'nextWeekMeals'),
    public.af_content_count(b.data -> 'monthMeals'),
    (select count(*) from jsonb_array_elements(case when jsonb_typeof(b.data -> 'exhale_buckets' -> 'items') = 'array' then b.data -> 'exhale_buckets' -> 'items' else '[]'::jsonb end) i
      where coalesce(i ->> 'done', 'false') <> 'true' and coalesce(i ->> 'archived', 'false') <> 'true')::integer,
    (case when jsonb_typeof(b.data -> 'people') = 'array' then jsonb_array_length(b.data -> 'people') else 0 end),
    (pg_column_size(b.data) / 1024)::integer
  from public.household_backups b
  where b.household_id = p_household_id
  order by b.created_at desc;
$FIX$;
-- af_restore_key: put ONE key back from ONE snapshot. Everything else in the
-- household is left alone. The restore is itself a save, so it gets its own
-- backup row (and the version it replaces is kept that way too).
-- Meals keys are re-stamped so every device takes the restored week on its
-- next sync (each day gets a fresh edit time and the current week tag —
-- see mergeMeals in src/sync-core.js); restore meals within the same week.
create or replace function public.af_restore_key(p_backup_id uuid, p_key text)
returns text
language plpgsql security definer
set search_path to 'public'
as $FIX$
declare
  snap record;
  v jsonb;
  tz text := 'UTC';
  local_today date;
  sunday date;
  wk text;
  now_ms text;
  d text;
  out_v jsonb := '{}'::jsonb;
begin
  select household_id, data, created_at into snap from public.household_backups where id = p_backup_id;
  if not found then raise exception 'No snapshot with id %', p_backup_id; end if;
  if not (snap.data ? p_key) then raise exception 'Snapshot % has no key "%"', p_backup_id, p_key; end if;
  v := snap.data -> p_key;
  if p_key in ('meals', 'nextWeekMeals') and jsonb_typeof(v) = 'object' then
    begin
      select coalesce(nullif(h.data -> 'familyProfile' ->> 'timezone', ''), 'UTC') into tz from public.households h where h.id = snap.household_id;
      local_today := (now() at time zone tz)::date;
    exception when others then
      local_today := (now() at time zone 'UTC')::date;
    end;
    sunday := local_today - extract(dow from local_today)::integer;
    if p_key = 'nextWeekMeals' then sunday := sunday + 7; end if;
    wk := to_char(sunday, 'YYYY-MM-DD');
    now_ms := (floor(extract(epoch from clock_timestamp()) * 1000))::bigint::text;
    for d in select unnest(array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']) loop
      out_v := out_v || jsonb_build_object(d,
        (case when jsonb_typeof(v -> d) = 'object' then v -> d else '{}'::jsonb end) || jsonb_build_object('_at', now_ms, '_wk', wk));
    end loop;
    v := out_v;
  end if;
  update public.households
  set data = jsonb_set(coalesce(data, '{}'::jsonb), array[p_key], v, true), updated_at = now()
  where id = snap.household_id;
  return format('Restored "%s" for household %s from the %s snapshot (%s filled-in values).', p_key, snap.household_id, to_char(snap.created_at, 'YYYY-MM-DD HH24:MI TZ'), public.af_content_count(v));
end;
$FIX$;
revoke all on function public.af_list_snapshots(text) from public, anon, authenticated;
revoke all on function public.af_restore_key(uuid, text) from public, anon, authenticated;
revoke all on function public.af_content_count(jsonb) from public, anon, authenticated;
commit;
-- 5. Checks (read-only) — run after:
-- select tier, count(*) from public.household_backups group by tier;
-- select * from public.af_list_snapshots('<household id>');
-- select * from public.household_guard_log order by created_at desc limit 20;
