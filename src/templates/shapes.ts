import type { PaletteSwatch } from "../types.js";

/**
 * Flat geometric shape art drawn in code in the slide's own palette.
 *
 * Used by the "Revibe Shapes" edition (`visuals.mode === "shape_object"`):
 * thick dark outlines, flat colour fills drawn from the slide's palette swatch,
 * and a soft ground shadow — fast, offline, and free of any image model call.
 */

export const SHAPE_IDS = [
  "ball_card",
  "calendar",
  "pie_chart",
  "paper_plane",
  "megaphone",
  "clipboard",
  "lightbulb",
  "rocket",
  "clock",
  "trophy",
  "chat_bubbles",
  "target",
  "compass",
  "shield",
  "flame",
  "open_book",
  "mountain",
  "bar_chart",
  "hourglass",
  "magnifier",
  "puzzle",
  "microphone",
  "scales",
  "key",
] as const;

export type ShapeId = (typeof SHAPE_IDS)[number];

interface ShapeColors {
  primary: string;
  surface: string;
  surfaceInk: string;
  outline: string;
  highlight: string;
}

interface ShapeSpec {
  id: ShapeId;
  keywords: readonly string[];
  draw: (c: ShapeColors) => string;
}

function hashText(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function colorsFor(swatch?: PaletteSwatch): ShapeColors {
  const primary = swatch?.accent ?? "#FF4D2E";
  const surface = swatch?.card_bg ?? "#FFFFFF";
  const surfaceInk = swatch?.card_ink ?? "#111317";
  const outline = swatch?.ink === "#FFFFFF" ? "#151821" : (swatch?.ink ?? "#14161A");
  return {
    primary,
    surface,
    surfaceInk,
    outline,
    highlight: "#FFFFFF",
  };
}

const STROKE = (c: ShapeColors, w = 10) =>
  `stroke="${c.outline}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

const LINE_ON_GROUND = (c: ShapeColors, w = 11) =>
  `stroke="${c.surface}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

const SHAPES: readonly ShapeSpec[] = [
  {
    id: "ball_card",
    keywords: ["ball", "card", "shape", "geometric", "abstract", "minimal", "poster", "flyer"],
    draw: (c) => `
      <circle cx="-30" cy="-6" r="124" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="-68" cy="-50" r="30" fill="${c.highlight}" opacity="0.55"/>
      <rect x="18" y="-114" width="128" height="224" rx="28" fill="${c.surface}" ${STROKE(c)}/>
      <circle cx="82" cy="-30" r="28" fill="${c.surfaceInk}"/>
      <rect x="48" y="30" width="68" height="44" rx="10" fill="${c.primary}"/>`,
  },
  {
    id: "calendar",
    keywords: ["calendar", "schedule", "daily", "day", "week", "month", "date", "habit", "post", "posting", "consistent"],
    draw: (c) => `
      <rect x="-132" y="-102" width="264" height="236" rx="28" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M-132 -34 L-132 -74 Q-132 -102 -104 -102 L104 -102 Q132 -102 132 -74 L132 -34 Z" fill="${c.primary}" ${STROKE(c)}/>
      <rect x="-80" y="-134" width="28" height="60" rx="14" fill="${c.surfaceInk}" ${STROKE(c, 9)}/>
      <rect x="52" y="-134" width="28" height="60" rx="14" fill="${c.surfaceInk}" ${STROKE(c, 9)}/>
      <rect x="-94" y="0" width="44" height="40" rx="8" fill="${c.surfaceInk}" opacity="0.28"/>
      <rect x="-22" y="0" width="44" height="40" rx="8" fill="${c.primary}" ${STROKE(c, 7)}/>
      <rect x="50" y="0" width="44" height="40" rx="8" fill="${c.surfaceInk}" opacity="0.28"/>
      <rect x="-94" y="62" width="44" height="40" rx="8" fill="${c.surfaceInk}" opacity="0.28"/>
      <rect x="-22" y="62" width="44" height="40" rx="8" fill="${c.surfaceInk}" opacity="0.28"/>
      <rect x="50" y="62" width="44" height="40" rx="8" fill="${c.surfaceInk}" opacity="0.28"/>`,
  },
  {
    id: "pie_chart",
    keywords: ["pie", "chart", "percent", "percentage", "ratio", "slice", "share", "shares", "save", "saves", "metric", "data", "split", "analytics"],
    draw: (c) => `
      <path d="M-14 14 L-14 -120 A134 134 0 1 0 120 14 Z" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M-14 14 L-108 108 A134 134 0 0 0 120 14 Z" fill="${c.surfaceInk}" opacity="0.18"/>
      <path d="M-14 14 L-14 -120 A134 134 0 1 0 120 14 Z" fill="none" ${STROKE(c)}/>
      <path d="M16 -14 L16 -140 A126 126 0 0 1 142 -14 Z" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="62" cy="-68" r="14" fill="${c.highlight}" opacity="0.55"/>`,
  },
  {
    id: "paper_plane",
    keywords: ["plane", "paper", "send", "fly", "flight", "message", "email", "newsletter", "reach", "ship", "deliver", "clarity", "clear", "idea"],
    draw: (c) => `
      <path d="M-158 122 Q-108 126 -76 92" fill="none" ${LINE_ON_GROUND(c, 11)} stroke-dasharray="16 18"/>
      <polygon points="-136,-4 144,-118 52,106 -20,42" fill="${c.surface}" ${STROKE(c)}/>
      <polygon points="144,-118 -20,42 -52,96 -56,20" fill="${c.primary}" ${STROKE(c)}/>
      <line x1="144" y1="-118" x2="-20" y2="42" ${STROKE(c)}/>`,
  },
  {
    id: "megaphone",
    keywords: ["megaphone", "bullhorn", "announce", "voice", "hook", "loud", "shout", "broadcast", "audience", "attention", "headline", "promote", "marketing"],
    draw: (c) => `
      <g transform="rotate(-12)">
        <rect x="-86" y="18" width="42" height="96" rx="16" transform="rotate(14 -65 66)" fill="${c.surface}" ${STROKE(c)}/>
        <polygon points="-116,-36 68,-112 68,82 -116,18" fill="${c.primary}" ${STROKE(c)}/>
        <rect x="-134" y="-44" width="42" height="72" rx="16" fill="${c.surface}" ${STROKE(c)}/>
        <ellipse cx="68" cy="-15" rx="24" ry="97" fill="${c.surface}" ${STROKE(c)}/>
        <ellipse cx="68" cy="-15" rx="10" ry="44" fill="${c.surfaceInk}"/>
        <path d="M114 -58 Q144 -15 114 28" fill="none" ${LINE_ON_GROUND(c, 12)}/>
        <path d="M142 -86 Q182 -15 142 56" fill="none" ${LINE_ON_GROUND(c, 12)}/>
      </g>`,
  },
  {
    id: "clipboard",
    keywords: ["clipboard", "checklist", "list", "check", "step", "steps", "task", "audit", "plan", "guide", "rule", "rules", "note", "notes", "work"],
    draw: (c) => `
      <rect x="-112" y="-114" width="224" height="260" rx="28" fill="${c.surface}" ${STROKE(c)}/>
      <rect x="-54" y="-140" width="108" height="46" rx="16" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="0" cy="-117" r="10" fill="${c.outline}"/>
      <line x1="-68" y1="-38" x2="68" y2="-38" stroke="${c.surfaceInk}" stroke-width="12" stroke-linecap="round"/>
      <line x1="-68" y1="8" x2="48" y2="8" stroke="${c.surfaceInk}" stroke-width="12" stroke-linecap="round"/>
      <line x1="-68" y1="54" x2="22" y2="54" stroke="${c.surfaceInk}" stroke-width="12" stroke-linecap="round"/>
      <circle cx="72" cy="80" r="54" fill="${c.primary}" ${STROKE(c)}/>
      <polyline points="48,80 66,98 98,62" fill="none" stroke="${c.highlight}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: "lightbulb",
    keywords: ["bulb", "lightbulb", "light", "insight", "eureka", "spark", "think", "brain", "creative", "invent", "concept", "bright"],
    draw: (c) => `
      <line x1="0" y1="-168" x2="0" y2="-136" ${LINE_ON_GROUND(c, 12)}/>
      <line x1="-126" y1="-106" x2="-100" y2="-84" ${LINE_ON_GROUND(c, 12)}/>
      <line x1="126" y1="-106" x2="100" y2="-84" ${LINE_ON_GROUND(c, 12)}/>
      <line x1="-150" y1="-10" x2="-118" y2="-10" ${LINE_ON_GROUND(c, 12)}/>
      <line x1="150" y1="-10" x2="118" y2="-10" ${LINE_ON_GROUND(c, 12)}/>
      <path d="M-86 -18 A88 88 0 1 1 86 -18 C80 24 52 44 48 74 L-48 74 C-52 44 -80 24 -86 -18 Z" fill="${c.primary}" ${STROKE(c)}/>
      <path d="M-36 -50 A44 44 0 0 1 12 -74" fill="none" stroke="${c.highlight}" stroke-width="10" stroke-linecap="round" opacity="0.75"/>
      <rect x="-46" y="74" width="92" height="34" rx="10" fill="${c.surface}" ${STROKE(c)}/>
      <rect x="-34" y="108" width="68" height="30" rx="12" fill="${c.surface}" ${STROKE(c)}/>`,
  },
  {
    id: "rocket",
    keywords: ["rocket", "launch", "growth", "grow", "fast", "speed", "scale", "startup", "boost", "takeoff", "ship", "momentum"],
    draw: (c) => `
      <g transform="rotate(32)">
        <path d="M-32 82 L0 156 L32 82 Z" fill="${c.primary}" ${STROKE(c, 9)}/>
        <path d="M-54 24 L-104 88 L-48 76 Z" fill="${c.primary}" ${STROKE(c)}/>
        <path d="M54 24 L104 88 L48 76 Z" fill="${c.primary}" ${STROKE(c)}/>
        <path d="M0 -152 C56 -96 64 -18 54 84 L-54 84 C-64 -18 -56 -96 0 -152 Z" fill="${c.surface}" ${STROKE(c)}/>
        <path d="M-36 -92 Q0 -116 36 -92 L0 -152 Z" fill="${c.primary}" ${STROKE(c)}/>
        <circle cx="0" cy="-16" r="30" fill="${c.primary}" ${STROKE(c)}/>
        <circle cx="-9" cy="-25" r="9" fill="${c.highlight}" opacity="0.65"/>
      </g>`,
  },
  {
    id: "clock",
    keywords: ["clock", "time", "hour", "minute", "deadline", "alarm", "morning", "early", "late", "speed", "wait"],
    draw: (c) => `
      <line x1="-76" y1="104" x2="-102" y2="140" ${LINE_ON_GROUND(c, 13)}/>
      <line x1="76" y1="104" x2="102" y2="140" ${LINE_ON_GROUND(c, 13)}/>
      <circle cx="-92" cy="-102" r="38" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="92" cy="-102" r="38" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="0" cy="4" r="126" fill="${c.surface}" ${STROKE(c)}/>
      <circle cx="0" cy="4" r="94" fill="none" stroke="${c.surfaceInk}" stroke-width="6" opacity="0.22"/>
      <line x1="0" y1="4" x2="0" y2="-62" stroke="${c.surfaceInk}" stroke-width="12" stroke-linecap="round"/>
      <line x1="0" y1="4" x2="54" y2="28" stroke="${c.primary}" stroke-width="12" stroke-linecap="round"/>
      <circle cx="0" cy="4" r="16" fill="${c.primary}" ${STROKE(c, 8)}/>`,
  },
  {
    id: "trophy",
    keywords: ["trophy", "win", "winner", "award", "best", "top", "prize", "champion", "mastery", "result", "results", "success"],
    draw: (c) => `
      <path d="M-86 -90 C-146 -90 -146 6 -72 16" fill="none" ${LINE_ON_GROUND(c, 13)}/>
      <path d="M86 -90 C146 -90 146 6 72 16" fill="none" ${LINE_ON_GROUND(c, 13)}/>
      <path d="M-86 -124 L86 -124 L72 6 C66 56 38 78 0 78 C-38 78 -66 56 -72 6 Z" fill="${c.primary}" ${STROKE(c)}/>
      <rect x="-20" y="76" width="40" height="44" fill="${c.surface}" ${STROKE(c)}/>
      <rect x="-76" y="114" width="152" height="32" rx="12" fill="${c.surface}" ${STROKE(c)}/>
      <polygon points="0,-78 13,-46 48,-44 21,-22 30,12 0,-7 -30,12 -21,-22 -48,-44 -13,-46" fill="${c.surface}" ${STROKE(c, 8)}/>`,
  },
  {
    id: "chat_bubbles",
    keywords: ["chat", "speech", "talk", "reply", "comment", "comments", "conversation", "question", "feedback", "community", "social", "dm", "dialogue"],
    draw: (c) => `
      <path d="M-10 -116 L122 -116 Q152 -116 152 -86 L152 0 Q152 30 122 30 L84 30 L98 68 L46 30 L-10 30 Q-40 30 -40 0 L-40 -86 Q-40 -116 -10 -116 Z" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M-124 -30 L34 -30 Q64 -30 64 0 L64 88 Q64 118 34 118 L-56 118 L-106 154 L-92 118 L-124 118 Q-154 118 -154 88 L-154 0 Q-154 -30 -124 -30 Z" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="-90" cy="44" r="14" fill="${c.highlight}"/>
      <circle cx="-45" cy="44" r="14" fill="${c.highlight}"/>
      <circle cx="0" cy="44" r="14" fill="${c.highlight}"/>`,
  },
  {
    id: "target",
    keywords: ["target", "goal", "goals", "focus", "niche", "aim", "bullseye", "hit", "precision", "audience", "position", "point"],
    draw: (c) => `
      <circle cx="-12" cy="14" r="130" fill="${c.surface}" ${STROKE(c)}/>
      <circle cx="-12" cy="14" r="88" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="-12" cy="14" r="44" fill="${c.surface}" ${STROKE(c)}/>
      <circle cx="-12" cy="14" r="16" fill="${c.primary}"/>
      <line x1="-12" y1="14" x2="124" y2="-122" ${STROKE(c, 12)}/>
      <polygon points="88,-130 142,-140 132,-86 106,-112" fill="${c.primary}" ${STROKE(c, 8)}/>`,
  },
  {
    id: "compass",
    keywords: ["compass", "direction", "navigate", "map", "path", "strategy", "lead", "north", "journey", "explore", "find"],
    draw: (c) => `
      <circle cx="0" cy="-132" r="22" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="0" cy="12" r="128" fill="${c.surface}" ${STROKE(c)}/>
      <line x1="0" y1="-94" x2="0" y2="-74" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <line x1="0" y1="98" x2="0" y2="118" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <line x1="-106" y1="12" x2="-86" y2="12" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <line x1="86" y1="12" x2="106" y2="12" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <polygon points="62,-50 22,34 -22,-10" fill="${c.primary}" ${STROKE(c, 9)}/>
      <polygon points="-62,74 22,34 -22,-10" fill="${c.surfaceInk}" ${STROKE(c, 9)}/>
      <circle cx="0" cy="12" r="14" fill="${c.surface}" ${STROKE(c, 7)}/>`,
  },
  {
    id: "shield",
    keywords: ["shield", "safe", "safety", "protect", "trust", "proof", "guard", "security", "boundary", "strong", "defend"],
    draw: (c) => `
      <path d="M0 -134 L118 -92 L110 12 C102 86 54 130 0 152 C-54 130 -102 86 -110 12 L-118 -92 Z" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M0 -100 L84 -68 L78 8 C72 64 38 98 0 116 C-38 98 -72 64 -78 8 L-84 -68 Z" fill="${c.primary}" ${STROKE(c, 8)}/>
      <polyline points="-38,10 -8,40 46,-22" fill="none" stroke="${c.highlight}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: "flame",
    keywords: ["flame", "fire", "hot", "heat", "passion", "streak", "energy", "burn", "spicy", "urgent", "bold"],
    draw: (c) => `
      <path d="M8 -148 C74 -88 114 -30 106 42 C98 110 54 150 0 150 C-62 150 -110 102 -106 32 C-102 -24 -62 -60 -42 -92 C-38 -60 -20 -42 -12 -42 C-18 -84 -8 -120 8 -148 Z" fill="${c.primary}" ${STROKE(c)}/>
      <path d="M4 -20 C36 12 54 44 48 84 C44 118 22 136 0 136 C-28 136 -50 112 -48 78 C-46 46 -22 20 4 -20 Z" fill="${c.surface}" ${STROKE(c, 9)}/>
      <circle cx="-94" cy="-90" r="14" fill="${c.surface}" ${STROKE(c, 7)}/>
      <circle cx="96" cy="-72" r="12" fill="${c.primary}" ${STROKE(c, 7)}/>`,
  },
  {
    id: "open_book",
    keywords: ["book", "read", "reading", "story", "stories", "lesson", "learn", "playbook", "chapter", "write", "script", "study", "knowledge"],
    draw: (c) => `
      <path d="M0 -76 C-42 -104 -106 -104 -148 -80 L-148 106 C-106 84 -42 84 0 112 Z" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M0 -76 C42 -104 106 -104 148 -80 L148 106 C106 84 42 84 0 112 Z" fill="${c.surface}" ${STROKE(c)}/>
      <line x1="-112" y1="-36" x2="-34" y2="-32" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <line x1="-112" y1="2" x2="-34" y2="6" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <line x1="-112" y1="40" x2="-46" y2="44" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <line x1="34" y1="-32" x2="112" y2="-36" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <line x1="34" y1="6" x2="112" y2="2" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round"/>
      <polygon points="56,-90 98,-90 98,26 77,6 56,26" fill="${c.primary}" ${STROKE(c, 8)}/>`,
  },
  {
    id: "mountain",
    keywords: ["mountain", "peak", "summit", "climb", "hard", "challenge", "milestone", "vision", "ambition", "journey", "high"],
    draw: (c) => `
      <line x1="-18" y1="-156" x2="-18" y2="-78" ${LINE_ON_GROUND(c, 11)}/>
      <polygon points="-18,-154 58,-128 -18,-100" fill="${c.primary}" ${STROKE(c, 9)}/>
      <polygon points="64,-38 162,130 -34,130" fill="${c.surface}" ${STROKE(c)}/>
      <polygon points="-18,-94 110,130 -160,130" fill="${c.primary}" ${STROKE(c)}/>
      <polygon points="-18,-94 20,-28 -4,-12 -22,-30 -50,-18" fill="${c.surface}" ${STROKE(c, 8)}/>`,
  },
  {
    id: "bar_chart",
    keywords: ["bar", "bars", "graph", "trend", "revenue", "money", "sales", "compound", "compounding", "progress", "increase", "numbers"],
    draw: (c) => `
      <rect x="-126" y="34" width="64" height="96" rx="14" fill="${c.surface}" ${STROKE(c)}/>
      <rect x="-32" y="-20" width="64" height="150" rx="14" fill="${c.surface}" ${STROKE(c)}/>
      <rect x="62" y="-82" width="64" height="212" rx="14" fill="${c.primary}" ${STROKE(c)}/>
      <line x1="-150" y1="132" x2="150" y2="132" ${LINE_ON_GROUND(c, 12)}/>
      <polyline points="-112,-28 -18,-82 46,-126" fill="none" ${LINE_ON_GROUND(c, 11)}/>
      <polyline points="12,-130 50,-128 42,-90" fill="none" ${LINE_ON_GROUND(c, 11)}/>`,
  },
  {
    id: "hourglass",
    keywords: ["hourglass", "patience", "sand", "waiting", "slow", "long", "years", "runway", "urgency", "short"],
    draw: (c) => `
      <path d="M-84 -112 L84 -112 C84 -38 26 -10 14 6 C26 22 84 50 84 124 L-84 124 C-84 50 -26 22 -14 6 C-26 -10 -84 -38 -84 -112 Z" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M-54 -80 L54 -80 C44 -44 16 -24 0 -12 C-16 -24 -44 -44 -54 -80 Z" fill="${c.primary}" ${STROKE(c, 7)}/>
      <path d="M-58 116 C-42 70 -18 56 0 56 C18 56 42 70 58 116 Z" fill="${c.primary}" ${STROKE(c, 7)}/>
      <line x1="0" y1="-2" x2="0" y2="56" stroke="${c.primary}" stroke-width="8" stroke-linecap="round" stroke-dasharray="10 12"/>
      <rect x="-106" y="-136" width="212" height="28" rx="14" fill="${c.primary}" ${STROKE(c)}/>
      <rect x="-106" y="120" width="212" height="28" rx="14" fill="${c.primary}" ${STROKE(c)}/>`,
  },
  {
    id: "magnifier",
    keywords: ["search", "find", "research", "look", "inspect", "detail", "lens", "clue", "discover", "study", "examine", "spot"],
    draw: (c) => `
      <line x1="44" y1="46" x2="128" y2="130" ${STROKE(c, 34)}/>
      <line x1="44" y1="46" x2="128" y2="130" stroke="${c.primary}" stroke-width="16" stroke-linecap="round"/>
      <circle cx="-26" cy="-22" r="108" fill="${c.primary}" ${STROKE(c)}/>
      <circle cx="-26" cy="-22" r="74" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M-66 -50 A48 48 0 0 1 -14 -68" fill="none" stroke="${c.surfaceInk}" stroke-width="10" stroke-linecap="round" opacity="0.45"/>
      <circle cx="-8" cy="-4" r="16" fill="${c.primary}"/>`,
  },
  {
    id: "puzzle",
    keywords: ["puzzle", "fit", "piece", "system", "team", "solve", "connect", "build", "framework", "structure", "part"],
    draw: (c) => `
      <path d="M-128 -102 L-12 -102 L-12 -60 A26 26 0 1 1 -12 -8 L-12 22 L-128 22 Z" fill="${c.primary}" ${STROKE(c)}/>
      <path d="M-12 -102 L124 -102 L124 22 L84 22 A26 26 0 1 1 32 22 L-12 22 L-12 -8 A26 26 0 1 0 -12 -60 Z" fill="${c.surface}" ${STROKE(c)}/>
      <path d="M-12 22 L32 22 A26 26 0 1 0 84 22 L124 22 L124 132 L-12 132 Z" fill="${c.primary}" ${STROKE(c)}/>`,
  },
  {
    id: "microphone",
    keywords: ["mic", "microphone", "podcast", "speak", "speaker", "stage", "talk", "audio", "interview", "record", "sermon", "speech"],
    draw: (c) => `
      <rect x="-56" y="-138" width="112" height="164" rx="56" fill="${c.primary}" ${STROKE(c)}/>
      <line x1="-26" y1="-92" x2="26" y2="-92" stroke="${c.highlight}" stroke-width="10" stroke-linecap="round"/>
      <line x1="-32" y1="-56" x2="32" y2="-56" stroke="${c.highlight}" stroke-width="10" stroke-linecap="round"/>
      <line x1="-26" y1="-20" x2="26" y2="-20" stroke="${c.highlight}" stroke-width="10" stroke-linecap="round"/>
      <path d="M-88 -30 C-88 36 -48 68 0 68 C48 68 88 36 88 -30" fill="none" ${LINE_ON_GROUND(c, 13)}/>
      <line x1="0" y1="68" x2="0" y2="128" ${LINE_ON_GROUND(c, 13)}/>
      <rect x="-66" y="122" width="132" height="28" rx="14" fill="${c.surface}" ${STROKE(c)}/>`,
  },
  {
    id: "scales",
    keywords: ["scale", "scales", "balance", "compare", "comparison", "tradeoff", "vs", "versus", "choice", "decide", "fair", "weigh", "judge"],
    draw: (c) => `
      <line x1="0" y1="-110" x2="0" y2="126" ${LINE_ON_GROUND(c, 13)}/>
      <rect x="-72" y="120" width="144" height="28" rx="14" fill="${c.surface}" ${STROKE(c)}/>
      <line x1="-118" y1="-80" x2="118" y2="-52" ${LINE_ON_GROUND(c, 13)}/>
      <circle cx="0" cy="-66" r="18" fill="${c.primary}" ${STROKE(c, 9)}/>
      <line x1="-108" y1="-78" x2="-142" y2="22" ${LINE_ON_GROUND(c, 8)}/>
      <line x1="-108" y1="-78" x2="-74" y2="22" ${LINE_ON_GROUND(c, 8)}/>
      <path d="M-156 22 L-60 22 A48 48 0 0 1 -156 22 Z" fill="${c.primary}" ${STROKE(c, 9)}/>
      <line x1="108" y1="-54" x2="74" y2="46" ${LINE_ON_GROUND(c, 8)}/>
      <line x1="108" y1="-54" x2="142" y2="46" ${LINE_ON_GROUND(c, 8)}/>
      <path d="M60 46 L156 46 A48 48 0 0 1 60 46 Z" fill="${c.surface}" ${STROKE(c, 9)}/>`,
  },
  {
    id: "key",
    keywords: ["key", "unlock", "secret", "access", "door", "open", "solution", "answer", "code", "password", "leverage"],
    draw: (c) => `
      <g transform="rotate(-24)">
        <rect x="-26" y="-22" width="174" height="44" rx="16" fill="${c.surface}" ${STROKE(c)}/>
        <rect x="64" y="18" width="28" height="48" rx="8" fill="${c.surface}" ${STROKE(c)}/>
        <rect x="108" y="18" width="28" height="64" rx="8" fill="${c.primary}" ${STROKE(c)}/>
        <circle cx="-78" cy="0" r="76" fill="${c.primary}" ${STROKE(c)}/>
        <circle cx="-78" cy="0" r="30" fill="${c.surface}" ${STROKE(c)}/>
      </g>`,
  },
];

const SHAPE_BY_ID = new Map<ShapeId, ShapeSpec>(SHAPES.map((s) => [s.id, s]));

/** Picks the best-fitting shape id from a key or brief, with a deterministic fallback. */
export function resolveShapeId(briefOrId: string): ShapeId {
  const raw = briefOrId.trim().toLowerCase();
  if (!raw) return SHAPE_IDS[0];

  const slug = raw.replace(/[\s-]+/g, "_");
  if (SHAPE_BY_ID.has(slug as ShapeId)) return slug as ShapeId;

  const words = raw.split(/[^a-z0-9]+/).filter(Boolean);
  const wordSet = new Set(words);

  let best: ShapeId | null = null;
  let bestScore = 0;
  for (const spec of SHAPES) {
    let score = 0;
    if (raw.includes(spec.id.replace(/_/g, " "))) score += 4;
    for (const kw of spec.keywords) {
      if (wordSet.has(kw)) score += 2;
      else if (kw.length >= 4 && raw.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = spec.id;
    }
  }
  if (best) return best;

  return SHAPE_IDS[hashText(raw) % SHAPE_IDS.length]!;
}

/** Returns the next distinct shape id in the library (used by "Make a new image"). */
export function nextShapeId(current: ShapeId): ShapeId {
  const idx = SHAPE_IDS.indexOf(current);
  return SHAPE_IDS[(idx + 1) % SHAPE_IDS.length]!;
}

/**
 * Renders one flat shape illustration as a self-contained SVG data URI in the
 * slide's palette swatch.
 */
export function renderShapeDataUri(briefOrId: string, swatch?: PaletteSwatch): string {
  const id = resolveShapeId(briefOrId);
  const spec = SHAPE_BY_ID.get(id) ?? SHAPES[0]!;
  const colors = colorsFor(swatch);
  const tilt = ((hashText(id) >> 3) % 9) - 4;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 500" width="520" height="500">` +
    `<g transform="translate(260 264) scale(1.14) rotate(${tilt})">${spec.draw(colors)}</g>` +
    `</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}
