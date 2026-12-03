// src/lib/mealsV2.js — meals as one row per planned meal (flag af_meals_v2).
//
// Why: meals lived inside the whole-household document (af_meals for this
// week, af_nextWeekMeals for next week, one object per week, merged per day
// by _at). Two devices editing the same day in the same window lost one edit
// (the newer day copy wins wholesale, even if they changed different meals).
// Here every planned meal is its own row in public.meal_entries, so adding or
// changing one meal never rewrites another.
//
// Row: { id, household_id, meal_date "YYYY-MM-DD", slot, text, recipe_id,
//        created_at, updated_at, created_by, updated_by }
// slot: breakfast | lunch | dinner | notes  (the fields a legacy day held;
// groceryItems/groceryInput are not stored — saving a day already copies
// grocery items into the shopping list).
// id is deterministic: household_id:meal_date:slot. One cell = one row, so
// two devices writing the same cell converge on the same row (last write wins
// for that one meal only), and the backfill can be re-run without duplicates.
//
// The legacy keys are never written or deleted here — they stay as they are
// until the new path is verified. Flag off: nothing in this file runs.
//
// No React and no App.jsx import: the store takes its I/O as deps, so tests
// can drive two "devices" against a fake server.

export var MEALS_V2_FLAG_KEY = "af_meals_v2";
export var SLOTS = ["breakfast", "lunch", "dinner", "notes"];
export var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var CACHE_KEY = "af_meal_entries_cache"; // device-local copy of the rows (first paint, offline, Compass); never synced
var YMD = /^\d{4}-\d{2}-\d{2}$/;
var DELETE = "\u0000delete";

function ls(storage) {
  if (storage) return storage;
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}
function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

// ── flag ─────────────────────────────────────────────────────────────────────
export function mealsV2Enabled(storage) {
  var s = ls(storage);
  if (!s) return false;
  try { return s.getItem(MEALS_V2_FLAG_KEY) === "true"; } catch { return false; }
}

// ── dates (local, never UTC) ────────────────────────────────────────────────
function pad(n) { return (n < 10 ? "0" : "") + n; }
export function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
export function parseYmd(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
export function addDays(s, n) { var d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
export function sundayOf(date) { var d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); d.setDate(d.getDate() - d.getDay()); return ymd(d); }
export function weekDates(sunday) { return DAYS.map(function (_d, i) { return addDays(sunday, i); }); }

// ── rows ─────────────────────────────────────────────────────────────────────
export function entryId(householdId, date, slot) { return householdId + ":" + date + ":" + slot; }

// A clean row, or null for anything unusable (bad date, unknown slot, no id).
export function normalizeRow(r) {
  if (!isObj(r)) return null;
  var date = typeof r.meal_date === "string" ? r.meal_date.slice(0, 10) : "";
  if (!YMD.test(date) || SLOTS.indexOf(r.slot) === -1 || typeof r.household_id !== "string" || !r.household_id) return null;
  return {
    id: typeof r.id === "string" && r.id ? r.id : entryId(r.household_id, date, r.slot),
    household_id: r.household_id,
    meal_date: date,
    slot: r.slot,
    text: typeof r.text === "string" ? r.text : "",
    recipe_id: typeof r.recipe_id === "string" && r.recipe_id ? r.recipe_id : null,
    updated_at: typeof r.updated_at === "string" ? r.updated_at : null,
  };
}

// The displayed week is a query of rows: { Sunday: { dinner: "..." }, ... }.
// Every day is present; only non-empty slots appear (same as legacy days).
export function rowsToWeek(rows, sunday) {
  var dates = weekDates(sunday);
  var week = {};
  DAYS.forEach(function (day) { week[day] = {}; });
  (Array.isArray(rows) ? rows : []).forEach(function (raw) {
    var r = normalizeRow(raw);
    if (!r || !r.text.trim()) return;
    var i = dates.indexOf(r.meal_date);
    if (i === -1) return;
    week[DAYS[i]][r.slot] = r.text;
  });
  return week;
}

function slotText(day, slot) {
  var v = isObj(day) ? day[slot] : "";
  return typeof v === "string" ? v.trim() : (v == null ? "" : String(v).trim());
}

// What changed between two weeks, as row operations. Only the four slots
// count; everything else on a day (_at, groceryItems, …) is ignored.
export function weekDiff(prev, next, sunday, householdId) {
  var ops = [];
  var dates = weekDates(sunday);
  DAYS.forEach(function (day, i) {
    SLOTS.forEach(function (slot) {
      var a = slotText(isObj(prev) ? prev[day] : null, slot);
      var b = slotText(isObj(next) ? next[day] : null, slot);
      if (a === b) return;
      var id = entryId(householdId, dates[i], slot);
      ops.push(b ? { op: "set", id: id, household_id: householdId, meal_date: dates[i], slot: slot, text: b } : { op: "delete", id: id, household_id: householdId, meal_date: dates[i], slot: slot });
    });
  });
  return ops;
}

// Legacy week object → rows for the one-time backfill (non-empty slots only).
export function legacyToRows(legacyWeek, sunday, householdId) {
  if (!isObj(legacyWeek) || !YMD.test(String(sunday)) || !householdId) return [];
  var dates = weekDates(sunday);
  var out = [];
  DAYS.forEach(function (day, i) {
    SLOTS.forEach(function (slot) {
      var t = slotText(legacyWeek[day], slot);
      if (t) out.push({ id: entryId(householdId, dates[i], slot), household_id: householdId, meal_date: dates[i], slot: slot, text: t });
    });
  });
  return out;
}

// ── device-local cache ──────────────────────────────────────────────────────
export function readCache(householdId, storage) {
  var s = ls(storage);
  if (!s) return [];
  try {
    var v = JSON.parse(s.getItem(CACHE_KEY) || "null");
    if (!isObj(v) || v.householdId !== householdId || !Array.isArray(v.rows)) return [];
    return v.rows.map(normalizeRow).filter(Boolean);
  } catch { return []; }
}
function writeCache(householdId, rows, storage) {
  var s = ls(storage);
  if (!s) return;
  try { s.setItem(CACHE_KEY, JSON.stringify({ householdId: householdId, rows: rows })); } catch { /* storage full */ }
}
function cachedHouseholdId(storage) {
  var s = ls(storage);
  try { var v = JSON.parse((s && s.getItem(CACHE_KEY)) || "null"); return isObj(v) && typeof v.householdId === "string" ? v.householdId : null; } catch { return null; }
}

// For screens that read meals straight from storage (Flow home, Vault
// dashboard, the shell's household reader): this week / next week from the
// row cache when the flag is on, else the legacy key, unchanged.
export function displayWeek(which, storage, now) {
  var s = ls(storage);
  if (!mealsV2Enabled(s)) {
    try { return JSON.parse((s && s.getItem(which === "next" ? "af_nextWeekMeals" : "af_meals")) || "{}") || {}; } catch { return {}; }
  }
  var sun = sundayOf(now || new Date());
  return rowsToWeek(readCache(cachedHouseholdId(s), s), which === "next" ? addDays(sun, 7) : sun);
}

// ── Compass ─────────────────────────────────────────────────────────────────
// Flag on: this week's and next week's meals as a flat list Compass's
// slimMeal reads ({ day, date, slot, meal }) — fixes the old mismatch where
// state.meals was a weekday object and asArray() turned it into [] (so
// Compass saw no meals), and adds next week. Flag off: exactly what Compass
// read before.
export function compassMealsFrom(state, storage, now) {
  var s = ls(storage);
  if (!mealsV2Enabled(s)) return Array.isArray(state && state.meals) ? state.meals : [];
  var sun = sundayOf(now || new Date());
  var dates = weekDates(sun).concat(weekDates(addDays(sun, 7)));
  return readCache(cachedHouseholdId(s), s)
    .filter(function (r) { return dates.indexOf(r.meal_date) !== -1 && r.text.trim(); })
    .sort(function (a, b) { return a.meal_date < b.meal_date ? -1 : a.meal_date > b.meal_date ? 1 : SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot); })
    .map(function (r) { return { day: DAYS[parseYmd(r.meal_date).getDay()], date: r.meal_date, slot: r.slot, meal: r.text }; });
}

// ── the store: rows + optimistic writes + realtime, per household ──────────
// deps: {
//   rpc(name, args)                 -> Promise<{ data, error }>
//   select(householdId, from, to)   -> Promise<{ data, error }>   (rows in range)
//   subscribe(householdId, onEvent) -> unsubscribe()   onEvent({ eventType, new, old })
//   storage, onError(message)
// }
// Same shape as shopping_items: optimistic local change, RPC, and a pending
// map so the realtime echo of our own write is not applied twice (or out of
// order). Unlike Shopping, the plan is loaded FROM the rows (select), so the
// table — not the household document — is the source of truth.
export function createMealStore(householdId, deps) {
  var d = deps || {};
  var rows = {};          // id -> row
  var pending = {};       // id -> expected text, or DELETE
  var listeners = [];
  var unsub = null;
  readCache(householdId, d.storage).forEach(function (r) { rows[r.id] = r; });

  function list() { return Object.keys(rows).map(function (k) { return rows[k]; }); }
  function emit() {
    var l = list();
    writeCache(householdId, l, d.storage);
    listeners.slice().forEach(function (fn) { try { fn(l); } catch { /* listener error */ } });
  }
  function fail(msg) { if (d.onError) { try { d.onError(msg); } catch { /* ignore */ } } }

  function load(from, to) {
    if (!d.select) return Promise.resolve(list());
    return Promise.resolve(d.select(householdId, from, to)).then(function (res) {
      // Only a real list replaces what we have; an error or a null answer
      // (offline, stub) keeps the cached rows instead of blanking the plan.
      if (!res || res.error || !Array.isArray(res.data)) return list();
      var keep = {};
      Object.keys(rows).forEach(function (k) { if (rows[k].meal_date < from || rows[k].meal_date > to || pending[k] !== undefined) keep[k] = rows[k]; });
      res.data.map(normalizeRow).filter(Boolean).forEach(function (r) { if (pending[r.id] === undefined) keep[r.id] = r; });
      rows = keep;
      emit();
      return list();
    }, function () { return list(); });
  }

  function onEvent(p) {
    if (!p) return;
    if (p.eventType === "DELETE") {
      var oid = p.old && p.old.id;
      if (!oid) return;
      if (pending[oid] !== undefined) { if (pending[oid] === DELETE) delete pending[oid]; return; }
      if (rows[oid]) { delete rows[oid]; emit(); }
      return;
    }
    var r = normalizeRow(p.new);
    if (!r || r.household_id !== householdId) return;
    if (pending[r.id] !== undefined) { if (pending[r.id] === r.text) delete pending[r.id]; return; }
    // A late echo of an older write must not undo a newer one.
    var cur = rows[r.id];
    if (cur && cur.updated_at && r.updated_at && r.updated_at < cur.updated_at) return;
    rows[r.id] = r;
    emit();
  }

  function start() {
    if (!unsub && d.subscribe) unsub = d.subscribe(householdId, onEvent);
  }
  function stop() { if (unsub) { try { unsub(); } catch { /* ignore */ } unsub = null; } }

  // Apply ops optimistically and send each as its own RPC. A failed RPC puts
  // that one meal back and reports a friendly error.
  function apply(ops) {
    var todo = (Array.isArray(ops) ? ops : []).filter(function (o) { return o && o.id; });
    if (!todo.length) return Promise.resolve();
    var before = {};
    todo.forEach(function (o) {
      before[o.id] = rows[o.id] ? Object.assign({}, rows[o.id]) : null;
      if (o.op === "delete") { delete rows[o.id]; pending[o.id] = DELETE; }
      else { rows[o.id] = { id: o.id, household_id: householdId, meal_date: o.meal_date, slot: o.slot, text: o.text, recipe_id: o.recipe_id || null, updated_at: null }; pending[o.id] = o.text; }
    });
    emit();
    return Promise.all(todo.map(function (o) {
      var call = o.op === "delete"
        ? d.rpc("meal_delete_entry", { p_household_id: householdId, p_meal_date: o.meal_date, p_slot: o.slot })
        : d.rpc("meal_set_entry", { p_household_id: householdId, p_meal_date: o.meal_date, p_slot: o.slot, p_text: o.text, p_recipe_id: o.recipe_id || null });
      return Promise.resolve(call).then(function (res) {
        if (res && res.error) throw res.error;
        // Still the latest edit to this meal? Take the server's row (its
        // updated_at) and stop waiting for the realtime echo — if the echo
        // never comes (realtime down), the meal must not stay locked.
        var expected = o.op === "delete" ? DELETE : o.text;
        if (pending[o.id] === expected) {
          delete pending[o.id];
          var back = res && Array.isArray(res.data) ? normalizeRow(res.data[0]) : null;
          if (back && o.op !== "delete") { rows[o.id] = back; emit(); }
        }
      }).catch(function () {
        delete pending[o.id];
        if (before[o.id]) rows[o.id] = before[o.id]; else delete rows[o.id];
        emit();
        fail("Couldn't save that meal — check your connection and try again.");
      });
    }));
  }

  // One-time copy of legacy meals into rows. meal_add_entry does nothing if
  // the row already exists, so running it twice (or on two devices) never
  // duplicates and never overwrites a meal planned since.
  function backfill(legacyRows) {
    var list0 = (Array.isArray(legacyRows) ? legacyRows : []).map(normalizeRow).filter(Boolean);
    if (!list0.length) return Promise.resolve({ ok: true, count: 0 });
    return Promise.all(list0.map(function (r) {
      return Promise.resolve(d.rpc("meal_add_entry", { p_household_id: householdId, p_meal_date: r.meal_date, p_slot: r.slot, p_text: r.text, p_recipe_id: null }))
        .then(function (res) { if (res && res.error) throw res.error; });
    })).then(function () { return { ok: true, count: list0.length }; }, function () { return { ok: false, count: 0 }; });
  }

  return {
    householdId: householdId,
    rows: list,
    load: load,
    start: start,
    stop: stop,
    apply: apply,
    backfill: backfill,
    onEvent: onEvent,
    listen: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; },
    setOnError: function (fn) { d.onError = fn; },
    _pending: function () { return Object.assign({}, pending); },
  };
}
