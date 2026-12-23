/**
 * Renders the sample carousels that the theme form shows, from the real theme code.
 *
 *   npm run theme-previews
 *   npm run theme-previews -- --make-art
 *
 * For each theme with a folder in scripts/fixtures/theme-previews/, the script compiles
 * the theme with the sample brand of sample.json. It fills each slide with the sample copy
 * and art, and writes small WebP images to public/themes/<theme>/<edition>/.
 *
 * With --make-art, the script first makes each art file that is missing, with the slide
 * art tool, the brief of its slot and the art mode of its style (3D, 2D, photo or film still).
 * This needs images on (OPENAI_API_KEY).
 *
 * In sample.json, an image slot of a slide names its art file, and "<slot>_brief" holds the
 * brief for the art tool, for example "art" and "art_brief". A slide can fill more than one
 * image slot, such as the two stills of a Cinematic split screen.
 *
 * Run it again after a change to the layout of a theme. A slide with text that does not
 * fit stops the script, so the form never shows a broken sample.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "../src/config.js";
import { closeDb } from "../src/db/index.js";
import { themePreviewDir, themePreviewFile } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput, writeDirectionTemplates } from "../src/directions/registry.js";
import type { DesignDirectionMeta, DirectionEditionKey } from "../src/directions/types.js";
import { shutdownBrowser, withPage } from "../src/render/browser.js";
import { renderSlide } from "../src/render/renderer.js";
import { imageMimeOf } from "../src/llm/imageType.js";
import { readTemplateHtml, templateRecordFromDir } from "../src/templates/registry.js";
import { TOOLS } from "../src/tools/registry.js";
import { isCodeArtMode, type ArtMode, type SlideContent, type SlotSchema } from "../src/types.js";

const SAMPLES_DIR = path.resolve("scripts", "fixtures", "theme-previews");
/** The width of a sample slide in the form. The form shows it at about 200px, so this is sharp on a 2x screen. */
const PREVIEW_WIDTH = 540;
/** The longest side of a stored art file. The 3D slides show the art at about 950px at most. */
const ART_MAX_SIDE = 1024;
const WEBP_QUALITY = 0.86;

interface SampleSlide {
  type: string;
  /** A text slot, an art file in the art/ folder of the sample, or the "<slot>_brief" of an image slot. */
  [slot: string]: string | undefined;
}

/** The image slots that a sample slide fills: each image slot of the style that is not a collage card. */
function imageSlotsOf(schema: SlotSchema): string[] {
  return Object.entries(schema.slots)
    .filter(([, def]) => def.type === "image" && !def.collage)
    .map(([name]) => name);
}

interface ThemeSample {
  brand: { name: string; handle: string; website: string };
  editions: Partial<Record<DirectionEditionKey, SampleSlide[]>>;
}

function readSample(themeId: string): ThemeSample | null {
  const file = path.join(SAMPLES_DIR, themeId, "sample.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as ThemeSample;
}

/** Encodes an image as WebP in the browser, scaled down so that its longest side is at most maxSide. */
async function encodeWebp(image: Buffer, mime: string, maxSide: number): Promise<Buffer> {
  const source = `async ({ src, maxSide, quality }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", quality);
  }`;
  const args = { src: `data:${mime};base64,${image.toString("base64")}`, maxSide, quality: WEBP_QUALITY };
  const dataUrl = (await withPage((page) => page.evaluate(`(${source})(${JSON.stringify(args)})`))) as string;
  if (!dataUrl.startsWith("data:image/webp;base64,")) {
    throw new Error("The browser did not encode WebP. Update Playwright's Chromium and run again.");
  }
  return Buffer.from(dataUrl.slice("data:image/webp;base64,".length), "base64");
}

/**
 * Makes each missing art file of the slides of one style with the slide art tool, in the art
 * mode and with the look of the style.
 */
async function makeMissingArt(
  themeId: string,
  brandName: string,
  slides: SampleSlide[],
  schema: SlotSchema,
  mode: ArtMode,
): Promise<void> {
  const artDir = path.join(SAMPLES_DIR, themeId, "art");
  fs.mkdirSync(artDir, { recursive: true });
  for (const slide of slides) {
    for (const slot of imageSlotsOf(schema)) {
      const file = slide[slot];
      const brief = slide[`${slot}_brief`];
      if (!file || !brief || fs.existsSync(path.join(artDir, file))) continue;
      console.log(`  making ${file} (${mode}): ${brief}`);
      const made = await TOOLS.generate_slide_art({
        kind: "slide_art",
        mode,
        visualBrief: brief,
        brandName,
        look: schema.visuals?.look,
      });
      if (!made.ok) throw new Error(`The art for ${file} failed (${made.error.code}): ${made.error.message}`);
      if (made.mocked) {
        throw new Error("Images are off, so the art would be a placeholder. Set OPENAI_API_KEY and run again.");
      }
      // A photo or a film still comes as a JPEG, and the other art as a PNG.
      fs.writeFileSync(path.join(artDir, file), await encodeWebp(made.imageBuffer, imageMimeOf(made.imageBuffer), ART_MAX_SIDE));
    }
  }
}

/** The content of a sample slide for the renderer, with each art file resolved for its art mode. */
function slideContent(themeId: string, slide: SampleSlide, slideIndex: number, schema: SlotSchema): SlideContent {
  const artMode = schema.visuals?.mode;
  const content: SlideContent = { slide_index: slideIndex };
  for (const [slot, value] of Object.entries(slide)) {
    if (value !== undefined && !slot.endsWith("_brief")) content[slot] = value;
  }
  for (const slot of imageSlotsOf(schema)) {
    const art = slide[slot];
    if (!art || isCodeArtMode(artMode)) continue;
    const file = path.join(SAMPLES_DIR, themeId, "art", art);
    if (!fs.existsSync(file)) throw new Error(`${file} is missing. Run the script with --make-art.`);
    content[slot] = `data:image/webp;base64,${fs.readFileSync(file).toString("base64")}`;
  }
  return content;
}

/** Compiles a theme with the sample brand into a temporary folder, with the shared fonts beside it. */
function compileSampleTemplates(theme: DesignDirectionMeta, sample: ThemeSample, rootDir: string) {
  fs.cpSync(path.join(config.templatesDir, "_fonts"), path.join(rootDir, "_fonts"), { recursive: true });
  const input = parseBrandDirectionInput({
    direction_id: theme.id,
    brand_name: sample.brand.name,
    handle: sample.brand.handle,
    website: sample.brand.website,
    slug_prefix: `${theme.id}-sample`,
    editions: Object.keys(sample.editions),
  });
  return writeDirectionTemplates(input, { targetRootDir: rootDir, overwrite: true });
}

async function renderTheme(theme: DesignDirectionMeta, sample: ThemeSample, makeArt: boolean): Promise<void> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-theme-previews-"));
  try {
    for (const bundle of compileSampleTemplates(theme, sample, workDir)) {
      const slides = sample.editions[bundle.edition] ?? [];
      const artMode = bundle.schema.visuals?.mode;
      if (makeArt && artMode && !isCodeArtMode(artMode)) {
        await makeMissingArt(theme.id, sample.brand.name, slides, bundle.schema, artMode);
      }
      const template = templateRecordFromDir(path.join(workDir, bundle.slug));
      const html = readTemplateHtml(template);
      const outDir = themePreviewDir(theme.id, bundle.edition);
      fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });

      for (const [index, slide] of slides.entries()) {
        const content = slideContent(theme.id, slide, index + 1, bundle.schema);
        const pngFile = path.join(workDir, `${bundle.edition}-${index + 1}.png`);
        const rendered = await renderSlide(template, html, content, slides.length, pngFile);
        const over = rendered.overflow.offenders.map((o) => o.slot);
        if (over.length) {
          throw new Error(`${theme.id} ${bundle.edition} slide ${index + 1} (${slide.type}): ${over.join(", ")} does not fit. Shorten the text in sample.json.`);
        }
        // A slide is taller than it is wide, so its long side gets the height that goes with PREVIEW_WIDTH.
        const previewHeight = Math.round((PREVIEW_WIDTH * template.height) / template.width);
        const webp = await encodeWebp(fs.readFileSync(pngFile), "image/png", previewHeight);
        fs.writeFileSync(path.join(outDir, themePreviewFile(index + 1)), webp);
        const shrunk = rendered.measurements.filter((m) => m.finalFontSize < m.startFontSize).map((m) => m.slot);
        console.log(`  ${bundle.edition} ${index + 1} ${slide.type}${shrunk.length ? `   auto-fit shrank ${shrunk.join(", ")}` : ""}`);
      }
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const makeArt = process.argv.includes("--make-art");
  for (const theme of listDirections()) {
    const sample = readSample(theme.id);
    if (!sample) continue;
    console.log(`\n${theme.name}`);
    await renderTheme(theme, sample, makeArt);
  }
  console.log(`\nWritten to ${path.join(config.publicDir, "themes")}\n`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownBrowser();
    closeDb();
  });
