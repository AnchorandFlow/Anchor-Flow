// tests/visual/capture.mjs — renders the six Flow full-view screens (Shopping,
// Meals, Calendar, Waves, Tide Pool, Lighthouse) and the seven Anchor full
// views (Vault, Safe Harbor, Home, People, Cove, Horizon, Settings) in
// headless Chrome through the harness and returns each screen's DOM after
// each step.
//
//   node tests/visual/capture.mjs --write          regenerate the Flow flag-off golden
//   node tests/visual/capture.mjs --write-anchor   regenerate the Anchor flag-off golden
//   node tests/visual/capture.mjs --measure        flag on: sideways-overflow check at 390px (Flow)
//   node tests/visual/capture.mjs --measure-anchor flag on: same, Anchor full views
//
// The golden (tests/ui/__golden__/flow-screens-legacy.json) is the flag-off
// output recorded BEFORE the redesign touched these screens; the flag-off
// test (tests/ui/flow-screens-legacy.test.js) re-captures and compares.
import { createServer } from "vite";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

var here = path.dirname(fileURLToPath(import.meta.url));
var repo = path.resolve(here, "../..");
export var GOLDEN = path.join(repo, "tests/ui/__golden__/flow-screens-legacy.json");
export var ANCHOR_GOLDEN = path.join(repo, "tests/ui/__golden__/anchor-screens-legacy.json");

export var CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(function (p) { return p && fs.existsSync(p); })[0] || null;

// Legacy (flag-off) walk: [snapshot label, text of the control to click first]
export var LEGACY_STEPS = {
  shop: [["initial", null]],
  meals: [["This Week", null], ["Edit modal", "Edit"], ["Edit closed", "Cancel"], ["Tonight", "Tonight"], ["Next Week", "Next Week"], ["Month", "Month"], ["Prep", "Prep"], ["SOS", "SOS"], ["Meal Bank", "Meal Bank"], ["Recipes", "Recipes"]],
  calendar: [["month", null], ["week", "week"], ["day", "day"], ["year", "year"]],
  waves: [["initial", null]],
  tidepool: [["initial", null], ["Ollie", "Ollie"]],
  lighthouse: [["Overview", null], ["Plan", "Plan"], ["Plan Month", "Month"], ["Records", "Records"], ["Growth", "Growth"], ["Library", "Library"]],
};

// Anchor full views, flag off (captured with anchor data: { anchor: true }).
// "vault:<section>" opens that AnchorVault section; "@h2:X" clicks the <h2>
// titled X (Home/People/Horizon accordion headers).
var VAULT_SECTIONS = ["inventory", "systems", "recurring", "health", "career", "subs", "gifts", "pets", "trips"];
export var ANCHOR_LEGACY_STEPS = Object.assign(
  { "vault:home": [["Dashboard", null]] },
  VAULT_SECTIONS.reduce(function (o, id) { o["vault:" + id] = [["initial", null]]; return o; }, {}),
  {
    "vault:safeharbor": [["Our Plan", null], ["Grab & Go", "Grab & Go"], ["Our Area", "Our Area"]],
    home: [["initial", null], ["Cleaning", "@h2:Cleaning"], ["Maintenance", "@h2:Maintenance"], ["Inventory", "@h2:Inventory"], ["Reminders", "@h2:Reminders"], ["Subscriptions", "@h2:Subscriptions"]],
    people: [["initial", null], ["Health", "@h2:Health"], ["Career", "@h2:Career"], ["Pets", "@h2:Pets"]],
    cove: [["Lists", null], ["Notes", "Notes1"], ["Note detail", "Gift ideas"]],
    horizon: [["initial", null], ["Travel", "@h2:Travel"], ["Celebrations", "@h2:Celebrations"], ["Safe Harbor", "@h2:Safe Harbor"]],
    settings: [["initial", null], ["Flow", "Flow — Your Preferences"], ["Mind", "Mind"], ["Meals", "Meals"], ["Shopping", "Shopping"], ["Tide Pool", "Tide Pool"], ["Weekly Rhythm", "Weekly Rhythm"], ["School", "School"], ["Appearance", "Appearance & Notifications"], ["Sync", "Sign In & Sync"], ["Feedback", "Feedback"]],
  }
);

// Headless Chrome now and then stalls on a page and ignores SIGTERM, and its
// helper processes keep stdout open — execFile's own timeout then never
// fires its callback and the whole suite hangs. So: start Chrome in its own
// process group, and at the time limit SIGKILL the group and give up.
function run(file, args, timeout) {
  return new Promise(function (resolve, reject) {
    var done = false, child;
    var timer = setTimeout(function () {
      if (done) return; done = true;
      try { process.kill(-child.pid, "SIGKILL"); } catch (e) { try { child.kill("SIGKILL"); } catch (e2) { /* gone */ } }
      reject(new Error("chrome timed out after " + Math.round((timeout || 90000) / 1000) + "s"));
    }, timeout || 90000);
    child = execFile(file, args, { maxBuffer: 256 * 1024 * 1024, detached: true }, function (err, stdout) {
      if (done) return; done = true; clearTimeout(timer);
      if (err) reject(err); else resolve(stdout);
    });
  });
}

// One retry when Chrome stalls (see run) — a stall is the browser, not the page.
// A retry gets a fresh profile: a killed Chrome can leave its profile locked.
function freshProfile(args) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "af-harness-"));
  return args.map(function (a) { return /^--user-data-dir=/.test(a) ? "--user-data-dir=" + dir : a; });
}
async function runPage(args, timeout) {
  try { return await run(CHROME, args, timeout); }
  catch (e) { if (!/timed out/.test(String(e.message))) throw e; return await run(CHROME, freshProfile(args), timeout); }
}

export async function startServer() {
  var server = await createServer({ configFile: path.join(here, "vite.config.mjs") });
  await server.listen();
  var url = server.resolvedUrls.local[0];
  return { server: server, url: url };
}

function chromeArgs(extra) {
  var profile = fs.mkdtempSync(path.join(os.tmpdir(), "af-harness-"));
  return ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--user-data-dir=" + profile].concat(extra);
}

export async function captureScreen(baseUrl, tab, steps, opts) {
  var o = opts || {};
  var q = "tab=" + encodeURIComponent(tab) + "&hh=" + (o.redesign ? "beta" : "other") + (o.emojis ? "&emojis=1" : "") + (o.anchor ? "&anchor=1" : "") + (o.plus ? "&plus=1" : "") + (o.me ? "&me=" + o.me : "") + (o.gcal ? "&gcal=" + o.gcal : "") + (o.apifail ? "&apifail=" + o.apifail : "") + (o.seed ? "&seed=" + encodeURIComponent(JSON.stringify(o.seed)) : "") + (o.scope ? "&scope=" + o.scope : "") + (o.blank ? "&blank=1" : "") + (o.contrast ? "&contrast=1" : "") + (o.fresh ? "&fresh=1" : "") + (o.hhsync ? "&hhsync=1" + (o.t0 ? "&t0=" + encodeURIComponent(o.t0) : "") : "") + "&steps=" + encodeURIComponent(JSON.stringify(steps));
  var pageArgs = chromeArgs(["--window-size=500,900", "--virtual-time-budget=30000", "--dump-dom", baseUrl + "?" + q]);
  var html = await runPage(pageArgs, 120000);
  if (html.indexOf('id="__capture"') < 0) html = await runPage(freshProfile(pageArgs), 120000); // stalled once: try again
  var m = html.match(/<script type="application\/json" id="__capture">([^<]*)<\/script>/);
  if (!m) throw new Error("no capture for " + tab + " (page never finished)");
  var res = JSON.parse(decodeURIComponent(m[1]));
  if (res.fatal) throw new Error(tab + ": " + res.fatal);
  if (res.errors && res.errors.length) throw new Error(tab + ": " + res.errors.join("; "));
  return res.snapshots;
}

export async function captureAll(opts) {
  var o = opts || {};
  var steps = o.steps || LEGACY_STEPS;
  var srv = await startServer();
  try {
    var out = {};
    for (var tab of Object.keys(steps)) {
      var snaps = await captureScreen(srv.url, tab, steps[tab], o);
      Object.keys(snaps).forEach(function (k) { out[tab + ":" + k] = snaps[k]; });
    }
    return out;
  } finally {
    await srv.server.close();
  }
}

// Screenshot one harness page inside a 390px-wide iframe (headless Chrome
// will not size its window below ~500px).
export async function screenshot(baseUrl, tab, file, opts) {
  var o = opts || {};
  var q = "tab=" + encodeURIComponent(tab) + "&hh=" + (o.redesign ? "beta" : "other") + (o.emojis ? "&emojis=1" : "") + (o.anchor ? "&anchor=1" : "") + (o.seed ? "&seed=" + encodeURIComponent(JSON.stringify(o.seed)) : "") + (o.hour != null ? "&hour=" + o.hour : "") + (o.plus ? "&plus=1" : "") + (o.me ? "&me=" + o.me : "") + (o.gcal ? "&gcal=" + o.gcal : "") + (o.apifail ? "&apifail=" + o.apifail : "") + "&shot=1&steps=" + encodeURIComponent(JSON.stringify(o.steps || [])) ;
  var frameUrl = baseUrl + "?" + q;
  var wrapper = baseUrl.replace(/\/$/, "") + "/frame.html?src=" + encodeURIComponent(frameUrl) + "&w=" + (o.width || 390) + "&h=" + (o.height || 1600);
  await runPage(chromeArgs(["--window-size=" + ((o.width || 390) + 40) + "," + (o.height || 1600), "--virtual-time-budget=30000", "--screenshot=" + file, wrapper]), 120000);
}

// Redesign (flag on) walk: every pill / sub-section of each screen.
export var REDESIGN_STEPS = {
  shop: [["Grocery", null], ["Edit aisles", "Edit aisles"], ["Costco", "Costco"], ["In-store", "In-store mode"]],
  meals: [["This Week", null], ["Edit modal", "Edit"], ["Edit closed", "Cancel"], ["Next Week", "Next Week"], ["Month", "Month"], ["Prep", "Prep"], ["SOS", "SOS"], ["Meal Bank", "Meal Bank"], ["Add meal", "+ Add Meal"], ["Add meal closed", "Cancel"], ["Recipes", "Recipes"]],
  calendar: [["Month", null], ["Selected day", "13"], ["Week", "Week"], ["Day", "Day"], ["Work schedules", "Work schedules"], ["Work schedules closed", "Cancel"], ["Year", "Year"], ["Year day", "15"], ["Year day closed", "×"]],
  waves: [["Daily", null], ["Edit wave", "Edit"], ["Weekly", "Weekly"], ["Seasonal", "Seasonal"], ["Custom", "Custom"], ["New wave", "New custom wave"]],
  // Tide Pool keeps its original screen (no testids): first kid, then Ollie.
  tidepool: [["Shells", null], ["Ollie", "Ollie"]],
  lighthouse: [["Overview", null], ["Plan", "Plan"], ["Plan Month", "Month"], ["Records", "Records"], ["Growth", "Growth"], ["Library", "Library"], ["Ollie", "Ollie"]],
};

// Anchor full views, flag on (beta household, anchor data): every pill of
// Vault, Safe Harbor, Home, People, Cove, Horizon and Settings, plus the
// sensitive-record taps. "#id" clicks [data-testid="id"].
var VAULT_PILLS = ["inventory", "systems", "recurring", "health", "career", "subs", "gifts", "pets", "trips"];
export var ANCHOR_REDESIGN_STEPS = {
  "vault:home": [["Overview", "#open-full"], ["Passport shown", "#sensitive-passport"]]
    .concat(VAULT_PILLS.map(function (id) { return [id, "#vault-pill-" + id]; }))
    .concat([["Wallet passport shown", "#wallet-secret"], ["Back to overview", "#vault-pill-home"], ["Health PIN tap", "#sensitive-hnote-p_lin"]]),
  "vault:safeharbor": [["Our Plan", null], ["Grab & Go", "#sh-pill-grabGo"], ["Grab & Go 60 min", "Time to Prepare"], ["Our Area", "#sh-pill-ourArea"]],
  home: [["Household Info", null], ["Cleaning", "#pill-cleaning"], ["Maintenance", "#pill-maintenance"], ["Inventory", "#pill-inventory"], ["Reminders", "#pill-reminders"], ["Subscriptions", "#pill-subs"]],
  people: [["Health", null], ["Career", "#pill-career"], ["Pets", "#pill-pets"]],
  cove: [["Lists", null], ["List detail", "Camping gear"], ["Notes", "#pill-notes"], ["Note detail", "Gift ideas"], ["Lists again", "#pill-lists"]],
  horizon: [["Travel", null], ["Passport shown", "#sensitive-passport"], ["Celebrations", "#pill-celebrations"], ["Safe Harbor", "#pill-safeharbor"]],
  settings: ["family", "flow", "mind", "meals", "shopping", "tidepool", "weekly", "school", "appearance", "sync", "designpreview", "feedback"].map(function (id, i) {
    return [id, i === 0 ? null : "#settings-pill-" + id];
  }),
};

// Layout check at phone width (default 390px) for one screen, flag on.
export async function measureScreen(baseUrl, tab, steps, opts) {
  var o = opts || {};
  var w = o.width || 390;
  var q = "tab=" + encodeURIComponent(tab) + "&hh=" + (o.redesign === false ? "other" : "beta") + (o.emojis ? "&emojis=1" : "") + (o.anchor ? "&anchor=1" : "") + "&measure=1&steps=" + encodeURIComponent(JSON.stringify(steps));
  var wrapper = baseUrl.replace(/\/$/, "") + "/frame.html?src=" + encodeURIComponent(baseUrl + "?" + q) + "&w=" + w + "&h=900";
  var html = await runPage(chromeArgs(["--window-size=" + (w + 40) + ",900", "--virtual-time-budget=30000", "--dump-dom", wrapper]), 120000);
  var m = html.match(/<script type="application\/json" id="__capture">([^<]*)<\/script>/);
  if (!m) throw new Error("no measurement for " + tab);
  var res = JSON.parse(decodeURIComponent(m[1]));
  if (res.errors && res.errors.length) throw new Error(tab + ": " + res.errors.join("; "));
  return res.snapshots;
}

export async function measureAll(opts) {
  var o = opts || {};
  var steps = o.steps || REDESIGN_STEPS;
  var srv = await startServer();
  try {
    var out = {};
    for (var tab of Object.keys(steps)) {
      var r = await measureScreen(srv.url, tab, steps[tab], o);
      Object.keys(r).forEach(function (k) { out[tab + ":" + k] = r[k]; });
    }
    return out;
  } finally {
    await srv.server.close();
  }
}

var isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (!CHROME) { console.error("Chrome not found (set CHROME_PATH)"); process.exit(1); }
  if (process.argv.includes("--measure-anchor")) {
    var ma = await measureAll({ anchor: true, steps: ANCHOR_REDESIGN_STEPS, emojis: process.argv.includes("--emojis") });
    Object.keys(ma).forEach(function (k) { console.log(k.padEnd(34), "page " + ma[k].pageWidth + "px", ma[k].count ? "OVERFLOW " + JSON.stringify(ma[k].offenders.slice(0, 4)) : "ok"); });
  } else if (process.argv.includes("--measure")) {
    var mm = await measureAll({ emojis: process.argv.includes("--emojis") });
    Object.keys(mm).forEach(function (k) { console.log(k.padEnd(28), "page " + mm[k].pageWidth + "px", mm[k].count ? "OVERFLOW " + JSON.stringify(mm[k].offenders.slice(0, 4)) : "ok"); });
  } else if (process.argv.includes("--write-anchor")) {
    var an = await captureAll({ anchor: true, steps: ANCHOR_LEGACY_STEPS });
    fs.mkdirSync(path.dirname(ANCHOR_GOLDEN), { recursive: true });
    fs.writeFileSync(ANCHOR_GOLDEN, JSON.stringify(an, null, 1) + "\n");
    console.log("wrote " + ANCHOR_GOLDEN + " (" + Object.keys(an).length + " snapshots)");
  } else if (process.argv.includes("--write")) {
    var all = await captureAll();
    fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
    fs.writeFileSync(GOLDEN, JSON.stringify(all, null, 1) + "\n");
    console.log("wrote " + GOLDEN + " (" + Object.keys(all).length + " snapshots)");
  } else {
    var a = await captureAll();
    Object.keys(a).forEach(function (k) { console.log(k, a[k].length); });
  }
}
