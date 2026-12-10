// src/lib/keepAwake.js — keep the screen on while a timer is open.
// Two layers, both best effort (every call guarded; nothing here can break the
// timer):
//   1. Screen Wake Lock API (createScreenWake, src/lib/rhythmWake.js).
//   2. iPhone / iPad fallback — a tiny muted, looping, inline video playing
//      off-screen (the NoSleep.js approach; clips in noSleepMedia.js). iOS
//      keeps the screen on while video plays, and the Wake Lock API is not
//      dependable in Home Screen web apps, so on iOS both run together.
// start() must be called from a tap (Start / Resume) the first time: iOS only
// lets a page start video from a user gesture (muted inline video can usually
// restart on its own after that, e.g. when the app comes back to the front).
// Both layers are re-requested on visibilitychange; stop() releases both.
import { createScreenWake } from "./rhythmWake.js";
import { WEBM, MP4 } from "./noSleepMedia.js";

export function isIOSLike(nav) {
  var n = nav || (typeof navigator !== "undefined" ? navigator : null);
  if (!n) return false;
  var ua = String(n.userAgent || "");
  // iPadOS reports itself as a Mac; touch points give it away.
  return /iPad|iPhone|iPod/.test(ua) || (n.platform === "MacIntel" && n.maxTouchPoints > 1);
}

export function createKeepAwake(opts) {
  var o = opts || {};
  var nav = o.nav || (typeof navigator !== "undefined" ? navigator : null);
  var doc = o.doc || (typeof document !== "undefined" ? document : null);
  var useVideo = o.video != null ? !!o.video : isIOSLike(nav);
  var wake = null;
  try { wake = createScreenWake(nav, doc); } catch { wake = null; }
  var video = null, wanted = false;

  function makeVideo() {
    if (video || !doc || !useVideo) return video;
    try {
      var v = doc.createElement("video");
      v.setAttribute("title", "Keep screen on");
      v.setAttribute("playsinline", "");
      v.setAttribute("webkit-playsinline", "");
      v.setAttribute("muted", "");
      v.setAttribute("loop", "");
      v.setAttribute("aria-hidden", "true");
      v.setAttribute("data-keep-awake", "");
      v.muted = true;
      v.loop = true;
      v.style.cssText = "position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;z-index:-1;";
      [["webm", WEBM], ["mp4", MP4]].forEach(function (s) {
        var src = doc.createElement("source");
        src.src = s[1]; src.type = "video/" + s[0];
        v.appendChild(src);
      });
      // The mp4 clip is longer than a second: jump back near the start so it
      // never reaches its end (same trick as NoSleep.js).
      v.addEventListener("timeupdate", function () { try { if (v.duration > 1 && v.currentTime > 0.5) v.currentTime = Math.random() * 0.4; } catch { /* ignore */ } });
      (doc.body || doc.documentElement).appendChild(v);
      video = v;
    } catch { video = null; }
    return video;
  }
  function playVideo() {
    var v = makeVideo();
    if (!v) return;
    try { var p = v.play(); if (p && typeof p.catch === "function") p.catch(function () { /* needs a tap first */ }); } catch { /* ignore */ }
  }
  function onVisible() {
    if (!wanted || !doc || doc.visibilityState !== "visible") return;
    if (wake) wake.want(true);
    playVideo();
  }
  if (doc && typeof doc.addEventListener === "function") {
    try { doc.addEventListener("visibilitychange", onVisible); } catch { /* ignore */ }
  }

  return {
    usesVideo: useVideo,
    start: function () {
      wanted = true;
      if (wake) wake.want(true);
      playVideo();
    },
    stop: function () {
      wanted = false;
      if (wake) wake.want(false);
      if (video) { try { video.pause(); } catch { /* ignore */ } }
    },
    playing: function () { return !!video && !video.paused; },
    dispose: function () {
      this.stop();
      if (doc && typeof doc.removeEventListener === "function") { try { doc.removeEventListener("visibilitychange", onVisible); } catch { /* ignore */ } }
      if (wake && wake.dispose) wake.dispose();
      if (video && video.parentNode) { try { video.parentNode.removeChild(video); } catch { /* ignore */ } }
      video = null;
    },
  };
}

// One shared instance for the focus timer, so the Start / Resume tap can
// start it in the same tap (before the timer screen even renders).
var shared = null;
export function focusKeepAwake() { if (!shared) shared = createKeepAwake(); return shared; }
