/**
 * Removes the Claude Design editor code from a `.dc.html` export.
 *
 * An export wraps the design in editor code that Edos must not ship:
 *
 * - the `support.js` script and the `data-dc-script` block (editor logic)
 * - the `<helmet>` block, with a Google Fonts `<link>` (network, so not allowed)
 * - the `<x-dc>` wrapper element
 *
 * The design itself is the inline-styled element inside `<x-dc>`. It is kept
 * byte for byte. The plain CSS rules in the helmet `<style>` (for example
 * `body{margin:0}`) style the page, so they are kept too.
 */

export interface StrippedDesign {
  /** The design element, exactly as exported. */
  design: string;
  /** The CSS rules from the helmet `<style>` blocks. */
  pageCss: string;
  /** What was removed, for the import log. */
  removed: string[];
}

export function stripDesignCanvas(source: string, label: string): StrippedDesign {
  const removed: string[] = [];

  const xdc = source.match(/<x-dc[^>]*>([\s\S]*?)<\/x-dc>/i);
  if (!xdc?.[1]) throw new Error(`${label}: no <x-dc> element. Is this a Claude Design export?`);
  removed.push("<x-dc> wrapper");

  let inner = xdc[1];
  let pageCss = "";

  const helmet = inner.match(/<helmet[^>]*>([\s\S]*?)<\/helmet>/i);
  if (helmet) {
    const styles = [...(helmet[1] ?? "").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
    pageCss = styles.map((m) => (m[1] ?? "").trim()).join("\n");
    const links = (helmet[1] ?? "").match(/<link[^>]*>/gi) ?? [];
    removed.push(`<helmet> block (${links.length} <link> element(s))`);
    inner = inner.replace(helmet[0], "");
  }

  if (/<script\b/i.test(inner)) {
    throw new Error(`${label}: a <script> is inside the design. Edos templates run no scripts.`);
  }
  if (/support\.js/.test(source)) removed.push("support.js script");
  if (/data-dc-script/.test(source)) removed.push("data-dc-script block");

  const design = inner.trim();
  if (!design.startsWith("<")) throw new Error(`${label}: the <x-dc> element holds no design element`);

  // Anything that would reach the network in the design itself is an error,
  // because the renderer has none.
  const remote = design.match(/(?:src|href)\s*=\s*["']?(https?:)?\/\/[^"'\s>]+|url\(\s*["']?(https?:)?\/\//i);
  if (remote) throw new Error(`${label}: the design loads a remote file (${remote[0].slice(0, 60)})`);

  return { design, pageCss, removed };
}
