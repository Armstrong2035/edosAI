import { ADDITION_NOTE_CHARS, MIN_QUOTE_MATCH } from "../../behaviour/limits.js";
import { cleanText } from "../../llm/text.js";
import { slotsForSlide } from "../../templates/inject.js";
import type { LLMSlideResponse, SlideAddition, SlotSchema } from "../../types.js";

/**
 * The marks of slide text that goes beyond the input text.
 *
 * The writer may add things that the speaker did not say, but each addition
 * must show. The writer lists its own additions. This module reads that list,
 * and then checks two things in code that the writer can miss:
 *
 * - a Bible reference, such as "Matthew 16:3", that is not in the input text;
 * - a quotation that is not in the input text: a slot that the template marks
 *   as `quote`, or words in double quotation marks.
 *
 * A slot that the writer already listed keeps the writer's note.
 */

/** One addition, with the slide it is on. */
export interface MarkedAddition extends SlideAddition {
  slide_index: number;
}

/** The additions that the writer listed. A bad entry is dropped, because the marks only advise. */
export function readAdditions(raw: unknown, content: LLMSlideResponse, schema: SlotSchema): MarkedAddition[] {
  const list = (raw as { additions?: unknown } | null)?.additions;
  if (!Array.isArray(list)) return [];
  const out: MarkedAddition[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const entry = (item ?? {}) as Record<string, unknown>;
    const slideIndex = Number(entry.slide_index);
    const slide = content.slides[slideIndex - 1];
    if (!slide || typeof entry.slot !== "string") continue;
    const type = typeof slide.type === "string" ? slide.type : undefined;
    if (!slotsForSlide(schema, slideIndex, content.slide_count, type).includes(entry.slot)) continue;
    const note = cleanText(entry.note, ADDITION_NOTE_CHARS);
    const key = `${slideIndex}:${entry.slot}`;
    if (!note || seen.has(key)) continue;
    seen.add(key);
    out.push({ slide_index: slideIndex, slot: entry.slot, note, by: "writer" });
  }
  return out;
}

/** The writer's additions, and a mark from the check for each slot that the writer did not list. */
export function markAdditions(
  raw: unknown,
  content: LLMSlideResponse,
  schema: SlotSchema,
  inputText: string,
): MarkedAddition[] {
  const listed = readAdditions(raw, content, schema);
  const listedSlots = new Set(listed.map((a) => `${a.slide_index}:${a.slot}`));
  const checked = checkAgainstInput(content, schema, inputText).filter(
    (a) => !listedSlots.has(`${a.slide_index}:${a.slot}`),
  );
  return [...listed, ...checked].sort((a, b) => a.slide_index - b.slide_index);
}

/** The marks of the check in code: references and quotations that are not in the input text. */
export function checkAgainstInput(content: LLMSlideResponse, schema: SlotSchema, inputText: string): MarkedAddition[] {
  const source = normalizeForReferences(inputText);
  const sourceWords = wordsOf(inputText);
  const sourceRuns = new Set(runsOf(sourceWords));
  const out: MarkedAddition[] = [];

  for (const slide of content.slides) {
    const type = typeof slide.type === "string" ? slide.type : undefined;
    for (const slot of slotsForSlide(schema, slide.slide_index, content.slide_count, type)) {
      const text = slide[slot];
      if (typeof text !== "string") continue;
      const note =
        referenceNote(text, source) ??
        (schema.slots[slot]?.quote && !quoteFound(text, sourceWords, sourceRuns)
          ? "These words are not in the transcript."
          : quotedSpanNote(text, sourceWords, sourceRuns));
      if (note) out.push({ slide_index: slide.slide_index, slot, note, by: "check" });
    }
  }
  return out;
}

// ------------------------------------------------------------- quotations --

/** The words of a text, in lower case, without punctuation. "Don't" becomes "dont". */
function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘'`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** The length of a run of words that the quotation check compares. */
const RUN_WORDS = 4;

function runsOf(words: string[]): string[] {
  const runs: string[] = [];
  for (let i = 0; i + RUN_WORDS <= words.length; i++) runs.push(words.slice(i, i + RUN_WORDS).join(" "));
  return runs;
}

/** True when most of the quotation is in the input text, word for word. */
function quoteFound(text: string, sourceWords: string[], sourceRuns: Set<string>): boolean {
  const words = wordsOf(text);
  if (words.length === 0) return true;
  if (words.length < RUN_WORDS) return ` ${sourceWords.join(" ")} `.includes(` ${words.join(" ")} `);
  const runs = runsOf(words);
  return runs.filter((r) => sourceRuns.has(r)).length / runs.length >= MIN_QUOTE_MATCH;
}

/** A quotation of four or more words is checked. A shorter one is often a single term. */
const QUOTED_SPAN = /[“"]([^”"]+)[”"]/g;

function quotedSpanNote(text: string, sourceWords: string[], sourceRuns: Set<string>): string | null {
  for (const match of text.matchAll(QUOTED_SPAN)) {
    const span = match[1]!;
    if (wordsOf(span).length >= RUN_WORDS && !quoteFound(span, sourceWords, sourceRuns)) {
      return "The quoted words are not in the transcript.";
    }
  }
  return null;
}

// ------------------------------------------------------- Bible references --

/**
 * The books of the Bible, with the short forms that slides use. Each key is
 * the name that a note shows. A numbered book, such as 1 Peter, takes its
 * number from the reference.
 */
const BOOKS: Record<string, string[]> = {
  Genesis: ["genesis", "gen", "gn"],
  Exodus: ["exodus", "exod", "exo"],
  Leviticus: ["leviticus", "lev"],
  Numbers: ["numbers", "num"],
  Deuteronomy: ["deuteronomy", "deut", "dt"],
  Joshua: ["joshua", "josh"],
  Judges: ["judges", "judg"],
  Ruth: ["ruth"],
  Samuel: ["samuel", "sam"],
  Kings: ["kings", "kgs"],
  Chronicles: ["chronicles", "chron", "chr"],
  Ezra: ["ezra"],
  Nehemiah: ["nehemiah", "neh"],
  Esther: ["esther", "esth"],
  Job: ["job"],
  Psalm: ["psalms", "psalm", "psa", "ps"],
  Proverbs: ["proverbs", "prov"],
  Ecclesiastes: ["ecclesiastes", "eccl", "eccles"],
  "Song of Songs": ["song of songs", "song of solomon", "song"],
  Isaiah: ["isaiah", "isa"],
  Jeremiah: ["jeremiah", "jer"],
  Lamentations: ["lamentations", "lam"],
  Ezekiel: ["ezekiel", "ezek"],
  Daniel: ["daniel", "dan"],
  Hosea: ["hosea", "hos"],
  Joel: ["joel"],
  Amos: ["amos"],
  Obadiah: ["obadiah", "obad"],
  Jonah: ["jonah"],
  Micah: ["micah", "mic"],
  Nahum: ["nahum", "nah"],
  Habakkuk: ["habakkuk", "hab"],
  Zephaniah: ["zephaniah", "zeph"],
  Haggai: ["haggai", "hag"],
  Zechariah: ["zechariah", "zech"],
  Malachi: ["malachi", "mal"],
  Matthew: ["matthew", "matt", "mt"],
  Mark: ["mark", "mk"],
  Luke: ["luke", "lk"],
  John: ["john", "jn"],
  Acts: ["acts"],
  Romans: ["romans", "rom"],
  Corinthians: ["corinthians", "cor"],
  Galatians: ["galatians", "gal"],
  Ephesians: ["ephesians", "eph"],
  Philippians: ["philippians", "phil"],
  Colossians: ["colossians", "col"],
  Thessalonians: ["thessalonians", "thess"],
  Timothy: ["timothy", "tim"],
  Titus: ["titus"],
  Philemon: ["philemon", "philem"],
  Hebrews: ["hebrews", "heb"],
  James: ["james", "jas"],
  Peter: ["peter", "pet"],
  Jude: ["jude"],
  Revelation: ["revelation", "revelations", "rev"],
};

/** Each short form, with its book. Longer forms come first, so "song of songs" wins over "song". */
const ALIASES: Array<[string, string]> = Object.entries(BOOKS)
  .flatMap(([book, forms]) => forms.map((form): [string, string] => [form, book]))
  .sort((a, b) => b[0].length - a[0].length);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A reference on a slide: an optional book number, a book, a chapter and a verse, as in "1 Pet. 5:7". */
const REFERENCE = new RegExp(
  `(?:\\b([1-3])\\s?)?\\b(${ALIASES.map(([form]) => escapeRe(form).replace(/ /g, "\\s+")).join("|")})\\.?\\s+(\\d{1,3}):(\\d{1,3})`,
  "gi",
);

// "I" is not here: it is far more often the pronoun than a book number.
const ORDINALS: Record<string, string> = { first: "1", second: "2", third: "3", ii: "2", iii: "3" };

/**
 * The input text, ready to search for references: lower case, with "chapter"
 * and "verse" dropped and each punctuation mark a space. "Matthew chapter 16
 * verse 3" and "Matthew 16:3" both become "matthew 16 3".
 */
function normalizeForReferences(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w && !["chapter", "chapters", "verse", "verses", "vs", "v"].includes(w))
    .map((w) => ORDINALS[w] ?? w);
  return ` ${words.join(" ")} `;
}

/** True when the input text names this book, with its number for a numbered book. */
function namesBook(source: string, book: string, number: string | undefined, rest = ""): boolean {
  const prefix = number ? `${number} ` : "";
  return BOOKS[book]!.some((form) => source.includes(` ${prefix}${form} ${rest}`));
}

/** A note for the first reference on the slide that is not in the input text, or null. */
function referenceNote(text: string, source: string): string | null {
  for (const match of text.matchAll(REFERENCE)) {
    const [, number, form, chapter, verse] = match;
    const book = ALIASES.find(([alias]) => alias === form!.toLowerCase().replace(/\s+/g, " "))?.[1];
    if (!book) continue;
    const name = `${number ? `${number} ` : ""}${book} ${chapter}:${verse}`;
    if (namesBook(source, book, number, `${chapter} ${verse} `)) continue;
    if (namesBook(source, book, number, `${chapter} `)) {
      return `The speaker named ${number ? `${number} ` : ""}${book} ${chapter} but not verse ${verse}. Check ${name}.`;
    }
    return `${name} is not in the transcript. Check the reference.`;
  }
  return null;
}
