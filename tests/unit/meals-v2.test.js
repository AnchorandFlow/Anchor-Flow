// tests/unit/meals-v2.test.js — meals as one row per planned meal (af_meals_v2).
// Drives two "devices" (two stores, two storages) against a fake server that
// implements the meal_entries RPC semantics from sql/2026-12_meal_entries.sql
// (deterministic id, set = upsert, add = insert-or-nothing, delete) and
// realtime fan-out that is held until flush(), so "the same window" is exact.
import { describe, it, expect } from "vitest";
import { mergeMeals } from "../../src/sync-core.js";
import { buildCompassContext } from "../../src/compass/compassEngine.js";
import {
  mealsV2Enabled, MEALS_V2_FLAG_KEY, SLOTS, entryId, normalizeRow, rowsToWeek, weekDiff, legacyToRows, createMealStore,
  readCache, displayWeek, compassMealsFrom, sundayOf, addDays, weekDates,
} from "../../src/lib/mealsV2.js";

var HH = "hh_test";
var SUN = "2026-11-29"; // a Sunday

function mem() {
  var m = {};
  return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; }, _m: m };
}
function fakeServer() {
  var table = {}, subs = [], queue = [], clock = 0;
  function stamp() { clock += 1; return "2026-12-01T00:00:" + String(clock).padStart(2, "0") + ".000Z"; }
  function emit(ev) { queue.push(ev); }
  var srv = {
    table: table, failNext: false,
    rpc: function (name, a) {
      return Promise.resolve().then(function () {
        if (srv.failNext) { srv.failNext = false; return { data: null, error: { message: "network down" } }; }
        var id = entryId(a.p_household_id, a.p_meal_date, a.p_slot);
        if (name === "meal_delete_entry") {
          var old = table[id]; if (!old) return { data: [], error: null };
          delete table[id]; emit({ eventType: "DELETE", old: old }); return { data: [old], error: null };
        }
        var exists = !!table[id];
        if (name === "meal_add_entry" && exists) return { data: [], error: null };
        var row = { id: id, household_id: a.p_household_id, meal_date: a.p_meal_date, slot: a.p_slot, text: a.p_text || "", recipe_id: a.p_recipe_id || null, updated_at: stamp() };
        table[id] = row;
        emit({ eventType: exists ? "UPDATE" : "INSERT", new: row });
        return { data: [row], error: null };
      });
    },
    select: function (hh, from, to) {
      return Promise.resolve({ data: Object.keys(table).map(function (k) { return table[k]; }).filter(function (r) { return r.household_id === hh && r.meal_date >= from && r.meal_date <= to; }), error: null });
    },
    subscribe: function (hh, onEvent) { var s = { hh: hh, fn: onEvent }; subs.push(s); return function () { subs = subs.filter(function (x) { return x !== s; }); }; },
    // Deliver queued realtime events to every subscriber (optionally reversed, to test out-of-order delivery).
    drop: function () { queue.splice(0); }, // realtime lost these events
    flush: function (reverse) { var q = queue.splice(0); if (reverse) q.reverse(); q.forEach(function (ev) { subs.forEach(function (s) { s.fn(ev); }); }); },
  };
  return srv;
}
function device(srv, storage) {
  var errors = [];
  var st = createMealStore(HH, { rpc: srv.rpc, select: srv.select, subscribe: srv.subscribe, storage: storage || mem(), onError: function (m) { errors.push(m); } });
  st.start();
  st.errors = errors;
  return st;
}
// What the UI does: build the week from rows, change it, send the diff.
function edit(store, sunday, fn) {
  var base = rowsToWeek(store.rows(), sunday);
  return store.apply(weekDiff(base, fn(JSON.parse(JSON.stringify(base))), sunday, HH));
}

describe("flag af_meals_v2", function () {
  it("is OFF by default; only 'true' turns it on", function () {
    var s = mem();
    expect(MEALS_V2_FLAG_KEY).toBe("af_meals_v2");
    expect(mealsV2Enabled(s)).toBe(false);
    s.setItem("af_meals_v2", "1"); expect(mealsV2Enabled(s)).toBe(false);
    s.setItem("af_meals_v2", "true"); expect(mealsV2Enabled(s)).toBe(true);
  });
});

describe("THE BUG: two devices plan different meals for the same day in the same window", function () {
  it("legacy household-document path: the per-day merge keeps one copy, the other meal is lost", function () {
    // Both start from the same empty Monday; A adds dinner, B adds lunch.
    var a = { Monday: { dinner: "Pasta", _at: "100" } };
    var b = { Monday: { lunch: "Salad", _at: "101" } };
    var merged = mergeMeals(a, b);
    expect(merged.Monday.lunch).toBe("Salad");
    expect(merged.Monday.dinner).toBeUndefined();          // A's dinner is gone
  });

  it("row path: both meals survive, on the server and on BOTH devices", async function () {
    var srv = fakeServer();
    var A = device(srv), B = device(srv);
    await Promise.all([A.load(SUN, addDays(SUN, 13)), B.load(SUN, addDays(SUN, 13))]);
    // Both write before either sees the other (no realtime delivered yet).
    await Promise.all([
      edit(A, SUN, function (w) { w.Monday.dinner = "Pasta"; return w; }),
      edit(B, SUN, function (w) { w.Monday.lunch = "Salad"; return w; }),
    ]);
    srv.flush();
    expect(Object.keys(srv.table).sort()).toEqual([HH + ":2026-11-30:dinner", HH + ":2026-11-30:lunch"]);
    [A, B].forEach(function (dev) {
      var w = rowsToWeek(dev.rows(), SUN);
      expect(w.Monday).toEqual({ dinner: "Pasta", lunch: "Salad" });
    });
  });

  it("many meals across the week from both devices at once — nothing lost", async function () {
    var srv = fakeServer();
    var A = device(srv), B = device(srv);
    await Promise.all([
      edit(A, SUN, function (w) { w.Sunday.dinner = "Tacos"; w.Tuesday.breakfast = "Oats"; w.Friday.dinner = "Pizza"; return w; }),
      edit(B, SUN, function (w) { w.Sunday.lunch = "Wraps"; w.Tuesday.notes = "Soccer 6pm"; w.Saturday.dinner = "Grill"; return w; }),
    ]);
    srv.flush();
    var expected = { Sunday: { dinner: "Tacos", lunch: "Wraps" }, Monday: {}, Tuesday: { breakfast: "Oats", notes: "Soccer 6pm" }, Wednesday: {}, Thursday: {}, Friday: { dinner: "Pizza" }, Saturday: { dinner: "Grill" } };
    expect(rowsToWeek(A.rows(), SUN)).toEqual(expected);
    expect(rowsToWeek(B.rows(), SUN)).toEqual(expected);
  });

  it("the SAME meal edited on both: last write wins for that one meal only, and both devices agree", async function () {
    var srv = fakeServer();
    var A = device(srv), B = device(srv);
    await edit(A, SUN, function (w) { w.Monday.dinner = "Pasta"; w.Monday.lunch = "Soup"; return w; });
    srv.flush();
    await edit(A, SUN, function (w) { w.Monday.dinner = "Curry"; return w; });
    await edit(B, SUN, function (w) { w.Monday.dinner = "Chili"; return w; });
    srv.flush();
    expect(srv.table[HH + ":2026-11-30:dinner"].text).toBe("Chili");
    expect(rowsToWeek(A.rows(), SUN).Monday).toEqual({ dinner: "Chili", lunch: "Soup" });
    expect(rowsToWeek(B.rows(), SUN).Monday).toEqual({ dinner: "Chili", lunch: "Soup" });
  });

  it("a delete on one device reaches the other", async function () {
    var srv = fakeServer();
    var A = device(srv), B = device(srv);
    await edit(A, SUN, function (w) { w.Monday.dinner = "Pasta"; return w; });
    srv.flush();
    await edit(B, SUN, function (w) { delete w.Monday.dinner; return w; });
    srv.flush();
    expect(rowsToWeek(A.rows(), SUN).Monday).toEqual({});
    expect(srv.table[HH + ":2026-11-30:dinner"]).toBeUndefined();
  });
});

describe("the displayed plan is a query of the rows", function () {
  it("rowsToWeek maps date + slot to weekday + field; ignores other weeks, blanks and junk", function () {
    var rows = [
      { household_id: HH, meal_date: "2026-11-29", slot: "dinner", text: "Tacos" },
      { household_id: HH, meal_date: "2026-12-05", slot: "notes", text: "Party" },
      { household_id: HH, meal_date: "2026-12-06", slot: "dinner", text: "Next week" },
      { household_id: HH, meal_date: "2026-11-30", slot: "dinner", text: "   " },
      { household_id: HH, meal_date: "2026-11-30", slot: "snack", text: "x" },
      { household_id: HH, meal_date: "nope", slot: "dinner", text: "x" },
      null, "junk",
    ];
    var w = rowsToWeek(rows, SUN);
    expect(w).toEqual({ Sunday: { dinner: "Tacos" }, Monday: {}, Tuesday: {}, Wednesday: {}, Thursday: {}, Friday: {}, Saturday: { notes: "Party" } });
    expect(rowsToWeek(rows, addDays(SUN, 7)).Sunday).toEqual({ dinner: "Next week" });
  });

  it("weekDiff sends only meals that changed; ignores _at, groceryItems and other day fields", function () {
    var prev = { Monday: { dinner: "Pasta", lunch: "Soup", _at: "1" }, Tuesday: { dinner: "Tacos" } };
    var next = { Monday: { dinner: "Pasta", lunch: "Stew", _at: "9", groceryItems: ["x"] }, Tuesday: {}, Friday: { breakfast: " Eggs " } };
    var ops = weekDiff(prev, next, SUN, HH);
    expect(ops).toEqual([
      { op: "set", id: HH + ":2026-11-30:lunch", household_id: HH, meal_date: "2026-11-30", slot: "lunch", text: "Stew" },
      { op: "delete", id: HH + ":2026-12-01:dinner", household_id: HH, meal_date: "2026-12-01", slot: "dinner" },
      { op: "set", id: HH + ":2026-12-04:breakfast", household_id: HH, meal_date: "2026-12-04", slot: "breakfast", text: "Eggs" },
    ]);
    expect(weekDiff(prev, prev, SUN, HH)).toEqual([]);
  });

  it("dates are local Sundays", function () {
    expect(sundayOf(new Date(2026, 11, 2))).toBe("2026-11-29");
    expect(weekDates(SUN)[6]).toBe("2026-12-05");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(SLOTS).toEqual(["breakfast", "lunch", "dinner", "notes"]);
  });
});

describe("optimistic writes, realtime echo and failures", function () {
  it("out-of-order echoes of my own quick edits never revert the newest", async function () {
    var srv = fakeServer();
    var A = device(srv);
    await edit(A, SUN, function (w) { w.Monday.dinner = "Pasta"; return w; });
    await edit(A, SUN, function (w) { w.Monday.dinner = "Pizza"; return w; });
    srv.flush(true); // deliver echoes newest-first
    expect(rowsToWeek(A.rows(), SUN).Monday.dinner).toBe("Pizza");
  });

  it("if realtime never echoes, the meal is not stuck: a later change from another device still applies", async function () {
    var srv = fakeServer();
    var A = device(srv), B = device(srv);
    await edit(A, SUN, function (w) { w.Monday.dinner = "Pasta"; return w; });
    srv.flush();
    await edit(A, SUN, function (w) { w.Monday.dinner = "Curry"; return w; });
    srv.drop();                                    // the echo for Curry never arrives
    expect(A._pending()).toEqual({});              // cleared on RPC success, not waiting forever
    await edit(B, SUN, function (w) { w.Monday.dinner = "Chili"; return w; });
    srv.flush();
    expect(rowsToWeek(A.rows(), SUN).Monday.dinner).toBe("Chili");
  });

  it("a failed save puts that one meal back and shows a friendly message", async function () {
    var srv = fakeServer();
    var A = device(srv);
    await edit(A, SUN, function (w) { w.Monday.dinner = "Pasta"; return w; });
    srv.flush();
    srv.failNext = true;
    await edit(A, SUN, function (w) { w.Monday.dinner = "Curry"; return w; });
    expect(rowsToWeek(A.rows(), SUN).Monday.dinner).toBe("Pasta");
    expect(A.errors).toEqual(["Couldn't save that meal — check your connection and try again."]);
    expect(A.errors[0]).not.toMatch(/network down/);
  });

  it("offline (or a null answer) keeps the cached plan instead of blanking it; the cache is per household", async function () {
    var s = mem();
    s.setItem("af_meal_entries_cache", JSON.stringify({ householdId: HH, rows: [{ id: "x", household_id: HH, meal_date: "2026-11-30", slot: "dinner", text: "Cached" }] }));
    var st = createMealStore(HH, { storage: s, select: function () { return Promise.resolve({ data: null, error: null }); }, rpc: function () {} });
    await st.load(SUN, addDays(SUN, 13));
    expect(rowsToWeek(st.rows(), SUN).Monday.dinner).toBe("Cached");
    var err = createMealStore(HH, { storage: s, select: function () { return Promise.reject(new Error("offline")); }, rpc: function () {} });
    await err.load(SUN, addDays(SUN, 13));
    expect(err.rows().length).toBe(1);
    expect(readCache("hh_other", s)).toEqual([]);
  });
});

describe("one-time backfill", function () {
  var legacyThis = { Sunday: { dinner: "Tacos", _at: "5" }, Monday: { breakfast: "Oats", dinner: "  ", notes: "Late", groceryItems: ["eggs"] }, Funday: { dinner: "x" }, Tuesday: "bad" };
  var legacyNext = { Wednesday: { lunch: "Soup" } };

  it("legacy weeks map to rows with deterministic ids (next week = +7 days)", function () {
    var rows = legacyToRows(legacyThis, SUN, HH).concat(legacyToRows(legacyNext, addDays(SUN, 7), HH));
    expect(rows.map(function (r) { return r.id + "=" + r.text; })).toEqual([
      HH + ":2026-11-29:dinner=Tacos", HH + ":2026-11-30:breakfast=Oats", HH + ":2026-11-30:notes=Late", HH + ":2026-12-09:lunch=Soup",
    ]);
    expect(legacyToRows(null, SUN, HH)).toEqual([]);
    expect(legacyToRows(legacyThis, "not-a-date", HH)).toEqual([]);
  });

  it("is idempotent: running it twice (or on two devices) creates no duplicates", async function () {
    var srv = fakeServer();
    var A = device(srv), B = device(srv);
    var rows = legacyToRows(legacyThis, SUN, HH);
    await A.backfill(rows);
    await A.backfill(rows);
    await B.backfill(rows);
    expect(Object.keys(srv.table).length).toBe(3);
  });

  it("never overwrites a meal planned on the new path since", async function () {
    var srv = fakeServer();
    var A = device(srv);
    await edit(A, SUN, function (w) { w.Sunday.dinner = "Fresh plan"; return w; });
    await A.backfill(legacyToRows(legacyThis, SUN, HH));
    expect(srv.table[HH + ":2026-11-29:dinner"].text).toBe("Fresh plan");
  });

  it("leaves the legacy meals untouched (it only reads them)", async function () {
    var srv = fakeServer();
    var before = JSON.stringify(legacyThis);
    await device(srv).backfill(legacyToRows(legacyThis, SUN, HH));
    expect(JSON.stringify(legacyThis)).toBe(before);
  });

  it("reports failure (so the device retries next time) instead of marking itself done", async function () {
    var srv = fakeServer(); srv.failNext = true;
    var r = await device(srv).backfill(legacyToRows(legacyThis, SUN, HH));
    expect(r.ok).toBe(false);
  });
});

describe("Compass reads meals from the right place", function () {
  var now = new Date(2026, 11, 2); // Wed Dec 2, week of Sunday Nov 29
  function cacheStorage(flagOn) {
    var s = mem();
    if (flagOn) s.setItem("af_meals_v2", "true");
    s.setItem("af_meal_entries_cache", JSON.stringify({ householdId: HH, rows: [
      { id: "a", household_id: HH, meal_date: "2026-12-01", slot: "dinner", text: "Curry" },
      { id: "b", household_id: HH, meal_date: "2026-11-29", slot: "lunch", text: "Wraps" },
      { id: "c", household_id: HH, meal_date: "2026-12-07", slot: "dinner", text: "Next Monday" },
      { id: "d", household_id: HH, meal_date: "2026-12-20", slot: "dinner", text: "Too far" },
    ] }));
    s.setItem("af_meals", JSON.stringify({ Monday: { dinner: "LEGACY" } }));
    return s;
  }
  it("flag on: this week and next week, in order, shaped for slimMeal", function () {
    expect(compassMealsFrom({ meals: { Monday: { dinner: "LEGACY" } } }, cacheStorage(true), now)).toEqual([
      { day: "Sunday", date: "2026-11-29", slot: "lunch", meal: "Wraps" },
      { day: "Tuesday", date: "2026-12-01", slot: "dinner", meal: "Curry" },
      { day: "Monday", date: "2026-12-07", slot: "dinner", meal: "Next Monday" },
    ]);
  });
  it("flag off: exactly what Compass read before (asArray(state.meals) — a weekday object reads as [])", function () {
    expect(compassMealsFrom({ meals: { Monday: { dinner: "LEGACY" } } }, cacheStorage(false), now)).toEqual([]);
    var arr = [{ day: "Mon", meal: "x" }];
    expect(compassMealsFrom({ meals: arr }, cacheStorage(false), now)).toBe(arr);
  });
  it("buildCompassContext sends meals_this_week from the rows when the flag is on (jsdom localStorage)", function () {
    // compassEngine reads real localStorage via compassMealsFrom's default.
    var s = cacheStorage(true);
    var real = globalThis.localStorage;
    globalThis.localStorage = s;
    try {
      var nowSun = sundayOf(new Date());
      s.setItem("af_meal_entries_cache", JSON.stringify({ householdId: HH, rows: [{ id: "z", household_id: HH, meal_date: addDays(nowSun, 2), slot: "dinner", text: "Row dinner" }] }));
      var ctx = JSON.parse(buildCompassContext({ meals: { Monday: { dinner: "LEGACY" } } }, "today"));
      expect(ctx.meals_this_week).toEqual([{ day: "Tuesday", meal: "Row dinner", slot: "dinner" }]);
    } finally { globalThis.localStorage = real; }
  });
});

describe("screens that read meals from storage", function () {
  it("displayWeek: flag off = af_meals exactly as before; flag on = the rows", function () {
    var now = new Date(2026, 11, 2);
    var s = mem();
    s.setItem("af_meals", JSON.stringify({ Monday: { dinner: "LEGACY" } }));
    s.setItem("af_nextWeekMeals", JSON.stringify({ Friday: { dinner: "LEGACY NEXT" } }));
    s.setItem("af_meal_entries_cache", JSON.stringify({ householdId: HH, rows: [{ id: "a", household_id: HH, meal_date: "2026-11-30", slot: "dinner", text: "ROW" }, { id: "b", household_id: HH, meal_date: "2026-12-11", slot: "dinner", text: "ROW NEXT" }] }));
    expect(displayWeek("this", s, now)).toEqual({ Monday: { dinner: "LEGACY" } });
    expect(displayWeek("next", s, now)).toEqual({ Friday: { dinner: "LEGACY NEXT" } });
    s.setItem("af_meals_v2", "true");
    expect(displayWeek("this", s, now).Monday).toEqual({ dinner: "ROW" });
    expect(displayWeek("next", s, now).Friday).toEqual({ dinner: "ROW NEXT" });
  });
});

describe("bad stored data", function () {
  it("corrupt or foreign caches read as empty; malformed rows are dropped, not crashed on", function () {
    var s = mem();
    s.setItem("af_meal_entries_cache", "{not json");
    expect(readCache(HH, s)).toEqual([]);
    s.setItem("af_meal_entries_cache", JSON.stringify({ householdId: HH, rows: "nope" }));
    expect(readCache(HH, s)).toEqual([]);
    s.setItem("af_meal_entries_cache", JSON.stringify({ householdId: HH, rows: [null, 5, { meal_date: "2026-11-30", slot: "dinner", text: "no household" }, { household_id: HH, meal_date: "2026-11-30T12:00:00Z", slot: "dinner", text: "ok" }] }));
    var rows = readCache(HH, s);
    expect(rows.length).toBe(1);
    expect(rows[0]).toEqual({ id: HH + ":2026-11-30:dinner", household_id: HH, meal_date: "2026-11-30", slot: "dinner", text: "ok", recipe_id: null, updated_at: null });
    expect(normalizeRow({ household_id: HH, meal_date: "2026-11-30", slot: "dinner", text: 42 }).text).toBe("");
  });
  it("a realtime event for another household or with junk is ignored", function () {
    var st = createMealStore(HH, { storage: mem(), rpc: function () {} });
    st.onEvent({ eventType: "INSERT", new: { household_id: "hh_other", meal_date: "2026-11-30", slot: "dinner", text: "x" } });
    st.onEvent({ eventType: "INSERT", new: null });
    st.onEvent({ eventType: "DELETE", old: {} });
    st.onEvent(null);
    expect(st.rows()).toEqual([]);
  });
  it("weekDiff and rowsToWeek tolerate non-object weeks", function () {
    expect(weekDiff(null, "x", SUN, HH)).toEqual([]);
    expect(rowsToWeek("nope", SUN).Monday).toEqual({});
  });
});
