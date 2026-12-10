// src/components/FocusToolsScreen.jsx — Settings › Focus tools.
// A full-screen sheet opened from the Settings row (event
// "af-open-focus-tools"), so it works the same in the new and old looks.
// Each person's switches are their own (src/lib/focusTools.js).
import React, { useEffect, useState } from "react";
import { FOCUS_TOOLS, countOn } from "../lib/focusTools.js";
import { useFocusTools } from "../lib/useFocusTools.js";

export var OPEN_FOCUS_TOOLS = "af-open-focus-tools";
export function openFocusTools() { try { window.dispatchEvent(new CustomEvent(OPEN_FOCUS_TOOLS)); } catch { /* no window */ } }

var NAVY = "#1B2B44", CREAM = "#FBF7EF", TEAL = "#2F7E76", MUTED = "#5B6676", LINE = "#E7DFD0";
var PLAYFAIR = "'Playfair Display', Georgia, serif";
var LATO = "Lato, 'Helvetica Neue', Arial, sans-serif";

function Switch(props) {
  var on = props.on, off = props.disabled;
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={props.label} disabled={off}
      data-testid={"ft-switch-" + props.id} onClick={props.onToggle}
      style={{ flexShrink: 0, width: 56, minHeight: 44, border: "none", background: "transparent", padding: 0, cursor: off ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", opacity: off ? 0.45 : 1 }}>
      <span aria-hidden="true" style={{ width: 48, height: 28, borderRadius: 14, background: on ? TEAL : "#CFC6B6", position: "relative", transition: "background .2s" }}>
        <span style={{ position: "absolute", top: 3, left: on ? 23 : 3, width: 22, height: 22, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.2)", transition: "left .2s" }} />
      </span>
    </button>
  );
}

function Screen(props) {
  var ft = useFocusTools();
  var n = countOn(ft.flags);
  var btn = { minHeight: 44, padding: "0 18px", borderRadius: 22, fontFamily: LATO, fontSize: 15, fontWeight: 700, cursor: "pointer" };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="ft-title" data-testid="focus-tools-screen"
      style={{ position: "fixed", inset: 0, zIndex: 900, background: CREAM, overflowY: "auto", fontFamily: LATO, color: NAVY, WebkitOverflowScrolling: "touch" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(12px + env(safe-area-inset-top, 0px)) 16px calc(32px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box" }}>
        <button type="button" onClick={props.onClose} data-testid="ft-back"
          style={Object.assign({}, btn, { border: "1.5px solid " + LINE, background: "#fff", color: NAVY, padding: "0 16px" })}>← Settings</button>
        <h1 id="ft-title" style={{ fontFamily: PLAYFAIR, fontSize: 32, fontWeight: 700, margin: "18px 0 6px", lineHeight: 1.15 }}>Focus tools</h1>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5, color: MUTED }}>
          Extra help for busy brains. Turn on what helps, leave off what doesn't. Each person sets their own.
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "18px 0 12px" }}>
          <button type="button" data-testid="ft-all-on" onClick={function () { ft.setAll(true); }}
            style={Object.assign({}, btn, { border: "none", background: NAVY, color: CREAM })}>Turn all on</button>
          <button type="button" data-testid="ft-all-off" onClick={function () { ft.setAll(false); }}
            style={Object.assign({}, btn, { border: "1.5px solid " + NAVY, background: "transparent", color: NAVY })}>All off</button>
          <span data-testid="ft-count" style={{ marginLeft: "auto", fontSize: 15, fontWeight: 700, color: TEAL }}>{n + " of " + FOCUS_TOOLS.length + " on"}</span>
        </div>
        <div style={{ background: "#fff", border: "1px solid " + LINE, borderRadius: 18, overflow: "hidden" }}>
          {FOCUS_TOOLS.map(function (t, i) {
            var soon = t.phase !== 1;
            return (
              <div key={t.id} data-testid={"ft-row-" + t.id}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 10px 12px 16px", borderTop: i ? "1px solid " + LINE : "none", minHeight: 44 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: PLAYFAIR, fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", color: soon ? MUTED : NAVY }}>
                    {t.label}
                    {soon && <span style={{ fontFamily: LATO, fontSize: 12, fontWeight: 700, letterSpacing: ".04em", background: "#EFE1C9", color: "#5E4526", borderRadius: 10, padding: "2px 8px" }}>Coming soon</span>}
                  </div>
                  <div style={{ fontSize: 14, lineHeight: 1.4, color: MUTED, marginTop: 2 }}>{t.desc}</div>
                </div>
                <Switch id={t.id} label={t.label} on={ft.flags[t.id] === true} disabled={soon}
                  onToggle={function () { if (!soon) ft.setFocusTool(t.id, !ft.flags[t.id]); }} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Mounted once at the app root; renders nothing until the Settings row opens it.
export default function FocusToolsMount() {
  var [open, setOpen] = useState(false);
  useEffect(function () {
    function onOpen() { setOpen(true); }
    window.addEventListener(OPEN_FOCUS_TOOLS, onOpen);
    return function () { window.removeEventListener(OPEN_FOCUS_TOOLS, onOpen); };
  }, []);
  useEffect(function () {
    if (!open) return;
    function onKey(e) { if (e.key === "Escape") setOpen(false); }
    window.addEventListener("keydown", onKey);
    return function () { window.removeEventListener("keydown", onKey); };
  }, [open]);
  return open ? <Screen onClose={function () { setOpen(false); }} /> : null;
}
