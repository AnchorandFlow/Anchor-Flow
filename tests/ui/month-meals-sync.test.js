// @vitest-environment node
// Monthly Meal Plan across devices: the real App in headless Chrome
// (tests/visual/harness, new look, two-device sync mode hhsync=1 — the
// app's household calls go to the dev server's in-memory row, /__hh).
//  1. A device with an OLD month plan (and unsent edits) opens after another
//     device saved newer days, then edits an unrelated cell: the newer days
//     stay, on the server and on that device.
//  2. A device whose month plan is EMPTY edits one cell and pushes: the full
//     month on the server stays.
// Skipped when no Chrome binary is found (set CHROME_PATH).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startServer, captureScreen, CHROME } from "../visual/capture.mjs";
import { householdData, BETA_HH } from "../visual/fixtures.js";

var SERVER_TS = "2026-11-13T15:00:00.000Z";
var OLD = "2026-11-01T00:00:00.000Z";
var NEW_AT = String(new Date(2026, 10, 12, 20, 0).getTime());
var FIRST = 'input[placeholder="Dinner…"]';
function cells(o) { var c = {}; Object.keys(o || {}).forEach(function (k) { if (k.charAt(0) !== "_") c[k] = o[k]; }); return c; }

describe.skipIf(!CHROME)("month plan: old or empty copies never win", function () {
  var srv, base, stale, rowStale, rowEmpty;
  var opts = { redesign: true, plus: true, hhsync: true, scope: "root" };
  async function reset(month) {
    var data = householdData(BETA_HH, {});
    data.monthMeals = month;
    await fetch(base + "/__hh/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: BETA_HH, data: data, updated_at: SERVER_TS }) });
  }
  async function row() { return (await fetch(base + "/__hh/row")).json(); }
  // Edit Week 1 Sunday (the first month cell) and leave the field.
  var EDIT = [["month", "#meals-tab-month"], ["typed", "!type:" + FIRST + "|Fish tacos"], ["left", "!blur:" + FIRST], ["pushed", "!wait:6000"]];

  beforeAll(async function () {
    srv = await startServer();
    base = srv.url.replace(/\/$/, "");
    // 1. Another device saved newer days.
    await reset({ w1_Monday: "Soup", w2_Monday: "Tacos", _at: { w1_Monday: NEW_AT, w2_Monday: NEW_AT } });
    stale = await captureScreen(srv.url, "meals", EDIT, Object.assign({ me: "p_twy", t0: OLD, seed: {
      monthMeals: { w1_Monday: "Old soup", w2_Monday: "", w3_Friday: "Pizza" }, dirtyKeys: ["monthMeals"] } }, opts));
    rowStale = await row();
    // 2. A full month on the server; this device's copy is empty.
    await reset({ w1_Monday: "Soup", w1_Tuesday: "Tacos", w2_Friday: "Pizza", w3_Wednesday: "Chili", w4_Saturday: "Fish" });
    await captureScreen(srv.url, "meals", EDIT, Object.assign({ me: "p_lin", t0: SERVER_TS, seed: { monthMeals: {} } }, opts));
    rowEmpty = await row();
  }, 600000);
  afterAll(async function () { if (srv) await srv.server.close(); });

  it("old copy: the newer days stay on the server; this device's own new cells are added", function () {
    expect(cells(rowStale.data.monthMeals)).toEqual({ w1_Monday: "Soup", w2_Monday: "Tacos", w3_Friday: "Pizza", w1_Sunday: "Fish tacos" });
  });
  it("old copy: that device now shows the newer days", function () {
    expect(stale.pushed).toContain('value="Soup"');
    expect(stale.pushed).toContain('value="Tacos"');
    expect(stale.pushed).not.toContain('value="Old soup"');
  });
  it("empty copy: the full month stays on the server, plus the one new cell", function () {
    expect(cells(rowEmpty.data.monthMeals)).toEqual({ w1_Monday: "Soup", w1_Tuesday: "Tacos", w2_Friday: "Pizza", w3_Wednesday: "Chili", w4_Saturday: "Fish", w1_Sunday: "Fish tacos" });
  });
});
