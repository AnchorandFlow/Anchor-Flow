// @vitest-environment node
// The "Show emojis" setting must never leave a control with nothing on it.
// The real App in headless Chrome (tests/visual/harness, blank=1 mode): every
// new-look screen is opened twice, with emojis on and off. A visible button,
// tab, option, link, label or clickable chip that shows nothing (no text, no
// icon, no image) only when emojis are off was blanked by the setting — that
// fails. Includes Lighthouse › Plan › Loops with the icon picker open.
// Skipped when no Chrome binary is found (set CHROME_PATH).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startServer, captureScreen, CHROME, REDESIGN_STEPS, ANCHOR_REDESIGN_STEPS } from "../visual/capture.mjs";

var LOOPS = [["Plan", "Plan"], ["Plan Loops", "Loops"], ["Loop add", "+ Add Loop"]];
var JOBS = [];
Object.keys(REDESIGN_STEPS).forEach(function (t) { JOBS.push({ tab: t, steps: REDESIGN_STEPS[t], anchor: false }); });
Object.keys(ANCHOR_REDESIGN_STEPS).forEach(function (t) { JOBS.push({ tab: t, steps: ANCHOR_REDESIGN_STEPS[t], anchor: true }); });
JOBS.push({ name: "lighthouse loops", tab: "lighthouse", steps: LOOPS, anchor: false });

describe.skipIf(!CHROME)("emoji setting never blanks a control", function () {
  var srv, found = [], errors = [], loopsPicker = null;
  beforeAll(async function () {
    srv = await startServer();
    var queue = JOBS.slice();
    async function worker() {
      while (queue.length) {
        var j = queue.shift(), name = j.name || j.tab;
        var o = { redesign: true, plus: true, scope: "root", blank: true };
        if (j.anchor) o.anchor = true;
        try {
          var on = await captureScreen(srv.url, j.tab, j.steps, Object.assign({ emojis: true }, o));
          var off = await captureScreen(srv.url, j.tab, j.steps, o);
          Object.keys(off).forEach(function (step) {
            var before = {};
            (on[step] || []).forEach(function (x) { before[x.path] = true; });
            off[step].forEach(function (x) {
              if (!before[x.path]) found.push(name + ":" + step + " — " + (x.tid ? "[" + x.tid + "] " : "") + x.html);
            });
          });
          if (name === "lighthouse loops") loopsPicker = off["Loop add"] || null;
        } catch (e) { errors.push(name + ": " + String(e.message).slice(0, 200)); }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  }, 1500000);
  afterAll(async function () { if (srv) await srv.server.close(); });

  it("every screen loaded", function () {
    expect(errors).toEqual([]);
    expect(loopsPicker, "the Loops add form opened").not.toBeNull();
  });
  it("no control is empty only because emojis are off", function () {
    var unique = found.filter(function (f, i) { return found.indexOf(f) === i; });
    expect(unique, unique.length + " control(s):\n" + unique.join("\n")).toEqual([]);
  });
});
