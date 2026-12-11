# Restoring household data

Use this when something in a household has gone missing (meals, Exhale,
Lighthouse, people…). You put back **one key** (one area of the app) from
**one snapshot**; nothing else in the household changes.

Everything below runs in **Supabase Dashboard → SQL Editor**. These
functions can't be called from the app.

## What is kept

Every save the app makes (every sync) stores a snapshot of the whole
household. Per household, the database keeps:

| Tier     | What                                              | Kept for          |
|----------|---------------------------------------------------|-------------------|
| `recent` | the last 20 saves                                 | until pushed out  |
| `daily`  | the first save of each day                        | 30 days           |
| `weekly` | the first save of each week (Mon–Sun)             | 12 weeks          |
| `guard`  | the version just **before** a save that emptied (or mostly emptied) meals, next week's meals, the month plan, Exhale, Lighthouse, Tide Pool, people, travel or celebrations | 30 days |

Days and weeks follow the household's time zone (Settings → family profile),
or UTC if none is set.

## 1. Find the household id

If you know the person's email:

```sql
select h.id, h.updated_at
from public.households h
join auth.users u on u.id = h.owner_id
where u.email = 'person@example.com';
```

(The id looks like `hh_…`. It's also in the app's own data download —
Settings → Data → Download my household data → `householdId`.)

## 2. Check whether a guard caught it

```sql
select created_at, key, old_count, new_count, backup_id
from public.household_guard_log
where household_id = 'hh_…'
order by created_at desc;
```

`old_count → new_count` is how many filled-in entries the key had before
and after the save that emptied it. `backup_id` is the guard snapshot.

## 3. List the snapshots

```sql
select * from public.af_list_snapshots('hh_…');
```

Newest first. For each snapshot you see when it was saved, its tier, which
keys tripped the guard (if any), and counts: `meals` (filled-in meal
slots this week), `next_week_meals`, `month_meals`, `exhale_open` (open
Exhale items), `people`, and its size.

Pick the snapshot that has the data you want back: usually the guard
snapshot, or the last one before the counts dropped.

To look inside one before restoring:

```sql
select data -> 'meals' from public.household_backups where id = '<backup_id>';
```

## 4. Restore one key

```sql
select public.af_restore_key('<backup_id>', 'meals');
```

The key name is the area: `meals`, `nextWeekMeals`, `monthMeals`,
`exhale_buckets`, `lighthouse`, `tidepoolChildren`, `people`, `travel`,
`celebrations`, or any other key in the snapshot.

It answers with a line such as
`Restored "meals" for household hh_… from the 2026-12-09 17:30 UTC snapshot (14 filled-in values).`

- Only that key changes. The restore is itself a save, so the version it
  replaces is kept as a snapshot too: you can undo a restore the same way.
- **Meals:** each restored day gets a fresh edit time and this week's tag,
  so every device takes the restored week on its next sync. Restore meals
  in the same week they belong to: a meals snapshot from last week would
  come back as *this* week.

## 5. After restoring

- Ask everyone in the household to **open the app** (or pull down to
  refresh). Each device picks up the restored data within a minute.
- Best done when nobody is in the middle of editing that area: a device with
  an unsaved edit to the same area can send its own version back.

## Their own copy

Anyone can download everything in their household from the app:
**Settings → Data → Download my household data**. It saves a dated JSON
file (`anchor-and-flow-household-YYYY-MM-DD.json`) with every synced area,
the household id and the time of the download.
