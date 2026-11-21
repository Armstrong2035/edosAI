/**
 * Turns a design export into a working template, from the terminal.
 *
 *   npm run new-template -- --image "C:/exports/my-brand.png" --slug my-brand-v1
 *
 * The dashboard editor does the same thing through a browser. Both call
 * src/templates/scaffold.ts, so they cannot drift apart.
 */
import fs from "node:fs";
import path from "node:path";
import { shutdownBrowser } from "../src/render/browser.js";
import { createImageTemplate } from "../src/templates/scaffold.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

const USAGE = `
Create an image-backed template from a design export.

  npm run new-template -- --image <path> --slug <template-slug>

Options
  --image <path>   Your exported design, with the text layers removed.
  --slug <name>    Directory name under templates/. Lower-case, digits, dashes.
  --name "<text>"  Display name in the dashboard. Defaults to the slug.

You can also do this in the browser: npm start, then open /editor.html
`;

async function main(): Promise<void> {
  const imageArg = arg("image");
  const slug = arg("slug");

  if (!imageArg || !slug) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }

  const source = path.resolve(imageArg);
  if (!fs.existsSync(source)) {
    console.error(`\nImage not found: ${source}\n`);
    process.exitCode = 1;
    return;
  }

  const { schema } = await createImageTemplate({
    slug,
    name: arg("name"),
    buffer: fs.readFileSync(source),
    extension: path.extname(source),
  });

  console.log(`
Created templates/${slug}

  canvas   ${schema.width} x ${schema.height}
  files    ${schema.background}, schema.json

The boxes are a starting guess. Check them, then move them:

  npm run preview -- ${slug}

Or drag them in the browser: npm start, then open /editor.html

When the placement looks right:

  npm run generate -- --file notes.txt --templates ${slug} --variants 2
`);
}

main()
  .catch((err) => {
    console.error(`\n${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(() => shutdownBrowser());
