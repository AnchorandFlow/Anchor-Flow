// The meals week turns at local midnight on Sunday in the HOUSEHOLD's time
// zone — never early because of UTC or a device set to another zone.
// Instants are given in UTC, so the results don't depend on this machine's
// own zone (CI may run in UTC; also run with TZ=UTC / TZ=Pacific/Auckland).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { weekStartSunday, localParts, householdTimeZone, rolloverNeeded } from "../../src/lib/householdTime.js";

var DENVER = "America/Denver";
function mem(v) { return { getItem: function (k) { return k in v ? v[k] : null; } }; }

describe("household week", function () {
  it("Saturday 9 PM in Denver (already Sunday in UTC) is still this week", function () {
    var sat9pm = new Date("2026-12-13T04:00:00Z"); // Sat Dec 12, 21:00 MST
    expect(localParts(sat9pm, DENVER)).toMatchObject({ y: 2026, m: 12, d: 12, dow: 6 });
    expect(weekStartSunday(sat9pm, DENVER)).toBe("2026-12-06");
    expect(weekStartSunday(new Date("2026-12-13T06:59:00Z"), DENVER)).toBe("2026-12-06"); // Sat 23:59
  });
  it("Sunday 12:01 AM in Denver is next week", function () {
    expect(weekStartSunday(new Date("2026-12-13T07:01:00Z"), DENVER)).toBe("2026-12-13");
  });
  it("UTC alone would have rolled over at 5 PM Saturday", function () {
    expect(weekStartSunday(new Date("2026-12-13T00:30:00Z"), "UTC")).toBe("2026-12-13");   // Sat 5:30 PM in Denver
    expect(weekStartSunday(new Date("2026-12-13T00:30:00Z"), DENVER)).toBe("2026-12-06");
  });
  it("across the November clock change", function () {
    expect(weekStartSunday(new Date("2026-11-01T05:59:00Z"), DENVER)).toBe("2026-10-25"); // Sat Oct 31, 23:59 MDT
    expect(weekStartSunday(new Date("2026-11-01T06:01:00Z"), DENVER)).toBe("2026-11-01"); // Sun Nov 1, 00:01 MDT
  });
  it("uses the household's zone from familyProfile, not the device's", function () {
    expect(householdTimeZone(mem({ af_familyProfile: JSON.stringify({ timezone: DENVER }) }))).toBe(DENVER);
    expect(householdTimeZone(mem({ af_familyProfile: JSON.stringify({ timezone: "Not/AZone" }) }))).toBeUndefined();
    expect(householdTimeZone(mem({}))).toBeUndefined(); // device zone fallback
  });
  it("no saved zone: the device's own zone is used, never UTC", function () {
    var tz = householdTimeZone(mem({}));
    var device = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone).toBe(device);
    // and the week follows the device's clock (whatever this machine's zone is)
    var t = new Date("2026-12-13T04:00:00Z");
    var d = new Date(t);
    expect(localParts(t, tz)).toEqual({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), dow: d.getDay() });
  });
  it("rollover only when the stored week is earlier — a stamp that's ahead never rolls the week early", function () {
    expect(rolloverNeeded("2026-12-06", "2026-12-13")).toBe(true);
    expect(rolloverNeeded("2026-12-13", "2026-12-13")).toBe(false);
    expect(rolloverNeeded("2026-12-13", "2026-12-06")).toBe(false); // ahead: e.g. stamped by a UTC device on Saturday evening
    expect(rolloverNeeded(null, "2026-12-06")).toBe(false);
  });
  it("the app works out the week and the rollover this way", function () {
    var app = fs.readFileSync("src/App.jsx", "utf8");
    expect(app).toContain("const getThisSunday = () => weekStartSunday(new Date(), householdTimeZone());");
    var i = app.indexOf("function computeMealsRollover");
    var body = app.slice(i, app.indexOf("\n}\n", i));
    expect(body).toContain("if (!rolloverNeeded(storedWeekOf, thisSunday)) {");
    expect(body).toContain('localStorage.setItem("af_mealsWeekOf", JSON.stringify(thisSunday));');
  });
});
