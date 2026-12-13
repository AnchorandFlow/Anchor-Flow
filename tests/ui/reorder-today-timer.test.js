// @vitest-environment node
// Reordering a child's subjects from Lighthouse › Plan › Today and from the
// focus timer — the real App in headless Chrome (tests/visual/harness, new
// look, two-device sync mode hhsync=1: the app's household calls go to the
// dev server's in-memory row, /__hh).
//  1. Lindsey moves Art up in Today → the child's saved order changes (server),
//     and the focus-block setup opens in that order.
//  2. In the setup, she reorders with "Keep this order" OFF and starts →
//     the saved order (and Today) stay as they were. Up next can be reordered
//     while the block runs; that changes only this block.
//  3. Refresh / Twyla's phone: Today and Curriculum show the saved order.
// Skipped when no Chrome binary is found (set CHROME_PATH).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startServer, captureScreen, CHROME } from "../visual/capture.mjs";
import { householdData, BETA_HH } from "../visual/fixtures.js";

var OLD = "2026-11-01T00:00:00.000Z";
var D = "2026-11-13";
function curricula(row) { return row.data.schoolData.p_jun.homeschool.curricula.slice().sort(function (a, b) { return (a.order == null ? 99 : a.order) - (b.order == null ? 99 : b.order); }).map(function (c) { return c.subject; }); }
// order of subjects as they appear in a snapshot, by a per-subject marker
function orderIn(html, marker) {
  return ["Math", "Reading", "Art"].map(function (n) { return { n: n, i: html.indexOf(marker(n)) }; })
    .filter(function (x) { return x.i !== -1; }).sort(function (a, b) { return a.i - b.i; }).map(function (x) { return x.n; });
}
var TODAY_ROW = function (n) { return 'data-testid="lh-today-row-e_' + n + '"'; };
var SETUP_ROW = function (n) { return 'aria-label="Include ' + n + '"'; };
var CUR_ROW = function (n) { return 'aria-label="Move ' + n + ' up"'; };

describe.skipIf(!CHROME)("reorder subjects from Today and the focus timer", function () {
  var srv, base, s1, row1, s2, row2, s3, s4;
  var opts = { redesign: true, plus: true, hhsync: true, scope: "root" };
  var seed = function (me) { var f = {}; f[me] = { focusTimer: true }; return { focusTools: f }; };
  async function row() { return (await fetch(base + "/__hh/row")).json(); }
  var OPEN_PLAN = [["child", "#lh-child-p_jun"], ["plan", "#lh-tab-plan"]];

  beforeAll(async function () {
    srv = await startServer();
    base = srv.url.replace(/\/$/, "");
    var data = householdData(BETA_HH, {});
    data.schoolData = { p_jun: { type: null, public: { teachers: [], calEvents: [], spiritDays: [], teacherAppWeek: {}, schedule: "", notes: "" },
      homeschool: { umbrella: {}, curricula: [{ id: "c1", subject: "Math", name: "", website: "", notes: "" }, { id: "c2", subject: "Reading", name: "", website: "", notes: "" }, { id: "c3", subject: "Art", name: "", website: "", notes: "" }], lessons: [], activities: [], attendance: {} } } };
    data.lighthouse = JSON.parse(JSON.stringify(data.lighthouse));
    data.lighthouse.homeschool.p_jun.daily = {};
    data.lighthouse.homeschool.p_jun.daily[D] = { attendance: null, dayType: null, entries: ["Math", "Reading", "Art"].map(function (n) { return { id: "e_" + n, subject: n, title: n + " lesson", done: false, notes: "" }; }) };
    await fetch(base + "/__hh/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: BETA_HH, data: data, updated_at: "2026-11-13T15:00:00.000Z" }) });

    // 1. Today: Art up (Math, Reading, Art → Math, Art, Reading); then the setup.
    s1 = await captureScreen(srv.url, "lighthouse", OPEN_PLAN.concat([
      ["today", "!wait:300"], ["moved", "#lh-today-up-e_Art"], ["pushed", "!wait:5000"],
      ["setup", "#focus-block-start"], ["closed", "^@button:Cancel"],
    ]), Object.assign({ me: "p_lin", t0: OLD, seed: seed("p_lin") }, opts));
    row1 = await row();

    // 2. Setup: Reading up (→ Math, Reading, Art), "Keep this order" OFF, Start;
    //    then reorder Up next while running.
    s2 = await captureScreen(srv.url, "lighthouse", OPEN_PLAN.concat([
      ["setup", "#focus-block-start"], ["reordered", "^#fb-up-2"], ["keep off", "^#fb-keep-order"], ["started", "^#fb-go"],
      ["upnext moved", "^#fb-next-down-1"], ["pushed", "!wait:5000"], ["ended", "^#fb-end"],
    ]), Object.assign({ me: "p_lin", t0: OLD, seed: seed("p_lin") }, opts));
    row2 = await row();

    // 3. Refresh (Lindsey) and Twyla's phone.
    s3 = await captureScreen(srv.url, "lighthouse", OPEN_PLAN.concat([["today", "!wait:300"], ["curriculum", "^@span:Curriculum"]]), Object.assign({ me: "p_lin", t0: OLD, seed: seed("p_lin") }, opts));
    s4 = await captureScreen(srv.url, "lighthouse", OPEN_PLAN.concat([["today", "!wait:300"], ["setup", "#focus-block-start"]]), Object.assign({ me: "p_twy", t0: OLD, seed: seed("p_twy") }, opts));
  }, 600000);
  afterAll(async function () { if (srv) await srv.server.close(); });

  it("Today starts in the saved order and the arrows are 44px", function () {
    expect(orderIn(s1.today, TODAY_ROW)).toEqual(["Math", "Reading", "Art"]);
    expect(s1.today).toMatch(/data-testid="lh-today-up-e_Art"[^>]*width: 44px; height: 44px/);
  });
  it("moving Art up in Today changes the child's saved order (synced)", function () {
    expect(orderIn(s1.moved, TODAY_ROW)).toEqual(["Math", "Art", "Reading"]);
    expect(curricula(row1)).toEqual(["Math", "Art", "Reading"]);
  });
  it("the focus-timer setup opens in that order", function () {
    expect(orderIn(s1.setup, SETUP_ROW)).toEqual(["Math", "Art", "Reading"]);
  });
  it("setup reorder with 'Keep this order' off changes this block only", function () {
    expect(orderIn(s2.reordered, SETUP_ROW)).toEqual(["Math", "Reading", "Art"]);
    expect(s2["keep off"]).toMatch(/data-testid="fb-keep-order"/);
    expect(curricula(row2)).toEqual(["Math", "Art", "Reading"]);   // saved order unchanged
  });
  it("Up next can be reordered while the block runs (this block only)", function () {
    // block: Math | Reading | Art → Up next shows break, Reading, break; moving Reading later puts Art first
    var before = s2.started.slice(s2.started.indexOf("Up next"));
    var after = s2["upnext moved"].slice(s2["upnext moved"].indexOf("Up next"));
    expect(before.indexOf(">Reading<")).toBeLessThan(before.indexOf(">Art<") === -1 ? Infinity : before.indexOf(">Art<"));
    expect(after.indexOf(">Art<")).toBeGreaterThan(-1);
    expect(after.indexOf(">Art<")).toBeLessThan(after.indexOf(">Reading<") === -1 ? Infinity : after.indexOf(">Reading<"));
    expect(curricula(row2)).toEqual(["Math", "Art", "Reading"]);
  });
  it("after a refresh: Today and Curriculum show the saved order", function () {
    expect(orderIn(s3.today, TODAY_ROW)).toEqual(["Math", "Art", "Reading"]);
    expect(orderIn(s3.curriculum, CUR_ROW)).toEqual(["Math", "Art", "Reading"]);
  });
  it("Twyla's phone: same order in Today and in the timer setup", function () {
    expect(orderIn(s4.today, TODAY_ROW)).toEqual(["Math", "Art", "Reading"]);
    expect(orderIn(s4.setup, SETUP_ROW)).toEqual(["Math", "Art", "Reading"]);
  });
});
