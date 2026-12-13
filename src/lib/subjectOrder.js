// src/lib/subjectOrder.js — a child's subject order (Lighthouse).
// The only stored addition is an optional `order` number on each curriculum
// record (schoolData[child].homeschool.curricula[i].order, synced with
// schoolData). Records without one keep their place; new subjects go last.
// Everything that lists a child's subjects (Plan › Curriculum, Plan › Today,
// Plan › Week, the Overview, the focus-block setup) sorts through here.

function rankOf(r, i) {
  var o = r && typeof r.order === "number" && isFinite(r.order) ? r.order : null;
  return o === null ? 1e6 + i : o;
}

// Stable sort by `order` (missing order = original position, after ordered ones).
export function sortSubjects(records) {
  var list = Array.isArray(records) ? records : [];
  return list.map(function (r, i) { return { r: r, k: rankOf(r, i), i: i }; })
    .sort(function (a, b) { return a.k - b.k || a.i - b.i; })
    .map(function (x) { return x.r; });
}

function renumber(list) {
  return list.map(function (r, i) { return Object.assign({}, r, { order: i }); });
}

// Move one subject up (-1) or down (+1). Returns the whole list, sorted, with
// order 0..n-1 written on every record.
export function moveSubject(records, id, dir) {
  var list = sortSubjects(records);
  var i = list.findIndex(function (r) { return r && r.id === id; });
  var j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return renumber(list);
  var next = list.slice();
  var t = next[i]; next[i] = next[j]; next[j] = t;
  return renumber(next);
}

// Drag: put `fromId` where `toId` is.
export function moveSubjectTo(records, fromId, toId) {
  var list = sortSubjects(records);
  var from = list.findIndex(function (r) { return r && r.id === fromId; });
  var to = list.findIndex(function (r) { return r && r.id === toId; });
  if (from < 0 || to < 0 || from === to) return renumber(list);
  var next = list.slice();
  var moved = next.splice(from, 1)[0];
  next.splice(to, 0, moved);
  return renumber(next);
}

// Order any list by subject name, following the child's subject order.
// Items whose subject isn't in the list keep their order, after the rest.
export function sortBySubject(items, getName, records) {
  var names = sortSubjects(records).map(function (r) { return String((r && r.subject) || "").trim().toLowerCase(); });
  var list = Array.isArray(items) ? items : [];
  return list.map(function (it, i) {
    var n = String(getName(it) || "").trim().toLowerCase();
    var k = names.indexOf(n);
    return { it: it, k: k < 0 ? 1e6 : k, i: i };
  }).sort(function (a, b) { return a.k - b.k || a.i - b.i; }).map(function (x) { return x.it; });
}

// ── shared by every reorderable list ────────────────────────────────────────
// Move list[index] one place up (-1) or down (+1). New array; unchanged at the ends.
export function moveItem(list, index, dir) {
  var a = Array.isArray(list) ? list.slice() : [];
  var j = index + (dir < 0 ? -1 : 1);
  if (index < 0 || index >= a.length || j < 0 || j >= a.length) return a;
  var t = a[index]; a[index] = a[j]; a[j] = t;
  return a;
}

function norm(s) { return String(s || "").trim().toLowerCase(); }
function recordByName(records, name) { return sortSubjects(records).filter(function (r) { return norm(r && r.subject) === norm(name); })[0] || null; }

// Lighthouse Today: move subject `name` past its neighbour among the subjects
// a list shows (`shownNames`, in the order shown), in the child's full order.
// Returns the new records (order written), or null if it can't move (not a
// saved subject, or already at that end of the list).
export function moveSubjectAmong(records, shownNames, name, dir) {
  var seen = [];
  (shownNames || []).forEach(function (n) { if (recordByName(records, n) && seen.map(norm).indexOf(norm(n)) === -1) seen.push(n); });
  var i = seen.map(norm).indexOf(norm(name));
  var j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= seen.length) return null;
  return moveSubjectTo(records, recordByName(records, name).id, recordByName(records, seen[j]).id);
}
// Drag in Today: put subject `fromName` where `toName` is.
export function moveSubjectByName(records, fromName, toName) {
  var a = recordByName(records, fromName), b = recordByName(records, toName);
  if (!a || !b || a.id === b.id) return null;
  return moveSubjectTo(records, a.id, b.id);
}

// Save a chosen order of subject names as the child's order. Subjects not in
// `names` keep their places; the named ones fill the named ones' places in
// the given order.
export function applyOrder(records, names) {
  var list = sortSubjects(records);
  var wanted = (names || []).map(function (n) { return recordByName(list, n); }).filter(Boolean);
  var ids = wanted.map(function (r) { return r.id; });
  var q = wanted.slice();
  return list.map(function (r) { return ids.indexOf(r.id) !== -1 ? q.shift() : r; })
    .map(function (r, i) { return Object.assign({}, r, { order: i }); });
}
