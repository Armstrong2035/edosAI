/**
 * Renders the share card: the picture that social sites show for a link to the landing page.
 *
 *   npm run social-card
 *
 * The script opens scripts/social-card.html at 1200 x 630 and writes public/social-card.jpg.
 * The og:image tags of public/landing.html name this file and this size.
 * Run it again after a change to the card, to the brand colours or to the sample slides.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { config } from "../src/config.js";
import { shutdownBrowser, withPage } from "../src/render/browser.js";

/** The size that Facebook, LinkedIn and X show without a crop. */
const CARD_SIZE = { width: 1200, height: 630 };
const JPEG_QUALITY = 88;

const CARD_SOURCE = path.resolve("scripts", "social-card.html");
const CARD_OUTPUT = path.join(config.publicDir, "social-card.jpg");

/** The fonts of the card. A font that does not load gives a card in a system font, so the script stops. */
const CARD_FONTS = ['600 80px "Space Grotesk"', '500 22px "Inter"'];

async function renderSocialCard(): Promise<void> {
  await withPage(async (page) => {
    await page.setViewportSize(CARD_SIZE);
    await page.goto(pathToFileURL(CARD_SOURCE).href, { waitUntil: "load" });
    const missingFonts = await page.evaluate(async (fonts) => {
      await Promise.all(fonts.map((font) => document.fonts.load(font)));
      return fonts.filter((font) => !document.fonts.check(font));
    }, CARD_FONTS);
    if (missingFonts.length > 0) {
      throw new Error(`The share card did not load these fonts: ${missingFonts.join(", ")}. Check the paths in ${CARD_SOURCE}.`);
    }
    const missingSlides = await page.evaluate(() =>
      [...document.images].filter((img) => img.naturalWidth === 0).map((img) => img.getAttribute("src")),
    );
    if (missingSlides.length > 0) {
      throw new Error(`The share card did not load these slides: ${missingSlides.join(", ")}. Check the paths in ${CARD_SOURCE}.`);
    }
    await page.screenshot({ path: CARD_OUTPUT, type: "jpeg", quality: JPEG_QUALITY });
  });
  console.log(`Wrote ${CARD_OUTPUT}`);
}

try {
  await renderSocialCard();
} finally {
  await shutdownBrowser();
}
