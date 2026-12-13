// Monthly Meal Plan (monthMeals): cell-by-cell edit times so an old or empty
// copy can never replace newer cells — on pull, on push, or while unsent.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import { stampMonthMeals, mergeMonthMeals, monthMealsAhead, guardMonthMealsPush, filledCount } from "../../src/lib/monthMeals.js";
import { applyHouseholdKey, MERGE_WHILE_DIRTY } from "../../src/sync-core.js";

function cells(o) { var c = {}; Object.keys(o).forEach(function (k) { if (k !== "_at") c[k] = o[k]; }); return c; }
var FULL = { w1_Sunday: "Soup", w1_Monday: "Tacos", w2_Friday: "Pizza", w3_Wednesday: "Chili", w4_Saturday: "Fish" };

describe("month plan merge", function () {
  it("an edit stamps only the cells it changed", function () {
    var base = { w1_Sunday: "Soup", w1_Monday: "Tacos", _at: { w1_Monday: "5" } };
    var out = stampMonthMeals(base, { w1_Sunday: "Stew", w1_Monday: "Tacos" }, 99);
    expect(out).toEqual({ w1_Sunday: "Stew", w1_Monday: "Tacos", _at: { w1_Sunday: "99", w1_Monday: "5" } });
  });
  it("an old copy never replaces newer cells", function () {
    var newer = { w1_Sunday: "Soup", w2_Monday: "Tacos", _at: { w1_Sunday: "200", w2_Monday: "200" } };
    var old = { w1_Sunday: "Old soup", w2_Monday: "", w3_Friday: "Pizza", _at: { w1_Sunday: "100", w2_Monday: "100" } };
    expect(cells(mergeMonthMeals(old, newer))).toEqual({ w1_Sunday: "Soup", w2_Monday: "Tacos", w3_Friday: "Pizza" });
    expect(cells(mergeMonthMeals(newer, old))).toEqual({ w1_Sunday: "Soup", w2_Monday: "Tacos", w3_Friday: "Pizza" });
  });
  it("an empty copy never replaces a full month (also for data saved before edit times)", function () {
    var empty = { w1_Sunday: "", w1_Monday: "" };
    expect(cells(mergeMonthMeals(empty, FULL))).toEqual(FULL);
    expect(cells(mergeMonthMeals(FULL, empty))).toEqual(FULL);
    expect(cells(mergeMonthMeals({}, FULL))).toEqual(FULL);
    expect(cells(mergeMonthMeals(null, FULL))).toEqual(FULL);
  });
  it("a deliberate, newer clear does win", function () {
    var cleared = stampMonthMeals(FULL, Object.assign({}, FULL, { w1_Sunday: "" }), 500);
    expect(mergeMonthMeals(FULL, cleared).w1_Sunday).toBe("");
  });
  it("push guard: an empty or mostly empty push keeps the server's cells, and says which", function () {
    var g = guardMonthMealsPush({ w1_Sunday: "New", _at: { w1_Sunday: "900" } }, FULL);
    expect(filledCount(g.value)).toBe(5);
    expect(g.value.w1_Sunday).toBe("New"); // this device's newer edit goes through
    expect(g.kept.sort()).toEqual(["w1_Monday", "w2_Friday", "w3_Wednesday", "w4_Saturday"]);
    expect(guardMonthMealsPush(FULL, FULL).kept).toEqual([]);
  });
  it("knows when local still has something to send", function () {
    expect(monthMealsAhead({ w1_Sunday: "A", _at: { w1_Sunday: "9" } }, { w1_Sunday: "B", _at: { w1_Sunday: "5" } })).toBe(true);
    expect(monthMealsAhead({ w1_Sunday: "", _at: {} }, FULL)).toBe(false);
  });
});

describe("pull applies the merge, even with unsent local edits", function () {
  beforeEach(function () { localStorage.clear(); });
  it("monthMeals merges while dirty and stays dirty when local is ahead", function () {
    expect(MERGE_WHILE_DIRTY).toContain("monthMeals");
    localStorage.setItem("af_monthMeals", JSON.stringify({ w1_Sunday: "Mine", _at: { w1_Sunday: "900" } }));
    applyHouseholdKey("monthMeals", FULL);
    var got = JSON.parse(localStorage.getItem("af_monthMeals"));
    expect(cells(got)).toEqual(Object.assign({}, FULL, { w1_Sunday: "Mine" }));
    expect(JSON.parse(localStorage.getItem("af_dirtyKeys"))).toContain("monthMeals");
  });
  it("the push merges with the server copy and the screen saves only real edits", function () {
    var app = fs.readFileSync("src/App.jsx", "utf8");
    expect(app).toContain("const _g = guardMonthMealsPush(mergePatch.monthMeals, _serverMonth);");
    expect(app).toContain("if(e.target.value===e.target.defaultValue)return;");
    expect(app).toContain("var next=stampMonthMeals(getMonthMeals(),d,Date.now());");
  });
});
