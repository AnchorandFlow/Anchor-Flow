// Loops icons: line SVG icons, shown whatever the emoji setting. Loops saved
// before this used emoji ids — they must keep showing a matching icon.
import { describe, it, expect } from "vitest";
import { LINE_ICONS, lineIconId, LOOP_EMOJI_TO_ICON } from "../../src/components/LineIcon.jsx";

describe("Loops line icons", function () {
  it("every old picker emoji maps to a line icon", function () {
    ["📚","📖","✏️","📐","🔬","🗺️","🎨","🎵","🏃","🌿","📝","⭐","🧩","💬","🔤","🧮"].forEach(function (e) {
      var id = lineIconId(e);
      expect(LINE_ICONS.some(function (i) { return i.id === id; }), e + " → " + id).toBe(true);
    });
    expect(lineIconId("📚")).toBe("book");
    expect(lineIconId("🧮")).toBe("calculator");
    expect(LOOP_EMOJI_TO_ICON["💬"]).toBe("microphone");
  });
  it("new ids pass through; unknown or missing fall back to star", function () {
    expect(lineIconId("flask")).toBe("flask");
    expect(lineIconId("🦄")).toBe("star");
    expect(lineIconId(undefined)).toBe("star");
  });
  it("every icon has a label for screen readers", function () {
    LINE_ICONS.forEach(function (i) { expect(i.label, i.id).toBeTruthy(); });
  });
});
