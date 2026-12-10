// src/redesign/FocusToday.jsx — Focus tools on Today (new look).
//   LowEnergyCard  — the "Low-energy day" switch card at the top of Today.
//   NextStepCard   — "Do this now": one item at a time from Today's own list.
// Both render only for a person who turned the tool on (useFocusTools).
// Order always comes from the existing Today list (homeData.exhaleForToday);
// nothing here sorts. Done uses the Exhale screen's own write (exhaleModel),
// so it syncs the same way.
import { useState } from "react";
import { font, radius, shadow, gradient, color } from "../design/tokens.js";

var NAVY = color.anchorNavy;
var IVORY = gradient.sunset.text;
var TEAL = "#2F7E76";
var MUTED = "#5B6472";
var GOLD = "linear-gradient(135deg,#DDBB70,#B08840)";

export function LowEnergyCard(props) {
  var on = props.on === true;
  return (
    <section data-testid="low-energy-card" aria-label="Low-energy day"
      style={{ background: "#FBF7EF", border: "1px solid #E7DFD0", borderRadius: radius.lg, padding: "10px 10px 10px 16px", display: "flex", alignItems: "center", gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: font.heading, fontSize: 18, fontWeight: 700, color: NAVY }}>Low-energy day</div>
        <div style={{ fontSize: 14, color: MUTED, lineHeight: 1.4 }}>{on ? "Today is trimmed to three things." : "Trim today to just three things."}</div>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label="Low-energy day" data-testid="low-energy-switch" onClick={props.onToggle}
        style={{ flexShrink: 0, width: 56, minHeight: 44, border: "none", background: "transparent", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span aria-hidden="true" style={{ width: 48, height: 28, borderRadius: 14, background: on ? TEAL : "#CFC6B6", position: "relative", transition: "background .2s" }}>
          <span style={{ position: "absolute", top: 3, left: on ? 23 : 3, width: 22, height: 22, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.2)", transition: "left .2s" }} />
        </span>
      </button>
    </section>
  );
}

// props: queue (Today's items, already in order, with "Not now" ones last),
// doneCount, whyFor(item), onDone(item), onNotNow(item), onOpen(item)
export function NextStepCard(props) {
  var [expanded, setExpanded] = useState(false);
  var q = props.queue || [];
  var cur = q[0];
  var more = Math.max(0, q.length - 1);
  var btn = { minHeight: 44, padding: "0 20px", borderRadius: 22, fontFamily: font.body, fontSize: 16, fontWeight: 700, cursor: "pointer" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <section data-testid="next-step-card" aria-label="Do this now"
        style={{ background: NAVY, color: IVORY, borderRadius: radius.lg, boxShadow: shadow.raised, padding: "18px 18px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: "#DDBB70" }}>Do this now</div>
        {cur ? (
          <>
            <div data-testid="next-step-item" style={{ fontFamily: font.heading, fontSize: 24, fontWeight: 700, lineHeight: 1.25, overflowWrap: "anywhere" }}>{cur.text || "Untitled"}</div>
            <div data-testid="next-step-why" style={{ fontSize: 15, lineHeight: 1.4, color: "rgba(242,234,216,0.82)" }}>{props.whyFor(cur)}</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
              <button type="button" data-testid="next-step-done" onClick={function () { props.onDone(cur); }}
                style={Object.assign({}, btn, { border: "none", background: GOLD, color: NAVY })}>Done</button>
              <button type="button" data-testid="next-step-notnow" onClick={function () { props.onNotNow(cur); }} disabled={q.length < 2}
                style={Object.assign({}, btn, { border: "1.5px solid rgba(242,234,216,0.5)", background: "transparent", color: IVORY, opacity: q.length < 2 ? 0.5 : 1 })}>Not now</button>
            </div>
          </>
        ) : (
          <div data-testid="next-step-empty" style={{ fontFamily: font.heading, fontStyle: "italic", fontSize: 19, lineHeight: 1.4 }}>
            {props.doneCount ? "That's everything for today. Nicely done." : "Nothing waiting today. A quiet day is a good day."}
          </div>
        )}
      </section>
      <button type="button" data-testid="next-step-progress" aria-expanded={expanded} onClick={function () { setExpanded(!expanded); }}
        style={{ alignSelf: "center", minHeight: 44, padding: "0 14px", border: "none", background: "transparent", color: MUTED, fontFamily: font.body, fontSize: 15, cursor: "pointer" }}>
        {props.doneCount + " done today · " + more + " more after this " + (expanded ? "▴" : "▾")}
      </button>
      {expanded && (
        <ol data-testid="next-step-list" style={{ listStyle: "none", margin: 0, padding: 0, background: "#fff", border: "1px solid #E7DFD0", borderRadius: radius.md, overflow: "hidden" }}>
          {q.length === 0 && <li style={{ padding: "12px 16px", color: MUTED, fontSize: 15 }}>Nothing left today.</li>}
          {q.map(function (it, i) {
            return (
              <li key={it.id} style={{ borderTop: i ? "1px solid #EFE8DA" : "none" }}>
                <button type="button" onClick={function () { props.onOpen(it); }}
                  style={{ width: "100%", textAlign: "left", minHeight: 44, padding: "10px 16px", border: "none", background: i === 0 ? "#F3EEE3" : "transparent", fontFamily: font.body, fontSize: 15, color: NAVY, cursor: "pointer", display: "flex", gap: 10, alignItems: "baseline" }}>
                  <span style={{ color: MUTED, minWidth: 18 }}>{i + 1 + "."}</span>
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{it.text || "Untitled"}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
