// tests/unit/focus-block.test.js — Lighthouse focus block (Focus tools › focusTimer).
import { describe, it, expect } from "vitest";
import {
  buildSteps, startRun, currentStep, upNext, leftMs, reachedZero, markTimeUp, pause, resume, addFive, spentMins,
  finishStep, endBlock, saveRun, loadRun, runningKids, logMinutes, loadMinutes, mergeFocusMinutes, subjectTotals,
  fmtClock, fmtMins, MINUTES_KEY,
} from "../../src/lib/focusBlock.js";
import { SYNC_KEYS, sanitizeHouseholdData, MERGE_WHILE_DIRTY } from "../../src/sync-core.js";

function mem(init) {
  var d = Object.assign({}, init || {});
  return { getItem: function (k) { return k in d ? d[k] : null; }, setItem: function (k, v) { d[k] = String(v); }, removeItem: function (k) { delete d[k]; }, _d: d };
}
var MIN = 60000;
var T0 = new Date(2026, 11, 10, 9, 0, 0).getTime();
var choices = [{ subject: "Math", mins: 1, on: true, note: "Pages 2–6" }, { subject: "Art", mins: 15, on: false }, { subject: "Reading", mins: 20, on: true }, { subject: "Science", mins: 20, on: true }];

describe("setup → steps", function () {
  it("skips switched-off subjects; breaks only between subjects", function () {
    var s = buildSteps(choices, true);
    expect(s.map(function (x) { return x.kind + ":" + x.subject + ":" + x.mins; })).toEqual(["subject:Math:1", "break:Brain break:10", "subject:Reading:20", "break:Brain break:10", "subject:Science:20"]);
    expect(buildSteps(choices, false).every(function (x) { return x.kind === "subject"; })).toBe(true);
    expect(s[0].note).toBe("Pages 2–6");
  });
  it("clamps minutes to 1–120", function () {
    var s = buildSteps([{ subject: "A", mins: 0, on: true }, { subject: "B", mins: 500, on: true }, { subject: "C", mins: "x", on: true }], false);
    expect(s.map(function (x) { return x.mins; })).toEqual([1, 120, 20]);
  });
});

describe("timer", function () {
  var steps = buildSteps(choices, true);
  it("counts down from an end timestamp (survives a locked phone)", function () {
    var r = startRun("p_jun", "June", steps, T0);
    expect(leftMs(r, T0 + 30000)).toBe(30000);
    // phone locked 2 minutes: nothing ticked, but the time is still right
    expect(leftMs(r, T0 + 2 * MIN)).toBe(0);
    expect(reachedZero(r, T0 + 2 * MIN)).toBe(true);
  });
  it("stops at zero and does not auto-advance; a 1-min subject logs 1 min", function () {
    var r = markTimeUp(startRun("p_jun", "June", steps, T0));
    expect(currentStep(r).subject).toBe("Math");
    expect(leftMs(r, T0 + 10 * MIN)).toBe(0);
    expect(spentMins(r, T0 + 10 * MIN)).toBe(1);
    var f = finishStep(r, T0 + 10 * MIN);
    expect(f.logged).toEqual({ subject: "Math", mins: 1 });
    expect(currentStep(f.run).kind).toBe("break");
  });
  it("pause stops the clock; resume continues; paused time isn't counted", function () {
    var r = startRun("p_jun", "June", buildSteps([{ subject: "Reading", mins: 20, on: true }], false), T0);
    r = pause(r, T0 + 5 * MIN);
    expect(leftMs(r, T0 + 30 * MIN)).toBe(15 * MIN);
    r = resume(r, T0 + 30 * MIN);
    expect(leftMs(r, T0 + 31 * MIN)).toBe(14 * MIN);
    expect(spentMins(r, T0 + 31 * MIN)).toBe(6);
  });
  it("+5 adds five minutes, running or after time's up", function () {
    var r = startRun("k", "K", buildSteps([{ subject: "Math", mins: 1, on: true }], false), T0);
    expect(leftMs(addFive(r, T0), T0)).toBe(6 * MIN);
    var up = markTimeUp(r);
    var more = addFive(up, T0 + 3 * MIN);
    expect(more.timeUp).toBe(false);
    expect(leftMs(more, T0 + 3 * MIN)).toBe(5 * MIN);
    expect(spentMins(more, T0 + 8 * MIN)).toBe(6);
  });
  it("breaks are never logged; finishing the last step finishes the block", function () {
    var r = startRun("k", "K", buildSteps([{ subject: "Math", mins: 1, on: true }, { subject: "Art", mins: 1, on: true }], true), T0);
    r = finishStep(markTimeUp(r), T0 + MIN).run;
    var b = finishStep(markTimeUp(r), T0 + 12 * MIN);
    expect(b.logged).toBeNull();
    var last = finishStep(markTimeUp(b.run), T0 + 13 * MIN);
    expect(last.logged).toEqual({ subject: "Art", mins: 1 });
    expect(last.run.finished).toBe(true);
  });
  it("End block saves the partial minutes", function () {
    var r = startRun("k", "K", buildSteps([{ subject: "Reading", mins: 20, on: true }], false), T0);
    expect(endBlock(r, T0 + 7 * MIN + 10000).logged).toEqual({ subject: "Reading", mins: 7 });
    expect(endBlock(r, T0 + 10000).logged).toBeNull();
  });
  it("up next shows the next three", function () {
    var r = startRun("k", "K", steps, T0);
    expect(upNext(r, 3).map(function (x) { return x.subject; })).toEqual(["Brain break", "Reading", "Brain break"]);
  });
  it("two kids run at once", function () {
    var s = mem();
    saveRun("p_jun", startRun("p_jun", "June", steps, T0), s);
    saveRun("p_oll", startRun("p_oll", "Ollie", steps, T0 + MIN), s);
    expect(runningKids(s).sort()).toEqual(["p_jun", "p_oll"]);
    saveRun("p_jun", null, s);
    expect(runningKids(s)).toEqual(["p_oll"]);
    expect(loadRun("p_oll", s).kidName).toBe("Ollie");
  });
  it("clock format", function () {
    expect(fmtClock(20 * MIN)).toBe("20:00");
    expect(fmtClock(61001)).toBe("01:02");
    expect(fmtMins(125)).toBe("2h 05m");
    expect(fmtMins(45)).toBe("45m");
  });
});

describe("minutes log", function () {
  it("logs, marks dirty, fires the immediate push", function () {
    var s = mem(), dirty = [], events = [];
    logMinutes("p_jun", "Math", 21, { storage: s, now: T0, id: "e1", markDirty: function (k) { dirty.push(k); }, dispatch: function (k) { events.push(k); } });
    expect(loadMinutes(s)).toEqual({ p_jun: { e1: { date: "2026-12-10", subject: "Math", mins: 21, at: T0 } } });
    expect(dirty).toEqual([MINUTES_KEY]);
    expect(events).toEqual([MINUTES_KEY]);
    expect(logMinutes("p_jun", "Math", 0, { storage: s })).toBeNull();
  });
  it("totals per subject: today, week, year", function () {
    var log = { p_jun: {
      a: { date: "2026-12-10", subject: "Math", mins: 20, at: 1 }, b: { date: "2026-12-07", subject: "Math", mins: 15, at: 1 },
      c: { date: "2026-11-02", subject: "Math", mins: 30, at: 1 }, d: { date: "2026-12-10", subject: "Reading", mins: 10, at: 1 },
      e: { date: "2025-12-31", subject: "Math", mins: 99, at: 1 } } };
    expect(subjectTotals(log, "p_jun", new Date(2026, 11, 10))).toEqual([
      { subject: "Math", today: 20, week: 35, year: 65 }, { subject: "Reading", today: 10, week: 10, year: 10 }]);
    expect(subjectTotals(log, "p_oll", new Date(2026, 11, 10))).toEqual([]);
  });
  it("merge keeps both devices' entries", function () {
    var phoneA = { p_jun: { a1: { date: "2026-12-10", subject: "Math", mins: 20, at: 1 } } };
    var phoneB = { p_jun: { b1: { date: "2026-12-10", subject: "Reading", mins: 18, at: 2 } }, p_oll: { b2: { date: "2026-12-10", subject: "Math", mins: 5, at: 3 } } };
    var m = mergeFocusMinutes(phoneA, phoneB);
    expect(Object.keys(m.p_jun).sort()).toEqual(["a1", "b1"]);
    expect(Object.keys(m.p_oll)).toEqual(["b2"]);
    expect(mergeFocusMinutes(null, { p: { x: { date: "bad", subject: "", mins: -1 } } })).toEqual({ p: {} });
  });
  it("is a synced, merge-while-dirty key that survives sanitize", function () {
    expect(SYNC_KEYS).toContain("lh_focus_minutes");
    expect(MERGE_WHILE_DIRTY).toContain("lh_focus_minutes");
    var blob = { lh_focus_minutes: { p_jun: { a: { date: "2026-12-10", subject: "Math", mins: 20, at: 1 } } } };
    expect(sanitizeHouseholdData(blob).lh_focus_minutes).toEqual(blob.lh_focus_minutes);
  });
});
