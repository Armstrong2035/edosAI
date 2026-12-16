import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import { describeFontProblem, fontGuardSource, type FontProblem } from "../render/fontGuard.js";
import { withPage } from "../render/browser.js";
import { fontFaceCss } from "../templates/fonts.js";
import { GUIDANCE_PLACEHOLDER } from "../templates/inject.js";
import type { FontFace, SlideTypeDef, SlotDef, SlotSchema, SlotType } from "../types.js";
import { editStyle, elementSpans, findByPath } from "./htmlSpans.js";
import { stripDesignCanvas } from "./strip.js";

/**
 * `npm run import-html`: turns designed HTML slides into one Edos template.
 *
 * The design is read, not redrawn. Each mapped element is measured in the
 * browser, wrapped in an auto-fit box of the measured height, and its words
 * become a `{{slot}}`. Everything else in the design stays as exported.
 */

// ---------------------------------------------------------------- the map --

/** One slot in `slots.map.json`: the exact text of an element, or a selector. */
export type SlotMapEntry =
  | string
  | { text?: string; selector?: string; kind?: Exclude<SlotType, "auto"> };

export interface SlideMap {
  /** A `.dc.html` file in the source folder. */
  file: string;
  /** The slide type this file becomes. */
  type: string;
  /** The reference image for the match test, relative to the source folder. */
  reference?: string;
  slots: Record<string, SlotMapEntry>;
  /** Exact text to replace with auto placeholders, such as the slide counter. */
  auto?: Record<string, string>;
}

export interface ImportMap {
  template_id?: string;
  name: string;
  /** The Style dropdown heading, such as a brand. */
  group?: string;
  /** One line about the look, for the Styles library. */
  description?: string;
  min_slides: number;
  max_slides: number;
  slide_number_pad?: number;
  fonts: FontFace[];
  slides: SlideMap[];
}

// ---------------------------------------------------------- measurements --

export interface Measured {
  slot: string;
  /** The element's real box on the 1080 x 1350 canvas. */
  box: { x: number; y: number; w: number; h: number };
  text: string;
  tag: string;
  fontSize: number;
  /** Unitless. A computed "normal" line height is measured from the font. */
  lineHeight: number;
  lineHeightWasNormal: boolean;
  /** In em. */
  letterSpacing: number;
  color: string;
  fontFamily: string;
  fontWeight: string;
  fontStyle: string;
  margin: string;
  parent: {
    row: boolean;
    alignItems: string;
    contentWidth: number;
    siblingsWidth: number;
    isLast: boolean;
  };
  path: number[];
}

interface AutoMeasured {
  text: string;
  replace: string;
  path: number[];
}

/**
 * The in-page measuring pass, as a string (see autofit.ts for why). It finds
 * each target, by exact text or by selector, inside the design root, and
 * reads its box and its computed type styles.
 */
function measureSource(
  targets: Array<{ slot: string; text?: string; selector?: string }>,
  autos: Array<{ text: string; replace: string }>,
): string {
  return `(() => {
  var targets = ${JSON.stringify(targets)};
  var autos = ${JSON.stringify(autos)};
  var root = document.body.firstElementChild;

  function norm(s) { return String(s).replace(/\\s+/g, ' ').trim(); }
  function pathOf(el) {
    var p = [];
    while (el !== root) {
      var parent = el.parentElement;
      p.unshift(Array.prototype.indexOf.call(parent.children, el));
      el = parent;
    }
    return p;
  }
  function find(t) {
    var all = [root].concat(Array.prototype.slice.call(root.querySelectorAll('*')));
    var hits;
    if (t.selector) {
      hits = Array.prototype.slice.call(root.querySelectorAll(t.selector));
    } else {
      var want = norm(t.text);
      hits = all.filter(function (e) {
        if (norm(e.textContent) !== want) return false;
        return !Array.prototype.some.call(e.children, function (c) { return norm(c.textContent) === want; });
      });
    }
    if (hits.length !== 1) {
      throw new Error((t.slot ? 'slot "' + t.slot + '"' : 'auto text') + ': ' + hits.length +
        ' elements match ' + JSON.stringify(t.selector || t.text) + ', and exactly one must');
    }
    return hits[0];
  }
  // The line height of the font, for an element whose line-height is "normal".
  function normalRatio(el, size) {
    var probe = el.cloneNode(false);
    probe.textContent = 'Hg';
    probe.style.cssText += ';position:absolute;visibility:hidden;white-space:nowrap;' +
      'line-height:normal;display:block;margin:0;padding:0;border:0;height:auto';
    el.parentElement.appendChild(probe);
    var h = probe.getBoundingClientRect().height;
    probe.remove();
    return h / size;
  }

  var slots = targets.map(function (t) {
    var el = find(t);
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var size = parseFloat(cs.fontSize);
    var normal = cs.lineHeight === 'normal';
    var lh = normal ? normalRatio(el, size) : parseFloat(cs.lineHeight) / size;
    var ls = cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing) / size;

    var parent = el.parentElement;
    var ps = getComputedStyle(parent);
    var row = ps.display.indexOf('flex') !== -1 && ps.flexDirection.indexOf('row') === 0;
    var siblings = Array.prototype.filter.call(parent.children, function (c) { return c !== el; })
      .reduce(function (sum, c) { return sum + c.getBoundingClientRect().width; }, 0);

    return {
      slot: t.slot,
      box: { x: r.left, y: r.top, w: r.width, h: r.height },
      text: norm(el.textContent),
      tag: el.tagName.toLowerCase(),
      fontSize: size,
      lineHeight: Math.round(lh * 10000) / 10000,
      lineHeightWasNormal: normal,
      letterSpacing: Math.round(ls * 10000) / 10000,
      color: cs.color,
      fontFamily: cs.fontFamily,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      margin: cs.margin,
      parent: {
        row: row,
        alignItems: ps.alignItems,
        contentWidth: parent.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight),
        siblingsWidth: siblings,
        isLast: parent.lastElementChild === el
      },
      path: pathOf(el)
    };
  });

  var autoOut = autos.map(function (a) {
    return { text: a.text, replace: a.replace, path: pathOf(find(a)) };
  });

  var rr = root.getBoundingClientRect();
  return { slots: slots, autos: autoOut, width: rr.width, height: rr.height };
})()`;
}

// --------------------------------------------------------------- helpers --

const round2 = (n: number) => Math.round(n * 100) / 100;

function entryOf(raw: SlotMapEntry): { text?: string; selector?: string; kind: SlotType } {
  if (typeof raw === "string") return { text: raw, kind: "short_text" };
  if (!raw.text && !raw.selector) throw new Error("a slot entry needs \"text\" or \"selector\"");
  return { text: raw.text, selector: raw.selector, kind: raw.kind ?? "short_text" };
}

/** A soft limit from the original copy: its length, rounded up to a multiple of 5. */
function limitFrom(text: string): number {
  return Math.max(10, Math.ceil(text.length / 5) * 5);
}

/**
 * The auto-fit box around one measured element. Its outer size equals the
 * element's outer size, so the layout of the design does not move.
 */
function wrapperStyle(m: Measured): string {
  const rules = [
    `height: ${round2(m.box.h)}px`,
    // Clip like overflow:hidden, but let glyphs that overhang the line box
    // (swash italics, tall capitals with a tight line height) still show.
    "overflow: clip",
    `overflow-clip-margin: ${Math.round(m.fontSize * 0.3)}px`,
    "display: flex",
    "flex-direction: column",
    "justify-content: center",
    "flex-shrink: 0",
    // Contract rules 4 and 5: the font size and a unitless line height sit
    // on the box. The child inherits the line height and uses 1em.
    `font-size: ${round2(m.fontSize)}px`,
    `line-height: ${m.lineHeight}`,
  ];
  if (m.margin !== "0px") rules.push(`margin: ${m.margin}`);

  if (m.parent.row) {
    // In a row, the box takes the width that its siblings leave free, so
    // longer text shrinks rather than runs into them.
    const free = Math.floor(m.parent.contentWidth - m.parent.siblingsWidth - 24);
    rules.push("flex: 0 1 auto", "min-width: 0", `max-width: ${free}px`);
    if (m.parent.isLast) rules.push("text-align: right");
  } else if (!["normal", "stretch"].includes(m.parent.alignItems)) {
    // A centred column shrinks each item to its text. The box must keep the
    // full width, so that longer text wraps where the design wraps.
    rules.push("align-self: stretch");
  }
  return rules.join("; ");
}

/** Edits one design as text: wraps each slot element, fills the auto text. */
function transformDesign(design: string, slots: Measured[], autos: AutoMeasured[]): string {
  const spans = elementSpans(design);
  const edits: Array<{ start: number; end: number; text: string }> = [];

  for (const m of slots) {
    const span = findByPath(spans, m.path);
    const open = editStyle(design.slice(span.openStart, span.openEnd), {
      remove: ["margin-top", "margin-right", "margin-bottom", "margin-left", "line-height"],
      set: { "font-size": "1em", margin: "0" },
    });
    const close = design.slice(span.closeStart, span.closeEnd);
    const fitMin = Math.max(8, Math.round(m.fontSize / 2));
    edits.push({
      start: span.openStart,
      end: span.closeEnd,
      text:
        `<div data-autofit data-slot="${m.slot}" data-fit-min="${fitMin}" data-fit-measure="lines" style="${wrapperStyle(m)}">` +
        `${open}{{${m.slot}}}${close}</div>`,
    });
  }

  for (const a of autos) {
    const span = findByPath(spans, a.path);
    edits.push({ start: span.openEnd, end: span.closeStart, text: a.replace });
  }

  edits.sort((x, y) => y.start - x.start);
  for (let i = 1; i < edits.length; i++) {
    if (edits[i]!.end > edits[i - 1]!.start) {
      throw new Error("two mapped elements overlap. Map the inner one or the outer one, not both.");
    }
  }

  let out = design;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

// ---------------------------------------------------------------- import --

export interface ImportResult {
  outDir: string;
  slides: Array<{ type: string; file: string; slots: Measured[]; removed: string[] }>;
  keptGuidance: number;
}

const TODO = (what: string) => `${GUIDANCE_PLACEHOLDER} write the guidance for ${what}.`;

export async function importHtml(options: {
  sourceDir: string;
  slug: string;
  map: ImportMap;
  outDir: string;
  /**
   * The folder that the map's font paths are relative to. It defaults to
   * outDir. A trial import to another folder sets it to templates/<slug>.
   */
  fontBaseDir?: string;
}): Promise<ImportResult> {
  const { sourceDir, slug, map, outDir } = options;
  fs.mkdirSync(path.join(outDir, "fixtures", "reference"), { recursive: true });

  // Font paths in the map are relative to the template directory.
  const fontCss = fontFaceCss({ fonts: map.fonts } as SlotSchema, options.fontBaseDir ?? outDir);
  const pageCss = new Set<string>();
  const sections: string[] = [];
  const result: ImportResult = { outDir, slides: [], keptGuidance: 0 };
  let canvas = { width: 0, height: 0 };

  const slotDefs: Record<string, SlotDef> = {};
  const slideTypes: Record<string, SlideTypeDef> = {};
  const originals: Array<Record<string, string | number>> = [];
  const references: Record<string, string> = {};

  for (const [index, slide] of map.slides.entries()) {
    const label = path.join(path.basename(sourceDir), slide.file);
    if (slideTypes[slide.type]) throw new Error(`${label}: type "${slide.type}" is mapped twice`);

    const stripped = stripDesignCanvas(fs.readFileSync(path.join(sourceDir, slide.file), "utf8"), label);
    if (stripped.pageCss) pageCss.add(stripped.pageCss);

    const entries = Object.entries(slide.slots).map(([slot, raw]) => ({ slot, ...entryOf(raw) }));
    const autos = Object.entries(slide.auto ?? {}).map(([text, replace]) => ({ text, replace }));

    const measured = await withPage(async (page: Page) => {
      await page.setViewportSize({ width: 1080, height: 1350 });
      await page.setContent(
        `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}\n${stripped.pageCss}</style></head>` +
          `<body>${stripped.design}</body></html>`,
        { waitUntil: "load" },
      );

      // Measure only in the real fonts. A fallback font has other metrics,
      // so every box would be measured wrong.
      const problems = (await page.evaluate(fontGuardSource(map.fonts))) as FontProblem[];
      const errors = problems.filter((p) => p.level === "error");
      if (errors.length > 0) {
        throw new Error(`${label}: ${errors.map((p) => describeFontProblem(slug, p)).join("; ")}`);
      }

      return (await page.evaluate(
        measureSource(
          entries.map(({ slot, text, selector }) => ({ slot, text, selector })),
          autos,
        ),
      )) as { slots: Measured[]; autos: AutoMeasured[]; width: number; height: number };
    });

    if (index === 0) canvas = { width: measured.width, height: measured.height };

    const design = transformDesign(stripped.design, measured.slots, measured.autos);
    sections.push(
      `<!-- ${slide.type}: from ${slide.file} -->\n` +
        `<div class="edos-type edos-type--${slide.type}">\n${design}\n</div>`,
    );

    const original: Record<string, string | number> = { slide_index: index + 1, type: slide.type };
    const limits: Record<string, number> = {};
    for (const m of measured.slots) {
      const kind = entries.find((e) => e.slot === m.slot)!.kind;
      const limit = limitFrom(m.text);
      limits[m.slot] = limit;
      original[m.slot] = m.text;

      const def = slotDefs[m.slot];
      if (!def) {
        slotDefs[m.slot] = { type: kind, soft_char_limit: limit, applies_to: "all_slides", guidance: TODO(`slot "${m.slot}"`) };
      } else {
        def.soft_char_limit = Math.max(def.soft_char_limit ?? 0, limit);
        if (kind === "paragraph") def.type = "paragraph";
      }
    }
    originals.push(original);
    slideTypes[slide.type] = {
      slots: measured.slots.map((m) => m.slot),
      guidance: TODO(`the "${slide.type}" slide type`),
      soft_char_limits: limits,
    };

    if (slide.reference) {
      const from = path.join(sourceDir, slide.reference);
      if (!fs.existsSync(from)) throw new Error(`${label}: reference image not found — ${slide.reference}`);
      const to = path.join("fixtures", "reference", `${slide.type}.png`);
      fs.copyFileSync(from, path.join(outDir, to));
      references[slide.type] = to.split(path.sep).join("/");
    }

    result.slides.push({ type: slide.type, file: slide.file, slots: measured.slots, removed: stripped.removed });
  }

  // A per-type limit that equals the slot's own limit says nothing. Drop it.
  for (const def of Object.values(slideTypes)) {
    for (const [slot, limit] of Object.entries(def.soft_char_limits ?? {})) {
      if (slotDefs[slot]?.soft_char_limit === limit) delete def.soft_char_limits![slot];
    }
    if (Object.keys(def.soft_char_limits ?? {}).length === 0) delete def.soft_char_limits;
  }

  // Keep guidance that a person already wrote. A new import must not erase it.
  const schemaPath = path.join(outDir, "schema.json");
  if (fs.existsSync(schemaPath)) {
    const previous = JSON.parse(fs.readFileSync(schemaPath, "utf8")) as Partial<SlotSchema>;
    for (const [name, def] of Object.entries(slotDefs)) {
      const old = previous.slots?.[name]?.guidance;
      if (old && !old.startsWith("TODO")) {
        def.guidance = old;
        result.keptGuidance++;
      }
    }
    for (const [name, def] of Object.entries(slideTypes)) {
      const old = previous.slide_types?.[name]?.guidance;
      if (old && !old.startsWith("TODO")) {
        def.guidance = old;
        result.keptGuidance++;
      }
    }
    // Keep the fixed text and the quote flag too. Edos does not write a fixed slot, so it has no guidance.
    for (const [name, def] of Object.entries(slotDefs)) {
      const old = previous.slots?.[name];
      if (old?.fixed !== undefined) {
        def.fixed = old.fixed;
        delete def.guidance;
      }
      if (old?.quote !== undefined) def.quote = old.quote;
    }
  }

  // Typed templates ignore applies_to, so it is left out of the file.
  const slotsOut: Record<string, Omit<SlotDef, "applies_to"> & { applies_to?: string }> = {};
  for (const [name, def] of Object.entries(slotDefs)) {
    const { applies_to: _ignored, ...rest } = def;
    slotsOut[name] = rest;
  }
  slotsOut.slide_number = { type: "auto", applies_to: "all_slides" };

  const schema = {
    template_id: map.template_id ?? slug,
    name: map.name,
    ...(map.group ? { group: map.group } : {}),
    ...(map.description ? { description: map.description } : {}),
    width: canvas.width,
    height: canvas.height,
    min_slides: map.min_slides,
    max_slides: map.max_slides,
    ...(map.slide_number_pad ? { slide_number_pad: map.slide_number_pad } : {}),
    fonts: map.fonts,
    slide_types: slideTypes,
    slots: slotsOut,
  };

  const typeCss = map.slides
    .map((s) => `[data-type="${s.type}"] .edos-type--${s.type} { display: block; }`)
    .join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${slug}</title>
<!--
  Made by "npm run import-html" from ${path.relative(process.cwd(), sourceDir).split(path.sep).join("/")}.
  Do not edit this file by hand. Change the design or slots.map.json, then import again.
  Fonts come from schema.json and are embedded when the template renders.
-->
<style>
/* Page rules from the design export. */
${[...pageCss].join("\n")}

/* Edos contract, rule 1: a fixed canvas. */
body { width: ${canvas.width}px; height: ${canvas.height}px; overflow: hidden; }

/* Edos contract, rule 3: one layout per slide type. */
.edos-type { display: none; }
${typeCss}
</style>
</head>
<body data-role="{{slide_role}}" data-type="{{slide_type}}">
${sections.join("\n\n")}
</body>
</html>
`;

  fs.writeFileSync(path.join(outDir, "template.html"), html);
  fs.writeFileSync(schemaPath, `${JSON.stringify(schema, null, 2)}\n`);
  fs.writeFileSync(
    path.join(outDir, "fixtures", "original-copy.json"),
    `${JSON.stringify(
      {
        $comment: "The words of the original design, for npm run match. Made by npm run import-html.",
        slide_count: map.slides.length,
        slides: originals,
      },
      null,
      2,
    )}\n`,
  );
  fs.writeFileSync(
    path.join(outDir, "fixtures", "references.json"),
    `${JSON.stringify(references, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(outDir, "fixtures", "measurements.json"),
    `${JSON.stringify(
      result.slides.map((s) => ({ type: s.type, file: s.file, slots: s.slots })),
      null,
      2,
    )}\n`,
  );

  return result;
}
