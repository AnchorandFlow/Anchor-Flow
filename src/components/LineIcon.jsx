// src/components/LineIcon.jsx — simple line icons (24×24, stroke = currentColor)
// for icon pickers. Unlike emoji they always show, whatever the
// "Show emojis" setting (EmojiScope strips emoji text, not SVG).
// Lighthouse Loops store the icon as a string: new loops save these ids;
// loops saved earlier hold an emoji, mapped by LOOP_EMOJI_TO_ICON.

var P = {
  book: "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5M8 7h8M8 11h6",
  pencil: "M15.2 4.8l4 4L8.5 19.5H4.5v-4zM13 7l4 4",
  calculator: "M6 2.5h12a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5zM7.5 5.5h9v4h-9zM8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01",
  globe: "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zM2.5 12h19M12 2.5c2.6 2.7 3.9 5.9 3.9 9.5s-1.3 6.8-3.9 9.5c-2.6-2.7-3.9-5.9-3.9-9.5s1.3-6.8 3.9-9.5z",
  music: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  palette: "M12 2.5a9.5 9.5 0 0 0 0 19c1.4 0 2-1 2-2 0-.6-.3-1-.6-1.4-.3-.4-.6-.8-.6-1.4 0-1.1.9-1.7 2-1.7H17a4.5 4.5 0 0 0 4.5-4.5C21.5 6 17.3 2.5 12 2.5zM7 11h.01M9.5 7h.01M14.5 7h.01M17 11h.01",
  flask: "M9 2.5h6M10 2.5v6.2L4.6 18.6A2 2 0 0 0 6.4 21.5h11.2a2 2 0 0 0 1.8-2.9L14 8.7V2.5M7 14.5h10",
  leaf: "M5 19C5 10 10 4.5 20 4c-.5 10-6 15-15 15zM5 19l8-8",
  sun: "M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 1.5v2.5M12 20v2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M1.5 12H4M20 12h2.5M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8",
  moon: "M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z",
  heart: "M12 20.5S3 15 3 8.8A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 9 2.4C21 15 12 20.5 12 20.5z",
  star: "M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z",
  puzzle: "M10 3.5a2 2 0 0 1 4 0V5h4a1 1 0 0 1 1 1v4h-1.5a2 2 0 0 0 0 4H19v4a1 1 0 0 1-1 1h-4v-1.5a2 2 0 0 0-4 0V19H6a1 1 0 0 1-1-1v-4h1.5a2 2 0 0 0 0-4H5V6a1 1 0 0 1 1-1h4z",
  running: "M14.5 3.5a1.8 1.8 0 1 0 0 .01M8 21l3-6 3 2.5V22M11 15l1.5-5.5M12.5 9.5L9 11v3.5M12.5 9.5l3 2.5h3.5M12.5 9.5L16 7",
  microphone: "M12 2.5a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0v-6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v4M8.5 21.5h7",
};

export var LINE_ICONS = [
  { id: "book", label: "Book" }, { id: "pencil", label: "Pencil" }, { id: "calculator", label: "Calculator" },
  { id: "globe", label: "Globe" }, { id: "music", label: "Music" }, { id: "palette", label: "Art palette" },
  { id: "flask", label: "Flask" }, { id: "leaf", label: "Leaf" }, { id: "sun", label: "Sun" }, { id: "moon", label: "Moon" },
  { id: "heart", label: "Heart" }, { id: "star", label: "Star" }, { id: "puzzle", label: "Puzzle" },
  { id: "running", label: "Running person" }, { id: "microphone", label: "Microphone" },
];

// Emoji icons saved on Loops before the switch → their line icon.
export var LOOP_EMOJI_TO_ICON = {
  "📚": "book", "📖": "book", "🔤": "book", "✏️": "pencil", "✏": "pencil", "📝": "pencil", "📐": "calculator", "🧮": "calculator",
  "🔬": "flask", "🗺️": "globe", "🗺": "globe", "🎨": "palette", "🎵": "music", "🏃": "running", "🌿": "leaf",
  "⭐": "star", "🧩": "puzzle", "💬": "microphone",
};

// Any saved value (new id or old emoji) → a line icon id. Unknown → star.
export function lineIconId(value) {
  if (value && P[value]) return value;
  if (value && LOOP_EMOJI_TO_ICON[value]) return LOOP_EMOJI_TO_ICON[value];
  return "star";
}

export default function LineIcon(props) {
  var id = lineIconId(props.name);
  var size = props.size || 20;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={props.strokeWidth || 1.8}
      strokeLinecap="round" strokeLinejoin="round" role={props.title ? "img" : undefined} aria-label={props.title || undefined}
      aria-hidden={props.title ? undefined : "true"} data-line-icon={id} style={Object.assign({ display: "block", flexShrink: 0 }, props.style || {})}>
      <path d={P[id]} />
    </svg>
  );
}
