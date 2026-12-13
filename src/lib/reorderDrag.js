// src/lib/reorderDrag.js — press-and-hold drag to reorder, for phones.
// Hold a row ~0.35 s without moving to pick it up (moving first is a normal
// scroll), drag over the other rows of the same list, let go to drop it
// there. Works on the page directly (no React state), because several of
// these lists live in components that are rebuilt on every render — the
// gesture survives that. Rows carry data-reorder-group / data-reorder-key;
// the row's onTouchStart calls startHoldDrag(event, { group, key, onDrop }).
// Up/down buttons stay as the always-available way to reorder.
var HOLD_MS = 350, SLOP = 8;

export function reorderRowProps(group, key, onDrop) {
  return {
    "data-reorder-group": group,
    "data-reorder-key": key,
    onTouchStart: function (e) { startHoldDrag(e, { group: group, key: key, onDrop: onDrop }); },
  };
}

export function startHoldDrag(e, opts) {
  if (typeof document === "undefined" || !e || !e.touches || e.touches.length !== 1) return;
  var t0 = e.touches[0], x0 = t0.clientX, y0 = t0.clientY;
  var row = e.currentTarget, timer = null, dragging = false, target = null;
  var tag = e.target && e.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return; // typing, not dragging

  function rowAt(x, y) {
    var el = document.elementFromPoint(x, y);
    var r = el && el.closest ? el.closest('[data-reorder-group="' + opts.group + '"]') : null;
    return r || null;
  }
  function mark(el, on) { if (el && el !== row) el.style.outline = on ? "2px dashed #2F7E76" : ""; }
  function onMove(ev) {
    var t = ev.touches[0];
    if (!dragging) {
      if (Math.abs(t.clientX - x0) > SLOP || Math.abs(t.clientY - y0) > SLOP) cleanup(); // a scroll
      return;
    }
    ev.preventDefault(); // dragging: don't scroll the page
    var r = rowAt(t.clientX, t.clientY);
    if (r !== target) { mark(target, false); target = r; mark(target, true); }
  }
  function onEnd() {
    if (dragging && target && target !== row) {
      var to = target.getAttribute("data-reorder-key");
      if (to && to !== opts.key && typeof opts.onDrop === "function") opts.onDrop(opts.key, to);
    }
    cleanup();
  }
  function cleanup() {
    clearTimeout(timer);
    mark(target, false);
    row.style.boxShadow = ""; row.style.transform = "";
    document.removeEventListener("touchmove", onMove, { passive: false });
    document.removeEventListener("touchend", onEnd);
    document.removeEventListener("touchcancel", cleanup);
  }
  timer = setTimeout(function () {
    dragging = true;
    row.style.boxShadow = "0 6px 18px rgba(27,43,68,0.25)";
    row.style.transform = "scale(1.02)";
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (err) { /* not supported */ }
  }, HOLD_MS);
  document.addEventListener("touchmove", onMove, { passive: false });
  document.addEventListener("touchend", onEnd);
  document.addEventListener("touchcancel", cleanup);
}
