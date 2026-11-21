/**
 * A small HTML tokenizer that finds where each element starts and ends in the
 * source text.
 *
 * The import edits the design as text, not through the browser DOM. A DOM
 * round trip rewrites every inline style (for example `#24406B` becomes
 * `rgb(36, 64, 107)`), and the brief says to keep the styles exactly. Each
 * element is found by its path: the chain of element-child indexes from the
 * design root. The browser reports the same path for each element it measures.
 *
 * It handles the well-formed markup that design tools export. It is not a
 * general HTML parser: it does not handle optional end tags or raw text
 * elements such as <script>.
 */

export interface ElementSpan {
  tag: string;
  /** Element-child indexes from the root. The root is []. */
  path: number[];
  openStart: number;
  openEnd: number;
  /** Equal to openEnd for a void or self-closing element. */
  closeStart: number;
  closeEnd: number;
}

const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr",
]);

export function elementSpans(html: string): ElementSpan[] {
  const spans: ElementSpan[] = [];
  const stack: Array<{ span: ElementSpan; children: number }> = [];
  const tagRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let rootSeen = false;

  for (let m = tagRe.exec(html); m; m = tagRe.exec(html)) {
    if (m[0].startsWith("<!--")) continue;
    const closing = m[1] === "/";
    const tag = (m[2] ?? "").toLowerCase();
    const attrs = m[3] ?? "";

    if (closing) {
      const top = stack.pop();
      if (!top || top.span.tag !== tag) {
        throw new Error(`unbalanced </${tag}> at offset ${m.index}`);
      }
      top.span.closeStart = m.index;
      top.span.closeEnd = m.index + m[0].length;
      continue;
    }

    const parent = stack[stack.length - 1];
    if (!parent && rootSeen) throw new Error(`a second root element <${tag}> at offset ${m.index}`);
    rootSeen = true;

    const path = parent ? [...parent.span.path, parent.children++] : [];
    const end = m.index + m[0].length;
    const span: ElementSpan = { tag, path, openStart: m.index, openEnd: end, closeStart: end, closeEnd: end };
    spans.push(span);

    if (!VOID.has(tag) && !attrs.trim().endsWith("/")) stack.push({ span, children: 0 });
  }

  if (stack.length > 0) throw new Error(`<${stack[stack.length - 1]!.span.tag}> is never closed`);
  return spans;
}

export function findByPath(spans: ElementSpan[], path: number[]): ElementSpan {
  const key = path.join(".");
  const span = spans.find((s) => s.path.join(".") === key);
  if (!span) throw new Error(`no element at path [${key}]`);
  return span;
}

/**
 * Edits the declarations of a `style="..."` attribute in an opening tag.
 *
 * Declarations that `edit` does not touch keep their exact text and order.
 * `remove` drops properties. `set` replaces a property in place, or appends
 * it at the end.
 */
export function editStyle(
  openTag: string,
  edit: { remove?: string[]; set?: Record<string, string> },
): string {
  const styleRe = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i;
  const match = openTag.match(styleRe);
  const quote = match?.[1]?.[0] ?? '"';
  const original = match ? (match[2] ?? match[3] ?? "") : "";

  const decls = original
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean);
  const name = (d: string) => d.split(":")[0]!.trim().toLowerCase();
  const remove = new Set((edit.remove ?? []).map((p) => p.toLowerCase()));
  const set = new Map(Object.entries(edit.set ?? {}).map(([k, v]) => [k.toLowerCase(), v]));

  const out: string[] = [];
  for (const d of decls) {
    const prop = name(d);
    if (set.has(prop)) {
      out.push(`${prop}: ${set.get(prop)}`);
      set.delete(prop);
    } else if (!remove.has(prop)) {
      out.push(d);
    }
  }
  for (const [prop, value] of set) out.push(`${prop}: ${value}`);

  const value = out.join("; ");
  const attr = ` style=${quote}${quote === '"' ? value.replace(/"/g, "'") : value}${quote}`;
  if (match) return openTag.replace(styleRe, attr);
  return openTag.replace(/^<([a-zA-Z][\w-]*)/, `<$1${attr}`);
}
