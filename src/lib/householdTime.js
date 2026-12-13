// src/lib/householdTime.js — the household's own calendar day and week.
// The week starts at local midnight on Sunday in the HOUSEHOLD's time zone
// (familyProfile.timezone, an IANA name such as "America/Denver", set from the
// weather location and synced), not the device's or UTC's — so every phone
// agrees on which week it is, wherever it is and whatever its clock's zone.
// Falls back to the device's own zone when the household has none.

function isValidZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch (e) { return false; }
}

export function householdTimeZone(storage) {
  var s = storage;
  if (!s) { try { s = typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { s = null; } }
  try {
    var fp = s ? JSON.parse(s.getItem("af_familyProfile") || "null") : null;
    if (fp && isValidZone(fp.timezone)) return fp.timezone;
  } catch (e) { /* unreadable: fall back */ }
  return undefined; // the device's own zone
}

var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function pad(n) { return (n < 10 ? "0" : "") + n; }

// { y, m (1-12), d, dow (0 = Sunday) } for `date` as the household sees it.
export function localParts(date, tz) {
  var parts = {};
  new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", weekday: "short" })
    .formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
  return { y: +parts.year, m: +parts.month, d: +parts.day, dow: WD[parts.weekday] };
}

// "YYYY-MM-DD" of the Sunday that starts `date`'s week, in the household's zone.
export function weekStartSunday(date, tz) {
  var p = localParts(date || new Date(), tz);
  var sun = new Date(Date.UTC(p.y, p.m - 1, p.d - p.dow)); // calendar arithmetic only
  return sun.getUTCFullYear() + "-" + pad(sun.getUTCMonth() + 1) + "-" + pad(sun.getUTCDate());
}

// Roll This Week over only when the stored week is EARLIER than this week. A
// stored week that is ahead (a stamp from a device whose clock or zone runs
// ahead) never rolls this device's week over early.
export function rolloverNeeded(storedWeekOf, thisSunday) {
  var ok = /^\d{4}-\d{2}-\d{2}$/;
  if (!ok.test(String(storedWeekOf || "")) || !ok.test(String(thisSunday || ""))) return false;
  return storedWeekOf < thisSunday;
}
