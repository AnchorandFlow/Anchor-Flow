// src/lib/focusTools.js — "Focus tools": optional helpers each person turns
// on or off for themselves. Pure logic, no React (see useFocusTools.js).
//
// Storage follows the per-person pattern preferredName uses
// (af_preferredNames): a map keyed by the signed-in person
// (af_myPersonId), kept on this device, never synced, never dirty-marked —
// so one person's choices never change anyone else's.
//   af_focusTools  { [personId]: { nextStep, lowEnergy, gentleRollover,
//                                  quickCapture, focusTimer, routinePlayer,
//                                  breakItDown, repeatReminders, calmScreen } }
//   af_focusDay    { [personId]: { date, lowEnergy, later:[ids], doneIds:[ids] } }
//                  today's state for One next step / Low-energy day; a new
//                  day starts fresh (resets at midnight)
//   af_focusSnooze { [personId]: { [reminderId]: "YYYY-MM-DD" } }
//                  Gentle rollover's "Tomorrow" for reminders (they have no
//                  stored due date to move)
// Every flag defaults to false: nothing changes until a person opts in.

export var FOCUS_TOOLS = [
  { id: "nextStep", label: "One next step", desc: "Today shows just one thing to do now, with Done and Not now.", phase: 1 },
  { id: "lowEnergy", label: "Low-energy day", desc: "A switch on Today that trims the day to three things.", phase: 1 },
  { id: "gentleRollover", label: "Gentle rollover", desc: "Missed items roll to today in soft colors, never red.", phase: 1 },
  { id: "quickCapture", label: "Quick capture", desc: "A + button on every screen to drop a thought into Exhale.", phase: 1 },
  { id: "focusTimer", label: "Focus timer", desc: "Timed school blocks for each child in Lighthouse, with brain breaks.", phase: 1 },
  { id: "routinePlayer", label: "Routine player", desc: "Walk through a routine one step at a time.", phase: 2 },
  { id: "breakItDown", label: "Break it down", desc: "Split a big task into small first steps.", phase: 2 },
  { id: "repeatReminders", label: "Repeat reminders", desc: "A gentle nudge again if something is still waiting.", phase: 3 },
  { id: "calmScreen", label: "Calm screen", desc: "Fewer colors and less motion everywhere.", phase: 3 },
];
export var FOCUS_TOOL_IDS = FOCUS_TOOLS.map(function (t) { return t.id; });
export function isAvailable(id) { var t = FOCUS_TOOLS.filter(function (x) { return x.id === id; })[0]; return !!t && t.phase === 1; }

var TOOLS_LS = "af_focusTools";
var DAY_LS = "af_focusDay";
var SNOOZE_LS = "af_focusSnooze";
export var FOCUS_EVENT = "af-focus-tools-changed";

function ls(storage) {
  if (storage) return storage;
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}
function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function readMap(storage, key) {
  var s = ls(storage);
  if (!s) return {};
  try { var v = JSON.parse(s.getItem(key) || "null"); return isObj(v) ? v : {}; } catch { return {}; }
}
function writeMap(storage, key, map) {
  var s = ls(storage);
  if (!s) return;
  try { s.setItem(key, JSON.stringify(map)); } catch { /* storage full / blocked */ }
}
function notify() {
  try { window.dispatchEvent(new CustomEvent(FOCUS_EVENT)); } catch { /* no window */ }
}

// Whose settings: the signed-in person; before anyone picks "who am I",
// this device's own slot.
export function currentPersonKey(storage) {
  var s = ls(storage);
  try { var v = s && s.getItem("af_myPersonId"); return v ? String(v).replace(/^"|"$/g, "") : "_device"; } catch { return "_device"; }
}

export function defaultFocusTools() {
  var o = {};
  FOCUS_TOOL_IDS.forEach(function (id) { o[id] = false; });
  return o;
}

// A person's flags, cleaned: only known ids, only true counts as on, and a
// tool that isn't available yet is always off.
export function readFocusTools(personKey, storage) {
  var all = readMap(storage, TOOLS_LS);
  var mine = isObj(all[personKey]) ? all[personKey] : {};
  var out = defaultFocusTools();
  FOCUS_TOOL_IDS.forEach(function (id) { out[id] = mine[id] === true && isAvailable(id); });
  return out;
}

// patch: { id: bool, ... }. Unavailable (coming soon) tools never turn on.
export function saveFocusTools(personKey, patch, storage) {
  var all = readMap(storage, TOOLS_LS);
  var cur = readFocusTools(personKey, storage);
  var p = isObj(patch) ? patch : {};
  FOCUS_TOOL_IDS.forEach(function (id) { if (typeof p[id] === "boolean") cur[id] = p[id] && isAvailable(id); });
  var next = Object.assign({}, all);
  next[personKey] = cur;
  writeMap(storage, TOOLS_LS, next);
  notify();
  return cur;
}
export function setAllFocusTools(personKey, on, storage) {
  var p = {};
  FOCUS_TOOL_IDS.forEach(function (id) { p[id] = !!on; });
  return saveFocusTools(personKey, p, storage);
}
export function countOn(flags) { return FOCUS_TOOL_IDS.filter(function (id) { return flags && flags[id] === true; }).length; }

// ── today's state (resets at midnight) ─────────────────────────────────────
function pad(n) { return (n < 10 ? "0" : "") + n; }
export function dayKey(d) { var x = d || new Date(); return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate()); }

export function readFocusDay(personKey, date, storage) {
  var all = readMap(storage, DAY_LS);
  var v = all[personKey];
  if (!isObj(v) || v.date !== date) return { date: date, lowEnergy: false, later: [], doneIds: [] };
  return {
    date: date,
    lowEnergy: v.lowEnergy === true,
    later: Array.isArray(v.later) ? v.later.filter(function (x) { return typeof x === "string"; }) : [],
    doneIds: Array.isArray(v.doneIds) ? v.doneIds.filter(function (x) { return typeof x === "string"; }) : [],
  };
}
export function saveFocusDay(personKey, date, patch, storage) {
  var all = readMap(storage, DAY_LS);
  var cur = readFocusDay(personKey, date, storage);
  var next = Object.assign({}, cur, isObj(patch) ? patch : {}, { date: date });
  var out = Object.assign({}, all);
  out[personKey] = next;
  writeMap(storage, DAY_LS, out);
  notify();
  return next;
}

// ── One next step ───────────────────────────────────────────────────────────
// The queue keeps the Today list's own order. "Not now" sends an item to the
// end of today's queue (later = ids in the order they were deferred).
export function nextStepQueue(items, day) {
  var list = Array.isArray(items) ? items.filter(function (it) { return it && it.id; }) : [];
  var later = (day && day.later) || [];
  var now = list.filter(function (it) { return later.indexOf(it.id) === -1; });
  var deferred = later.map(function (id) { return list.filter(function (it) { return it.id === id; })[0]; }).filter(Boolean);
  return now.concat(deferred);
}
export function deferItem(day, id) {
  var later = (day.later || []).filter(function (x) { return x !== id; }).concat([id]);
  return Object.assign({}, day, { later: later });
}
export function markDoneToday(day, id) {
  var done = (day.doneIds || []).indexOf(id) === -1 ? (day.doneIds || []).concat([id]) : day.doneIds;
  return Object.assign({}, day, { doneIds: done, later: (day.later || []).filter(function (x) { return x !== id; }) });
}

// ── Low-energy day ──────────────────────────────────────────────────────────
// Three items: pinned essentials first (in Today's order), else the first
// three of Today's list.
export function lowEnergyPick(items, pinnedIds) {
  var list = Array.isArray(items) ? items.filter(Boolean) : [];
  var pins = Array.isArray(pinnedIds) ? pinnedIds : [];
  var pinned = list.filter(function (it) { return pins.indexOf(it.id) !== -1; });
  return (pinned.length ? pinned : list).slice(0, 3);
}
export function readPinnedIds(storage) {
  var s = ls(storage);
  try { var v = JSON.parse((s && s.getItem("af_pinnedTasks")) || "[]"); return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : []; } catch { return []; }
}

// ── Gentle rollover ─────────────────────────────────────────────────────────
var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function parseYmd(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
export function addDays(s, n) { var d = parseYmd(s); d.setDate(d.getDate() + n); return dayKey(d); }
// "From Monday" for the past week, "From Nov 3" before that, "From yesterday".
export function fromLabel(dateStr, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) return "";
  var d = parseYmd(dateStr);
  var t = parseYmd(dayKey(now || new Date()));
  var diff = Math.round((t - d) / 86400000);
  if (diff === 1) return "From yesterday";
  if (diff > 1 && diff < 7) return "From " + WEEKDAYS[d.getDay()];
  return "From " + MONTHS[d.getMonth()] + " " + d.getDate();
}
export function readSnoozes(personKey, storage) {
  var all = readMap(storage, SNOOZE_LS);
  return isObj(all[personKey]) ? all[personKey] : {};
}
export function snoozeUntil(personKey, id, date, storage) {
  var all = readMap(storage, SNOOZE_LS);
  var mine = Object.assign({}, isObj(all[personKey]) ? all[personKey] : {});
  mine[id] = date;
  var out = Object.assign({}, all);
  out[personKey] = mine;
  writeMap(storage, SNOOZE_LS, out);
  notify();
  return mine;
}
