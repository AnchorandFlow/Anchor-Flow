// src/sync-core.js
// Pure, side-effect-free constants extracted verbatim from App.jsx for testability.
//
// Rollback note: revert this file and the single `import` line added to App.jsx.
//   git revert HEAD --no-edit      (removes file + restores App.jsx inline definitions)
//
// SYNC_KEYS and sanitizeHouseholdData are extracted so unit and protocol tests can
// import them without triggering the App.jsx module-level IIFE
// (sanitizeLocalStorageOnLoad, ~line 257) that reads/writes localStorage on import.
//
// AUTHORITATIVE: App.jsx imports from here. The Phase A draft (src/sync/syncCore.js)
// has been deleted — this file is the single source of truth.

import { mergeSafeHarbor } from "./shell/safe-harbor-migrate.js";
import { mergeSunsetLog } from "./lib/sunsetLog.js";
import { mergeFocusMinutes, mergeFocusPrefs } from "./lib/focusBlock.js";
import { mergeMonthMeals, monthMealsAhead } from "./lib/monthMeals.js";

// ── Meal day order ─────────────────────────────────────────────────────────────
// App.jsx line 514 (module scope). Three definitions exist in App.jsx; this is the
// authoritative one referenced by sanitizeHouseholdData. The other two
// (line 267 inside the IIFE as MEAL_DAYS_S; line 3400 inside MealsTab) remain
// in App.jsx as independent local copies and are not affected by this extraction.
export const MEAL_DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

// ── Household data keys that get synced to Supabase ───────────────────────────
// App.jsx lines 450-484 (verbatim).
export const SYNC_KEYS = [
  // Core data
  "tasks","brainItems","brainCats","calEvents","connectedCals","calColorLabels",
  // calCategories: the household's own event categories ("+ Add category" in
  // the Add/Edit Event sheet) — array of { id, label, emoji }.
  "calCategories",
  // Meals
  "meals","mealsWeekOf","nextWeekMeals","mealCount","mealThemeEnabled","mealThemes","favMeals","mealBankCustom","recipes",
  // Recipes tab (occasion-tagged full/simple recipes; distinct from the
  // "recipes" URL-import feature above — af_recipes was already taken).
  "recipeBook",
  // Shopping
  "shoppingItems","stores","shopCategories",
  // People & household
  "people","familyProfile","birthdays","rhythm","homeSystems",
  // Reminders & notifications
  "notifications","recurring","notifSettings",
  // App preferences & state that should survive a reset
  // preferredName is deliberately NOT here — see the per-person storage note
  // near af_preferredNames in HomeFlow (App.jsx). It used to be a single
  // shared household string; syncing it meant whoever last typed into
  // "What should Compass call you?" set it for every person on every
  // device (the "Mama boss" bug). It's now local-only, keyed by personId,
  // same as af_myPersonId.
  "sections","flowMode","flowGreetingTone","weatherLocation","burnoutChecked","aiMemory",
  // Anchor Vault — shared household data
  // celebgifts retired (Phase 3): migrated into gifts on read, no longer
  // synced independently.
  "celebrations","gifts","inventory","pets","ripples","houseFile","favProducts","packing_templates",
  "subs","vaultSystems",
  // moments: MomentsSection.jsx's trip/party planner. Previously commented
  // here as "retired: no real user data, unregistered" — that was wrong.
  // It's a live, reachable feature (AnchorVault.jsx "moments" section) with
  // real structured data (guests/food/shopping/notes/flights/hotels/
  // packing/itinerary/documents per entry), read by Countdowns (App.jsx)
  // and compassEngine.js, and it was never actually unregistered so much as
  // never registered — MomentsSection.jsx wrote af_moments with a bare
  // localStorage.setItem, no dirty-marking (fixed alongside this entry).
  // Array of moment records, same array-guard class as trips/celebrations —
  // NOT an object map (there was an earlier, incorrect assumption that it
  // was person/id-keyed; the real shape in MomentsSection.jsx is a plain
  // array built with [...moments, m] / .map / .filter throughout).
  "moments",
  "health","career","travel_profile",
  // Cove
  // cove_notes_v1 intentionally excluded — personal notes are private per-person,
  // not shared across the household. Was removed from SYNC_KEYS to stop them
  // syncing to other household members; still read/written locally via
  // useSaved("cove_notes_v1", []) in App.jsx, just no longer pushed/pulled.
  "cove_lists_v1","cove_items_v1","cove_sections_v1",
  // Other shared
  "schoolData","coveData","dietaryFilters"
,"compassCache","compassEnabled",
  // OB-0 gap 2 — feature toggles, same classification as compassEnabled
  // (household-level preferences that should follow the household across
  // devices, not device-local).
  "tidePoolEnabled","lighthouseEnabled","celebrationsEnabled","mealsEnabled","careerEnabled","safeHarborEnabled","ripplesEnabled",
  // showEmojis: household-level display preference for the af_redesign look
  // (src/design/tokens.js emoji policy). Boolean, default false, synced so every
  // device in the household agrees. Not consumed by any render path yet.
  "showEmojis",
  // Exhale standalone keys (ExhaleSection.jsx uses af_exhale_* keys)
  "exhale_groups","exhale_color_labels","exhale_people","exhale_labels",
  // exhale_columns: user-managed column config [{id,label,color,emoji}],
  // superseding exhale_labels as the source of truth for column identity.
  "exhale_columns",
  // exhale_buckets: Exhale Phase 1 bucket-card redesign — { bucketNames:[],
  // items:[{id,text,notes,bucketIndex,createdAt,color}] }. Separate key from
  // exhale_groups (kept registered, no longer written to) so existing sync
  // isn't disturbed.
  "exhale_buckets",
  // exhale_categories: person/category tagging on bucket items — array of
  // {id,label,color}, shared across all buckets. A new key, not reusing
  // exhale_color_labels (that one is a colorId->labelString rename map for
  // the old Kanban board's fixed palette, a different shape entirely).
  "exhale_categories",
  // exhale_waves: Exhale Phase 2 — { daily:[], weekly:[], seasonal:[],
  // custom:[] }, each an array of wave cards with their own tasks. Today.jsx
  // already reads this key defensively; this is where it gets populated.
  "exhale_waves",
  // Home Phase 3 — Home hub expansion. Systems/Maintenance/Cleaning/
  // Inventory reuse existing keys (homeSystems/vaultSystems/exhale_waves/
  // inventory); these three are genuinely new.
  "home_projects","home_documents","home_supplies",
  // home_cleaning: Home dashboard redesign — cleaning zones are now their
  // own data source, independent of Waves. { zones:[{id,name,rooms,
  // tasks:[{id,text,done}]}], activeZoneIndex, supplies:[{id,name,low}],
  // schedule }. Object shape, own guard below (same class as exhale_waves).
  "home_cleaning",
  // home_info: Home cleanup — Household Info card replacing Systems in the
  // UI. Flat array [{id,label,value,category}], same simple-array-guard
  // class as home_projects/home_documents/home_supplies.
  "home_info",
  // Calendar emoji markers
  "cal_markers","cal_marker_types","workDays",
  // Traditions (RipplesRoom)
  "traditions",
  // Rhythm routines (Lighthouse › Rhythm, flag af_rhythm_v1): per-kid reusable
  // focus-block lists — { [kidId]: { blocks:[{id,name,mins,type,note,
  // breakActivity}], updatedAt } }. Object map; receive side is the defensive
  // pass-through. Writer: saveRoutine (src/lib/rhythm.js) marks dirty and
  // dispatches af-data-changed. Daily stickers and the running timer stay
  // device-local (af_rhythm_stickers / af_rhythm_run) and are NOT listed here.
  "rhythm_routines",
  // Badges & Stars (Lighthouse › Badges, flag af_badges_v1): per-child
  // achievement wall, kept across days (never resets) — { [kidId]: {
  // curriculum:[{id,subject,icon,level}], milestones:[{id,label,icon,type,
  // have,goal,earned,earnedAt}], updatedAt } }. Object map; receive side is
  // the defensive pass-through. Writer: saveWall (src/lib/badges.js) marks
  // dirty and dispatches af-data-changed.
  "kid_badges",
  // Focus block minutes (Lighthouse, Focus tools › focusTimer): minutes a
  // child actually spent per subject — { [kidId]: { [entryId]: { date,
  // subject, mins, at } } }. Entries are written once and never edited, so
  // the receive side merges by entry id (applyHouseholdKey →
  // mergeFocusMinutes) and two devices logging at once both keep theirs.
  // Writer: logMinutes (src/lib/focusBlock.js) marks dirty and dispatches
  // af-data-changed + af-immediate-sync. The running timer stays
  // device-local (af_focus_block_run) and is NOT listed here.
  "lh_focus_minutes",
  // Focus block setup remembered per child (Lighthouse, focusTimer): last
  // minutes per subject, which subjects were off, and the brain-break
  // switch — { [kidId]: { subjects: { [name]: { mins, on } }, breaks,
  // updatedAt } }. Receive side merges per child, newest updatedAt wins
  // (mergeFocusPrefs). Writer: savePrefs (src/lib/focusBlock.js) marks dirty
  // and dispatches af-data-changed + af-immediate-sync.
  "lh_focus_prefs",
  // Waves kid view (flag af_waves_kid_v1): daily feelings check-in per kid —
  // { [kidKey]: { "YYYY-MM-DD": { feeling, gentle, at } } }. Synced so a
  // check-in on the kid's device reaches Compass on a parent's. Entries older
  // than 7 days are pruned on write. Receive side: defensive pass-through.
  // Writer: saveFeeling (src/lib/wavesKid.js) marks dirty + af-data-changed.
  // (The routine fields kidView/kidId/essential/icon live on exhale_waves.)
  "kid_feelings",
  // sunset_log: Sunset completion per member per date (af_redesign) —
  // { personId: { "YYYY-MM-DD": { completedAt, updatedAt, mood, released,
  // exhaled } } }. Object map; merge-on-receive in applyHouseholdKey so two
  // members closing the same night never clobber each other.
  "sunset_log",
  // Meals month grid + next-week meal count (July 3 sync-gap audit).
  // F-17 fix: this entry was "af_nwMealCount" (double-prefixed — useSaved adds its
  // own "af_", so it round-tripped to the dead key af_af_nwMealCount, invisible to
  // any direct read). App.jsx's useSaved call was renamed to useSaved("nwMealCount",1)
  // with a one-time local migration off the old key; this entry must match it.
  // Blob-side note: existing households.data blobs may still carry a legacy
  // "af_nwMealCount" field from before this fix — that field is orphaned
  // (harmless: a display-preference int, not user data) and intentionally NOT
  // migrated on pull. See F-17 follow-up discussion.
  "monthMeals","nwMealCount",
  // Safe Harbor — household emergency plan (SH-2b). Merge-on-receive via
  // applyHouseholdKey; never naive last-write-wins. See mergeSafeHarbor.
  "safe_harbor",
  // Owned products / manuals tracker (Home Systems -> Products). Array of
  // { id, name, items:[{id,name,link,purchasedAt,warranty,warrantyNote,notes}] }.
  "ownedProducts",
  // Subscriptions section extras — previously local-only (F-38): written raw in
  // AnchorVault with no dirty-marking AND absent from this list, so they never
  // synced in either direction. Receive-side is covered by the Session-1
  // defensive pass-through (any SYNC_KEYS entry not explicitly typed falls
  // through), so listing them here is sufficient for pull.
  "coupons","perks",
  // Forecast overrides (TodayBriefing) — user edits to today's shared forecast.
  // Previously device-local (F-44). Receive-side covered by the defensive
  // pass-through, same as coupons/perks.
  "forecastOverrides",
  // CareerSection.jsx vault data — previously local-only (F-33 residual, found in
  // the Batch 2 Fix 9 re-sweep): CareerSection's own useSaved() hook writes
  // af_career_licenses / af_career_contacts / af_career_retirement directly, and
  // none of these bare names existed here, so this data never synced in either
  // direction (not just missing dirty-marking — genuinely unregistered). Distinct
  // from the "career" entry above, which is a different key (af_career, written by
  // AnchorVault.jsx's cSaveCareer) — same word, unrelated data. Given explicit
  // array-guard treatment below (not defensive pass-through) since these are lists
  // of records, same as celebrations/gifts/pets/moments.
  "career_licenses","career_contacts","career_retirement",
  // Lighthouse — per-child learning records (LH-1). Object pass-through;
  // no merge hook yet (flag-gated OFF). useSaved("lighthouse") → af_lighthouse.
  "lighthouse",
  // Onboarding wizard completion state (OB-0). Shape: { complete, completedAt,
  // version }. Drives auto-launch/re-ambush logic on receive, so it gets an
  // explicit typed rule below rather than the defensive pass-through.
  "onboardingState",
  // Trips — concrete planned/past trips (Travel redesign, UI in
  // TripsSection/AnchorVault.jsx). Array of { id, name, destination,
  // startDate, endDate, notes, status, icon, color, transportation, lodging,
  // itinerary, packing, reservations, budget, documents, dining, activities,
  // emergencyInfo, cardOrder }. transportation/lodging (Step 4a) are arrays
  // of records, same shape class as ffPrograms/hotelPrograms. packing/
  // itinerary/activities/reservations (Step 4b) are checklist-shaped arrays
  // ({ id, text, done }).
  // TODO: budget/documents/dining/emergencyInfo/cardOrder are unvalidated
  // placeholders (null) until later steps define their real per-field
  // shape — not a decision to leave them loose permanently.
  // Distinct from travel_profile (documents/loyalty/preferences, an object)
  // and packing_templates (reusable per-type checklists) — this is calendar-
  // anchored trip instances. Array-guard treatment, same as celebrations/
  // ownedProducts (top-level array + null-entry guard only — sub-field
  // shapes inside each trip are not independently validated).
  "trips",
  // WORK-1 — per-person recurring work schedule. Object map { [personId]:
  // {days:[], type, color, notes} }. Distinct from workDays above (an
  // existing, unrelated household-wide date-keyed ad-hoc marker, e.g.
  // "2026-08-15": {type:"travel"}) — not a migration of that data, a new
  // additive feature; the two coexist. Object pass-through, same class as
  // gifts (object keyed by id, not an array).
  "work_schedules",
  // COUNTDOWN-1 — reusable named countdowns, independent of Travel/
  // Celebrations' own date fields. Array of { id, title, targetDate, emoji,
  // color, showOn }. Array-guard treatment, same as celebrations/trips.
  // Deliberately excluded from buildCompassContext() (compassEngine.js).
  "countdowns"];

// ── errorCode ─────────────────────────────────────────────────────────────────
// Stable 8-char hex support code derived from an error message string.
// Same message always produces the same code — suitable for bug reports.
// Uses djb2 hash (no external deps, ES2019 safe).
export function errorCode(message) {
  var s = String(message);
  var h = 5381;
  for (var i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(16).toUpperCase().padStart(8, "0").slice(0, 8);
}

// ── clearZombieAuthKeys ────────────────────────────────────────────────────────
// Called at each 401-recovery-failed call site (zombie-session detection).
// Clears only auth credentials from localStorage. SYNC_KEYS household data is
// intentionally NOT cleared — family data stays on-device through re-auth so
// unpushed edits can push once the session is restored.
export function clearZombieAuthKeys() {
  try { localStorage.removeItem("af_authToken"); } catch (_) {}
  try { localStorage.removeItem("af_authUser"); } catch (_) {}
  // af_supabase_session is the Supabase SDK's own persisted session (see
  // storageKey in src/lib/supabase.js) — separate from the app's own
  // af_authToken/af_authUser mirror above. Left behind, the SDK's
  // autoRefreshToken timer keeps retrying the same dead refresh token in
  // the background on its own schedule, independent of anything the app
  // stops — this is the actual mechanism behind the poll "zombie session"
  // continuing to retry after a hard auth failure.
  try { localStorage.removeItem("af_supabase_session"); } catch (_) {}
}

// ── sanitizeHouseholdData ──────────────────────────────────────────────────────
// App.jsx lines 1896-1979 (verbatim, previously a nested function inside HomeFlow).
// No closure variables — only references MEAL_DAYS and SYNC_KEYS from this module.

// Keys with explicit typed rules in sanitizeHouseholdData. The defensive pass-through
// must not apply to these — if a key's value fails its explicit rule (e.g. tasks={}),
// the rule's decision (drop it) must win. Only truly rule-less SYNC_KEYS keys reach
// the pass-through. Fixed: F1 (pass-through was overwriting array-guard rejections).
const _SANITIZE_HANDLED = new Set([
  // Array-guard list
  "tasks","brainItems","shoppingItems","notifications","calEvents","connectedCals","calCategories",
  "birthdays","favMeals","mealBankCustom","recipes","stores","shopCategories",
  "brainCats","homeSystems","dietaryFilters",
  "recurring","celebrations","inventory","pets","houseFile",
  "cove_lists_v1","cove_notes_v1","burnoutChecked",
  "subs","vaultSystems","packing_templates",
  "coveData","ownedProducts",
  "career_licenses","career_contacts","career_retirement",
  "trips",
  // recipeBook: occasion-tagged full/simple recipes (Meals > Recipes tab).
  // Same array-guard class as celebrations/gifts-array — see SYNC_KEYS comment.
  "recipeBook",
  // countdowns: reusable named countdowns (COUNTDOWN-1). Same array-guard
  // class as celebrations/trips.
  "countdowns",
  // exhale_columns: user-managed Exhale board columns. Same array-guard
  // class as countdowns.
  "exhale_columns",
  // home_projects/home_documents/home_supplies (Home Phase 3). Same
  // array-guard class as trips/recipeBook.
  "home_projects","home_documents","home_supplies",
  // home_info: flat array, same array-guard class as home_projects above.
  "home_info",
  // moments: MomentsSection.jsx trip/party records. Same array-guard class
  // as trips/celebrations — see SYNC_KEYS comment for the "was incorrectly
  // assumed to be an object map" note.
  "moments",
  // home_cleaning: object, own guard (see SYNC_KEYS comment).
  "home_cleaning",
  // exhale_buckets: object { bucketNames:[], items:[] } (Exhale Phase 1).
  // Own guard for the same reason as gifts/work_schedules below — an object
  // misclassified by the array-guard mechanism silently vanishes every sync.
  "exhale_buckets",
  // exhale_waves: object { daily:[], weekly:[], seasonal:[], custom:[] }
  // (Exhale Phase 2). Same shape class as exhale_buckets above.
  "exhale_waves",
  // Specially structured
  "people","meals","nextWeekMeals","mealsWeekOf","rhythm",
  // gifts: object map { personId: [gift, ...] } (Phase 3) — moved off the
  // array-guard list below when the shape changed from a flat array of
  // people to this person-keyed map. Same fix class as cove_sections_v1:
  // an object misclassified as an array silently vanishes every sync.
  "gifts",
  // work_schedules: object map { personId: {days,type,color,notes} }
  // (WORK-1). Same shape class as gifts — object keyed by person id, needs
  // its own guard so a misclassified array doesn't vanish every sync.
  "work_schedules",
  // Scalars (preferredName intentionally excluded — see SYNC_KEYS comment)
  "mealCount","mealThemeEnabled","flowGreetingTone","weatherLocation","flowMode",
  // Objects
  "familyProfile","aiMemory","collapsedStores","mealThemes","calColorLabels",
  "schoolData","cove_items_v1","cove_sections_v1","notifSettings","sections",
  "connectedCals","exhale_labels","health","career","travel_profile",
  // Explicitly normalized
  "ripples",
  // Merge-on-receive (applyHouseholdKey handles the merge)
  "safe_harbor","sunset_log",
  // Object pass-through (LH-1; flag-gated, no merge hook yet)
  "lighthouse",
  // Onboarding completion state — explicit shape guard, see below.
  "onboardingState",
]);

export function sanitizeHouseholdData(data) {
    if (!data || typeof data !== "object") return {};
    const out = {};
    // Arrays: only preserve if actually an array — never pass null/object through
    ["tasks","brainItems","shoppingItems","notifications","calEvents","connectedCals","calCategories",
     "birthdays","favMeals","mealBankCustom","recipes","stores","shopCategories",
     "brainCats","homeSystems","dietaryFilters",
     // Vault arrays
     "recurring","celebrations","inventory","pets","houseFile",
     "cove_lists_v1","cove_notes_v1","burnoutChecked",
     "subs","vaultSystems","packing_templates",
     // coveData: array of per-kid records ({kidId, chores:[], treasures:[]}). Array rule
     // added — was previously dropped (object-only passthrough rejects arrays).
     "coveData",
     // ownedProducts: array of product categories, each with an items array.
     "ownedProducts",
     // CareerSection.jsx vault data (F-33 residual, Batch 2 Fix 9) — flat arrays
     // of records ({id, ...}), same shape class as celebrations/gifts/moments.
     "career_licenses","career_contacts","career_retirement",
     // trips: array of trip records. Only the top-level array and null entries
     // are guarded here — sub-field shapes (transportation/lodging/itinerary/
     // etc.) are unvalidated until Steps 3/4 define them. See SYNC_KEYS comment.
     "trips",
     // recipeBook: array of recipe records ({id, title, type, occasions,
     // serves, ingredients, steps, notes}). Only the top-level array and null
     // entries are guarded here — sub-field shapes are unvalidated.
     "recipeBook",
     // countdowns: array of { id, title, targetDate, emoji, color, showOn }.
     // Only the top-level array and null entries are guarded here.
     "countdowns",
     // exhale_columns: array of { id, label, color, emoji }, user-managed
     // Exhale board columns. Same guard class as countdowns — top-level
     // array + null entries only, sub-field shapes unvalidated.
     "exhale_columns",
     // exhale_categories: array of { id, label, color } — person/category
     // tags on bucket items, shared across all buckets. Same simple flat-
     // object guard class as exhale_columns/countdowns above.
     "exhale_categories",
     // Home Phase 3: home_projects ({id,name,status,budget,notes,tasks:[]}),
     // home_documents ({id,name,type,expiryDate,notes,url}), home_supplies
     // ({id,name,quantity,needToRestock}). Same guard class as trips/
     // recipeBook — top-level array + null entries only.
     "home_projects","home_documents","home_supplies",
     // home_info ({id,label,value,category}) — Home cleanup, same guard class.
     "home_info",
     // moments: array of trip/party records ({id,type,name,date,location,
     // locationUrl,guests,food,shopping,notes,flights,hotels,packing,
     // itinerary,travelers,documents}) — MomentsSection.jsx. Same guard
     // class as trips/celebrations — top-level array + null entries only,
     // sub-field shapes unvalidated.
     "moments"
    ].forEach(k => {
      if (Array.isArray(data[k])) {
        out[k] = data[k].filter(item => item != null);
      }
      // If not an array (null, object, undefined) — skip entirely, do not write
    });
    // people: filter nulls, ensure each has id/name/color
    if (Array.isArray(data.people)) {
      out.people = data.people.filter(p => p != null && p.id && p.name);
    }
    // meals: ensure each day is an object not null
    if (data.meals && typeof data.meals === "object") {
      const safeMeals = {};
      MEAL_DAYS.forEach(day => {
        const m = data.meals[day];
        if (!m || typeof m !== "object") { safeMeals[day] = {}; }
        else {
          const clean = {};
          Object.entries(m).forEach(([k,v]) => { clean[k] = (v == null) ? "" : String(v); });
          safeMeals[day] = clean;
        }
      });
      out.meals = safeMeals;
    }
    // nextWeekMeals: same shape as meals
    if (data.nextWeekMeals && typeof data.nextWeekMeals === "object") {
      out.nextWeekMeals = data.nextWeekMeals;
    }
    // mealsWeekOf: string date
    if (typeof data.mealsWeekOf === "string") out.mealsWeekOf = data.mealsWeekOf;
    // rhythm: ensure each day is an object
    if (data.rhythm && typeof data.rhythm === "object") {
      out.rhythm = data.rhythm;
    }
    // Scalar values
    if (typeof data.mealCount === "number") out.mealCount = data.mealCount;
    if (typeof data.mealThemeEnabled === "boolean") out.mealThemeEnabled = data.mealThemeEnabled;
    // String scalars (preferredName intentionally excluded — see SYNC_KEYS comment)
    ["flowGreetingTone","weatherLocation","flowMode","mealsWeekOf"].forEach(k => {
      if (typeof data[k] === "string") out[k] = data[k];
    });
    // Boolean scalars
    ["mealThemeEnabled"].forEach(k => {
      if (typeof data[k] === "boolean") out[k] = data[k];
    });
    // Objects: pass through if valid (non-null object)
    ["familyProfile","aiMemory","collapsedStores","mealThemes","calColorLabels",
     "schoolData","cove_items_v1","cove_sections_v1","notifSettings","sections",
     "calColorLabels","connectedCals","exhale_labels",
     "health","career","travel_profile"
    ].forEach(k => {
      if (data[k] !== undefined && data[k] !== null && typeof data[k] === "object" && !Array.isArray(data[k])) out[k] = data[k];
    });
    // ripples: normalize to array — was stored as object in earlier versions
    if (data.ripples !== undefined) {
      out.ripples = Array.isArray(data.ripples) ? data.ripples : [];
    }
    // cove_items_v1: object map — pass through if object
    if (data["cove_items_v1"] && typeof data["cove_items_v1"] === "object") {
      out["cove_items_v1"] = data["cove_items_v1"];
    }
    // cove_sections_v1: object map — pass through if object. Was previously
    // in the array-guard block above, which silently dropped it on every
    // sync pass (its real shape is {listId: [sections]}, never an array) —
    // wiping every Cove list's sections while cove_items_v1 (correctly
    // object-pass-through already) survived, leaving the item count correct
    // but the detail view rendering zero items. Matches cove_items_v1's
    // exact handling now.
    if (data["cove_sections_v1"] && typeof data["cove_sections_v1"] === "object") {
      out["cove_sections_v1"] = data["cove_sections_v1"];
    }
    // gifts: object map { personId: [gift, ...] } (Phase 3 — was a flat array
    // of people before, now person-keyed). Validate the map itself is an
    // object, and each person's value is actually an array (nulls filtered) —
    // a malformed per-person value is dropped rather than passed through or
    // used to reject the whole map. Holiday lists (Phase 3b) reuse this same
    // handler under a reserved "holiday_lists" key whose value is also an
    // array (of { id, name, gifts } list objects rather than gift objects
    // directly) — already covered by the same Array.isArray check, no
    // separate rule needed.
    if (data.gifts && typeof data.gifts === "object" && !Array.isArray(data.gifts)) {
      const safeGifts = {};
      Object.keys(data.gifts).forEach(pid => {
        if (Array.isArray(data.gifts[pid])) safeGifts[pid] = data.gifts[pid].filter(g => g != null);
      });
      out.gifts = safeGifts;
    }
    // work_schedules: object map { personId: { scheduleType:"set"|"varied"|
    // "on-call", days:{dayName:[{start,end},...]}, dates:{isoDate:[{start,end},...]},
    // onCallDays:[dayName,...], notes } } (WORK-2 — Set/Varied/On-call with up
    // to 2 split-shift blocks per day/date, replacing the old flat
    // days[]/type/color/startTime/endTime shape). A malformed per-person
    // entry is dropped rather than rejecting the whole map, same as before.
    if (data.work_schedules && typeof data.work_schedules === "object" && !Array.isArray(data.work_schedules)) {
      const safeSchedules = {};
      const sanitizeShiftMap = (m) => {
        const out2 = {};
        if (m && typeof m === "object" && !Array.isArray(m)) {
          Object.keys(m).forEach(k => {
            if (Array.isArray(m[k])) {
              out2[k] = m[k].filter(s => s && typeof s === "object" && !Array.isArray(s)).map(s => ({
                start: typeof s.start === "string" ? s.start : "",
                end: typeof s.end === "string" ? s.end : "",
              }));
            }
          });
        }
        return out2;
      };
      Object.keys(data.work_schedules).forEach(pid => {
        const s = data.work_schedules[pid];
        if (s && typeof s === "object" && !Array.isArray(s)) {
          safeSchedules[pid] = {
            scheduleType: ["set","varied","on-call"].indexOf(s.scheduleType) !== -1 ? s.scheduleType : "set",
            days: sanitizeShiftMap(s.days),
            dates: sanitizeShiftMap(s.dates),
            onCallDays: Array.isArray(s.onCallDays) ? s.onCallDays.filter(d => typeof d === "string") : [],
            notes: typeof s.notes === "string" ? s.notes : "",
          };
        }
      });
      out.work_schedules = safeSchedules;
    }
    // exhale_buckets: { bucketNames:[string,...], items:[{id,text,notes,
    // bucketIndex,createdAt,color, personId?, dueDate?}] } (Exhale Phase 1;
    // personId is a person id, "everyone" or null; dueDate "YYYY-MM-DD" added
    // by the redesigned Exhale). Validated per-field rather than trusted
    // wholesale, same reasoning as work_schedules above. Every item field is
    // kept; notes/dueDate, when present, are coerced to strings ("" if not a
    // string, dueDate "" if not YYYY-MM-DD) — absent ones stay absent.
    if (data["exhale_buckets"] !== undefined && data["exhale_buckets"] !== null &&
        typeof data["exhale_buckets"] === "object" && !Array.isArray(data["exhale_buckets"])) {
      var eb = data["exhale_buckets"];
      out["exhale_buckets"] = {
        bucketNames: Array.isArray(eb.bucketNames) ? eb.bucketNames.filter(n => typeof n === "string") : [],
        items: Array.isArray(eb.items) ? eb.items.filter(it => it && typeof it === "object" && !Array.isArray(it)).map(it => {
          var fix = {};
          if ("notes" in it && typeof it.notes !== "string") fix.notes = "";
          if ("dueDate" in it && !(typeof it.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(it.dueDate))) fix.dueDate = "";
          return Object.keys(fix).length ? Object.assign({}, it, fix) : it;
        }) : [],
      };
    }
    // exhale_waves: { daily:[], weekly:[], seasonal:[], custom:[] } (Exhale
    // Phase 2), each entry a wave card { id, name, tasks:[{id,text,
    // estimatedMinutes,done}], lastReset (per-wave reset tracking),
    // history:[{date,name,type,checked,total}] (last 10 completion records,
    // appended on each reset), plus dayOfWeek (weekly, 0-6), month
    // (seasonal, 1-12), or intervalDays (custom — unset means one-time,
    // never auto-resets). Validated per-field, same reasoning as
    // exhale_buckets above.
    if (data["exhale_waves"] !== undefined && data["exhale_waves"] !== null &&
        typeof data["exhale_waves"] === "object" && !Array.isArray(data["exhale_waves"])) {
      var ew = data["exhale_waves"];
      var sanitizeWaveTasks = function(tasks) {
        return Array.isArray(tasks) ? tasks.filter(t => t && typeof t === "object" && !Array.isArray(t)).map(t => {
          var t2 = {
            id: typeof t.id === "string" ? t.id : undefined,
            text: typeof t.text === "string" ? t.text : "",
            estimatedMinutes: typeof t.estimatedMinutes === "number" ? t.estimatedMinutes : null,
            done: typeof t.done === "boolean" ? t.done : false,
          };
          // Waves kid view (af_waves_kid_v1): optional step fields, kept only
          // when present and well-typed so existing data is unchanged.
          if (typeof t.essential === "boolean") t2.essential = t.essential;
          if (typeof t.icon === "string" && t.icon.length <= 16) t2.icon = t.icon;
          return t2;
        }) : [];
      };
      var sanitizeWaveHistory = function(history) {
        return Array.isArray(history) ? history.filter(h => h && typeof h === "object" && !Array.isArray(h)).map(h => ({
          date: typeof h.date === "string" ? h.date : "",
          name: typeof h.name === "string" ? h.name : "",
          type: typeof h.type === "string" ? h.type : "",
          checked: typeof h.checked === "number" ? h.checked : 0,
          total: typeof h.total === "number" ? h.total : 0,
        })).slice(-10) : [];
      };
      var sanitizeWaveList = function(list, numFields) {
        return Array.isArray(list) ? list.filter(w => w && typeof w === "object" && !Array.isArray(w)).map(w => {
          var out2 = { id: w.id, name: typeof w.name === "string" ? w.name : "", tasks: sanitizeWaveTasks(w.tasks) };
          if (typeof w.lastReset === "string") out2.lastReset = w.lastReset;
          if (Array.isArray(w.history)) out2.history = sanitizeWaveHistory(w.history);
          (numFields||[]).forEach(f => { if (typeof w[f] === "number") out2[f] = w[f]; });
          // Waves kid view (af_waves_kid_v1): optional routine fields.
          if (typeof w.kidView === "boolean") out2.kidView = w.kidView;
          if (typeof w.kidId === "string" && w.kidId.length <= 64) out2.kidId = w.kidId;
          return out2;
        }) : [];
      };
      out["exhale_waves"] = {
        daily: sanitizeWaveList(ew.daily),
        weekly: sanitizeWaveList(ew.weekly, ["dayOfWeek"]),
        seasonal: sanitizeWaveList(ew.seasonal, ["month"]),
        custom: sanitizeWaveList(ew.custom, ["intervalDays"]),
      };
    }
    // safe_harbor: pass through as object; merge-on-receive happens in applyHouseholdKey
    if (data["safe_harbor"] !== undefined && data["safe_harbor"] !== null &&
        typeof data["safe_harbor"] === "object" && !Array.isArray(data["safe_harbor"])) {
      out["safe_harbor"] = data["safe_harbor"];
    }
    // sunset_log: object map, merge-on-receive in applyHouseholdKey
    if (data["sunset_log"] !== undefined && data["sunset_log"] !== null &&
        typeof data["sunset_log"] === "object" && !Array.isArray(data["sunset_log"])) {
      out["sunset_log"] = data["sunset_log"];
    }
    // lighthouse: pass through as object (LH-1; flag-gated, no merge hook yet)
    if (data["lighthouse"] !== undefined && data["lighthouse"] !== null &&
        typeof data["lighthouse"] === "object" && !Array.isArray(data["lighthouse"])) {
      out["lighthouse"] = data["lighthouse"];
    }
    // home_cleaning: pass through as object (Home dashboard redesign) —
    // { zones:[], activeZoneIndex, supplies:[], schedule }, same bare
    // type-check pattern as safe_harbor/lighthouse above.
    if (data["home_cleaning"] !== undefined && data["home_cleaning"] !== null &&
        typeof data["home_cleaning"] === "object" && !Array.isArray(data["home_cleaning"])) {
      out["home_cleaning"] = data["home_cleaning"];
    }
    // onboardingState: { complete: boolean, completedAt: string, version: number }.
    // Drives wizard auto-launch/re-ambush decisions on receive — a malformed
    // shape must not pass through, so fields are individually validated rather
    // than trusting the remote object wholesale.
    if (data["onboardingState"] !== undefined && data["onboardingState"] !== null &&
        typeof data["onboardingState"] === "object" && !Array.isArray(data["onboardingState"])) {
      var ob = data["onboardingState"];
      out["onboardingState"] = {
        complete: typeof ob.complete === "boolean" ? ob.complete : false,
        completedAt: typeof ob.completedAt === "string" ? ob.completedAt : "",
        version: typeof ob.version === "number" ? ob.version : 1
      };
    }
    // Defensive pass-through: any SYNC_KEYS key not explicitly handled above
    // syncs as-is (null-guarded) instead of being silently dropped. Fixes
    // receive-side loss of workDays, traditions, cal_markers, cal_marker_types,
    // compassCache, compassEnabled, exhale_groups, exhale_color_labels,
    // exhale_people — and future-proofs new SYNC_KEYS additions.
    // _SANITIZE_HANDLED guard: keys with explicit rules are excluded so their
    // validation decisions (e.g. array guard dropping tasks={}) cannot be overridden.
    SYNC_KEYS.forEach(k => {
      if (out[k] === undefined && data[k] !== undefined && data[k] !== null && !_SANITIZE_HANDLED.has(k)) {
        out[k] = data[k];
      }
    });
    return out;
  }

// ── coveListIsShared ──────────────────────────────────────────────────────────
// Single source of truth for whether a Cove list syncs to the household
// (true) or stays device-local (false) — used by both the push-side filter
// (readHouseholdState, App.jsx) and the pull-side merge (applyHouseholdKey,
// below), so they can never drift apart. isShared is the real gate; category
// (Family/Personal/Home) is otherwise just the display filter pills in
// Cove's Lists tab. Falls back to category for lists saved before isShared
// existed, so nothing that already synced goes private (or vice versa)
// just because the field is missing.
export function coveListIsShared(list) {
  if (!list) return false;
  if (typeof list.isShared === "boolean") return list.isShared;
  return list.category !== "personal";
}

// Keys whose applyHouseholdKey is a true merge that keeps local-only entries,
// so a pull may apply them even while they have unpushed local edits (the
// dirty-skip in the pull loops exists to protect wholesale-replace keys).
// Without this, a dirty sunset_log skips the merge, and the next push sends
// a log missing another member's entry for the same night.
export var MERGE_WHILE_DIRTY = ["sunset_log", "meals", "nextWeekMeals", "lh_focus_minutes", "lh_focus_prefs", "monthMeals"];

// ── meals / nextWeekMeals: per-day merge ──────────────────────────────────────
// (Next Week's plan has the same shape and the same rules.)
// meals is one object for the whole week ({ Sunday: {...}, ... }). Replacing it
// wholesale let two members' edits overwrite each other: whoever pushed last
// sent a week missing the other's day (a dirty local meals key also skipped
// the pull that would have brought it in). Each day now carries _at (ms, as a
// string — sanitize coerces day fields to strings), stamped by setMeals when
// that day changes, and both sides keep the newer copy of each day. Days with
// no _at (saved before this) count as 0, so a remote copy wins ties — the old
// "remote replaces" behavior for older data.
export function mealDayAt(m) {
  var n = m && m._at != null ? Number(m._at) : 0;
  return isFinite(n) ? n : 0;
}
// Week tag: each day also carries _wk, the Sunday ("YYYY-MM-DD") of the week
// it belongs to. Without it, a device opened after a week or more away
// promoted its own (empty) "next week" into This Week, stamped every day
// "now", and the merge then preferred those empty days everywhere — the
// Dec 9 meals wipe. Rules: when both copies carry a week tag and the tags
// differ, the later week wins (a stale week never comes back); otherwise the
// newer _at wins, as before. A copy without a tag (older data / an older app
// version) falls back to _at, so nothing already saved changes meaning.
export function mealDayWeek(m) {
  var w = m && typeof m._wk === "string" ? m._wk : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : "";
}
// true when day `a` should be kept over day `b`.
function mealDayBeats(a, b) {
  var wa = mealDayWeek(a), wb = mealDayWeek(b);
  if (wa && wb && wa !== wb) return wa > wb;
  return mealDayAt(a) > mealDayAt(b);
}
export function mergeMeals(local, remote) {
  var l = local && typeof local === "object" ? local : {};
  var r = remote && typeof remote === "object" ? remote : {};
  var out = {};
  MEAL_DAYS.forEach(function (day) {
    var ld = l[day], rd = r[day];
    if (!rd || typeof rd !== "object") { out[day] = ld && typeof ld === "object" ? ld : {}; return; }
    if (!ld || typeof ld !== "object") { out[day] = rd; return; }
    out[day] = mealDayBeats(ld, rd) ? ld : rd;
  });
  return out;
}
// A week after a write: every day that differs from `base` (ignoring _at and
// _wk) is stamped `now`; unchanged days keep base's stamp. With `wk`, every
// day is tagged as belonging to that week (see mealDayWeek).
export function mealDayKey(x) {
  var c = x && typeof x === "object" ? x : {};
  return JSON.stringify(Object.keys(c).filter(function (k) { return k !== "_at" && k !== "_wk"; }).sort().map(function (k) { return [k, c[k]]; }));
}
export function stampMealWeek(base, next, now, wk) {
  var b = base && typeof base === "object" ? base : {};
  var n = next && typeof next === "object" ? next : {};
  var out = {};
  MEAL_DAYS.forEach(function (day) {
    var d = n[day] && typeof n[day] === "object" ? Object.assign({}, n[day]) : {};
    if (mealDayKey(d) !== mealDayKey(b[day])) d._at = String(now);
    else if (b[day] && b[day]._at) d._at = b[day]._at;
    else delete d._at;
    if (wk) d._wk = wk;
    out[day] = d;
  });
  return out;
}
// Does local hold a day newer than remote (so local must still be pushed)?
export function mealsAhead(local, remote) {
  var l = local || {}, r = remote || {};
  return MEAL_DAYS.some(function (day) { return !!(l[day] && typeof l[day] === "object") && mealDayBeats(l[day], r[day]); });
}

// ── applyHouseholdKey ─────────────────────────────────────────────────────────
// Per-key apply handler for SYNC_KEYS apply loops. Use this everywhere instead
// of raw localStorage.setItem("af_" + k, ...) so that safe_harbor gets a merge
// rather than wholesale replacement.
//
// For all keys other than safe_harbor/cove_lists_v1/cove_items_v1/
// cove_sections_v1: behaves identically to the old raw setItem.
// For safe_harbor: reads local blob, merges with remote, writes merged result.
// For the three Cove keys: merges so that private lists (coveListIsShared
// false — device-local by design, see readHouseholdState's push-side filter
// in App.jsx) survive a pull instead of just vanishing because the remote
// blob never contained them in the first place.
export function applyHouseholdKey(k, remoteVal) {
  if (k === "safe_harbor") {
    var localObj = null;
    try { var raw = localStorage.getItem("af_safe_harbor"); localObj = raw ? JSON.parse(raw) : null; } catch(_e) {}
    var merged = mergeSafeHarbor(localObj, remoteVal);
    try { localStorage.setItem("af_safe_harbor", JSON.stringify(merged)); } catch(_e) {}
    return;
  }
  if (k === "meals" || k === "nextWeekMeals") {
    var localMeals = null;
    try { var rawM = localStorage.getItem("af_" + k); localMeals = rawM ? JSON.parse(rawM) : null; } catch { /* unreadable: treat as empty */ }
    try { localStorage.setItem("af_" + k, JSON.stringify(mergeMeals(localMeals, remoteVal))); } catch { /* storage blocked */ }
    // A day this device changed after the remote copy must still reach the
    // server: keep meals dirty and ask HomeFlow to push.
    if (mealsAhead(localMeals, remoteVal)) {
      try {
        var dk = JSON.parse(localStorage.getItem("af_dirtyKeys") || "[]");
        if (dk.indexOf(k) === -1) { dk.push(k); localStorage.setItem("af_dirtyKeys", JSON.stringify(dk)); }
      } catch { /* storage blocked */ }
      try { window.dispatchEvent(new CustomEvent("af-data-changed", { detail: { key: k } })); } catch { /* no window */ }
    }
    return;
  }
  // Month plan: cell-by-cell merge with edit times (src/lib/monthMeals.js) —
  // never a wholesale replace, so an old or empty copy can't win.
  if (k === "monthMeals") {
    var localMM = null;
    try { var rawMM = localStorage.getItem("af_monthMeals"); localMM = rawMM ? JSON.parse(rawMM) : null; } catch { /* unreadable: treat as empty */ }
    try { localStorage.setItem("af_monthMeals", JSON.stringify(mergeMonthMeals(localMM, remoteVal))); } catch { /* storage blocked */ }
    if (monthMealsAhead(localMM, remoteVal)) {
      try {
        var dkm = JSON.parse(localStorage.getItem("af_dirtyKeys") || "[]");
        if (dkm.indexOf(k) === -1) { dkm.push(k); localStorage.setItem("af_dirtyKeys", JSON.stringify(dkm)); }
      } catch { /* storage blocked */ }
      try { window.dispatchEvent(new CustomEvent("af-data-changed", { detail: { key: k } })); } catch { /* no window */ }
    }
    return;
  }
  if (k === "lh_focus_prefs") {
    var localFP = null;
    try { var rawFP = localStorage.getItem("af_lh_focus_prefs"); localFP = rawFP ? JSON.parse(rawFP) : null; } catch { /* unreadable: treat as empty */ }
    try { localStorage.setItem("af_lh_focus_prefs", JSON.stringify(mergeFocusPrefs(localFP, remoteVal))); } catch { /* storage blocked */ }
    return;
  }
  if (k === "lh_focus_minutes") {
    var localFM = null;
    try { var rawFM = localStorage.getItem("af_lh_focus_minutes"); localFM = rawFM ? JSON.parse(rawFM) : null; } catch { /* unreadable: treat as empty */ }
    try { localStorage.setItem("af_lh_focus_minutes", JSON.stringify(mergeFocusMinutes(localFM, remoteVal))); } catch { /* storage blocked */ }
    return;
  }
  if (k === "sunset_log") {
    var localSL = null;
    try { var rawSL = localStorage.getItem("af_sunset_log"); localSL = rawSL ? JSON.parse(rawSL) : null; } catch { /* unreadable: treat as empty */ }
    try { localStorage.setItem("af_sunset_log", JSON.stringify(mergeSunsetLog(localSL, remoteVal))); } catch { /* storage blocked */ }
    return;
  }
  if (k === "cove_lists_v1") {
    var localLists = [];
    try { var rawLL = localStorage.getItem("af_cove_lists_v1"); var parsedLL = rawLL ? JSON.parse(rawLL) : []; localLists = Array.isArray(parsedLL) ? parsedLL : []; } catch(_e) {}
    var localPersonal = localLists.filter(function (l) { return !coveListIsShared(l); });
    var remoteList = Array.isArray(remoteVal) ? remoteVal : [];
    // Defense in depth: readHouseholdState already strips private lists
    // before push, but don't trust every other device/app version to carry
    // the same fix — never let a private list arrive from remote.
    var remoteNonPersonal = remoteList.filter(function (l) { return coveListIsShared(l); });
    try { localStorage.setItem("af_cove_lists_v1", JSON.stringify(localPersonal.concat(remoteNonPersonal))); } catch(_e) {}
    return;
  }
  if (k === "cove_items_v1" || k === "cove_sections_v1") {
    // Relies on cove_lists_v1 having already been applied earlier in the same
    // SYNC_KEYS pass (it's listed first) — af_cove_lists_v1 in storage is
    // already the merged, private-preserved result by the time this runs.
    var personalIds = {};
    try {
      var rawPL = localStorage.getItem("af_cove_lists_v1");
      var listsNow = rawPL ? JSON.parse(rawPL) : [];
      (Array.isArray(listsNow) ? listsNow : []).forEach(function (l) { if (l && !coveListIsShared(l)) personalIds[l.id] = true; });
    } catch(_e) {}
    var localMap = {};
    try { var rawLM = localStorage.getItem("af_" + k); var parsedLM = rawLM ? JSON.parse(rawLM) : {}; localMap = (parsedLM && typeof parsedLM === "object" && !Array.isArray(parsedLM)) ? parsedLM : {}; } catch(_e) {}
    var remoteMap = (remoteVal && typeof remoteVal === "object" && !Array.isArray(remoteVal)) ? remoteVal : {};
    var mergedMap = Object.assign({}, remoteMap);
    Object.keys(personalIds).forEach(function (lid) {
      if (localMap[lid] !== undefined) mergedMap[lid] = localMap[lid]; else delete mergedMap[lid];
    });
    try { localStorage.setItem("af_" + k, JSON.stringify(mergedMap)); } catch(_e) {}
    return;
  }
  if (k === "onboardingState") {
    var localOB = null;
    try { var rawOB = localStorage.getItem("af_onboardingState"); localOB = rawOB ? JSON.parse(rawOB) : null; } catch(_e) {}
    var remoteOB = (remoteVal && typeof remoteVal === "object" && !Array.isArray(remoteVal)) ? remoteVal : null;
    var localComplete = !!(localOB && localOB.complete === true);
    var remoteComplete = !!(remoteOB && remoteOB.complete === true);
    // Monotonic merge: once EITHER side has completed (or skipped) onboarding,
    // the result stays complete. A pull must never re-trigger the wizard for a
    // household that already finished it on some device — the most common way
    // this happened was a device whose completion write raced a pull carrying
    // an older, still-incomplete remote value and got silently clobbered.
    if (localComplete && !remoteComplete) {
      return; // local is ahead of remote — keep local as-is, don't downgrade
    }
    try { localStorage.setItem("af_onboardingState", JSON.stringify(remoteOB || {complete:false, completedAt:"", version:1})); } catch(_e) {}
    return;
  }
  try { localStorage.setItem("af_" + k, JSON.stringify(remoteVal)); } catch(_e) {}
}

// ── F-97 migration shims ─────────────────────────────────────────────────────
// Read-side only — do not bulk-rewrite existing calEvents. Same "orphan it,
// don't force a migration" precedent as the F-06 backup-key decision.

// responsibleParent had exactly one write site pre-F-97 (the CalEventFormModal
// "For"/"Responsible" dropdown), producing only "L" or "T" strings. These two
// literal ids are Lindsey's and Twyla's real people[].id values from a live
// export (2026-07-18) — legacy data migration only, not a new hardcoding
// pattern. Delete this function once no calEvents carry "L"/"T" anymore (grep
// af_calEvents for responsibleParent:"L" — if empty, remove).
var _LEGACY_RESPONSIBLE_PARENT_IDS = { L: "i3jfymz", T: "69uf6z6" };
export function resolveResponsibleParent(rp) {
  if (rp === "L" || rp === "T") return _LEGACY_RESPONSIBLE_PARENT_IDS[rp];
  return rp; // already a real personId, or null/undefined
}

// forPerson had no id concept pre-F-97 — every existing calEvent stores it as
// a bare display-name string (matched case-insensitively against people[].name
// by the old getPersonColor). Post-F-97 writes always use person.id. This
// resolves either shape for read/display: id match first (new data), then a
// legacy name match (old data), else passthrough (orphaned reference — same
// honesty principle as getPersonColor's own no-match case).
export function resolveForPerson(forPerson, people) {
  if (!forPerson || forPerson === "family") return forPerson;
  var list = people || [];
  if (list.some(function(p){ return p.id === forPerson; })) return forPerson;
  var target = String(forPerson).trim().toLowerCase();
  var byName = list.filter(function(p){ return p.name && p.name.trim().toLowerCase() === target; })[0];
  return byName ? byName.id : forPerson;
}

// ── isLighthouseDirty ─────────────────────────────────────────────────────────
// LH-7 local-wins guard predicate. Returns true when "lighthouse" appears in the
// dirty-keys list, meaning the local af_lighthouse blob has unsent edits that must
// not be overwritten by a pull. The pull path reads af_dirtyKeys once before its
// SYNC_KEYS forEach and passes the parsed array here.
// Exported so the pull-path guard is unit-testable without importing App.jsx.
export function isLighthouseDirty(dirtyKeys) {
  return Array.isArray(dirtyKeys) && dirtyKeys.indexOf("lighthouse") !== -1;
}
