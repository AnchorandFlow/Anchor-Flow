// Focus timer keeps the screen on: Wake Lock everywhere, plus a muted, looping,
// inline video on iPhone/iPad (NoSleep.js approach). Started on the tap,
// re-requested when the app comes back, stopped when the timer closes.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import { createKeepAwake, isIOSLike } from "../../src/lib/keepAwake.js";

function fakeNav(ua, extra) {
  var n = Object.assign({ userAgent: ua, platform: "iPhone", maxTouchPoints: 5, requests: 0 }, extra || {});
  n.wakeLock = { request: function () { n.requests++; return Promise.resolve({ release: function () { return Promise.resolve(); }, addEventListener: function () {} }); } };
  return n;
}
var IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }

describe("keep the screen awake", function () {
  var plays, pauses;
  beforeEach(function () {
    document.body.innerHTML = "";
    plays = 0; pauses = 0;
    window.HTMLMediaElement.prototype.play = function () { plays++; Object.defineProperty(this, "paused", { configurable: true, value: false }); return Promise.resolve(); };
    window.HTMLMediaElement.prototype.pause = function () { pauses++; Object.defineProperty(this, "paused", { configurable: true, value: true }); };
  });

  it("detects iPhone, iPad (desktop mode) and not a Mac or Android", function () {
    expect(isIOSLike({ userAgent: IPHONE })).toBe(true);
    expect(isIOSLike({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isIOSLike({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
    expect(isIOSLike({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)", platform: "Linux armv8l", maxTouchPoints: 5 })).toBe(false);
  });

  it("iPhone: start plays a muted, looping, inline video and requests the Wake Lock", async function () {
    var nav = fakeNav(IPHONE);
    var k = createKeepAwake({ nav: nav, doc: document });
    k.start(); await tick();
    var v = document.querySelector("video[data-keep-awake]");
    expect(v).not.toBeNull();
    expect(v.muted).toBe(true);
    expect(v.loop).toBe(true);
    expect(v.hasAttribute("playsinline")).toBe(true);
    expect(v.querySelectorAll("source").length).toBe(2);
    expect(plays).toBe(1);
    expect(k.playing()).toBe(true);
    expect(nav.requests).toBe(1);
    k.dispose();
  });

  it("re-requests both when the app comes back to the front", async function () {
    var nav = fakeNav(IPHONE);
    var k = createKeepAwake({ nav: nav, doc: document });
    k.start(); await tick();
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await tick();
    expect(plays).toBe(2);
    k.dispose();
  });

  it("stop pauses the video and releases the lock; nothing restarts after", async function () {
    var nav = fakeNav(IPHONE);
    var k = createKeepAwake({ nav: nav, doc: document });
    k.start(); await tick();
    k.stop();
    expect(pauses).toBe(1);
    expect(k.playing()).toBe(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await tick();
    expect(plays).toBe(1);
    k.dispose();
    expect(document.querySelector("video[data-keep-awake]")).toBeNull();
  });

  it("not iPhone/iPad: Wake Lock only, no video", async function () {
    var nav = fakeNav("Mozilla/5.0 (Linux; Android 14; Pixel 8)", { platform: "Linux", maxTouchPoints: 5 });
    var k = createKeepAwake({ nav: nav, doc: document });
    k.start(); await tick();
    expect(document.querySelector("video")).toBeNull();
    expect(nav.requests).toBe(1);
    k.dispose();
  });

  it("the focus timer starts it on the Start / Resume tap and stops it on close", function () {
    var src = fs.readFileSync("src/components/FocusBlock.jsx", "utf8");
    expect(src).toContain("audioReady(); focusKeepAwake().start();\n");
    expect(src).toContain("props.onStart(buildSteps(chosen, breaks));");
    expect(src).toContain("if (running) focusKeepAwake().start();");
    expect(src).toContain("if (wakeRef.current) wakeRef.current.stop();");
  });
});
