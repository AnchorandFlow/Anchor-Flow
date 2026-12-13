// @vitest-environment node
// Text on dark backgrounds must be readable. The real App in headless Chrome
// (tests/visual/harness, contrast=1 mode): every visible text, field value
// (including the colour typed text will get), placeholder, select and
// contenteditable is measured against the colour actually behind it.
// Fails on anything on a DARK background (relative luminance < 0.2) under
// 3:1 (placeholders 2:1). Covers every screen with a dark surface — the
// Vault and Safe Harbor navy, the old look's Flow shell, Tide Pool, Calendar —
// in both looks, with the Calm and Night themes. Emoji-only text is skipped
// (emoji draw in their own colours).
// Skipped when no Chrome binary is found (set CHROME_PATH).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startServer, captureScreen, CHROME, REDESIGN_STEPS, ANCHOR_REDESIGN_STEPS, LEGACY_STEPS, ANCHOR_LEGACY_STEPS } from "../visual/capture.mjs";

var TRIP_NEW = [["Trips", null], ["Trip", "Cannon Beach"], ["Trip notes", "Notes"]];
var TRIP_OLD = [["Trips", null], ["Trip", "Coast weekend"], ["Trip notes", "Notes"]];
function pick(steps, tabs) { var o = {}; tabs.forEach(function (t) { if (steps[t]) o[t] = steps[t]; }); return o; }
var NEW = Object.assign(pick(ANCHOR_REDESIGN_STEPS, ["vault:home", "vault:safeharbor"]), pick(REDESIGN_STEPS, ["tidepool"]), { "vault:trips": TRIP_NEW });
var OLD = Object.assign(
  pick(ANCHOR_LEGACY_STEPS, Object.keys(ANCHOR_LEGACY_STEPS).filter(function (t) { return /^vault:/.test(t) || t === "cove"; })),
  pick(LEGACY_STEPS, ["shop", "meals", "calendar", "waves", "tidepool"]),
  { flowhome: [["Flow", null]], anchor: [["Today", null]], "vault:trips": TRIP_OLD });
var JOBS = [];
[["new", true, NEW], ["old", false, OLD]].forEach(function (look) {
  [["calm", null], ["night", { theme: "night" }]].forEach(function (theme) {
    Object.keys(look[2]).forEach(function (tab) { JOBS.push({ name: look[0] + "-" + theme[0] + " " + tab, tab: tab, steps: look[2][tab], redesign: look[1], seed: theme[1] }); });
  });
});

describe.skipIf(!CHROME)("contrast on dark backgrounds", function () {
  var srv, found = [], errors = [];
  beforeAll(async function () {
    srv = await startServer();
    var queue = JOBS.slice();
    async function worker() {
      while (queue.length) {
        var j = queue.shift();
        var o = { redesign: j.redesign, anchor: true, plus: true, scope: "root", contrast: true };
        if (j.seed) o.seed = j.seed;
        try {
          var snaps = await captureScreen(srv.url, j.tab, j.steps, o);
          Object.keys(snaps).forEach(function (step) {
            snaps[step].low.filter(function (x) { return x.dark; }).forEach(function (x) {
              found.push(j.name + ":" + step + " — " + x.kind + " " + JSON.stringify(x.text) + " " + x.fg + " on " + x.bg + " (" + x.ratio + ":1)" + (x.tid ? " [" + x.tid + "]" : ""));
            });
          });
        } catch (e) { errors.push(j.name + ": " + String(e.message).slice(0, 200)); }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  }, 1500000);
  afterAll(async function () { if (srv) await srv.server.close(); });

  it("every screen loaded", function () {
    expect(errors).toEqual([]);
  });
  it("no low-contrast text on dark backgrounds", function () {
    var unique = found.filter(function (f, i) { return found.indexOf(f) === i; });
    expect(unique, unique.length + " spot(s):\n" + unique.join("\n")).toEqual([]);
  });
});
