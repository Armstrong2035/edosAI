/**
 * Compiles one or more brand templates from a Design Direction (such as Revibe).
 *
 *   npm run new-direction -- --brand "Atarodo" --brief "Scotch bonnet hot sauce from Ibadan" --handle "@atarodo" --web "atarodo.ng"
 *
 * The dashboard Directions tab calls the same compiler (`src/directions/registry.ts`).
 */
import { closeDb } from "../src/db/index.js";
import { getTemplateBySlug } from "../src/db/repo.js";
import {
  parseBrandDirectionInput,
  writeDirectionTemplates,
} from "../src/directions/registry.js";
import { shutdownBrowser } from "../src/render/browser.js";
import { renderPreviews } from "../src/render/previews.js";
import { syncTemplates } from "../src/templates/registry.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

const USAGE = `
Compile brand templates from a Design Direction.

  npm run new-direction -- --brand "<Brand Name>" [options]

Options
  --direction <id>      Theme id: revibe | cinematic | comic_strip | riso_zine | archive | scrapbook | whiteboard | swiss | editorial_paper | dark_editorial | quote_cards (default: revibe)
  --brand "<name>"      Brand or series name (required)
  --brief "<text>"      One-line description and voice
  --handle "<@handle>"  Social handle for the slide footer
  --web "<domain>"      Website for the footer and close slide
  --palette <id>        Preset id: lagos_flyer | cobalt_mint | atarodo_heat | studio_ink
                        cinematic film look: golden_hour | teal_amber | noir | neon_night | cold_morning
                        comic_strip ink set: sunday_funnies | pop_art | noir_ink | manga | retro_newsprint
                        riso_zine ink pair: blue_pink | teal_orange | navy_yellow | black_red | purple_mint
                        archive print look: yearbook | faded_colour | sepia | flash | through_the_years
                        scrapbook paper:    kraft | black_album | grid_paper | blush | navy_card
                        whiteboard board:   white_board | grid_board | glass_board | flip_chart | lightboard
                        swiss colours:      paper_red | black_red | paper_blue | yellow_black
  --colors "<hex,...>"  Comma-separated brand hex colours (overrides --palette)
  --fonts <id>          Font pairing: archivo_radio | bricolage_radio | dela_radio
                        cinematic: dm_serif_inter | cinzel_inter | garamond_inter
                        comic_strip: bangers_comic_neue | luckiest_comic_neue | archivo_comic_neue
                        riso_zine: anton_space_mono | archivo_space_mono | dm_serif_space_mono
                        archive: inter_black | archivo_inter | dm_serif_inter
                        scrapbook: archivo_caveat | anton_caveat | dm_serif_caveat
                        whiteboard: marker_caveat | kalam | gochi_patrick
                        swiss: inter_bold | inter_black | archivo_inter
  --visuals <mode>      3d_object | 3d_mascot, for the 3D Flyer (default: 3d_object)
  --character "<text>"  Recurring 3D mascot description (when --visuals 3d_mascot)
  --editions "<list>"   revibe: 3d_flyer,2d_flyer,shapes_flyer | cinematic | comic_strip | riso_zine | archive | scrapbook | whiteboard | swiss | editorial_paper | dark_editorial | quote_cards
  --rounded             Use rounded card and tile corners
  --overwrite           Overwrite existing template folders with the same slug
`;

async function main(): Promise<void> {
  const brand = arg("brand");
  if (!brand) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }

  const colorsArg = arg("colors");
  const editionsArg = arg("editions");

  const parsed = parseBrandDirectionInput({
    direction_id: arg("direction") ?? "revibe",
    brand_name: brand,
    brand_brief: arg("brief") ?? "",
    handle: arg("handle") ?? "",
    website: arg("web") ?? "",
    palette_preset_id: arg("palette"),
    colors: colorsArg ? colorsArg.split(",").map((s) => s.trim()).filter(Boolean) : [],
    font_pairing_id: arg("fonts"),
    rounded_corners: hasFlag("rounded"),
    visual_mode: arg("visuals") ?? "3d_object",
    character_brief: arg("character") ?? "",
    editions: editionsArg ? editionsArg.split(",").map((s) => s.trim()) : undefined,
    slug_prefix: arg("slug"),
  });

  const bundles = writeDirectionTemplates(parsed, { overwrite: hasFlag("overwrite") });
  syncTemplates();

  for (const bundle of bundles) {
    const rec = getTemplateBySlug(bundle.slug);
    if (rec) await renderPreviews(rec);
  }

  console.log(`\nCreated ${bundles.length} template(s) for "${parsed.brandName}":\n`);
  for (const b of bundles) {
    console.log(`  templates/${b.slug}/   (${b.edition})`);
  }
  console.log(`\nCheck against TEMPLATE-CONTRACT.md:\n  npm run check -- ${bundles.map((b) => b.slug).join(" ")}\n`);
}

main()
  .catch((err) => {
    console.error(`\n${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownBrowser();
    closeDb();
  });
