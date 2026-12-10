// @vitest-environment node
// Meals survive save → reload → a second device → a device back after a week
// away. The real App in headless Chrome (tests/visual/harness), new look,
// two-device sync mode (hhsync=1: the app's household REST calls go to the
// dev server's in-memory row, /__hh).
//
// Regression for the Dec 9, 2026 wipe: a device whose last week rollover was
// a week earlier (its "next week" empty) opened mid-week, promoted that empty
// week into This Week stamped "now", and the per-day merge then preferred
// those empty days on the server and every other device.
//
// Skipped when no Chrome binary is found (set CHROME_PATH).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startServer, captureScreen, CHROME } from "../visual/capture.mjs";
import { householdData, BETA_HH } from "../visual/fixtures.js";

var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var OLD = "2026-11-01T00:00:00.000Z"; // "last synced" long before the server row
var T_PLANNED = String(new Date(2026, 10, 9, 8, 0).getTime()); // meals planned Mon Nov 9
var T_LASTWEEK = String(new Date(2026, 10, 2, 8, 0).getTime());

function stamp(week, at) {
  var out = {};
  DAYS.forEach(function (d) { out[d] = Object.assign({}, week[d] || {}, at ? { _at: at } : {}); });
  return out;
}
function dinners(meals) { var o = {}; DAYS.forEach(function (d) { o[d] = (meals && meals[d] && meals[d].dinner) || ""; }); return o; }
function day(html, d) { var i = html.indexOf('data-testid="meals-day-' + d + '"'); if (i < 0) return ""; var j = html.indexOf('data-testid="meals-day-', i + 10); return html.slice(i, j < 0 ? i + 4000 : j); }

describe.skipIf(!CHROME)("meals: save, reload, second device, device back after a week", function () {
  var srv, base, seeded, afterSave, reload, twyla, afterStale, back, rowAfterSave, rowAfterStale;
  async function row() { return (await (await fetch(base + "/__hh/row")).json()); }
  var opts = { redesign: true, plus: true, hhsync: true, scope: "root" };

  beforeAll(async function () {
    srv = await startServer();
    base = srv.url.replace(/\/$/, "");
    // Server row: the household as it is today — this week planned (old-style
    // days: a planned time, no week tag), next week empty.
    var data = householdData(BETA_HH, {});
    seeded = stamp(data.meals, T_PLANNED);
    data.meals = seeded;
    data.mealsWeekOf = "2026-11-08";
    data.nextWeekMeals = stamp({}, T_PLANNED);
    await fetch(base + "/__hh/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: BETA_HH, data: data, updated_at: "2026-11-13T15:00:00.000Z" }) });

    // 1. Lindsey adds Wednesday's dinner.
    afterSave = await captureScreen(srv.url, "meals", [
      ["open", "#meals-edit-Wednesday"],
      ["typing", "!type:input[placeholder=\"Dinner…\"]|Chili night"],
      ["saved", "^@button:Save"],
      ["pushed", "!wait:6000"],
    ], Object.assign({ me: "p_lin", t0: OLD }, opts));
    rowAfterSave = await row();

    // 2. Reload (fresh storage, pulls the server).
    reload = await captureScreen(srv.url, "meals", [["loaded", "!wait:4000"]], Object.assign({ me: "p_lin", t0: OLD }, opts));
    // 3. Second device: Twyla.
    twyla = await captureScreen(srv.url, "meals", [["loaded", "!wait:4000"]], Object.assign({ me: "p_twy", t0: OLD }, opts));

    // 4. A device back after a week away: last rollover Nov 1, its next week
    //    empty, This Week still last week's plan. Opens Friday Nov 13.
    var lastWeek = stamp({ Monday: { dinner: "Old lasagna" }, Tuesday: { dinner: "Old stir fry" } }, T_LASTWEEK);
    afterStale = await captureScreen(srv.url, "meals", [["loaded", "!wait:8000"]], Object.assign({ me: "p_twy", t0: OLD,
      seed: { mealsWeekOf: "2026-11-01", meals: lastWeek, nextWeekMeals: stamp({}, T_LASTWEEK) } }, opts));
    rowAfterStale = await row();

    // 5. Lindsey opens again.
    back = await captureScreen(srv.url, "meals", [["loaded", "!wait:4000"]], Object.assign({ me: "p_lin", t0: OLD }, opts));
  }, 600000);
  afterAll(async function () { if (srv) await srv.server.close(); });

  it("a saved dinner reaches the server", function () {
    expect(day(afterSave.saved, "Wednesday")).toContain("Chili night");
    expect(dinners(rowAfterSave.data.meals).Wednesday).toBe("Chili night");
  });

  it("reload and a second device both show the week", function () {
    ["Tuesday", "Wednesday", "Friday"].forEach(function (d) {
      var want = { Tuesday: "Tacos", Wednesday: "Chili night", Friday: "Homemade pizza" }[d];
      expect(day(reload.loaded, d)).toContain(want);
      expect(day(twyla.loaded, d)).toContain(want);
    });
  });

  it("a device back after a week away doesn't wipe the week on the server", function () {
    var got = dinners(rowAfterStale.data.meals);
    expect(got.Monday).toBe("Chicken soup");
    expect(got.Tuesday).toBe("Tacos");
    expect(got.Wednesday).toBe("Chili night");
    expect(got.Thursday).toBe("Pasta night");
    expect(got.Friday).toBe("Homemade pizza");
    expect(got.Sunday).toBe("Roast chicken");
    // and last week's plan didn't come back as this week
    expect(JSON.stringify(rowAfterStale.data.meals)).not.toContain("Old lasagna");
  });

  it("…and that device shows the real week too", function () {
    expect(day(afterStale.loaded, "Tuesday")).toContain("Tacos");
    expect(day(afterStale.loaded, "Wednesday")).toContain("Chili night");
    expect(afterStale.loaded).not.toContain("Old lasagna");
  });

  it("the first device still has every meal afterwards", function () {
    expect(day(back.loaded, "Monday")).toContain("Chicken soup");
    expect(day(back.loaded, "Wednesday")).toContain("Chili night");
    expect(day(back.loaded, "Friday")).toContain("Homemade pizza");
  });
});
