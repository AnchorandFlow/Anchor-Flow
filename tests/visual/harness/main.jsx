// tests/visual/harness/main.jsx — boots the real App (src/App.jsx) signed in
// against a stubbed Supabase (see ../vite.config.mjs), with fixed household
// data and a pinned clock, opens one tab, then walks a list of steps
// (click a sub-section, snapshot) and writes every snapshot into
// <script id="__capture"> for capture.mjs to read from Chrome's --dump-dom.
//
// URL params: tab=<HomeFlow tab id> | vault:<AnchorVault section>  hh=beta|other
//             steps=<json [[label, clickText|null], ...]>  (clickText "@h2:Cleaning" =
//             the <h2> whose text is exactly "Cleaning"; "#some-id" = the element
//             with data-testid="some-id")
//             anchor=1 (seed the Anchor full-view data)  emojis=1 (household
//             showEmojis on)  exhale=1 (seed Exhale bucket items)  plus=1 (cached Plus entitlement)  scope=root
//             (snapshot the whole app, not just the tab panel)  shot=1 (no
//             capture, for screenshots)
/* eslint-disable react-refresh/only-export-components -- harness entry, not a component module */
import { FIXED_NOW, BETA_HH, OTHER_HH, MY_PERSON_ID, AUTH_USER_ID, householdData, safeHarborWithItems } from "../fixtures.js";
import { DEFAULT_GRAB_ITEMS } from "../../../src/shell/safe-harbor-migrate.js";

var params = new URLSearchParams(location.search);

// ── Pinned clock: FIXED_NOW plus elapsed page time ─────────────────────────
var RealDate = Date;
var t0 = performance.now();
// hour=<0-23> moves the pinned clock to that hour on the same day (e.g. 19
// for the evening Sunset card); default 09:00.
var hourShift = params.get("hour") ? (parseInt(params.get("hour"), 10) - 9) * 3600000 : 0;
function nowMs() { return FIXED_NOW + hourShift + Math.floor(performance.now() - t0); }
function FakeDate(...args) {
  if (!new.target) return new RealDate(nowMs()).toString();
  return args.length ? new RealDate(...args) : new RealDate(nowMs());
}
FakeDate.prototype = RealDate.prototype;
FakeDate.now = nowMs;
FakeDate.parse = RealDate.parse;
FakeDate.UTC = RealDate.UTC;
globalThis.Date = FakeDate;

// ── No network beyond the dev server ───────────────────────────────────────
var realFetch = window.fetch.bind(window);
window.fetch = function (input, init) {
  var url = typeof input === "string" ? input : (input && input.url) || "";
  var local = url.indexOf(location.origin) === 0 || url.charAt(0) === "/";
  var api = url.indexOf("/api/") !== -1;
  // gcal=1: a stand-in Google Calendar API (gcal=401: Google rejects the token).
  if (params.get("gcal") && url.indexOf("https://www.googleapis.com/calendar/v3/") === 0) return harnessGoogle(url);
  if (params.get("gcal") && url.indexOf("/functions/v1/google-calendar") !== -1) return harnessGoogleFn(init);
  // hhsync=1: household REST calls go to the dev server's in-memory row (/__hh).
  var sb = url.indexOf(".supabase.co/rest/v1/");
  if (params.get("hhsync") === "1" && sb !== -1) { var hi = Object.assign({}, init || {}); hi.headers = Object.assign({}, (init && init.headers) || {}, { "x-harness-me": params.get("me") || "" }); return realFetch("/__hh" + url.slice(url.indexOf("/rest/v1/")), hi); }
  if (local && !api) return realFetch(input, init);
  // apifail=<status>: /api/* answers with that status and a raw, developer-style
  // JSON error — to check the screen shows a friendly line instead.
  if (api && params.get("apifail")) return Promise.resolve(new Response(JSON.stringify({ error: "RAW_DETAIL upstream " + params.get("apifail") }), { status: +params.get("apifail"), headers: { "content-type": "application/json" } }));
  return Promise.reject(new TypeError("harness: network disabled"));
};

// ── gcal=1: Google Identity Services + Calendar API stand-ins ─────────────
function harnessJson(v, status) { return Promise.resolve(new Response(JSON.stringify(v), { status: status || 200, headers: { "Content-Type": "application/json" } })); }
function harnessGoogle(url) {
  if (params.get("gcal") === "401") return harnessJson({ error: { code: 401, message: "Invalid Credentials" } }, 401);
  if (url.indexOf("/users/me/calendarList") !== -1) return harnessJson({ items: [
    { id: "lindsey@example.com", primary: true, summary: "Lindsey", backgroundColor: "#9fc6e7", selected: true },
    { id: "family123@group.calendar.google.com", summary: "Family", backgroundColor: "#7bd148", selected: true },
    { id: "holidays@group.v.calendar.google.com", summary: "Holidays (unticked)", backgroundColor: "#ff887c", selected: false },
  ] });
  function at(d, h, m) { return new RealDate(2026, 10, d, h, m).toISOString(); }
  if (url.indexOf("/calendars/lindsey%40example.com/events") !== -1) return harnessJson({ items: [
    { id: "g1", summary: "Dentist (Google)", start: { dateTime: at(13, 18, 30) }, end: { dateTime: at(13, 19, 30) } },
    { id: "g2", summary: "Book club (Google)", start: { dateTime: at(18, 19, 0) }, end: { dateTime: at(18, 20, 0) } },
  ] });
  if (url.indexOf("/calendars/family123") !== -1) return harnessJson({ items: [
    { id: "g3", summary: "Grandparents visiting (Google)", start: { date: "2026-11-20" }, end: { date: "2026-11-23" } },
  ] });
  if (url.indexOf("/calendars/holidays") !== -1) return harnessJson({ items: [{ id: "g4", summary: "SHOULD NOT SHOW", start: { date: "2026-11-26" }, end: { date: "2026-11-27" } }] });
  return harnessJson({ items: [] });
}
// The google-calendar Edge Function stand-in (refresh token stays "server-side":
// here, nowhere at all). gcal=401: the stored connection was revoked in Google;
// gcal=norefresh: Google didn't return a refresh token on the exchange.
var harnessFnCalls = [];
window.__harnessFnCalls = harnessFnCalls;
function harnessGoogleFn(init) {
  var body = {}; try { body = JSON.parse((init && init.body) || "{}"); } catch { body = {}; }
  harnessFnCalls.push(body.action);
  var mode = params.get("gcal");
  var ok = { access_token: "harness-google-token", expires_in: 3599, account: "lindsey@example.com" };
  if (body.action === "exchange") return mode === "norefresh" ? harnessJson({ error: "no_refresh_token" }, 409) : harnessJson(ok);
  if (body.action === "token") return mode === "401" ? harnessJson({ error: "reconnect" }, 401) : harnessJson(ok);
  if (body.action === "disconnect") return harnessJson({ ok: true });
  if (body.action === "status") return harnessJson({ connected: mode !== "401", account: "lindsey@example.com" });
  return harnessJson({ error: "unknown_action" }, 400);
}
if (params.get("gcal")) {
  window.google = { accounts: { oauth2: {
    initCodeClient: function (cfg) { return { requestCode: function () { setTimeout(function () { cfg.callback({ code: "harness-auth-code" }); }, 50); } }; },
    initTokenClient: function (cfg) { return { requestAccessToken: function () { setTimeout(function () { cfg.callback({ access_token: "harness-google-token", expires_in: 3599 }); }, 50); } }; },
    revoke: function (t, cb) { if (cb) cb(); },
  } } };
}

// ── Seed storage ───────────────────────────────────────────────────────────
var hh = params.get("hh") === "beta" ? BETA_HH : OTHER_HH;
// hhsync=1: a sync pull reloads the page — keep what this device already has
// (seed once per tab session) instead of re-seeding over the pulled data.
var reseed = !(params.get("hhsync") === "1" && sessionStorage.getItem("harness_seeded") === "1");
if (reseed) {
localStorage.clear();
sessionStorage.clear();
var anchor = params.get("anchor") === "1";
var data = householdData(hh, { anchor: anchor });
if (anchor) data.safe_harbor = safeHarborWithItems(DEFAULT_GRAB_ITEMS);
if (params.get("emojis") === "1") data.showEmojis = true;
Object.keys(data).forEach(function (k) {
  if (data[k] === null) return;
  localStorage.setItem("af_" + k, JSON.stringify(data[k]));
});
if (params.get("exhale") === "1") localStorage.setItem("af_exhale_buckets", JSON.stringify({ bucketNames: ["Exhaled", "Today", "Tomorrow", "This Weekend", "Someday"], items: [
  { id: "x1", text: "Look into piano lessons for Ava", notes: "", bucketIndex: 0, createdAt: FIXED_NOW, color: "#4A9E8E" },
  { id: "x2", text: "Call the vet about Biscuit's rash", notes: "Ask if they have Saturday hours", dueDate: "2026-11-13", personId: data.people && data.people[0] ? data.people[0].id : "", bucketIndex: 1, createdAt: FIXED_NOW, color: "#6ABAAA" },
  { id: "x3", text: "Sign the field trip permission slip", notes: "", dueDate: "2026-11-12", personId: "everyone", bucketIndex: 1, createdAt: FIXED_NOW, color: "#6ABAAA" },
  { id: "x4", text: "Return library books", notes: "", bucketIndex: 1, createdAt: FIXED_NOW, color: "#6ABAAA", done: true },
  { id: "x5", text: "Order the birthday cake", notes: "", dueDate: "2026-11-14", bucketIndex: 2, createdAt: FIXED_NOW, color: "#7AB3D4" },
  { id: "x6", text: "Clean out the garage", notes: "", personId: data.people && data.people[1] ? data.people[1].id : "", bucketIndex: 3, createdAt: FIXED_NOW, color: "#8BAF8B" },
  { id: "x7", text: "Plan a spring trip to the coast", notes: "", bucketIndex: 4, createdAt: FIXED_NOW, color: "#A99AC4" },
  { id: "x8", text: "Repaint the back fence", notes: "", bucketIndex: 4, createdAt: FIXED_NOW, color: "#A99AC4" },
] }));
// seed={"trips":[...],"pets":[]} overrides af_<key> after the fixtures.
try { var seed = JSON.parse(params.get("seed") || "null"); if (seed) Object.keys(seed).forEach(function (k) { localStorage.setItem("af_" + k, JSON.stringify(seed[k])); }); } catch { /* ignore */ }
if (params.get("plus") === "1") localStorage.setItem("af_entitlement", JSON.stringify({ entitled: true, plan: "plus", status: "active" }));
// Raw (non-JSON) strings, the way the app itself stores these.
localStorage.setItem("af_choreResetDate", "2026-11-13");
// me=<person id> signs this device in as that household member (default Lindsey).
localStorage.setItem("af_myPersonId", params.get("me") || MY_PERSON_ID);
localStorage.setItem("af_myPersonId_authUserId", AUTH_USER_ID);
localStorage.setItem("af_supabase_session", JSON.stringify({ access_token: "harness-token" }));
// "vault:<section>" opens the AnchorVault overlay on that section (Today
// underneath); anything else is a HomeFlow tab.
var tabParam = params.get("tab") || "anchor";
var vaultSection = tabParam.indexOf("vault:") === 0 ? tabParam.slice(6) : null;
sessionStorage.setItem("af_activeTab", vaultSection ? "anchor" : tabParam);
if (vaultSection) { sessionStorage.setItem("af_showAnchor", "1"); sessionStorage.setItem("af_vaultSection", vaultSection); }
// hhsync=1&t0=<server updated_at>: this device last synced at t0.
if (params.get("hhsync") === "1") { if (params.get("t0")) localStorage.setItem("af_lastHHSync", params.get("t0")); sessionStorage.setItem("harness_seeded", "1"); }
// fresh=1: a browser that has never opened this account — e.g. Safari after
// tapping a password-reset link — signed in, but no household, no synced data,
// no "who am I"; and just back from a sign-in link.
if (params.get("fresh") === "1") {
  Object.keys(localStorage).forEach(function (k) { if (k.indexOf("af_") === 0 && k !== "af_supabase_session" && k !== "af_authToken") localStorage.removeItem(k); });
  localStorage.setItem("af_authUser", JSON.stringify({ id: AUTH_USER_ID, email: "lindsey@example.com", displayName: "Lindsey Border" }));
  sessionStorage.setItem("af_justSignedIn", "1");
}
}

var steps = [];
try { steps = JSON.parse(params.get("steps") || "[]"); } catch { steps = []; }

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function root() { return document.getElementById("root"); }

// The visible HomeFlow tab panel (display:block among the tab panels), or the
// whole root when it can't be found.
var panelOverride = null;
function panel() {
  if (panelOverride) return panelOverride;
  if (vaultSection) return document.querySelector('.af-vault, [data-testid="redesign-anchor"]') || root();
  var tab = params.get("tab");
  var el = document.querySelector('[data-harness-tab="' + tab + '"]');
  if (el) return el;
  var candidates = Array.from(root().querySelectorAll('div[style*="display: block"]'));
  for (var i = 0; i < candidates.length; i++) {
    var p = candidates[i].parentElement;
    if (p && p.style && (p.style.maxWidth === "1100px" || p.style.maxWidth === "1200px")) return candidates[i];
  }
  return root();
}

function findClickable(label) {
  // "^#id" / "^Text": look in the whole page (overlays such as Sunset sit
  // outside the tab panel).
  if (label.charAt(0) === "^") { var saved = panelOverride; panelOverride = root(); try { return findClickable(label.slice(1)); } finally { panelOverride = saved; } }
  if (label.charAt(0) === "#") return panel().querySelector('[data-testid="' + label.slice(1) + '"]');
  var tagged = /^@([a-z0-9]+):(.*)$/.exec(label);
  if (tagged) {
    return Array.from(panel().querySelectorAll(tagged[1])).filter(function (e) { return (e.textContent || "").replace(/\s+/g, " ").trim() === tagged[2]; })[0] || null;
  }
  var els = Array.from(panel().querySelectorAll("button, [role=tab], div, span"));
  function txt(e) { return (e.textContent || "").replace(/\s+/g, " ").trim(); }
  var exact = els.filter(function (e) { return txt(e) === label; });
  var loose = els.filter(function (e) { var t = txt(e); return t.length <= label.length + 4 && t.slice(-label.length) === label; });
  var list = exact.length ? exact : loose;
  // innermost-but-clickable: prefer buttons, then the deepest match
  var btn = list.filter(function (e) { return e.tagName === "BUTTON" || e.getAttribute("role") === "tab"; });
  return (btn[0] || list[list.length - 1]) || null;
}

// measure=1: layout check for the redesigned screens. Reports anything that
// sticks out sideways: elements past the full-view page's content box (or,
// for fixed overlays, past the viewport), containers that scroll sideways,
// and document-level horizontal overflow.
function measure() {
  var p = panel();
  var page = p.querySelector('[data-redesign="full-view"]') || p;
  var box = page.getBoundingClientRect();
  var vw = document.documentElement.clientWidth;
  var out = [];
  function inFixed(el) { for (var e = el; e && e !== page; e = e.parentElement) { if (getComputedStyle(e).position === "fixed") return true; } return false; }
  function hidden(el) { for (var e = el; e && e !== page; e = e.parentElement) { var cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden") return true; } return false; }
  function describe(el, why) { var r = el.getBoundingClientRect(); return { why: why, tag: el.tagName.toLowerCase(), text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50), left: Math.round(r.left), right: Math.round(r.right), limit: Math.round(box.right) }; }
  Array.from(page.querySelectorAll("*")).forEach(function (el) {
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height || hidden(el)) return;
    var cs = getComputedStyle(el);
    if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) out.push(describe(el, "scrolls sideways"));
    if (inFixed(el)) { if (r.right > vw + 1 || r.left < -1) out.push(describe(el, "past viewport")); return; }
    if (r.right > box.right + 1 || r.left < box.left - 1) out.push(describe(el, "past page edge"));
  });
  var doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth + 1) out.push({ why: "document scrolls sideways", scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth });
  return { width: vw, pageWidth: Math.round(box.width), offenders: out.slice(0, 20), count: out.length };
}

// fonts=1: type audit of everything visible on the page (tab panel, nav,
// footer, overlays). For each element that holds its own text: the first
// font family the browser resolved from its stack, size, weight, style.
// contrast=1: every visible piece of text — text nodes, field values,
// placeholders, selects, contenteditable — with its WCAG contrast ratio
// against the colour actually behind it (see-through layers blended,
// gradients averaged; anything over an image is skipped). Returns the pieces
// under 3:1 (placeholders: under 2:1), each marked dark:true when the
// background is dark (relative luminance < 0.2).
// blank=1: visible controls (buttons, tabs, options, links, labels, chips —
// anything clickable) that show nothing: no text, no icon, no image. Each
// gets a stable DOM path, so a run with emojis off can be compared with a
// run with emojis on — a control blank only with emojis off was emptied by
// the emoji setting.
function blankAudit() {
  var SEL = 'button,[role="button"],[role="tab"],[role="option"],[role="checkbox"],[role="radio"],option,a,label,summary';
  function path(el) { var p = []; for (var e = el; e && e !== root(); e = e.parentElement) { var i = 0, s = e; while ((s = s.previousElementSibling)) i++; p.unshift(e.tagName.toLowerCase() + i); } return p.join(">"); }
  function shows(el) {
    if (el.querySelector("svg,img,canvas,video,input,textarea,select")) return true;
    if ((el.textContent || "").replace(/[\s​-‍️]/g, "")) return true;
    var cs = getComputedStyle(el);
    if (cs.backgroundImage && cs.backgroundImage !== "none") return true;
    // a drawn shape inside (a switch knob, a colour dot) is something shown
    return Array.from(el.querySelectorAll("*")).some(function (c) { var r = c.getBoundingClientRect(), b = getComputedStyle(c); return r.width >= 4 && r.height >= 4 && !c.textContent.trim() && b.backgroundColor !== "rgba(0, 0, 0, 0)"; });
  }
  var cands = Array.from(root().querySelectorAll(SEL));
  Array.from(root().querySelectorAll("div,span,li")).forEach(function (e) { if (getComputedStyle(e).cursor === "pointer" && !e.closest(SEL)) cands.push(e); });
  return cands.filter(function (el) {
    if (el.closest("[aria-hidden=true]")) return false;
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") return false;
    return !shows(el);
  }).map(function (el) { var t = el.closest("[data-testid]"); return { path: path(el), tid: t ? t.getAttribute("data-testid") : "", html: el.outerHTML.slice(0, 160) }; });
}

function contrastAudit() {
  function parse(c) {
    var m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(c || "");
    if (!m) return null;
    var a = m[4] == null ? 1 : (/%$/.test(m[4]) ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return { r: +m[1], g: +m[2], b: +m[3], a: a };
  }
  function over(top, base) { var a = top.a; return { r: top.r * a + base.r * (1 - a), g: top.g * a + base.g * (1 - a), b: top.b * a + base.b * (1 - a), a: 1 }; }
  function lum(c) { function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); } return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b); }
  function ratio(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function hex(c) { return "#" + [c.r, c.g, c.b].map(function (v) { return Math.round(v).toString(16).padStart(2, "0"); }).join(""); }
  function background(el) {
    var layers = [];
    for (var e = el; e; e = e.parentElement) {
      var cs = getComputedStyle(e);
      var img = cs.backgroundImage;
      if (img && img !== "none") {
        if (/url\(/.test(img)) return null; // a picture behind the text: can't judge
        var stops = (img.match(/rgba?\([^)]*\)/g) || []).map(parse).filter(Boolean);
        if (stops.length) {
          var avg = stops.reduce(function (s, c) { return { r: s.r + c.r / stops.length, g: s.g + c.g / stops.length, b: s.b + c.b / stops.length, a: s.a + c.a / stops.length }; }, { r: 0, g: 0, b: 0, a: 0 });
          layers.push(avg);
          if (avg.a >= 0.99) break;
        }
      }
      var c = parse(cs.backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 0.99) break; }
    }
    var base = { r: 255, g: 255, b: 255, a: 1 };
    for (var i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
    return base;
  }
  function visible(el) {
    if (!el.getClientRects().length) return false;
    var cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") return false;
    for (var e = el; e; e = e.parentElement) { if (parseFloat(getComputedStyle(e).opacity) < 0.05) return false; }
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function label(el) { var t = el.closest("[data-testid]"); return t ? t.getAttribute("data-testid") : ""; }
  // Emoji draw in their own colours, so their CSS colour doesn't matter.
  var EMOJI_ONLY = /^[\s\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3#*0-9]*$/u;
  function hasLetters(t) { var s = String(t || "").trim(); return !!s && !EMOJI_ONLY.test(s); }
  var out = [], seen = 0;
  Array.from(root().querySelectorAll("*")).forEach(function (el) {
    if (el.closest("svg") || el.closest("[aria-hidden=true]") || el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
    var field = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
    if (field && /^(checkbox|radio|range|color|hidden|file|button|submit|reset|image)$/i.test(el.type || "")) return;
    var ownText = Array.from(el.childNodes).some(function (n) { return n.nodeType === 3 && n.textContent.trim(); });
    if (!field && !ownText && !el.isContentEditable) return;
    if (!visible(el)) return;
    var bg = background(el);
    if (!bg) return;
    var cs = getComputedStyle(el);
    var checks = [];
    var kind = field ? (el.tagName === "SELECT" ? "select" : "field") : el.isContentEditable ? "editable" : "text";
    // Fields: always check the colour typed text gets, even while empty.
    var shown = field ? (el.value || (el.options && el.selectedIndex >= 0 && el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : "") || "(typed text)") : Array.from(el.childNodes).filter(function (n) { return n.nodeType === 3; }).map(function (n) { return n.textContent; }).join(" ");
    if (field || hasLetters(shown)) checks.push({ kind: kind, color: cs.color, text: shown, min: 3 });
    if (field && el.tagName !== "SELECT" && !el.value && el.placeholder) checks.push({ kind: "placeholder", color: getComputedStyle(el, "::placeholder").color, text: el.placeholder, min: 2 });
    checks.forEach(function (c) {
      var fg = parse(c.color);
      if (!fg) return;
      seen++;
      var f = fg.a < 1 ? over(fg, bg) : fg;
      var r = ratio(f, bg);
      if (r < c.min) out.push({ kind: c.kind, tag: el.tagName.toLowerCase(), tid: label(el), text: String(c.text || "").replace(/\s+/g, " ").trim().slice(0, 40), fg: hex(f), bg: hex(bg), ratio: Math.round(r * 100) / 100, dark: lum(bg) < 0.2 });
    });
  });
  return { checked: seen, low: out };
}

function fontAudit() {
  var vw = document.documentElement.clientWidth, vh = window.innerHeight;
  var rows = [];
  Array.from(document.body.querySelectorAll("*")).forEach(function (el) {
    if (/^(SCRIPT|STYLE|svg|path|circle)$/i.test(el.tagName)) return;
    var own = Array.from(el.childNodes).filter(function (n) { return n.nodeType === 3 && n.textContent.trim(); }).map(function (n) { return n.textContent.trim(); }).join(" ");
    var isField = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
    if (!own && !isField) return;
    if (isField) own = "[" + el.tagName.toLowerCase() + "] " + (el.value || el.placeholder || "");
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || +cs.opacity === 0) return;
    for (var e = el; e; e = e.parentElement) { var c2 = getComputedStyle(e); if (c2.display === "none") return; }
    var fam = cs.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    var tidEl = el.closest("[data-testid]");
    rows.push({ tid: tidEl ? tidEl.getAttribute("data-testid") : "", cls: (el.closest("[class]") || {}).className || "", fam: fam, size: parseFloat(cs.fontSize), weight: cs.fontWeight, italic: cs.fontStyle === "italic", tag: el.tagName.toLowerCase(), text: own.replace(/\s+/g, " ").slice(0, 40), wraps: r.height > parseFloat(cs.lineHeight || 0) * 1.6 && cs.whiteSpace === "nowrap", over: el.scrollWidth > el.clientWidth + 1 && (cs.overflow === "hidden" || cs.textOverflow === "ellipsis") });
  });
  return { width: vw, height: vh, rows: rows };
}

async function run() {
  var { default: App } = await import("../../../src/App.jsx");
  var { StrictMode } = await import("react");
  var { createRoot } = await import("react-dom/client");
  await import("../../../src/index.css");
  createRoot(root()).render(<StrictMode><App /></StrictMode>);
  await wait(2500);
  var out = {};
  var errors = [];
  for (var i = 0; i < steps.length; i++) {
    var label = steps[i][0], click = steps[i][1];
    if (click && click.indexOf("!focus:") === 0) {
      // "!focus:<css selector>" focuses an element (keyboard focus ring check)
      var fe = document.querySelector(click.slice(7));
      if (!fe) { errors.push("not found: " + click); continue; }
      fe.focus();
      await wait(300);
    } else if (click && click.indexOf("!scroll:") === 0) {
      // "!scroll:<css selector>" scrolls the element (or its scroll box) to its end
      var se = document.querySelector(click.slice(8));
      if (se) { se.scrollTop = se.scrollHeight; } else { window.scrollTo(0, document.body.scrollHeight); }
      await wait(300);
    } else if (click && click.indexOf("!scrollby:") === 0) {
      // "!scrollby:<css selector>|<px>" scrolls that box (or the page) by px
      var sb2 = /^!scrollby:([^|]+)\|(-?\d+)$/.exec(click);
      var sbe = sb2 && document.querySelector(sb2[1]);
      if (sbe) sbe.scrollTop += +sb2[2]; else if (sb2) window.scrollBy(0, +sb2[2]);
      await wait(300);
    } else if (click && click.indexOf("!wait:") === 0) {
      await wait(parseInt(click.slice(6), 10) || 0); // "!wait:<ms>" (e.g. for a sync push/poll)
    } else if (click && click.indexOf("!type:") === 0) {
      // "!type:<css selector>|<text>" focuses the field and types into it the
      // way a keyboard does (input events, focus stays in the field — no blur).
      var tm = /^!type:([^|]+)\|(.*)$/.exec(click);
      var te = tm && document.querySelector(tm[1]);
      if (!te) { errors.push("not found: " + click); continue; }
      te.focus();
      var proto = te.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(te, tm[2]);
      te.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(300);
    } else if (click && click.indexOf("!blur:") === 0) {
      // "!blur:<css selector>" moves focus off a field (fires its onBlur save)
      var be = document.querySelector(click.slice(6));
      if (!be) { errors.push("not found: " + click); continue; }
      be.blur();
      await wait(400);
    } else if (click && click.indexOf("!key:") === 0) {
      // "!key:<css selector>|<Key>" presses a key in a field (e.g. Enter to create)
      var km = /^!key:([^|]+)\|(.+)$/.exec(click);
      var ke = km && document.querySelector(km[1]);
      if (!ke) { errors.push("not found: " + click); continue; }
      ke.focus();
      ["keydown", "keypress", "keyup"].forEach(function (t) { ke.dispatchEvent(new KeyboardEvent(t, { key: km[2], code: km[2], bubbles: true, cancelable: true })); });
      await wait(400);
    } else if (click && click.indexOf("!clicknear:") === 0) {
      // "!clicknear:<label text>" clicks the button sitting beside that label
      // (e.g. an unlabelled switch in a Settings row)
      var want = click.slice(11);
      var lab = Array.from(root().querySelectorAll("div, span, label")).filter(function (e) { return e.offsetParent && (e.textContent || "").replace(/\s+/g, " ").trim() === want; }).pop();
      var hit = null;
      for (var up = lab; up && !hit; up = up.parentElement) {
        hit = Array.from(up.querySelectorAll("button")).filter(function (b) { return !b.contains(lab) && !lab.contains(b); })[0] || null;
      }
      if (!hit) { errors.push("not found: " + click); continue; }
      hit.click();
      await wait(500);
    } else if (click && click.indexOf("!event:") === 0) {
      // "!event:<name>:<json detail>" dispatches a window event (e.g. the
      // in-app confirm, which no harness screen opens by itself)
      var ev = /^!event:([a-z-]+):(.*)$/.exec(click);
      window.dispatchEvent(new CustomEvent(ev[1], { detail: JSON.parse(ev[2] || "{}") }));
      await wait(500);
    } else if (click) {
      var el = findClickable(click);
      if (!el) { errors.push("not found: " + click); continue; }
      el.click();
      await wait(500);
    }
    out[label] = params.get("blank") === "1" ? blankAudit() : params.get("contrast") === "1" ? contrastAudit() : params.get("fonts") === "1" ? fontAudit() : params.get("measure") === "1" ? measure() : (params.get("scope") === "root" ? root().innerHTML : panel().innerHTML);
  }
  if (params.get("shot") === "1") { document.title = "READY"; return; }
  if ((params.get("measure") === "1" || params.get("fonts") === "1") && window.parent !== window) {
    window.parent.postMessage({ harnessCapture: encodeURIComponent(JSON.stringify({ snapshots: out, errors: errors })) }, "*");
  }
  var s = document.createElement("script");
  s.type = "application/json";
  s.id = "__capture";
  s.textContent = encodeURIComponent(JSON.stringify({ snapshots: out, errors: errors }));
  document.body.appendChild(s);
  document.title = "DONE";
}
run().catch(function (e) {
  var s = document.createElement("script");
  s.type = "application/json"; s.id = "__capture";
  s.textContent = encodeURIComponent(JSON.stringify({ fatal: String(e && e.stack || e) }));
  document.body.appendChild(s);
});
