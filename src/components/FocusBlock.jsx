// src/components/FocusBlock.jsx — Lighthouse focus block (Focus tools ›
// focusTimer). Three exports:
//   FocusBlockStart  — stateless "Start focus block" button for Plan › Today
//                      (Plan's sections remount on every render, so it only
//                      sends an event).
//   FocusTimeRecords — "Focus time" totals per subject in Records.
//   default          — FocusBlockMount, mounted once at the app root: the
//                      setup sheet and the full-screen timer.
// Logic and storage: src/lib/focusBlock.js. Chime and Wake Lock reuse Rhythm's.
import React, { useEffect, useRef, useState } from "react";
import { useFocusTools } from "../lib/useFocusTools.js";
import {
  buildSteps, startRun, loadRun, saveRun, runningKids, currentStep, upNext, leftMs, isPaused, reachedZero, markTimeUp,
  pause, resume, addFive, finishStep, endBlock, logMinutes, loadMinutes, subjectTotals, fmtMins, fmtClock, clampMins,
  DEFAULT_SUBJECT_MINS, BREAK_MINS, RUN_EVENT, MINUTES_KEY, prefsFor, savePrefs, setupRows, moveUpNext,
} from "../lib/focusBlock.js";
import { audioReady, chime } from "../lib/rhythmSound.js";
import { focusKeepAwake } from "../lib/keepAwake.js";
import { moveItem } from "../lib/subjectOrder.js";
import { reorderRowProps } from "../lib/reorderDrag.js";

var NAVY = "#1B2B44", BG = "#EEF3F2", TEAL = "#2F7E76", GOLD = "#C8A253", GOLD_BG = "#F6EBCF", MUTED = "#4F5D6E", CREAM = "#FBF7EF";
var PLAYFAIR = "'Playfair Display', Georgia, serif";
var LATO = "Lato, 'Helvetica Neue', Arial, sans-serif";
var SETUP_EVENT = "af-focus-block-setup";
var BREAK_LINE = "Move! Water, stretch, back soon.";

function firstName(n) { return String(n || "").trim().split(/\s+/)[0] || "School"; }
var btn = { minHeight: 44, padding: "0 18px", borderRadius: 22, fontFamily: LATO, fontSize: 16, fontWeight: 700, cursor: "pointer" };
function arrowBtn(off) { return { width: 44, height: 44, border: "none", background: "transparent", color: off ? "#C9C2B4" : NAVY, fontSize: 18, fontWeight: 700, cursor: off ? "default" : "pointer", padding: 0 }; }

// ── Plan › Today button ─────────────────────────────────────────────────────
// subjects: [{ subject, note }] in the child's order.
export function FocusBlockStart(props) {
  var ft = useFocusTools();
  if (!ft.flags.focusTimer || !props.kidId) return null;
  var running = !!loadRun(props.kidId);
  return (
    <button type="button" data-testid="focus-block-start"
      onClick={function () { if (running) focusKeepAwake().start(); try { window.dispatchEvent(new CustomEvent(SETUP_EVENT, { detail: { kidId: props.kidId, kidName: props.kidName, subjects: props.subjects || [], onSaveOrder: props.onSaveOrder } })); } catch { /* no window */ } }}
      style={Object.assign({}, btn, { width: "100%", border: "none", background: TEAL, color: "#fff", marginBottom: "0.75rem", fontSize: 17 })}>
      {running ? "Resume focus block" : "Start focus block"}
    </button>
  );
}

// ── Records › Focus time ────────────────────────────────────────────────────
// Shows when the viewer has the tool on, or when this child has minutes.
export function FocusTimeRecords(props) {
  var ft = useFocusTools();
  var [log, setLog] = useState(loadMinutes);
  useEffect(function () {
    function refresh(e) { if (!e || !e.detail || !e.detail.key || e.detail.key === MINUTES_KEY) setLog(loadMinutes()); }
    window.addEventListener("af-data-changed", refresh);
    window.addEventListener("storage", refresh);
    return function () { window.removeEventListener("af-data-changed", refresh); window.removeEventListener("storage", refresh); };
  }, []);
  var rows = subjectTotals(log, props.kidId, new Date());
  if (!ft.flags.focusTimer && rows.length === 0) return null;
  var cell = { padding: "8px 6px", textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  return (
    <section data-testid="lh-focus-time" style={{ background: "#fff", border: "1.5px solid #E7E1D4", borderRadius: 14, padding: "14px 14px 8px", marginBottom: "0.75rem", fontFamily: LATO, color: NAVY }}>
      <h3 style={{ margin: "0 0 2px", fontFamily: PLAYFAIR, fontSize: 20, fontWeight: 700 }}>Focus time</h3>
      <div style={{ fontSize: 14, color: MUTED, marginBottom: 6 }}>Minutes spent in focus blocks, by subject.</div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 15, color: MUTED, padding: "6px 0 10px" }}>No focus blocks yet. Start one from Plan › Today.</div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <thead><tr style={{ color: MUTED, fontSize: 13 }}>
              <th style={{ textAlign: "left", padding: "6px 6px 6px 0", fontWeight: 700 }}>Subject</th>
              <th style={Object.assign({}, cell, { fontWeight: 700 })}>Today</th>
              <th style={Object.assign({}, cell, { fontWeight: 700 })}>Week</th>
              <th style={Object.assign({}, cell, { fontWeight: 700, paddingRight: 0 })}>Year</th>
            </tr></thead>
            <tbody>
              {rows.map(function (r) {
                return (
                  <tr key={r.subject} data-testid={"lh-focus-row-" + r.subject} style={{ borderTop: "1px solid #EFE8DA" }}>
                    <td style={{ padding: "8px 6px 8px 0", fontWeight: 700 }}>{r.subject}</td>
                    <td style={cell}>{fmtMins(r.today)}</td>
                    <td style={cell}>{fmtMins(r.week)}</td>
                    <td style={Object.assign({}, cell, { paddingRight: 0 })}>{fmtMins(r.year)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── setup sheet ─────────────────────────────────────────────────────────────
function Setup(props) {
  // Opens with this child's choices from last time (minutes, which subjects
  // were off, brain breaks), in the child's subject order.
  var [rows, setRows] = useState(function () { return setupRows(props.subjects || [], prefsFor(props.kidId)); });
  var [breaks, setBreaks] = useState(function () { var p = prefsFor(props.kidId); return p ? p.breaks !== false : true; });
  function upd(i, patch) { setRows(function (p) { return p.map(function (r, j) { return j === i ? Object.assign({}, r, patch) : r; }); }); }
  // Reorder this block (shared moveItem); "Keep this order" also saves it as
  // the child's usual subject order when the block starts.
  var [keepOrder, setKeepOrder] = useState(true);
  function moveRow(i, dir) { setRows(function (p) { return moveItem(p, i, dir); }); }
  function dropRow(from, to) { setRows(function (p) { var a = p.findIndex(function (r) { return r.subject === from; }), b = p.findIndex(function (r) { return r.subject === to; }); if (a < 0 || b < 0) return p; var n = p.slice(); var m = n.splice(a, 1)[0]; n.splice(b, 0, m); return n; }); }
  var count = rows.filter(function (r) { return r.on; }).length;
  function Switch(p) {
    return (
      <button type="button" role="switch" aria-checked={p.on} aria-label={p.label} data-testid={p.testId} onClick={p.onToggle}
        style={{ flexShrink: 0, width: 56, minHeight: 44, border: "none", background: "transparent", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span aria-hidden="true" style={{ width: 48, height: 28, borderRadius: 14, background: p.on ? (p.color || TEAL) : "#CFC6B6", position: "relative", transition: "background .2s" }}>
          <span style={{ position: "absolute", top: 3, left: p.on ? 23 : 3, width: 22, height: 22, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.2)", transition: "left .2s" }} />
        </span>
      </button>
    );
  }
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 880, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div onClick={props.onClose} style={{ position: "absolute", inset: 0, background: "rgba(27,43,68,.4)" }} />
      <div role="dialog" aria-modal="true" aria-label="Start focus block" data-testid="focus-block-setup"
        style={{ position: "relative", background: CREAM, borderRadius: "20px 20px 0 0", maxHeight: "88dvh", overflowY: "auto", padding: "18px 16px calc(18px + env(safe-area-inset-bottom, 0px))", fontFamily: LATO, color: NAVY }}>
        <h2 style={{ margin: 0, fontFamily: PLAYFAIR, fontSize: 24, fontWeight: 700 }}>{firstName(props.kidName) + "'s focus block"}</h2>
        <div style={{ fontSize: 15, color: MUTED, margin: "4px 0 12px" }}>Pick the subjects and how long each one runs.</div>
        {rows.length === 0 && <div data-testid="focus-block-nosubjects" style={{ fontSize: 15, color: MUTED, padding: "8px 0 14px" }}>No subjects yet. Add them in Plan › Curriculum, then come back.</div>}
        <div style={{ background: "#fff", border: "1px solid #E7DFD0", borderRadius: 16, overflow: "hidden" }}>
          {rows.map(function (r, i) {
            return (
              <div key={r.subject} data-testid={"fb-row-" + i} {...(rows.length > 1 ? reorderRowProps("fb-setup", r.subject, dropRow) : {})} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 8px 8px 10px", borderTop: i ? "1px solid #EFE8DA" : "none", opacity: r.on ? 1 : 0.55, WebkitTouchCallout: "none", userSelect: "none" }}>
                {rows.length > 1 && <span style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
                  <button type="button" data-testid={"fb-up-" + i} aria-label={"Move " + r.subject + " up"} disabled={i === 0} onClick={function () { moveRow(i, -1); }} style={arrowBtn(i === 0)}>↑</button>
                  <button type="button" data-testid={"fb-down-" + i} aria-label={"Move " + r.subject + " down"} disabled={i === rows.length - 1} onClick={function () { moveRow(i, 1); }} style={arrowBtn(i === rows.length - 1)}>↓</button>
                </span>}
                <div style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700, overflowWrap: "anywhere" }}>{r.subject}</div>
                <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 14, color: MUTED }}>
                  <input type="number" inputMode="numeric" min={1} max={120} value={r.mins} disabled={!r.on} data-testid={"fb-mins-" + i} aria-label={r.subject + " minutes"}
                    onChange={function (e) { upd(i, { mins: e.target.value }); }} onBlur={function (e) { upd(i, { mins: clampMins(e.target.value) }); }}
                    style={{ width: 56, minHeight: 44, boxSizing: "border-box", border: "1.5px solid #E7DFD0", borderRadius: 10, textAlign: "center", fontFamily: LATO, fontSize: 16, color: NAVY, background: "#fff" }} />
                  min
                </label>
                <Switch on={r.on} label={"Include " + r.subject} testId={"fb-on-" + i} onToggle={function () { upd(i, { on: !r.on }); }} />
              </div>
            );
          })}
        </div>
        {rows.length > 1 && props.onSaveOrder && (
          <label data-testid="fb-keep-order" style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, marginTop: 8, fontSize: 15, color: NAVY, cursor: "pointer" }}>
            <input type="checkbox" checked={keepOrder} onChange={function (e) { setKeepOrder(e.target.checked); }} style={{ width: 22, height: 22, accentColor: TEAL }} />
            Keep this order (also changes {firstName(props.kidName)}'s usual order)
          </label>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 8, background: GOLD_BG, borderRadius: 16, padding: "8px 8px 8px 14px", marginTop: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Brain break between subjects</div>
            <div style={{ fontSize: 14, color: MUTED }}>{BREAK_MINS + " minutes to move, drink water, stretch."}</div>
          </div>
          <Switch on={breaks} label="Brain break between subjects" testId="fb-breaks" color={GOLD} onToggle={function () { setBreaks(!breaks); }} />
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button type="button" onClick={props.onClose} style={Object.assign({}, btn, { flex: 1, border: "1.5px solid " + NAVY, background: "transparent", color: NAVY })}>Cancel</button>
          <button type="button" data-testid="fb-go" disabled={count === 0}
            onClick={function () {
              audioReady(); focusKeepAwake().start();
              var chosen = rows.map(function (r) { return Object.assign({}, r, { mins: clampMins(r.mins) }); });
              savePrefs(props.kidId, chosen, breaks); // remembered for next time (synced)
              if (keepOrder && props.onSaveOrder) props.onSaveOrder(chosen.map(function (r) { return r.subject; }));
              props.onStart(buildSteps(chosen, breaks));
            }}
            style={Object.assign({}, btn, { flex: 2, border: "none", background: count ? TEAL : "#9DBFBA", color: "#fff", cursor: count ? "pointer" : "default" })}>Start</button>
        </div>
      </div>
    </div>
  );
}

// ── timer screen ────────────────────────────────────────────────────────────
function Ring(props) {
  var size = 260, stroke = 16, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  var frac = props.total > 0 ? Math.max(0, Math.min(1, props.left / props.total)) : 0;
  return (
    <svg viewBox={"0 0 " + size + " " + size} width="100%" style={{ maxWidth: size, display: "block" }} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(27,43,68,0.10)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={props.color} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform={"rotate(-90 " + size / 2 + " " + size / 2 + ")"} style={{ transition: "stroke-dashoffset .3s linear" }} />
    </svg>
  );
}

function Timer(props) {
  var kidId = props.kidId;
  var [run, setRunState] = useState(function () { return loadRun(kidId); });
  var [now, setNow] = useState(Date.now());
  var [logged, setLogged] = useState([]);
  var wakeRef = useRef(null);

  function setRun(r) { saveRun(kidId, r); setRunState(r); }
  function log(entry) {
    if (!entry) return;
    logMinutes(kidId, entry.subject, entry.mins);
    setLogged(function (p) { return p.concat([entry]); });
  }

  // Tick; re-read on return from a locked phone / background tab.
  useEffect(function () {
    var t = setInterval(function () { setNow(Date.now()); }, 250);
    function onVis() { if (document.visibilityState === "visible") { setRunState(loadRun(kidId)); setNow(Date.now()); } }
    document.addEventListener("visibilitychange", onVis);
    return function () { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [kidId]);

  // At zero: stop, chime once, wait for Done or 5 more minutes.
  useEffect(function () {
    if (run && reachedZero(run, now) && !run.timeUp) {
      setRun(markTimeUp(run));
      try { audioReady(); chime.work(); } catch { /* audio unavailable */ }
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the screen awake while the timer is open: Wake Lock, plus the
  // muted inline video on iPhone/iPad (src/lib/keepAwake.js). Started by the
  // Start / Resume tap; started again here (reopened app) and on any tap in
  // the timer, in case iOS wanted a gesture; stopped when the timer closes.
  useEffect(function () {
    try { wakeRef.current = focusKeepAwake(); wakeRef.current.start(); } catch { wakeRef.current = null; }
    return function () { try { if (wakeRef.current) wakeRef.current.stop(); } catch { /* ignore */ } };
  }, []);

  if (!run) return null;
  var st = currentStep(run);
  var isBreak = st && st.kind === "break";
  var left = leftMs(run, now);
  var paused = isPaused(run) && !run.timeUp;
  var color = isBreak ? GOLD : TEAL;
  var others = runningKids().filter(function (k) { return k !== kidId; });

  function onDone() { audioReady(); var r = finishStep(run, Date.now()); log(r.logged); setRun(r.run); }
  function onEnd() {
    var r = endBlock(run, Date.now());
    log(r.logged);
    saveRun(kidId, null);
    props.onClose(r.logged ? "Saved " + r.logged.mins + " min of " + r.logged.subject + "." : "Focus block ended.");
  }

  var screen = { position: "fixed", inset: 0, zIndex: 890, background: BG, color: NAVY, fontFamily: LATO, overflowY: "auto", WebkitOverflowScrolling: "touch" };
  var wrap = { maxWidth: 520, margin: "0 auto", padding: "calc(12px + env(safe-area-inset-top, 0px)) 16px calc(24px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 14 };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="fb-title" data-testid="focus-block-timer" style={screen}
      onPointerDown={function () { try { if (wakeRef.current && !wakeRef.current.playing()) wakeRef.current.start(); } catch { /* ignore */ } }}>
      <div style={wrap}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h1 id="fb-title" style={{ flex: 1, minWidth: 0, margin: 0, fontFamily: PLAYFAIR, fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>{firstName(run.kidName) + "'s school time"}</h1>
          <button type="button" data-testid="fb-hide" onClick={function () { props.onClose(""); }} aria-label="Hide timer (keeps running)"
            style={Object.assign({}, btn, { flexShrink: 0, padding: "0 14px", border: "1.5px solid rgba(27,43,68,0.25)", background: "transparent", color: NAVY, fontSize: 15 })}>Hide</button>
        </div>
        {others.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {others.map(function (k) {
              var o = loadRun(k);
              return <button key={k} type="button" data-testid={"fb-switch-" + k} onClick={function () { props.onSwitch(k); }}
                style={Object.assign({}, btn, { border: "none", background: "#fff", color: NAVY, fontSize: 15 })}>{"Switch to " + firstName(o && o.kidName)}</button>;
            })}
          </div>
        )}

        {run.finished ? (
          <section data-testid="fb-finished" style={{ background: "#fff", borderRadius: 20, padding: 20, textAlign: "center" }}>
            <div style={{ fontFamily: PLAYFAIR, fontSize: 28, fontWeight: 700 }}>All done!</div>
            <div style={{ fontSize: 16, color: MUTED, margin: "6px 0 14px" }}>
              {logged.length ? logged.map(function (l) { return l.mins + " min " + l.subject; }).join(" · ") + " saved to Records." : "Nice work today."}
            </div>
            <button type="button" data-testid="fb-close" onClick={function () { saveRun(kidId, null); props.onClose(""); }}
              style={Object.assign({}, btn, { border: "none", background: TEAL, color: "#fff" })}>Close</button>
          </section>
        ) : (
          <>
            <section style={{ position: "relative", display: "flex", justifyContent: "center", background: isBreak ? GOLD_BG : "transparent", borderRadius: 24, padding: isBreak ? "12px 0" : 0 }}>
              <Ring left={left} total={run.durMs} color={color} />
              <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "0 64px" }}>
                <div data-testid="fb-subject" style={{ fontFamily: PLAYFAIR, fontSize: 22, fontWeight: 700, lineHeight: 1.2, overflowWrap: "anywhere" }}>{st.subject}</div>
                <div data-testid="fb-clock" aria-live="off" style={{ fontSize: 48, fontWeight: 700, fontVariantNumeric: "tabular-nums", lineHeight: 1.1, margin: "4px 0" }}>{fmtClock(left)}</div>
                <div style={{ fontSize: 14, color: MUTED }}>{run.timeUp ? "time's up" : paused ? "paused" : "left"}</div>
              </div>
            </section>
            {isBreak
              ? <div data-testid="fb-break-line" style={{ textAlign: "center", fontFamily: PLAYFAIR, fontSize: 22, fontWeight: 700, color: "#86681F" }}>{BREAK_LINE}</div>
              : st.note ? <div data-testid="fb-note" style={{ textAlign: "center", fontSize: 17, lineHeight: 1.45, overflowWrap: "anywhere" }}>{st.note}</div> : null}

            {run.timeUp ? (
              <section data-testid="fb-timeup" role="alert" style={{ background: "#fff", borderRadius: 18, padding: 16, textAlign: "center" }}>
                <div style={{ fontFamily: PLAYFAIR, fontSize: 21, fontWeight: 700, marginBottom: 12 }}>Time's up. Done, or 5 more minutes?</div>
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <button type="button" data-testid="fb-timeup-done" onClick={onDone} style={Object.assign({}, btn, { border: "none", background: "linear-gradient(135deg,#DDBB70,#B08840)", color: NAVY })}>Done</button>
                  <button type="button" data-testid="fb-timeup-more" onClick={function () { setRun(addFive(run, Date.now())); }} style={Object.assign({}, btn, { border: "1.5px solid " + NAVY, background: "transparent", color: NAVY })}>5 more minutes</button>
                </div>
              </section>
            ) : (
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                <button type="button" data-testid="fb-pause" onClick={function () { setRun(paused ? resume(run, Date.now()) : pause(run, Date.now())); }}
                  style={Object.assign({}, btn, { minWidth: 110, border: "1.5px solid " + NAVY, background: "transparent", color: NAVY })}>{paused ? "Resume" : "Pause"}</button>
                <button type="button" data-testid="fb-plus5" onClick={function () { setRun(addFive(run, Date.now())); }}
                  style={Object.assign({}, btn, { border: "1.5px solid " + NAVY, background: "transparent", color: NAVY })}>+5 min</button>
                <button type="button" data-testid="fb-done" onClick={onDone}
                  style={Object.assign({}, btn, { minWidth: 96, border: "none", background: NAVY, color: "#fff" })}>Done</button>
              </div>
            )}

            <section aria-label="Up next" style={{ background: "#fff", borderRadius: 18, padding: "12px 14px" }}>
              <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: MUTED, marginBottom: 4 }}>Up next</div>
              {upNext(run, 3).length === 0 && <div style={{ fontSize: 15, color: MUTED, padding: "6px 0" }}>Last one. Almost there!</div>}
              {upNext(run, 3).map(function (s, i) {
                var b = s.kind === "break";
                var upcoming = run.steps.slice(run.idx + 1).filter(function (x) { return x.kind === "subject"; });
                var ui = b ? -1 : upcoming.findIndex(function (x) { return x.id === s.id; });
                var movable = !b && upcoming.length > 1;
                return (
                  <div key={s.id} data-testid={"fb-next-" + i} {...(movable ? reorderRowProps("fb-upnext", s.id, function (from, to) {
                    var cur = loadRun(kidId) || run; var seq = cur.steps.slice(cur.idx + 1).filter(function (x) { return x.kind === "subject"; });
                    var a = seq.findIndex(function (x) { return x.id === from; }), z = seq.findIndex(function (x) { return x.id === to; });
                    var r2 = cur; for (var k = a; k !== z && a >= 0 && z >= 0; k += (z > a ? 1 : -1)) r2 = moveUpNext(r2, from, z > a ? 1 : -1);
                    setRun(r2);
                  }) : {})} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", margin: "4px -6px 0", borderRadius: 12, background: b ? GOLD_BG : "transparent", color: b ? "#86681F" : NAVY }}>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700, overflowWrap: "anywhere" }}>{s.subject}</span>
                    <span style={{ fontSize: 15, fontVariantNumeric: "tabular-nums" }}>{s.mins + " min"}</span>
                    {movable && <span style={{ display: "flex", flexShrink: 0 }}>
                      <button type="button" data-testid={"fb-next-up-" + i} aria-label={"Move " + s.subject + " earlier"} disabled={ui === 0} onClick={function () { setRun(moveUpNext(run, s.id, -1)); }} style={arrowBtn(ui === 0)}>↑</button>
                      <button type="button" data-testid={"fb-next-down-" + i} aria-label={"Move " + s.subject + " later"} disabled={ui === upcoming.length - 1} onClick={function () { setRun(moveUpNext(run, s.id, 1)); }} style={arrowBtn(ui === upcoming.length - 1)}>↓</button>
                    </span>}
                  </div>
                );
              })}
            </section>

            <button type="button" data-testid="fb-end" onClick={onEnd}
              style={Object.assign({}, btn, { alignSelf: "center", border: "none", background: "transparent", color: MUTED, textDecoration: "underline", fontWeight: 600 })}>End block</button>
          </>
        )}
      </div>
    </div>
  );
}

// ── root mount ──────────────────────────────────────────────────────────────
export default function FocusBlockMount() {
  var ft = useFocusTools();
  var on = ft.flags.focusTimer;
  var [setup, setSetup] = useState(null);   // { kidId, kidName, subjects }
  var [openKid, setOpenKid] = useState(null);
  var [toast, setToast] = useState("");
  var reopened = useRef(false);

  // Reopening the app resumes a block that was running.
  useEffect(function () {
    if (!on || reopened.current) return;
    reopened.current = true;
    var k = runningKids()[0];
    if (k) setOpenKid(k);
  }, [on]);

  useEffect(function () {
    function onSetup(e) {
      var d = (e && e.detail) || {};
      if (!d.kidId) return;
      if (loadRun(d.kidId)) { setOpenKid(d.kidId); return; }
      setSetup({ kidId: d.kidId, kidName: d.kidName || "", subjects: Array.isArray(d.subjects) ? d.subjects : [], onSaveOrder: typeof d.onSaveOrder === "function" ? d.onSaveOrder : null });
    }
    function onRun() { /* a run changed elsewhere (other tab) — the Timer re-reads on tick */ }
    window.addEventListener(SETUP_EVENT, onSetup);
    window.addEventListener(RUN_EVENT, onRun);
    return function () { window.removeEventListener(SETUP_EVENT, onSetup); window.removeEventListener(RUN_EVENT, onRun); };
  }, []);

  useEffect(function () {
    if (!toast) return;
    var t = setTimeout(function () { setToast(""); }, 3000);
    return function () { clearTimeout(t); };
  }, [toast]);

  if (!on) return null;
  return (
    <>
      {setup && <Setup kidId={setup.kidId} kidName={setup.kidName} subjects={setup.subjects} onSaveOrder={setup.onSaveOrder} onClose={function () { setSetup(null); }}
        onStart={function (steps) {
          if (!steps.length) return;
          saveRun(setup.kidId, startRun(setup.kidId, setup.kidName, steps, Date.now()));
          setOpenKid(setup.kidId);
          setSetup(null);
        }} />}
      {openKid && <Timer key={openKid} kidId={openKid} onSwitch={function (k) { setOpenKid(k); }}
        onClose={function (msg) { setOpenKid(null); if (msg) setToast(msg); }} />}
      {toast && <div role="status" data-testid="fb-toast" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "calc(24px + env(safe-area-inset-bottom, 0px))", zIndex: 895, background: NAVY, color: CREAM, fontFamily: LATO, fontSize: 15, padding: "10px 16px", borderRadius: 20, maxWidth: "calc(100vw - 32px)", textAlign: "center" }}>{toast}</div>}
    </>
  );
}
