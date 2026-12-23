import { ADDITION_NOTE_CHARS, MIN_QUOTE_MATCH } from "../behaviour/limits.js";
import { cleanText } from "./text.js";
import { codeArtFigureText, slotsForSlide } from "../templates/inject.js";
import { isCodeArtMode, type LLMSlideResponse, type SlideAddition, type SlotSchema } from "../types.js";

/**
 * The marks of slide text that goes beyond the input text.
 *
 * The writer may add things that the speaker did not say, but each addition
 * must show. The writer lists its own additions. This module reads that list,
 * and then checks three things in code that the writer can miss:
 *
 * - a Bible reference, such as "Matthew 16:3", that is not in the input text;
 * - a quotation that is not in the input text: a slot that the template marks
 *   as `quote`, or words in double quotation marks;
 * - a number that is not in the input text, in a slot that the template marks
 *   as `figures`, such as the values of a chart.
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

/** The marks of the check in code: references, quotations and figures that are not in the input text. */
export function checkAgainstInput(content: LLMSlideResponse, schema: SlotSchema, inputText: string): MarkedAddition[] {
  const source = normalizeForReferences(inputText);
  const sourceWords = wordsOf(inputText);
  const sourceRuns = new Set(runsOf(sourceWords));
  const sourceFigures = new Set(figuresIn(inputText).flatMap((figure) => figure.readings));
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
          : quotedSpanNote(text, sourceWords, sourceRuns)) ??
        (schema.slots[slot]?.figures ? figuresNote(figureTextOf(schema, slot, text), sourceFigures) : null);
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

// ---------------------------------------------------------------- figures --

/** A number in digits, with an optional scale, as in "1,000", "4.5k" or "20 thousand". The "m" of "20 min" is no scale. */
const DIGITS = /(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:\s*(thousand|million|billion|bn|k|m|b)(?![a-z]))?/gi;

const SCALE_VALUES: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9 };

const SMALL_NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS_WORDS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE_WORDS: Record<string, number> = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 };

/** One number of a text, and the values that it can mean: "4.5k" can be 4.5 or 4500. */
interface Figure {
  text: string;
  readings: string[];
}

/** A value as a key: rounded, so that 1.2 * 1000 and 1200 are the same key. */
const figureKey = (n: number) => String(Math.round(n * 1000) / 1000);

/** The numbers of a text: in digits, and in words, as a speaker says "twenty five" or "a thousand". */
function figuresIn(text: string): Figure[] {
  const figures: Figure[] = [];
  for (const match of text.matchAll(DIGITS)) {
    const base = Number.parseFloat(`${match[1]!.replace(/,/g, "")}${match[2] ? `.${match[2]}` : ""}`);
    const scale = match[3] ? SCALE_VALUES[match[3].toLowerCase()]! : 1;
    figures.push({ text: match[0].trim(), readings: [figureKey(base), figureKey(base * scale)] });
  }
  let words: string[] = [];
  let total = 0;
  let current = 0;
  const flush = () => {
    if (words.length) figures.push({ text: words.join(" "), readings: [figureKey(total + current)] });
    words = [];
    total = 0;
    current = 0;
  };
  for (const word of wordsOf(text)) {
    const small = SMALL_NUMBER_WORDS.indexOf(word);
    if (small >= 0) current += small;
    else if (TENS_WORDS[word] !== undefined) current += TENS_WORDS[word]!;
    else if (word === "hundred") current = (current || 1) * 100;
    else if (SCALE_WORDS[word] !== undefined) {
      total += (current || 1) * SCALE_WORDS[word]!;
      current = 0;
    } else if (word === "and" && words.length) continue;
    else {
      flush();
      continue;
    }
    words.push(word);
  }
  flush();
  return figures;
}

/** A note that names the numbers of a slot that are not in the input text, or null. */
function figuresNote(text: string, sourceFigures: Set<string>): string | null {
  const missing = figuresIn(text).filter((figure) => !figure.readings.some((reading) => sourceFigures.has(reading)));
  if (missing.length === 0) return null;
  return `These numbers are not in the transcript: ${missing.map((figure) => figure.text).join(", ")}. Check them.`;
}

/** The text of a slot that holds its figures: the values of a chart, or all of the text. */
function figureTextOf(schema: SlotSchema, slot: string, text: string): string {
  const mode = schema.visuals?.mode;
  return schema.slots[slot]?.type === "image" && isCodeArtMode(mode) ? codeArtFigureText(mode, text) : text;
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
