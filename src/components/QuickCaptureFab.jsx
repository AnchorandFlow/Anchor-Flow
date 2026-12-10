// src/components/QuickCaptureFab.jsx — Focus tools › Quick capture.
// A teal + button on every main screen (only for people who turned it on).
// Opens a one-line sheet that adds the text to Exhale's first bucket through
// the same write as the Exhale screen (exhaleModel.commit → dirty-mark +
// "af-immediate-sync"), so it reaches Supabase right away.
// Sits above the existing ⚓ capture button (bottom 4.8rem) so neither it nor
// the bottom nav is ever covered.
import React, { useEffect, useRef, useState } from "react";
import { useFocusTools } from "../lib/useFocusTools.js";
import { commit, addItem } from "../redesign/exhaleModel.js";

var NAVY = "#1B2B44", CREAM = "#FBF7EF", TEAL = "#2F7E76";
var LATO = "Lato, 'Helvetica Neue', Arial, sans-serif";
var PLAYFAIR = "'Playfair Display', Georgia, serif";

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

export default function QuickCaptureFab() {
  var ft = useFocusTools();
  var [open, setOpen] = useState(false);
  var [text, setText] = useState("");
  var [saved, setSaved] = useState(false);
  var inputRef = useRef(null);

  useEffect(function () { if (open && inputRef.current) inputRef.current.focus(); }, [open]);
  useEffect(function () {
    if (!open) return;
    function onKey(e) { if (e.key === "Escape") setOpen(false); }
    window.addEventListener("keydown", onKey);
    return function () { window.removeEventListener("keydown", onKey); };
  }, [open]);

  if (!ft.flags.quickCapture) return null;

  function save(e) {
    if (e && e.preventDefault) e.preventDefault();
    var t = text.trim();
    if (!t) return;
    commit(function (b) { return addItem(b, t, 0, uid, Date.now); });
    setText("");
    setOpen(false);
    setSaved(true);
    setTimeout(function () { setSaved(false); }, 2000);
  }

  return (
    <>
      <button type="button" aria-label="Quick capture" data-testid="quick-capture-fab" onClick={function () { setOpen(true); }}
        style={{ position: "fixed", right: "1.1rem", bottom: "calc(4.8rem + 60px + env(safe-area-inset-bottom, 0px))", width: 52, height: 52, borderRadius: "50%", border: "none", background: TEAL, color: "#fff", fontSize: 30, lineHeight: 1, fontWeight: 300, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 4px 16px rgba(27,43,68,.28)", cursor: "pointer", zIndex: 99 }}>+</button>
      {saved && (
        <div role="status" data-testid="quick-capture-saved"
          style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "calc(4.8rem + 124px + env(safe-area-inset-bottom, 0px))", background: NAVY, color: CREAM, fontFamily: LATO, fontSize: 15, padding: "10px 16px", borderRadius: 20, zIndex: 99, whiteSpace: "nowrap" }}>Saved to Exhale</div>
      )}
      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 600, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
          <div onClick={function () { setOpen(false); }} style={{ position: "absolute", inset: 0, background: "rgba(27,43,68,.4)" }} />
          <form onSubmit={save} data-testid="quick-capture-sheet"
            style={{ position: "relative", background: CREAM, borderRadius: "20px 20px 0 0", padding: "16px 16px calc(16px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontFamily: PLAYFAIR, fontSize: 20, fontWeight: 700, color: NAVY }}>Quick capture</div>
            <div style={{ display: "flex", gap: 8 }}>
              <input ref={inputRef} value={text} onChange={function (e) { setText(e.target.value); }} data-testid="quick-capture-input"
                aria-label="What's on your mind?" placeholder="What's on your mind?"
                style={{ flex: 1, minWidth: 0, minHeight: 44, border: "1.5px solid #E7DFD0", borderRadius: 12, padding: "0 12px", fontFamily: LATO, fontSize: 16, color: NAVY, background: "#fff" }} />
              <button type="submit" disabled={!text.trim()} data-testid="quick-capture-save"
                style={{ flexShrink: 0, minHeight: 44, padding: "0 18px", border: "none", borderRadius: 12, background: text.trim() ? TEAL : "#9DBFBA", color: "#fff", fontFamily: LATO, fontSize: 15, fontWeight: 700, cursor: text.trim() ? "pointer" : "default" }}>Save</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
