// src/lib/monthMeals.js — the Monthly Meal Plan (synced key "monthMeals").
// Shape (unchanged): { "w1_Friday": "Pizza", ... } — one cell per week/day.
// Added: a hidden "_at" map with each cell's last edit time (ms, as a
// string — same convention as meals' per-day _at): { "_at": { "w1_Friday":
// "1765..." } }. Keys starting with "_" are not cells: the screen, the shrink
// guard's content count and the data download all ignore them.
//
// Why: the plan used to sync as one whole object. A device holding an old or
// empty copy (a skipped pull, a stale screen, a wiped device) could push it
// and replace newer cells everywhere. Now:
//   - pulls merge cell by cell (mergeMonthMeals), even while this device has
//     unsent edits (MERGE_WHILE_DIRTY);
//   - every push first merges with the server's current copy
//     (guardMonthMealsPush), so a push can never drop or blank a cell the
//     server has unless this device edited that cell more recently.
// Per cell: the newer edit time wins. Equal or missing times (data saved
// before this change): a filled cell beats an empty one, so an empty copy
// never replaces a full one; otherwise the remote copy wins (old behavior).

export var AT = "_at";
function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function cellKeys(o) { return isObj(o) ? Object.keys(o).filter(function (k) { return k.charAt(0) !== "_"; }) : []; }
function val(o, k) { return isObj(o) && typeof o[k] === "string" ? o[k] : (isObj(o) && o[k] != null ? String(o[k]) : undefined); }
function at(o, k) { var m = isObj(o) && isObj(o[AT]) ? o[AT] : {}; var n = Number(m[k]); return isFinite(n) ? n : 0; }
function filled(s) { return typeof s === "string" && s.trim() !== ""; }

export function filledCount(o) { return cellKeys(o).filter(function (k) { return filled(val(o, k)); }).length; }

// After an edit: every cell whose text differs from `base` gets `now`;
// unchanged cells keep base's time.
export function stampMonthMeals(base, next, now) {
  var out = {}, stamps = {};
  var b = isObj(base) ? base : {}, n = isObj(next) ? next : {};
  cellKeys(n).forEach(function (k) {
    out[k] = val(n, k) || "";
    if ((val(b, k) || "") !== out[k]) stamps[k] = String(now);
    else if (at(b, k)) stamps[k] = String(at(b, k));
  });
  if (Object.keys(stamps).length) out[AT] = stamps;
  return out;
}

function pick(local, remote, k) {
  var lv = val(local, k), rv = val(remote, k);
  if (lv === undefined) return "r";
  if (rv === undefined) return "l";
  var la = at(local, k), ra = at(remote, k);
  if (la !== ra) return la > ra ? "l" : "r";
  if (filled(lv) !== filled(rv)) return filled(lv) ? "l" : "r";
  return "r";
}

// Pull-side merge (and the push guard below).
export function mergeMonthMeals(local, remote) {
  var l = isObj(local) ? local : {}, r = isObj(remote) ? remote : {};
  var out = {}, stamps = {};
  var keys = cellKeys(r).concat(cellKeys(l).filter(function (k) { return cellKeys(r).indexOf(k) === -1; }));
  keys.forEach(function (k) {
    var src = pick(l, r, k) === "l" ? l : r;
    out[k] = val(src, k) || "";
    if (at(src, k)) stamps[k] = String(at(src, k));
  });
  if (Object.keys(stamps).length) out[AT] = stamps;
  return out;
}

// Does local hold a cell that must still reach the server?
export function monthMealsAhead(local, remote) {
  return cellKeys(local).some(function (k) {
    return pick(local, remote, k) === "l" && ((val(local, k) || "") !== (val(remote, k) || "") || at(local, k) !== at(remote, k));
  });
}

// Push guard: what to send, given this device's copy and the server's current
// one. `kept` lists server cells the local copy would have dropped or blanked
// without a newer edit — those stay as the server has them.
export function guardMonthMealsPush(local, server) {
  var merged = mergeMonthMeals(local, server);
  var kept = cellKeys(server).filter(function (k) {
    var sv = val(server, k);
    return filled(sv) && pick(local, server, k) === "r" && (val(local, k) || "") !== sv;
  });
  return { value: merged, kept: kept };
}
