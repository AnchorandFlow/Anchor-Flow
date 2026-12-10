// tests/unit/focus-tools.test.js — per-person Focus tools storage + Today logic.
import { describe, it, expect } from "vitest";
import {
  FOCUS_TOOLS, FOCUS_TOOL_IDS, readFocusTools, saveFocusTools, setAllFocusTools, countOn, currentPersonKey,
  readFocusDay, saveFocusDay, nextStepQueue, deferItem, markDoneToday, lowEnergyPick, fromLabel, addDays,
  readSnoozes, snoozeUntil,
} from "../../src/lib/focusTools.js";

function mem(init) {
  var d = Object.assign({}, init || {});
  return { getItem: function (k) { return k in d ? d[k] : null; }, setItem: function (k, v) { d[k] = String(v); }, _d: d };
}

describe("Focus tools storage", function () {
  it("has the 9 tools; everything defaults off", function () {
    expect(FOCUS_TOOL_IDS).toEqual(["nextStep", "lowEnergy", "gentleRollover", "quickCapture", "focusTimer", "routinePlayer", "breakItDown", "repeatReminders", "calmScreen"]);
    var f = readFocusTools("p_me", mem());
    expect(countOn(f)).toBe(0);
    FOCUS_TOOL_IDS.forEach(function (id) { expect(f[id]).toBe(false); });
  });
  it("each person's settings are separate", function () {
    var s = mem();
    saveFocusTools("p_lindsey", { nextStep: true, quickCapture: true }, s);
    expect(readFocusTools("p_lindsey", s).nextStep).toBe(true);
    expect(countOn(readFocusTools("p_twyla", s))).toBe(0);
    saveFocusTools("p_twyla", { lowEnergy: true }, s);
    expect(readFocusTools("p_lindsey", s).lowEnergy).toBe(false);
    expect(readFocusTools("p_twyla", s).nextStep).toBe(false);
  });
  it("coming-soon tools never turn on; Turn all on = the 4 available", function () {
    var s = mem();
    saveFocusTools("p", { routinePlayer: true, calmScreen: true }, s);
    expect(countOn(readFocusTools("p", s))).toBe(0);
    setAllFocusTools("p", true, s);
    expect(countOn(readFocusTools("p", s))).toBe(FOCUS_TOOLS.filter(function (t) { return t.phase === 1; }).length);
    setAllFocusTools("p", false, s);
    expect(countOn(readFocusTools("p", s))).toBe(0);
  });
  it("ignores junk and non-true values", function () {
    var s = mem({ af_focusTools: JSON.stringify({ p: { nextStep: "true", lowEnergy: 1, bogus: true } }) });
    expect(countOn(readFocusTools("p", s))).toBe(0);
    expect(readFocusTools("p", mem({ af_focusTools: "not json" })).nextStep).toBe(false);
  });
  it("person key comes from af_myPersonId, else this device", function () {
    expect(currentPersonKey(mem({ af_myPersonId: "p_jun" }))).toBe("p_jun");
    expect(currentPersonKey(mem({ af_myPersonId: JSON.stringify("p_jun") }))).toBe("p_jun");
    expect(currentPersonKey(mem())).toBe("_device");
  });
});

describe("today's state", function () {
  it("resets on a new date (midnight)", function () {
    var s = mem();
    saveFocusDay("p", "2026-12-09", { lowEnergy: true, later: ["a"], doneIds: ["b"] }, s);
    expect(readFocusDay("p", "2026-12-09", s)).toMatchObject({ lowEnergy: true, later: ["a"], doneIds: ["b"] });
    expect(readFocusDay("p", "2026-12-10", s)).toMatchObject({ lowEnergy: false, later: [], doneIds: [] });
  });
});

describe("One next step", function () {
  var items = [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }];
  it("keeps Today's order", function () {
    expect(nextStepQueue(items, { later: [] }).map(function (x) { return x.id; })).toEqual(["a", "b", "c"]);
  });
  it("Not now moves an item to the end, in the order deferred", function () {
    var d = deferItem({ later: [] }, "a");
    expect(nextStepQueue(items, d).map(function (x) { return x.id; })).toEqual(["b", "c", "a"]);
    d = deferItem(d, "b");
    expect(nextStepQueue(items, d).map(function (x) { return x.id; })).toEqual(["c", "a", "b"]);
  });
  it("Done counts once and leaves the deferred list", function () {
    var d = markDoneToday(deferItem({ later: [], doneIds: [] }, "a"), "a");
    d = markDoneToday(d, "a");
    expect(d.doneIds).toEqual(["a"]);
    expect(d.later).toEqual([]);
  });
});

describe("Low-energy day", function () {
  var items = [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }, { id: "5" }];
  it("first three when nothing is pinned", function () {
    expect(lowEnergyPick(items, []).map(function (x) { return x.id; })).toEqual(["1", "2", "3"]);
  });
  it("pinned essentials, in Today's order", function () {
    expect(lowEnergyPick(items, ["5", "2"]).map(function (x) { return x.id; })).toEqual(["2", "5"]);
  });
});

describe("Gentle rollover", function () {
  var now = new Date(2026, 11, 9); // Wednesday Dec 9
  it("From labels", function () {
    expect(fromLabel("2026-12-08", now)).toBe("From yesterday");
    expect(fromLabel("2026-12-07", now)).toBe("From Monday");
    expect(fromLabel("2026-11-30", now)).toBe("From Nov 30");
    expect(fromLabel("", now)).toBe("");
  });
  it("Tomorrow date and reminder snooze per person", function () {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    var s = mem();
    snoozeUntil("p_a", "r1", "2026-12-10", s);
    expect(readSnoozes("p_a", s)).toEqual({ r1: "2026-12-10" });
    expect(readSnoozes("p_b", s)).toEqual({});
  });
});
