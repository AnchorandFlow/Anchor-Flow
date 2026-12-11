// src/lib/householdExport.js — Settings › Data › "Download my household data".
// A dated JSON file of everything this device holds for the household: every
// synced area (SYNC_KEYS), as stored on this device, plus the household id
// and when it was made. Private Cove lists are included (it's the person's
// own copy). Read-only: nothing is changed or sent anywhere.
import { SYNC_KEYS } from "../sync-core.js";

function pad(n) { return (n < 10 ? "0" : "") + n; }
export function exportFileName(now) {
  var d = now || new Date();
  return "anchor-and-flow-household-" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + ".json";
}

export function buildHouseholdExport(storage, now) {
  var s = storage || localStorage;
  var data = {};
  SYNC_KEYS.forEach(function (k) {
    var raw = null;
    try { raw = s.getItem("af_" + k); } catch (e) { raw = null; }
    if (raw == null) return;
    try { data[k] = JSON.parse(raw); } catch (e) { data[k] = raw; }
  });
  var hh = null;
  try { hh = JSON.parse(s.getItem("af_householdId") || "null"); } catch (e) { hh = null; }
  return {
    app: "Anchor & Flow",
    kind: "household-data",
    version: 1,
    exportedAt: (now || new Date()).toISOString(),
    householdId: hh,
    keys: Object.keys(data).length,
    data: data,
  };
}

// Save the file. iPhone/iPad Home Screen apps can't download a file
// directly, so where the share sheet can take files it's used instead
// ("Save to Files"); everywhere else a normal download. Returns a promise of
// "shared" | "downloaded" | "cancelled".
export function saveHouseholdExport(deps) {
  var d = deps || {};
  var win = d.window || window, doc = d.document || document, nav = d.navigator || navigator;
  var now = d.now || new Date();
  var json = JSON.stringify(buildHouseholdExport(d.storage, now), null, 2);
  var name = exportFileName(now);
  var standalone = false;
  try { standalone = (win.matchMedia && win.matchMedia("(display-mode: standalone)").matches) || nav.standalone === true; } catch (e) { standalone = false; }
  if (standalone && typeof win.File === "function" && nav.canShare && nav.share) {
    try {
      var file = new win.File([json], name, { type: "application/json" });
      if (nav.canShare({ files: [file] })) {
        return nav.share({ files: [file], title: name }).then(function () { return "shared"; }, function (e) { return e && e.name === "AbortError" ? "cancelled" : download(); });
      }
    } catch (e) { /* fall through to a download */ }
  }
  return Promise.resolve(download());
  function download() {
    var blob = new win.Blob([json], { type: "application/json" });
    var url = win.URL.createObjectURL(blob);
    var a = doc.createElement("a");
    a.href = url; a.download = name; a.rel = "noopener"; a.style.display = "none";
    (doc.body || doc.documentElement).appendChild(a);
    a.click();
    setTimeout(function () { try { win.URL.revokeObjectURL(url); a.remove(); } catch (e) { /* ignore */ } }, 1500);
    return "downloaded";
  }
}
