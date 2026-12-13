// Every synced key must say how a change to it reaches Supabase on its own.
// A push only starts from: HomeFlow's push watch list (App.jsx, the
// debouncedSync effect), CRITICAL_IMMEDIATE_KEYS (af-immediate-sync), or an
// af-data-changed dispatch after the write (requestPush, afVaultChanged,
// lsSet, …). The background poll never pushes. A key that is saved but never
// starts a push waits for some unrelated change — the schoolData / month
// meals / Cove gap. Adding a key to SYNC_KEYS fails here until it is
// classified below.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { SYNC_KEYS } from "../../src/sync-core.js";

var src = {};
function read(f) { if (!src[f]) src[f] = fs.readFileSync(f, "utf8"); return src[f]; }
var APP = "src/App.jsx", VAULT = "src/components/AnchorVault.jsx", EXHALE = "src/components/ExhaleSection.jsx";
function lit(s) { return new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")); }
function vault(k) { return { file: VAULT, re: [lit('afVaultChanged("' + k + '")')] }; }
function req(k) { return { file: APP, re: [lit('requestPush("' + k + '")')] }; }
var EXHALE_LSSET = /function lsSet\(key, val, opId\) \{[\s\S]{0,2400}af-data-changed/;
function exhale(constName, key) { return { file: EXHALE, re: [lit('var ' + constName), lit('"af_' + key + '"'), lit("lsSet(" + constName), EXHALE_LSSET] }; }

// how: "watch" | "immediate" | { file, re:[...] } (all must match) |
//      "phase2" (known gap, fixed later) | "none" (nothing writes it / by design)
var HOW = {
  // HomeFlow useSaved + push watch list
  tasks: "watch", brainItems: "watch", brainCats: "watch", calEvents: "watch", meals: "watch", shoppingItems: "watch",
  stores: "watch", shopCategories: "watch", familyProfile: "watch", birthdays: "watch", rhythm: "watch", homeSystems: "watch",
  notifications: "watch", notifSettings: "watch", sections: "watch", flowMode: "watch", aiMemory: "watch", dietaryFilters: "watch",
  recipes: "watch", mealBankCustom: "watch", favMeals: "watch",
  // CRITICAL_IMMEDIATE_KEYS
  people: "immediate", coveData: "immediate", lighthouse: "immediate", onboardingState: "immediate", exhale_buckets: "immediate",
  exhale_waves: "immediate", lh_focus_minutes: "immediate", lh_focus_prefs: "immediate",
  // a dispatch after the write
  nextWeekMeals: { file: APP, re: [lit('detail:{key:"nextWeekMeals"}')] },
  showEmojis: { file: APP, re: [lit('detail: { key: "showEmojis" }')] },
  celebrations: { file: APP, re: [lit('detail: { key: "celebrations" }')] },
  pets: { file: APP, re: [lit('detail: { key: "pets" }')] },
  ripples: { file: "src/shell/RipplesRoom.jsx", re: [lit('detail: { key: "ripples" }')] },
  gifts: vault("gifts"), inventory: vault("inventory"), favProducts: vault("favProducts"), houseFile: vault("houseFile"),
  vaultSystems: vault("vaultSystems"), health: vault("health"), career: vault("career"), travel_profile: vault("travel_profile"),
  trips: vault("trips"), recurring: vault("recurring"), subs: vault("subs"), coupons: vault("coupons"), perks: vault("perks"),
  ownedProducts: vault("ownedProducts"),
  cal_markers: { file: APP, re: [/markKeyDirty\("cal_markers"\);\s*try \{ window\.dispatchEvent\(new CustomEvent\("af-data-changed"\)\)/] },
  workDays: { file: APP, re: [/markKeyDirty\("workDays"\);\s*try \{ window\.dispatchEvent\(new CustomEvent\("af-data-changed"\)\)/] },
  traditions: { file: "src/shell/RipplesRoom.jsx", re: [/function saveTraditions[\s\S]{0,500}af-data-changed/] },
  sunset_log: { file: "src/lib/sunsetLog.js", re: [lit('detail: { key: SUNSET_KEY }')] },
  safe_harbor: { file: "src/shell/SafeHarbor.jsx", re: [/dirty\.push\("safe_harbor"\)[\s\S]{0,300}af-data-changed/] },
  moments: { file: "src/components/MomentsSection.jsx", re: [lit('lsSet("af_moments"'), /function lsSet\(key, val\) \{[\s\S]{0,500}af-data-changed/] },
  exhale_groups: exhale("LS_G", "exhale_groups"), exhale_color_labels: exhale("LS_CL", "exhale_color_labels"),
  exhale_people: exhale("LS_P", "exhale_people"), exhale_columns: exhale("LS_COLS", "exhale_columns"),
  exhale_categories: exhale("LS_CAT", "exhale_categories"),
  kid_badges: { file: "src/lib/badges.js", re: [lit('BADGES_KEY = "kid_badges"'), lit("(d.dispatch || defaultDispatch)(BADGES_KEY)")] },
  rhythm_routines: { file: "src/lib/rhythm.js", re: [lit('ROUTINES_KEY = "rhythm_routines"'), lit("(d.dispatch || defaultDispatch)(ROUTINES_KEY)")] },
  kid_feelings: { file: "src/lib/wavesKid.js", re: [lit('FEELINGS_KEY = "kid_feelings"'), lit("(d.dispatch || defaultDispatch)(FEELINGS_KEY)")] },
  // Phase 1 (requestPush)
  schoolData: { file: APP, re: [lit('function setSchoolData(next) { _setSchoolDataSaved(next); requestPush("schoolData"); }')] },
  monthMeals: req("monthMeals"), cal_marker_types: req("cal_marker_types"),
  cove_lists_v1: req("cove_lists_v1"), cove_items_v1: req("cove_items_v1"), cove_sections_v1: req("cove_sections_v1"),
  work_schedules: req("work_schedules"), countdowns: req("countdowns"),
  tidePoolEnabled: req("tidePoolEnabled"), lighthouseEnabled: req("lighthouseEnabled"), celebrationsEnabled: req("celebrationsEnabled"),
  mealsEnabled: req("mealsEnabled"), careerEnabled: req("careerEnabled"), safeHarborEnabled: req("safeHarborEnabled"),
  compassEnabled: req("compassEnabled"), ripplesEnabled: req("ripplesEnabled"),
  // Known gaps — Phase 2 (saved and dirty-marked, or never marked, but no push of their own)
  connectedCals: "phase2", calColorLabels: "phase2", calCategories: "phase2", mealCount: "phase2", mealThemeEnabled: "phase2",
  mealThemes: "phase2", recipeBook: "phase2", nwMealCount: "phase2", flowGreetingTone: "phase2", weatherLocation: "phase2",
  burnoutChecked: "phase2", home_info: "phase2", home_cleaning: "phase2", compassCache: "phase2", forecastOverrides: "phase2",
  career_licenses: "phase2", career_contacts: "phase2", career_retirement: "phase2",
  // Nothing writes these today (or never pushed by design: mealsWeekOf is a pulled stamp)
  mealsWeekOf: "none", packing_templates: "none", home_projects: "none", home_documents: "none", home_supplies: "none", exhale_labels: "none",
};

var app = read(APP);
var watch = app.match(/debouncedSync\(\);\n  \}, \[([^\]]+)\]\);/)[1].split(",").map(function (s) { return s.trim(); });
var critical = JSON.parse(app.match(/var CRITICAL_IMMEDIATE_KEYS = (\[[^\]]+\])/)[1]);

describe("every synced key pushes on its own", function () {
  it("every SYNC_KEY is classified (a new key fails here until it is)", function () {
    expect(SYNC_KEYS.filter(function (k) { return !(k in HOW); })).toEqual([]);
    expect(Object.keys(HOW).filter(function (k) { return SYNC_KEYS.indexOf(k) === -1; })).toEqual([]);
  });
  it("'watch' keys are in HomeFlow's push watch list", function () {
    expect(Object.keys(HOW).filter(function (k) { return HOW[k] === "watch" && watch.indexOf(k) === -1; })).toEqual([]);
  });
  it("'immediate' keys are in CRITICAL_IMMEDIATE_KEYS", function () {
    expect(Object.keys(HOW).filter(function (k) { return HOW[k] === "immediate" && critical.indexOf(k) === -1; })).toEqual([]);
  });
  it("every dispatch key's write path sends af-data-changed", function () {
    var bad = [];
    Object.keys(HOW).forEach(function (k) {
      var h = HOW[k];
      if (typeof h !== "object") return;
      var text = read(h.file);
      h.re.forEach(function (re) { if (!re.test(text)) bad.push(k + " (" + h.file + ": " + re + ")"); });
    });
    expect(bad).toEqual([]);
  });
  it("requestPush marks dirty, then sends af-data-changed", function () {
    expect(app).toMatch(/function requestPush\(key\) \{\s*markKeyDirty\(key\);\s*setTimeout\(function\(\)\{ try \{ window\.dispatchEvent\(new CustomEvent\("af-data-changed", \{ detail: \{ key: key \} \}\)\); \} catch\(e\) \{\} \}, 0\);\s*\}/);
  });
  it("the only known gaps are the Phase 2 list", function () {
    var gaps = Object.keys(HOW).filter(function (k) { return HOW[k] === "phase2"; });
    expect(gaps.length).toBe(18);
  });
});
