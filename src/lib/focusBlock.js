// src/lib/focusBlock.js — Lighthouse focus block (Focus tools › focusTimer).
// Pure logic, no React. Timing reuses Rhythm's helpers (src/lib/rhythm.js):
// a running step stores an end timestamp, so a locked phone or a closed app
// resumes at the right time.
//
// Two stores:
//   af_lh_focus_minutes  SYNCED (SYNC_KEYS "lh_focus_minutes"), pushed
//                        immediately (CRITICAL_IMMEDIATE_KEYS). The minutes a
//                        child actually spent per subject:
//                        { [kidId]: { [entryId]: { date, subject, mins, at } } }
//                        One entry per finished subject, never edited, so a
//                        pull merges by entry id (mergeFocusMinutes) and two
//                        devices logging at once both keep their minutes.
//   af_focus_block_run   LOCAL ONLY. The running block per kid, so two kids
//                        can each have one going:
//                        { [kidId]: Run }
// Run: { kidId, kidName, steps:[Step], idx, blockId, endsAt, pausedLeft,
//        durMs, timeUp, startedAt }
// Step: { id, kind: "subject"|"break", subject, mins, note }
import { timeLeftMs, pauseRun, resumeRun, extendRun, isRunning } from "./rhythm.js";
import { moveItem } from "./subjectOrder.js";

export var MINUTES_KEY = "lh_focus_minutes";
var MINUTES_LS = "af_" + MINUTES_KEY;
var RUN_LS = "af_focus_block_run";
export var DEFAULT_SUBJECT_MINS = 20;
export var BREAK_MINS = 10;
export var MIN_MINS = 1;
export var MAX_MINS = 120;
export var RUN_EVENT = "af-focus-block-changed";

function ls(storage) {
  if (storage) return storage;
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}
function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function readJson(storage, key, fb) {
  var s = ls(storage);
  if (!s) return fb;
  try { var v = JSON.parse(s.getItem(key) || "null"); return v == null ? fb : v; } catch { return fb; }
}
function writeJson(storage, key, v) {
  var s = ls(storage);
  if (!s) return;
  try { s.setItem(key, JSON.stringify(v)); } catch { /* storage full / blocked */ }
}
function pad(n) { return (n < 10 ? "0" : "") + n; }
export function dayKey(d) { var x = d || new Date(); return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate()); }
export function clampMins(m) { var n = Math.round(Number(m)); if (!isFinite(n)) return DEFAULT_SUBJECT_MINS; return Math.max(MIN_MINS, Math.min(MAX_MINS, n)); }
function newId(p) { return (p || "fb") + "_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); }

// ── setup → steps ───────────────────────────────────────────────────────────
// choices: [{ subject, mins, on, note }], in the child's subject order.
// A 10-minute break goes between subjects (never first or last) when on.
export function buildSteps(choices, withBreaks) {
  var subs = (Array.isArray(choices) ? choices : []).filter(function (c) { return c && c.on !== false && String(c.subject || "").trim(); });
  var out = [];
  subs.forEach(function (c, i) {
    if (i > 0 && withBreaks) out.push({ id: newId("br"), kind: "break", subject: "Brain break", mins: BREAK_MINS, note: "" });
    out.push({ id: newId("st"), kind: "subject", subject: String(c.subject).trim(), mins: clampMins(c.mins), note: String(c.note || "").trim() });
  });
  return out;
}

// ── run state ──────────────────────────────────────────────────────────────
export function loadRuns(storage) { var v = readJson(storage, RUN_LS, {}); return isObj(v) ? v : {}; }
export function loadRun(kidId, storage) { var r = loadRuns(storage)[kidId]; return isObj(r) && Array.isArray(r.steps) && r.steps.length ? r : null; }
export function saveRun(kidId, run, storage) {
  var all = Object.assign({}, loadRuns(storage));
  if (run) all[kidId] = run; else delete all[kidId];
  writeJson(storage, RUN_LS, all);
  try { window.dispatchEvent(new CustomEvent(RUN_EVENT, { detail: { kidId: kidId } })); } catch { /* no window */ }
}
export function runningKids(storage) {
  var all = loadRuns(storage);
  return Object.keys(all).filter(function (k) { return loadRun(k, storage); });
}

function stepRun(run, i, now) {
  var st = run.steps[i];
  var dur = st.mins * 60000;
  return Object.assign({}, run, { idx: i, blockId: st.id, endsAt: now + dur, pausedLeft: null, durMs: dur, timeUp: false });
}
export function startRun(kidId, kidName, steps, now) {
  return stepRun({ kidId: kidId, kidName: kidName || "", steps: steps, startedAt: now, finished: false }, 0, now);
}
export function currentStep(run) { return run && run.steps ? run.steps[run.idx] || null : null; }
export function upNext(run, n) { return run && run.steps ? run.steps.slice(run.idx + 1, run.idx + 1 + (n || 3)) : []; }
export function leftMs(run, now) { return Math.max(0, timeLeftMs(run, now)); }
export function isPaused(run) { return !!run && run.pausedLeft != null; }
// At zero the step stops and waits (no auto-advance).
export function reachedZero(run, now) { return !!run && !run.finished && run.pausedLeft == null && timeLeftMs(run, now) <= 0; }
export function markTimeUp(run) { return Object.assign({}, run, { timeUp: true, endsAt: run.endsAt, pausedLeft: 0 }); }
export function pause(run, now) { return pauseRun(run, now); }
export function resume(run, now) { return run.timeUp ? run : resumeRun(run, now); }
// +5 min: also the "5 more minutes" answer once time is up.
export function addFive(run, now) {
  var base = run.timeUp ? Object.assign({}, run, { timeUp: false, pausedLeft: null, endsAt: now }) : run;
  return extendRun(base);
}
export { isRunning };

// Minutes actually spent on the current step: time that ran, not paused time.
export function spentMins(run, now) {
  if (!run || !run.blockId) return 0;
  var ran = run.durMs - leftMs(run, now);
  return Math.max(0, Math.round(ran / 60000));
}

// Done: log the subject's minutes (breaks aren't logged), move to the next
// step. Returns { run, logged: {subject, mins} | null }; run.finished when
// that was the last step.
export function finishStep(run, now) {
  var st = currentStep(run);
  var mins = spentMins(run, now);
  var logged = st && st.kind === "subject" && mins > 0 ? { subject: st.subject, mins: mins } : null;
  if (run.idx + 1 >= run.steps.length) {
    return { run: Object.assign({}, run, { finished: true, blockId: null, endsAt: 0, pausedLeft: null, durMs: 0, timeUp: false }), logged: logged };
  }
  var next = stepRun(run, run.idx + 1, now);
  if (isPaused(run) && !run.timeUp) next.pausedLeft = next.durMs;
  return { run: next, logged: logged };
}
// End block: save the partial minutes of the step in progress, stop.
export function endBlock(run, now) {
  var st = currentStep(run);
  var mins = run.finished ? 0 : spentMins(run, now);
  return { run: null, logged: st && st.kind === "subject" && mins > 0 ? { subject: st.subject, mins: mins } : null };
}

// ── minutes log (synced) ───────────────────────────────────────────────────
function defaultMarkDirty(key, storage) {
  var s = ls(storage);
  if (!s) return;
  try {
    var dirty = JSON.parse(s.getItem("af_dirtyKeys") || "[]");
    if (!Array.isArray(dirty)) dirty = [];
    if (dirty.indexOf(key) === -1) { dirty.push(key); s.setItem("af_dirtyKeys", JSON.stringify(dirty)); }
  } catch { /* ignore */ }
}
function defaultDispatch(key) {
  try { window.dispatchEvent(new CustomEvent("af-data-changed", { detail: { key: key } })); } catch { /* no window */ }
  // Critical key: push within ~500ms instead of the ~3s debounce.
  try { window.dispatchEvent(new CustomEvent("af-immediate-sync", { detail: { key: key } })); } catch { /* no window */ }
}
function cleanEntry(e) {
  if (!isObj(e)) return null;
  var mins = Math.round(Number(e.mins));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) || !String(e.subject || "").trim() || !isFinite(mins) || mins <= 0) return null;
  return { date: e.date, subject: String(e.subject).trim(), mins: mins, at: Number(e.at) || 0 };
}
export function loadMinutes(storage) { var v = readJson(storage, MINUTES_LS, {}); return isObj(v) ? v : {}; }
export function logMinutes(kidId, subject, mins, deps) {
  var d = deps || {};
  if (!kidId) return null;
  var now = d.now || Date.now();
  var e = cleanEntry({ date: d.date || dayKey(new Date(now)), subject: subject, mins: mins, at: now });
  if (!e) return null;
  var all = Object.assign({}, loadMinutes(d.storage));
  var mine = Object.assign({}, isObj(all[kidId]) ? all[kidId] : {});
  var id = d.id || newId("fm");
  mine[id] = e;
  all[kidId] = mine;
  writeJson(d.storage, MINUTES_LS, all);
  (d.markDirty || function (k) { defaultMarkDirty(k, d.storage); })(MINUTES_KEY);
  (d.dispatch || defaultDispatch)(MINUTES_KEY);
  return id;
}
// Pull-side merge: union of kids and entry ids. Entries never change after
// they're written, so either copy of the same id is fine (local kept).
export function mergeFocusMinutes(local, remote) {
  var a = isObj(local) ? local : {}, b = isObj(remote) ? remote : {};
  var out = {};
  Object.keys(b).concat(Object.keys(a)).forEach(function (kid) {
    if (out[kid]) return;
    var la = isObj(a[kid]) ? a[kid] : {}, lb = isObj(b[kid]) ? b[kid] : {};
    var m = {};
    Object.keys(lb).forEach(function (id) { var e = cleanEntry(lb[id]); if (e) m[id] = e; });
    Object.keys(la).forEach(function (id) { var e = cleanEntry(la[id]); if (e) m[id] = e; });
    out[kid] = m;
  });
  return out;
}
// Totals per subject for one child: today, this week (Sun–Sat), this year.
// [{ subject, today, week, year }] sorted by year total, biggest first.
export function subjectTotals(log, kidId, now) {
  var mine = isObj(log) && isObj(log[kidId]) ? log[kidId] : {};
  var t = now || new Date();
  var today = dayKey(t);
  var sun = new Date(t.getFullYear(), t.getMonth(), t.getDate() - t.getDay());
  var weekStart = dayKey(sun);
  var year = String(t.getFullYear());
  var by = {};
  Object.keys(mine).forEach(function (id) {
    var e = cleanEntry(mine[id]);
    if (!e || e.date.slice(0, 4) !== year) return;
    var r = by[e.subject] || (by[e.subject] = { subject: e.subject, today: 0, week: 0, year: 0 });
    r.year += e.mins;
    if (e.date >= weekStart && e.date <= today) r.week += e.mins;
    if (e.date === today) r.today += e.mins;
  });
  return Object.keys(by).map(function (k) { return by[k]; }).sort(function (x, y) { return y.year - x.year || (x.subject < y.subject ? -1 : 1); });
}
export function fmtMins(m) {
  var n = Math.max(0, Math.round(m));
  if (n < 60) return n + "m";
  return Math.floor(n / 60) + "h" + (n % 60 ? " " + pad(n % 60) + "m" : "");
}
export function fmtClock(ms) {
  var s = Math.max(0, Math.ceil(ms / 1000));
  return pad(Math.floor(s / 60)) + ":" + pad(s % 60);
}

// ── remembered setup per child (synced) ──────────────────────────────────────
// af_lh_focus_prefs  SYNCED (SYNC_KEYS "lh_focus_prefs"), pushed immediately
// (CRITICAL_IMMEDIATE_KEYS). The choices from the last "Start" for each child,
// so the next day's setup opens with them:
//   { [kidId]: { subjects: { [subject]: { mins, on } }, breaks, updatedAt } }
// Keyed by subject name (the setup lists subjects by name). Pulls merge per
// child, newest updatedAt wins (mergeFocusPrefs), so two phones setting up
// different children never overwrite each other.
export var PREFS_KEY = "lh_focus_prefs";
var PREFS_LS = "af_" + PREFS_KEY;

function cleanPrefs(p) {
  if (!isObj(p)) return null;
  var subs = {};
  if (isObj(p.subjects)) Object.keys(p.subjects).forEach(function (name) {
    var v = p.subjects[name];
    if (!isObj(v) || !String(name).trim()) return;
    subs[name] = { mins: clampMins(v.mins), on: v.on !== false };
  });
  return { subjects: subs, breaks: p.breaks !== false, updatedAt: Number(p.updatedAt) || 0 };
}
export function loadPrefs(storage) { var v = readJson(storage, PREFS_LS, {}); return isObj(v) ? v : {}; }
export function prefsFor(kidId, storage) { return cleanPrefs(loadPrefs(storage)[kidId]); }

// rows: [{ subject, mins, on }] as chosen in the setup; breaks: boolean.
export function savePrefs(kidId, rows, breaks, deps) {
  var d = deps || {};
  if (!kidId) return null;
  var all = Object.assign({}, loadPrefs(d.storage));
  var prev = cleanPrefs(all[kidId]) || { subjects: {} };
  var subs = Object.assign({}, prev.subjects); // keep choices for subjects not shown today
  (Array.isArray(rows) ? rows : []).forEach(function (r) {
    var name = String((r && r.subject) || "").trim();
    if (name) subs[name] = { mins: clampMins(r.mins), on: r.on !== false };
  });
  all[kidId] = { subjects: subs, breaks: breaks !== false, updatedAt: d.now || Date.now() };
  writeJson(d.storage, PREFS_LS, all);
  (d.markDirty || function (k) { defaultMarkDirty(k, d.storage); })(PREFS_KEY);
  (d.dispatch || defaultDispatch)(PREFS_KEY);
  return all[kidId];
}

// The setup's starting rows: the child's subjects in their order, with the
// remembered minutes / on-off where there are any, else 20 min and on.
export function setupRows(subjects, prefs) {
  var p = prefs && prefs.subjects ? prefs.subjects : {};
  return (Array.isArray(subjects) ? subjects : []).map(function (s) {
    var r = p[s.subject];
    return { subject: s.subject, note: s.note || "", mins: r ? r.mins : DEFAULT_SUBJECT_MINS, on: r ? r.on !== false : true };
  });
}

export function mergeFocusPrefs(local, remote) {
  var a = isObj(local) ? local : {}, b = isObj(remote) ? remote : {};
  var out = {};
  Object.keys(b).concat(Object.keys(a)).forEach(function (kid) {
    if (kid in out) return;
    var x = cleanPrefs(a[kid]), y = cleanPrefs(b[kid]);
    if (!x && !y) return;
    out[kid] = !y ? x : !x ? y : (x.updatedAt > y.updatedAt ? x : y);
  });
  return out;
}

// "Up next" reordering while a block runs: moves one upcoming SUBJECT step
// past the next/previous upcoming subject. Breaks keep their places (between
// subjects), the current step is never moved, and only this run changes —
// not the child's saved order. Uses the shared moveItem (src/lib/subjectOrder.js).
export function moveUpNext(run, stepId, dir) {
  if (!run || !Array.isArray(run.steps)) return run;
  var head = run.steps.slice(0, run.idx + 1), rest = run.steps.slice(run.idx + 1);
  var slots = [];
  rest.forEach(function (st, i) { if (st && st.kind === "subject") slots.push(i); });
  var seq = slots.map(function (i) { return rest[i]; });
  var pos = seq.findIndex(function (st) { return st.id === stepId; });
  if (pos < 0) return run;
  var moved = moveItem(seq, pos, dir);
  var nextRest = rest.slice();
  slots.forEach(function (slot, k) { nextRest[slot] = moved[k]; });
  return Object.assign({}, run, { steps: head.concat(nextRest) });
}
