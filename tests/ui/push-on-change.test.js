// @vitest-environment node
// A change to a synced key reaches Supabase on its own: one real change per
// area in the real App (tests/visual/harness, new look, two-device sync mode
// hhsync=1 — the app's household calls go to the dev server's in-memory row),
// then the dev server's request log must show a merge push carrying that key
// within a few seconds. Nothing else changes during each capture, so the push
// can only come from that change. Before the fix, school info, the month meal
// plan, Cove lists and the feature switches sat unsent until some unrelated
// change pushed (see tests/unit/sync-push-coverage.test.js).
// Skipped when no Chrome binary is found (set CHROME_PATH).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startServer, captureScreen, CHROME } from "../visual/capture.mjs";
import { householdData, BETA_HH } from "../visual/fixtures.js";

var T0 = "2026-11-13T15:00:00.000Z";
var WAIT = "!wait:5000"; // the normal push waits ~3 s after a change
var COVE_INPUT = 'input[placeholder^="New list name"]';
var CASES = [
  { name: "Lighthouse attendance", key: "schoolData", tab: "lighthouse", steps: ["#lh-child-p_jun", "#lh-tab-plan", "^@button:Present"] },
  { name: "Lighthouse school info", key: "schoolData", tab: "lighthouse", steps: ["#lh-child-p_oll", "#lh-tab-records", '!type:[data-testid="lh-school-name"]|Lincoln Elementary', "^@button:Save"] },
  { name: "Month meal plan", key: "monthMeals", tab: "meals", steps: ["#meals-tab-month", '!type:input[placeholder="Dinner…"]|Chili night', '!blur:input[placeholder="Dinner…"]'] },
  { name: "Cove: new list", key: "cove_lists_v1", tab: "cove", steps: ["!type:" + COVE_INPUT + "|Camping", "!key:" + COVE_INPUT + "|Enter"] },
  { name: "Settings: Tide Pool switch", key: "tidePoolEnabled", tab: "settings", steps: ["#settings-pill-flow", "!clicknear:Tide Pool"] },
];

describe.skipIf(!CHROME)("a change pushes on its own", function () {
  var srv, base, results = {};
  async function reset() {
    await fetch(base + "/__hh/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: BETA_HH, data: householdData(BETA_HH, {}), updated_at: T0 }) });
  }
  async function pushes() {
    return (await (await fetch(base + "/__hh/log")).json()).filter(function (e) { return e.m === "POST" && /merge_household_data/.test(e.u); });
  }
  beforeAll(async function () {
    srv = await startServer();
    base = srv.url.replace(/\/$/, "");
    for (var c of CASES) {
      await reset();
      var steps = [["loaded", "!wait:500"]].concat(c.steps.map(function (s, i) { return ["s" + i, s]; })).concat([["after", WAIT]]);
      var snaps = await captureScreen(srv.url, c.tab, steps, { redesign: true, plus: true, hhsync: true, t0: T0, scope: "root" });
      results[c.name] = { pushes: await pushes(), html: snaps.after };
    }
  }, 600000);
  afterAll(async function () { if (srv) await srv.server.close(); });

  CASES.forEach(function (c) {
    it(c.name + " → pushes " + c.key, function () {
      var r = results[c.name];
      var carried = r.pushes.map(function (p) { return p.patch || ""; });
      expect(carried.some(function (keys) { return keys.split(",").indexOf(c.key) !== -1; }), "pushes seen: " + JSON.stringify(carried)).toBe(true);
    });
  });
});
