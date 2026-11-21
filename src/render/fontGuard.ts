import type { FontFace } from "../types.js";

/**
 * The font guard. It finds text that renders in a fallback font.
 *
 * `document.fonts.ready` only says that loading has stopped. It does not say
 * that a font loaded. A missing or misnamed font renders in the system font,
 * and the page gives no error. This guard makes that failure visible.
 */

export interface FontProblem {
  /** The auto-fit slot, or "(declared)" for a face listed in schema.json. */
  slot: string;
  family: string;
  /** For example "600 normal". */
  face: string;
  level: "error" | "warn";
  reason: string;
}

/** Generic CSS families. They always resolve, so the guard skips them. */
const GENERIC = [
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "math",
  "emoji",
  "fangsong",
  "-apple-system",
  "blinkmacsystemfont",
];

/**
 * Builds the in-page source. It is a string, not a function, for the reason
 * given in autofit.ts: the bundler adds helpers that do not exist in the page.
 *
 * The checks:
 *
 * 1. Each face declared in schema.json. The guard asks the browser to load it,
 *    then requires a loaded face with the same family, weight and style, and
 *    `document.fonts.check()` to be true.
 * 2. Each visible auto-fit box. The guard reads the computed font of the text
 *    element (the box's one child), takes the first family in the stack, and
 *    requires that family to be available:
 *    - a family with an @font-face must have a loaded face for that weight
 *      and style. An italic that the browser synthesizes is an error too.
 *    - a declared family with no @font-face means the file was not embedded.
 *    - any other family is a system font. A width test finds out whether it
 *      is installed. A missing system font is a warning, because it depends
 *      on the machine and not on the template.
 */
export function fontGuardSource(declared: FontFace[]): string {
  return `(async () => {
  var declared = ${JSON.stringify(declared)};
  var generic = ${JSON.stringify(GENERIC)};
  var problems = [];

  await document.fonts.ready;

  function clean(name) { return String(name).trim().replace(/^["']|["']$/g, ''); }
  function firstFamily(stack) { return clean(String(stack).split(',')[0] || ''); }
  function weightOf(w) { return String(w === 'normal' ? 400 : w === 'bold' ? 700 : w); }
  function styleOf(s) { return s === 'oblique' || String(s).indexOf('oblique') === 0 ? 'italic' : s; }
  function facesOf(family) {
    return Array.from(document.fonts).filter(function (f) {
      return clean(f.family).toLowerCase() === family.toLowerCase();
    });
  }
  function spec(style, weight, family) {
    return style + ' ' + weight + ' 32px "' + family.replace(/"/g, '') + '"';
  }

  // A system font is installed when text in it measures differently from text
  // in each generic fallback.
  var ctx = document.createElement('canvas').getContext('2d');
  function installed(family) {
    var sample = 'mmmmmmmmmmlli WWWW 0123456789';
    return ['monospace', 'serif', 'sans-serif'].some(function (base) {
      ctx.font = '72px ' + base;
      var plain = ctx.measureText(sample).width;
      ctx.font = '72px "' + family.replace(/"/g, '') + '", ' + base;
      return ctx.measureText(sample).width !== plain;
    });
  }

  // 1. Every declared face.
  for (var i = 0; i < declared.length; i++) {
    var d = declared[i];
    var weight = String(d.weight || 400);
    var style = d.style || 'normal';
    try { await document.fonts.load(spec(style, weight, d.family)); } catch (e) {}
    var face = facesOf(d.family).find(function (f) {
      return weightOf(f.weight) === weight && styleOf(f.style) === style;
    });
    var ok = !!face && face.status === 'loaded' && document.fonts.check(spec(style, weight, d.family));
    if (!ok) {
      problems.push({
        slot: '(declared)', family: d.family, face: weight + ' ' + style, level: 'error',
        reason: face ? 'the face did not load (status ' + face.status + ')'
                     : 'no @font-face was embedded, so the font file is probably missing'
      });
    }
  }

  // 2. Every visible auto-fit box.
  var declaredNames = declared.map(function (d) { return d.family.toLowerCase(); });
  var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-autofit]'));
  for (var j = 0; j < boxes.length; j++) {
    var box = boxes[j];
    if (box.getClientRects().length === 0) continue;
    var el = box.firstElementChild || box;
    var cs = getComputedStyle(el);
    var family = firstFamily(cs.fontFamily);
    if (!family || generic.indexOf(family.toLowerCase()) !== -1) continue;

    var w = weightOf(cs.fontWeight);
    var st = styleOf(cs.fontStyle);
    var slot = box.dataset.slot || '(unnamed)';
    var faces = facesOf(family);

    if (faces.length > 0) {
      var loaded = [];
      try { loaded = await document.fonts.load(spec(st, w, family)); } catch (e) {}
      var used = loaded.filter(function (f) { return clean(f.family).toLowerCase() === family.toLowerCase(); });
      if (used.length === 0 || used.some(function (f) { return f.status !== 'loaded'; })) {
        problems.push({ slot: slot, family: family, face: w + ' ' + st, level: 'error',
          reason: 'the text fell back to another font, because no face of this family loaded' });
      } else if (st === 'italic' && !used.some(function (f) { return styleOf(f.style) === 'italic'; })) {
        problems.push({ slot: slot, family: family, face: w + ' ' + st, level: 'error',
          reason: 'no italic face is embedded, so the browser slants the upright face' });
      }
    } else if (declaredNames.indexOf(family.toLowerCase()) !== -1) {
      problems.push({ slot: slot, family: family, face: w + ' ' + st, level: 'error',
        reason: 'the font is declared in schema.json, but no face was embedded (font file missing?)' });
    } else if (!installed(family)) {
      problems.push({ slot: slot, family: family, face: w + ' ' + st, level: 'warn',
        reason: 'the font is not embedded and not installed on this machine, so the text falls back' });
    }
  }

  return problems;
})()`;
}

/** Formats one problem as a line that names the template, the slot and the font. */
export function describeFontProblem(templateSlug: string, p: FontProblem): string {
  const where = p.slot === "(declared)" ? "a declared face" : `slot "${p.slot}"`;
  return `font guard: ${templateSlug}, ${where}: "${p.family}" (${p.face}) — ${p.reason}`;
}
