// Settings › Data › "Download my household data": a dated JSON file of every
// synced area on this device, plus the household id. Read-only.
import { describe, it, expect } from "vitest";
import { buildHouseholdExport, exportFileName, saveHouseholdExport } from "../../src/lib/householdExport.js";
import { SYNC_KEYS } from "../../src/sync-core.js";

function mem(init) { var d = Object.assign({}, init); return { getItem: function (k) { return k in d ? d[k] : null; }, setItem: function (k, v) { d[k] = String(v); } }; }
var NOW = new Date(2026, 11, 10, 14, 30);

describe("household data download", function () {
  it("dated file name", function () {
    expect(exportFileName(NOW)).toBe("anchor-and-flow-household-2026-12-10.json");
  });
  it("every synced key on this device, the household id and the time; nothing else", function () {
    var s = mem({
      af_meals: JSON.stringify({ Monday: { dinner: "Soup" } }),
      af_people: JSON.stringify([{ id: "p1", name: "Lindsey" }]),
      af_householdId: JSON.stringify("hh_abc"),
      af_supabase_session: JSON.stringify({ access_token: "secret" }),
      af_authToken: JSON.stringify("secret"),
    });
    var x = buildHouseholdExport(s, NOW);
    expect(x.householdId).toBe("hh_abc");
    expect(x.exportedAt).toBe(NOW.toISOString());
    expect(x.data.meals.Monday.dinner).toBe("Soup");
    expect(x.data.people[0].name).toBe("Lindsey");
    expect(JSON.stringify(x)).not.toContain("secret");
    Object.keys(x.data).forEach(function (k) { expect(SYNC_KEYS).toContain(k); });
  });
  it("browser: downloads a JSON file", async function () {
    var clicked = null;
    var doc = { body: { appendChild: function () {} }, documentElement: null, createElement: function () { var a = { style: {}, click: function () { clicked = { name: a.download, href: a.href }; }, remove: function () {} }; return a; } };
    var blobs = [];
    var win = { Blob: function (parts, o) { blobs.push({ text: parts.join(""), type: o.type }); }, URL: { createObjectURL: function () { return "blob:x"; }, revokeObjectURL: function () {} }, matchMedia: function () { return { matches: false }; } };
    var r = await saveHouseholdExport({ window: win, document: doc, navigator: {}, storage: mem({ af_meals: "{}" }), now: NOW });
    expect(r).toBe("downloaded");
    expect(clicked.name).toBe("anchor-and-flow-household-2026-12-10.json");
    expect(blobs[0].type).toBe("application/json");
    expect(JSON.parse(blobs[0].text).kind).toBe("household-data");
  });
  it("Home Screen app on iPhone: hands the file to the share sheet", async function () {
    var shared = null;
    var nav = { canShare: function () { return true; }, share: function (o) { shared = o; return Promise.resolve(); } };
    var win = { File: function (parts, name, o) { this.name = name; this.type = o.type; }, matchMedia: function () { return { matches: true }; } };
    var r = await saveHouseholdExport({ window: win, document: {}, navigator: nav, storage: mem({}), now: NOW });
    expect(r).toBe("shared");
    expect(shared.files[0].name).toBe("anchor-and-flow-household-2026-12-10.json");
  });
});
