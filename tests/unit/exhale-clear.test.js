// @vitest-environment jsdom
// tests/unit/exhale-clear.test.js — Exhale "Clear done" / "Clear all done"
// and Undo (src/redesign/exhaleModel.js). Data shape is unchanged: done items
// live in the one af_exhale_buckets items array, marked done:true.
import { describe, it, expect, vi } from "vitest";
import { doneItems, clearDone, restoreItems, writeBuckets, commit, readBuckets } from "../../src/redesign/exhaleModel.js";

function mem() {
  var m = {};
  return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } };
}
function board() {
  return {
    bucketNames: ["Exhaled", "Today", "Tomorrow", "This Weekend", "Someday"],
    items: [
      { id: "a", text: "A", bucketIndex: 1, done: true },
      { id: "b", text: "B", bucketIndex: 1 },
      { id: "c", text: "C", bucketIndex: 2, done: true },
      { id: "d", text: "D", bucketIndex: 1, done: true, notes: "keep me" },
      { id: "e", text: "E", bucketIndex: 2 },
      { id: "p", text: "Private", bucketIndex: 1, done: true, private: true, createdBy: "someone_else" },
      { id: "z", text: "Archived", bucketIndex: 1, done: true, archived: true },
    ],
  };
}
function ids(b) { return b.items.map(function (i) { return i.id; }); }

describe("Clear done", function () {
  it("counts only visible checked items, per bucket and overall", function () {
    expect(doneItems(board(), 1, "me").map(function (i) { return i.id; })).toEqual(["a", "d"]);
    expect(doneItems(board(), 2, "me").map(function (i) { return i.id; })).toEqual(["c"]);
    expect(doneItems(board(), null, "me").length).toBe(3);
    expect(doneItems(board(), 3, "me")).toEqual([]);
  });

  it("per-bucket clear removes only that bucket's checked items", function () {
    var r = clearDone(board(), 1, "me");
    expect(r.removed.map(function (x) { return x.item.id; })).toEqual(["a", "d"]);
    expect(ids(r.next)).toEqual(["b", "c", "e", "p", "z"]);       // Tomorrow's checked "c" stays
    expect(r.next.bucketNames).toEqual(board().bucketNames);
  });

  it("clear all removes checked items from every bucket, never private-to-others or archived", function () {
    var r = clearDone(board(), null, "me");
    expect(ids(r.next)).toEqual(["b", "e", "p", "z"]);
    expect(r.removed.map(function (x) { return x.index; })).toEqual([0, 2, 3]);
  });

  it("nothing checked → nothing removed", function () {
    var b = { bucketNames: board().bucketNames, items: [{ id: "x", bucketIndex: 0 }] };
    var r = clearDone(b, null, "me");
    expect(r.removed).toEqual([]);
    expect(ids(r.next)).toEqual(["x"]);
  });
});

describe("Undo", function () {
  it("puts everything back exactly: same bucket, same order, still checked, fields intact", function () {
    var before = board();
    var r = clearDone(before, null, "me");
    var back = restoreItems(r.next, r.removed);
    expect(back.items).toEqual(before.items);
  });

  it("keeps edits made after the clear, and slots items back around them", function () {
    var r = clearDone(board(), 1, "me");
    var edited = Object.assign({}, r.next, { items: [{ id: "new", text: "New", bucketIndex: 0 }].concat(r.next.items) });
    var back = restoreItems(edited, r.removed);
    expect(back.items.filter(function (i) { return i.bucketIndex === 1; }).map(function (i) { return i.id; })).toEqual(["a", "b", "d", "p", "z"]);
    expect(ids(back)).toContain("new");
    expect(back.items.filter(function (i) { return i.id === "d"; })[0]).toEqual({ id: "d", text: "D", bucketIndex: 1, done: true, notes: "keep me" });
  });

  it("never duplicates an item that is already back", function () {
    var r = clearDone(board(), null, "me");
    var once = restoreItems(r.next, r.removed);
    var twice = restoreItems(once, r.removed);
    expect(twice.items.length).toBe(board().items.length);
  });

  it("tolerates junk", function () {
    expect(ids(restoreItems(board(), null))).toEqual(ids(board()));
    expect(ids(restoreItems(board(), [null, { index: 0 }]))).toEqual(ids(board()));
  });
});

describe("Sync: clear and undo use the normal write path with the immediate push", function () {
  it("writes af_exhale_buckets, marks exhale_buckets dirty, sends af-data-changed AND af-immediate-sync", function () {
    var s = mem();
    s.setItem("af_exhale_buckets", JSON.stringify(board()));
    var changed = vi.fn(), immediate = vi.fn();
    window.addEventListener("af-data-changed", changed);
    window.addEventListener("af-immediate-sync", immediate);
    var removed = [];
    commit(function (cur) { var r = clearDone(cur, null, "me"); removed = r.removed; return r.next; }, s);
    expect(ids(readBuckets(s))).toEqual(["b", "e", "p", "z"]);
    commit(function (cur) { return restoreItems(cur, removed); }, s);
    window.removeEventListener("af-data-changed", changed);
    window.removeEventListener("af-immediate-sync", immediate);
    expect(ids(readBuckets(s))).toEqual(ids(board()));
    expect(JSON.parse(s.getItem("af_dirtyKeys"))).toEqual(["exhale_buckets"]);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(immediate).toHaveBeenCalledTimes(2);                     // clear pushed, undo pushed again
    expect(immediate.mock.calls[0][0].detail).toEqual({ key: "exhale_buckets" });
  });

  it("writeBuckets still sends both events on a plain write", function () {
    var s = mem(); var immediate = vi.fn();
    window.addEventListener("af-immediate-sync", immediate);
    writeBuckets(board(), s);
    window.removeEventListener("af-immediate-sync", immediate);
    expect(immediate).toHaveBeenCalledTimes(1);
  });
});
