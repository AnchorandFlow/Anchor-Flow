// meals: two household members editing the week no longer overwrite each
// other. The server merge is per key (data = data || patch), so meals used to
// be last-push-wins for the whole week; now each day carries _at and pulls
// merge day by day (applyHouseholdKey, MERGE_WHILE_DIRTY).
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import { applyHouseholdKey, mergeMeals, mealsAhead, stampMealWeek, MERGE_WHILE_DIRTY, sanitizeHouseholdData, SYNC_KEYS } from "../../src/sync-core.js";

// One localStorage per device: swap jsdom's storage contents in and out.
function device() { return {}; }
function use(dev) { localStorage.clear(); Object.keys(dev).forEach(function (k) { localStorage.setItem(k, dev[k]); }); }
function save(dev) { Object.keys(dev).forEach(function (k) { delete dev[k]; }); for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); dev[k] = localStorage.getItem(k); } }
function get(k) { return JSON.parse(localStorage.getItem("af_" + k) || "null"); }
function set(k, v) { localStorage.setItem("af_" + k, JSON.stringify(v)); }
function dirty() { return JSON.parse(localStorage.getItem("af_dirtyKeys") || "[]"); }

// The device side of the protocol, as App.jsx does it:
//  edit  = setMeals: stamp the changed day, write af_meals, mark meals dirty
//  push  = send the dirty keys; the server merges per key (data || patch)
//  pull  = apply every SYNC_KEYS key, skipping dirty keys unless MERGE_WHILE_DIRTY
function edit(day, fields, at, key) {
  key = key || "meals";
  var m = get(key) || {};
  m[day] = Object.assign({}, m[day] || {}, fields, { _at: String(at) });
  set(key, m);
  var d = dirty(); if (d.indexOf(key) === -1) d.push(key); localStorage.setItem("af_dirtyKeys", JSON.stringify(d));
}
function push(server) {
  var patch = {};
  dirty().forEach(function (k) { patch[k] = get(k); });
  Object.assign(server, JSON.parse(JSON.stringify(patch)));
  localStorage.setItem("af_dirtyKeys", "[]");
}
function pull(server) {
  var clean = sanitizeHouseholdData(JSON.parse(JSON.stringify(server)));
  var d = dirty();
  SYNC_KEYS.forEach(function (k) {
    if (clean[k] === undefined) return;
    if (d.indexOf(k) !== -1 && MERGE_WHILE_DIRTY.indexOf(k) === -1) return;
    applyHouseholdKey(k, clean[k]);
  });
}

var WEEK = { Sunday: {}, Monday: { dinner: "Chicken soup" }, Tuesday: { dinner: "Tacos" }, Wednesday: {}, Thursday: {}, Friday: {}, Saturday: {} };

describe("two members, one week of meals", function () {
  var server, lindsey, twyla;
  beforeEach(function () {
    server = { meals: JSON.parse(JSON.stringify(WEEK)), people: [] };
    lindsey = device(); twyla = device();
    use(lindsey); pull(server); save(lindsey);
    use(twyla); pull(server); save(twyla);
  });

  it("Twyla's new meal reaches Lindsey's device", function () {
    use(twyla); edit("Wednesday", { dinner: "Pad thai" }, 1000); push(server); save(twyla);
    use(lindsey); pull(server);
    expect(get("meals").Wednesday.dinner).toBe("Pad thai");
  });

  it("both edit different days before syncing: neither edit is lost, on either device or the server", function () {
    use(lindsey); edit("Monday", { dinner: "Lasagna" }, 1000); push(server); save(lindsey);
    // Twyla edited before she saw Lindsey's push
    use(twyla); edit("Thursday", { dinner: "Stir fry" }, 1100);
    // her push is blocked as stale → she pulls first; meals is dirty but merges anyway
    pull(server);
    expect(get("meals").Monday.dinner).toBe("Lasagna");
    expect(get("meals").Thursday.dinner).toBe("Stir fry");
    push(server); save(twyla);
    expect(server.meals.Monday.dinner).toBe("Lasagna");
    expect(server.meals.Thursday.dinner).toBe("Stir fry");
    use(lindsey); pull(server);
    expect(get("meals").Monday.dinner).toBe("Lasagna");
    expect(get("meals").Thursday.dinner).toBe("Stir fry");
  });

  it("a late push of an older week cannot erase a newer day; the device that has it pushes it again", function () {
    use(twyla); edit("Wednesday", { dinner: "Pad thai" }, 2000); push(server); save(twyla);
    // Lindsey's device never pulled that, and pushes its own (older) week straight over it
    use(lindsey); edit("Friday", { dinner: "Pizza" }, 1500); server.meals = get("meals"); localStorage.setItem("af_dirtyKeys", "[]"); save(lindsey);
    expect(server.meals.Wednesday.dinner).toBeUndefined();
    // Twyla's next pull keeps her newer Wednesday, takes Friday, and re-marks meals to push
    use(twyla); pull(server);
    expect(get("meals").Wednesday.dinner).toBe("Pad thai");
    expect(get("meals").Friday.dinner).toBe("Pizza");
    expect(dirty()).toContain("meals");
    push(server); save(twyla);
    expect(server.meals.Wednesday.dinner).toBe("Pad thai");
    expect(server.meals.Friday.dinner).toBe("Pizza");
  });

  it("the same day edited on both: the later edit wins everywhere", function () {
    use(lindsey); edit("Tuesday", { dinner: "Burgers" }, 1000); push(server); save(lindsey);
    use(twyla); edit("Tuesday", { dinner: "Tacos al pastor" }, 1200); pull(server); push(server); save(twyla);
    use(lindsey); pull(server);
    expect(get("meals").Tuesday.dinner).toBe("Tacos al pastor");
  });
});

describe("two members, Next Week's meals", function () {
  var server, lindsey, twyla;
  var NEXT = { Sunday: {}, Monday: { dinner: "Chili" }, Tuesday: {}, Wednesday: {}, Thursday: {}, Friday: {}, Saturday: {} };
  beforeEach(function () {
    server = { meals: JSON.parse(JSON.stringify(WEEK)), nextWeekMeals: JSON.parse(JSON.stringify(NEXT)), people: [] };
    lindsey = device(); twyla = device();
    use(lindsey); pull(server); save(lindsey);
    use(twyla); pull(server); save(twyla);
  });

  it("both plan different days of next week before syncing: neither is lost, on either device or the server", function () {
    expect(MERGE_WHILE_DIRTY).toContain("nextWeekMeals");
    use(lindsey); edit("Tuesday", { dinner: "Fish tacos" }, 1000, "nextWeekMeals"); push(server); save(lindsey);
    use(twyla); edit("Saturday", { dinner: "Pizza night" }, 1100, "nextWeekMeals");
    pull(server); // stale push → pull first; dirty nextWeekMeals merges instead of being skipped
    expect(get("nextWeekMeals").Tuesday.dinner).toBe("Fish tacos");
    expect(get("nextWeekMeals").Saturday.dinner).toBe("Pizza night");
    push(server); save(twyla);
    expect(server.nextWeekMeals.Tuesday.dinner).toBe("Fish tacos");
    expect(server.nextWeekMeals.Saturday.dinner).toBe("Pizza night");
    expect(server.nextWeekMeals.Monday.dinner).toBe("Chili");
    use(lindsey); pull(server);
    expect(get("nextWeekMeals").Saturday.dinner).toBe("Pizza night");
    expect(get("nextWeekMeals").Tuesday.dinner).toBe("Fish tacos");
  });

  it("an older Next Week pushed over a newer day is repaired by the device that has it", function () {
    use(twyla); edit("Friday", { dinner: "Curry" }, 2000, "nextWeekMeals"); push(server); save(twyla);
    use(lindsey); edit("Sunday", { dinner: "Roast" }, 1500, "nextWeekMeals"); server.nextWeekMeals = get("nextWeekMeals"); localStorage.setItem("af_dirtyKeys", "[]"); save(lindsey);
    use(twyla); pull(server);
    expect(get("nextWeekMeals").Friday.dinner).toBe("Curry");
    expect(get("nextWeekMeals").Sunday.dinner).toBe("Roast");
    expect(dirty()).toContain("nextWeekMeals");
    push(server);
    expect(server.nextWeekMeals.Friday.dinner).toBe("Curry");
    expect(server.nextWeekMeals.Sunday.dinner).toBe("Roast");
  });

  it("This Week and Next Week edits in the same window both survive", function () {
    use(lindsey); edit("Monday", { dinner: "Lasagna" }, 1000); push(server); save(lindsey);
    use(twyla); edit("Wednesday", { dinner: "Ramen" }, 1100, "nextWeekMeals"); pull(server); push(server); save(twyla);
    use(lindsey); pull(server);
    expect(get("meals").Monday.dinner).toBe("Lasagna");
    expect(get("nextWeekMeals").Wednesday.dinner).toBe("Ramen");
  });
});

describe("stampMealWeek", function () {
  it("stamps only the days that changed; clearing a day stamps it so the clear wins a merge", function () {
    var base = { Monday: { dinner: "A", _at: "5" }, Tuesday: { dinner: "B", _at: "6" } };
    var next = stampMealWeek(base, { Monday: { dinner: "A", _at: "5" }, Tuesday: {} }, 99);
    expect(next.Monday._at).toBe("5");
    expect(next.Tuesday).toEqual({ _at: "99" });
    expect(mergeMeals(base, next).Tuesday).toEqual({ _at: "99" });
    expect(Object.keys(stampMealWeek(null, {}, 1))).toEqual(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
  });
});

describe("mergeMeals", function () {
  it("days without _at (saved before this change): the remote copy wins, as before", function () {
    var local = { Monday: { dinner: "Local" } }, remote = { Monday: { dinner: "Remote" } };
    expect(mergeMeals(local, remote).Monday.dinner).toBe("Remote");
    expect(mealsAhead(local, remote)).toBe(false);
  });
  it("newer local day kept; a day missing remotely kept; every day present", function () {
    var m = mergeMeals({ Monday: { dinner: "A", _at: "5" }, Friday: { dinner: "F", _at: "1" } }, { Monday: { dinner: "B", _at: "4" } });
    expect(m.Monday.dinner).toBe("A");
    expect(m.Friday.dinner).toBe("F");
    expect(Object.keys(m)).toEqual(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
  });
  it("_at survives the server round trip (sanitize keeps it as a string)", function () {
    var clean = sanitizeHouseholdData({ meals: { Monday: { dinner: "A", _at: "1731500000000" } } });
    expect(clean.meals.Monday._at).toBe("1731500000000");
  });
});

describe("App wiring", function () {
  var app = fs.readFileSync("src/App.jsx", "utf8");
  it("setMeals builds on the newest copy of each day and stamps the days it changes", function () {
    expect(app).toContain("const base = mergeMeals(meals, stored);");
    expect(app).toContain("const resolved = typeof next === \"function\" ? next(base) : next;");
    expect(app).toContain("if (mealDayKey(safe[day]) !== mealDayKey(base[day])) safe[day]._at = now;");
    expect(app).toContain("safe[day]._wk = wk;");
    expect(MERGE_WHILE_DIRTY).toContain("meals");
  });
  it("a push carrying meals never uses the 'pushed recently' shortcut over another device's write; leftover dirty meals push after a reload", function () {
    expect(app).toContain("if (serverUpdatedAt !== lastPushedAt && pushedRecently && mergeKeyPending) {");
    expect(app).toContain('await pullLatestHouseholdData("merge-before-push");');
    expect(app).toContain("if (d.some(function(k){ return MERGE_WHILE_DIRTY.indexOf(k) !== -1; })) debouncedSync();");
  });
  it("Next Week: the same merge on write, controlled fields, and a rollover tagged by week so last week can't come back", function () {
    expect(app).toContain("const [nextWeekMeals,setNextWeekMealsRaw]=useSaved(\"nextWeekMeals\",{});");
    expect(app).toContain("return stampMealWeek(base, typeof next===\"function\"?next(base):next, Date.now(), mealsAddDays(getThisSunday(),7));");
    expect(app).toContain('value={m[meal]||""} onChange={function(e){var v=e.target.value;setNextWeekMeals(');
    expect(app).toContain('window.dispatchEvent(new CustomEvent("af-data-changed",{detail:{key:"nextWeekMeals"}}));');
    // Rollover tags weeks instead of stamping "now" (the Dec 9 wipe) — see "week tags (_wk)".
    expect(app).toContain("clearedNext[day] = { _wk: nextSunday };");
    expect(app).toContain('localStorage.setItem("af_nextWeekMeals", JSON.stringify(clearedNext));');
  });
  it("the meal editor's fields are controlled, so Save sees what was typed without a blur", function () {
    expect(app).toContain('<input key={m+"_"+editDay} value={editMeal[m]||""} onChange={e=>{var v=e.target.value;setEditMeal(p=>({...p,[m]:v}));}}');
    expect(app).toContain('<textarea value={editMeal.notes||""} onChange={e=>{var v=e.target.value;setEditMeal(p=>({...p,notes:v}));}}');
    expect(app).not.toContain("defaultValue={editMeal[m]");
  });
});

// Dec 9, 2026 wipe: a device back after a week away promoted its empty "next
// week" into This Week stamped "now"; the per-day merge kept those empty days.
// Days now carry _wk (the Sunday of the week they belong to).
describe("week tags (_wk)", function () {
  var THIS = "2026-12-06", LAST = "2026-11-29";
  it("an empty rolled-over day (no time) never beats a planned meal of the same week", function () {
    var planned = { Tuesday: { dinner: "Tacos", _at: "100", _wk: THIS } };
    var rolledEmpty = { Tuesday: { _wk: THIS } };
    expect(mergeMeals(rolledEmpty, planned).Tuesday.dinner).toBe("Tacos");
    expect(mergeMeals(planned, rolledEmpty).Tuesday.dinner).toBe("Tacos");
    expect(mealsAhead(rolledEmpty, planned)).toBe(false);
  });
  it("an empty rolled-over day doesn't beat older untagged data (older app version)", function () {
    var oldStyle = { Tuesday: { dinner: "Tacos", _at: "100" } };
    expect(mergeMeals({ Tuesday: { _wk: THIS } }, oldStyle).Tuesday.dinner).toBe("Tacos");
  });
  it("last week's copy never comes back over this week's, however recent its time", function () {
    var stale = { Monday: { dinner: "Old lasagna", _at: "999999", _wk: LAST } };
    var current = { Monday: { dinner: "Chicken soup", _at: "5", _wk: THIS } };
    expect(mergeMeals(stale, current).Monday.dinner).toBe("Chicken soup");
    expect(mergeMeals(current, stale).Monday.dinner).toBe("Chicken soup");
    expect(mealsAhead(stale, current)).toBe(false);
  });
  it("same week: newer edit wins, as before", function () {
    var a = { Friday: { dinner: "Pizza", _at: "10", _wk: THIS } }, b = { Friday: { dinner: "Soup", _at: "20", _wk: THIS } };
    expect(mergeMeals(a, b).Friday.dinner).toBe("Soup");
    expect(mealsAhead(b, a)).toBe(true);
  });
  it("stampMealWeek tags every day with the week; the tag alone isn't a change", function () {
    var base = { Monday: { dinner: "Soup", _at: "1" } };
    var out = stampMealWeek(base, { Monday: { dinner: "Soup" }, Tuesday: { dinner: "Tacos" } }, 50, THIS);
    expect(out.Monday).toEqual({ dinner: "Soup", _at: "1", _wk: THIS });
    expect(out.Tuesday).toEqual({ dinner: "Tacos", _at: "50", _wk: THIS });
    expect(out.Sunday).toEqual({ _wk: THIS });
  });
  it("rollover no longer stamps promoted days 'now'", function () {
    var app = fs.readFileSync("src/App.jsx", "utf8");
    var i = app.indexOf("function computeMealsRollover");
    var body = app.slice(i, app.indexOf("\n}\n", i));
    expect(body).not.toContain("stampMealWeek(");
    expect(body).toContain("mealsAddDays(storedWeekOf, 7) === thisSunday");
    expect(body).toContain("d._wk = thisSunday");
  });
});
