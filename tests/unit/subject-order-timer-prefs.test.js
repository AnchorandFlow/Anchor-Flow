// Lighthouse: per-child subject order (an optional `order` on curriculum
// records) and the focus-block setup remembered per child (lh_focus_prefs).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { sortSubjects, moveSubject, moveSubjectTo, sortBySubject } from "../../src/lib/subjectOrder.js";
import { savePrefs, prefsFor, setupRows, mergeFocusPrefs, PREFS_KEY } from "../../src/lib/focusBlock.js";
import { SYNC_KEYS, MERGE_WHILE_DIRTY, sanitizeHouseholdData } from "../../src/sync-core.js";

function mem(init) { var d = Object.assign({}, init); return { getItem: function (k) { return k in d ? d[k] : null; }, setItem: function (k, v) { d[k] = String(v); } }; }
var REC = [{ id: "c1", subject: "Math" }, { id: "c2", subject: "Reading" }, { id: "c3", subject: "Science" }];
function names(l) { return l.map(function (r) { return r.subject; }); }

describe("subject order", function () {
  it("no order yet: the list is unchanged", function () {
    expect(names(sortSubjects(REC))).toEqual(["Math", "Reading", "Science"]);
  });
  it("move Reading above Math; only an `order` field is added", function () {
    var out = moveSubject(REC, "c2", -1);
    expect(names(out)).toEqual(["Reading", "Math", "Science"]);
    expect(out[0]).toEqual({ id: "c2", subject: "Reading", order: 0 });
    expect(names(sortSubjects(out.slice().reverse()))).toEqual(["Reading", "Math", "Science"]); // order wins over array position
  });
  it("can't move past either end", function () {
    expect(names(moveSubject(REC, "c1", -1))).toEqual(["Math", "Reading", "Science"]);
    expect(names(moveSubject(REC, "c3", 1))).toEqual(["Math", "Reading", "Science"]);
  });
  it("drag Science to the top", function () {
    expect(names(moveSubjectTo(REC, "c3", "c1"))).toEqual(["Science", "Math", "Reading"]);
  });
  it("a newly added subject (no order) goes last", function () {
    var ordered = moveSubject(REC, "c2", -1).concat([{ id: "c4", subject: "Art" }]);
    expect(names(sortSubjects(ordered))).toEqual(["Reading", "Math", "Science", "Art"]);
  });
  it("Today / Week lists follow it (by subject name, others last)", function () {
    var ordered = moveSubject(REC, "c3", -1); // Math, Science, Reading
    var entries = [{ subject: "Reading", id: 1 }, { subject: "Music", id: 2 }, { subject: "Math", id: 3 }, { subject: "science", id: 4 }];
    expect(sortBySubject(entries, function (e) { return e.subject; }, ordered).map(function (e) { return e.id; })).toEqual([3, 4, 1, 2]);
  });
  it("every subject reader in Lighthouse goes through the order", function () {
    var app = fs.readFileSync("src/App.jsx", "utf8");
    expect(app).toContain("if (curricula.length > 0) return sortSubjects(curricula);");
    expect(app).toContain("var todaySorted = sortBySubject(entries, function(e){ return e && e.subject; }, subjectRecords);");
    expect(app.split("var subjects = sortBySubject(plan.subjects || []").length - 1).toBe(2);
    // editing a subject keeps its place
    expect(app).toContain("x.id===r.id ? Object.assign({}, x, { id:r.id, subject:s,");
  });
});

describe("focus-block setup remembered per child", function () {
  var SUBJ = [{ subject: "Reading" }, { subject: "Math" }, { subject: "Art" }];
  it("first time: 20 min each, all on, breaks on", function () {
    expect(setupRows(SUBJ, null).map(function (r) { return r.subject + ":" + r.mins + ":" + r.on; })).toEqual(["Reading:20:true", "Math:20:true", "Art:20:true"]);
  });
  it("Math 25, Art off, no breaks → next time (any day) opens with those", function () {
    var s = mem(), dirty = [], ev = [];
    savePrefs("p_jun", [{ subject: "Reading", mins: 20, on: true }, { subject: "Math", mins: 25, on: true }, { subject: "Art", mins: 20, on: false }], false,
      { storage: s, now: 100, markDirty: function (k) { dirty.push(k); }, dispatch: function (k) { ev.push(k); } });
    var p = prefsFor("p_jun", s);
    expect(p.breaks).toBe(false);
    expect(setupRows(SUBJ, p).map(function (r) { return r.subject + ":" + r.mins + ":" + r.on; })).toEqual(["Reading:20:true", "Math:25:true", "Art:20:false"]);
    expect(dirty).toEqual([PREFS_KEY]);
    expect(ev).toEqual([PREFS_KEY]);
    expect(prefsFor("p_oll", s)).toBeNull(); // per child
  });
  it("keeps choices for subjects not in today's setup", function () {
    var s = mem();
    savePrefs("k", [{ subject: "Art", mins: 30, on: true }], true, { storage: s, markDirty: function () {}, dispatch: function () {} });
    savePrefs("k", [{ subject: "Math", mins: 25, on: true }], true, { storage: s, markDirty: function () {}, dispatch: function () {} });
    expect(prefsFor("k", s).subjects.Art.mins).toBe(30);
  });
  it("two phones: merged per child, newest wins", function () {
    var a = { p_jun: { subjects: { Math: { mins: 25, on: true } }, breaks: true, updatedAt: 5 } };
    var b = { p_jun: { subjects: { Math: { mins: 15, on: true } }, breaks: true, updatedAt: 3 }, p_oll: { subjects: {}, breaks: false, updatedAt: 4 } };
    var m = mergeFocusPrefs(a, b);
    expect(m.p_jun.subjects.Math.mins).toBe(25);
    expect(m.p_oll.breaks).toBe(false);
  });
  it("synced, pushed immediately, merged while unsent, survives sanitize", function () {
    expect(SYNC_KEYS).toContain("lh_focus_prefs");
    expect(MERGE_WHILE_DIRTY).toContain("lh_focus_prefs");
    expect(fs.readFileSync("src/App.jsx", "utf8")).toContain('"lh_focus_minutes", "lh_focus_prefs"];');
    var blob = { lh_focus_prefs: { p_jun: { subjects: { Math: { mins: 25, on: true } }, breaks: true, updatedAt: 1 } } };
    expect(sanitizeHouseholdData(blob).lh_focus_prefs).toEqual(blob.lh_focus_prefs);
  });
});

describe("reorder everywhere (one shared helper)", function () {
  var R = [{ id: "c1", subject: "Math" }, { id: "c2", subject: "Reading" }, { id: "c3", subject: "Art" }];
  it("moveItem moves one place and stops at the ends", function () {
    var m = require("../../src/lib/subjectOrder.js");
    expect(m.moveItem(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(m.moveItem(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
  });
  it("Today: moving among the shown subjects moves it in the child's full order", async function () {
    var m = await import("../../src/lib/subjectOrder.js");
    // Today shows Math and Art only; Art up → before Math; Reading keeps its place after
    expect(names(m.sortSubjects(m.moveSubjectAmong(R, ["Math", "Art", "Art"], "Art", -1)))).toEqual(["Art", "Math", "Reading"]);
    expect(m.moveSubjectAmong(R, ["Math", "Art"], "Math", -1)).toBeNull();   // already first
    expect(m.moveSubjectAmong(R, ["Music", "Art"], "Music", 1)).toBeNull();  // not a saved subject
    expect(names(m.sortSubjects(m.moveSubjectByName(R, "Art", "Math")))).toEqual(["Art", "Math", "Reading"]);
  });
  it("Keep this order: saves the chosen order as the child's order", async function () {
    var m = await import("../../src/lib/subjectOrder.js");
    var out = m.applyOrder(R, ["Reading", "Art", "Math"]);
    expect(names(m.sortSubjects(out))).toEqual(["Reading", "Art", "Math"]);
    expect(out.every(function (r) { return typeof r.order === "number"; })).toBe(true);
  });
  it("Up next: reorders the rest of today's block only; breaks stay between subjects", async function () {
    var fb = await import("../../src/lib/focusBlock.js");
    var steps = fb.buildSteps([{ subject: "Math", mins: 20, on: true }, { subject: "Reading", mins: 20, on: true }, { subject: "Art", mins: 20, on: true }, { subject: "Science", mins: 20, on: true }], true);
    var run = fb.startRun("k", "K", steps, 0); // on Math
    var reading = steps.filter(function (s) { return s.subject === "Reading"; })[0];
    var after = fb.moveUpNext(run, reading.id, 1);
    expect(after.steps.map(function (s) { return s.kind === "break" ? "|" : s.subject; })).toEqual(["Math", "|", "Art", "|", "Reading", "|", "Science"]);
    expect(after.steps[0].id).toBe(run.steps[0].id);           // current step untouched
    var math = steps[0];
    expect(fb.moveUpNext(run, math.id, 1)).toEqual(run);         // the running step can't move
  });
});
