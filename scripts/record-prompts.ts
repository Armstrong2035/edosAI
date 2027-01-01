/**
 * `npm run prompts -- <out.json>`: records every model request that the tools
 * send for a fixed set of inputs, with the network stubbed. No key and no
 * money are needed.
 *
 * Use it to prove that a change to src/behaviour/ or to a prompt builder
 * changed no text: record before the change, record after it, and compare the
 * two files. The script prints a fingerprint, so equal fingerprints mean equal
 * requests.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Real keys turn the mocks off. The stubbed fetch below means no call leaves this machine.
process.env.DEEPSEEK_API_KEY = "stub";
process.env.OPENAI_API_KEY = "stub";
process.env.VISION_SAMPLE_RATE = "1";

const outFile = process.argv[2];
if (!outFile) {
  console.error("Usage: npm run prompts -- <out.json>");
  process.exit(1);
}

const requests: unknown[] = [];
let reply = "{}";
let openaiReply = "";

globalThis.fetch = (async (input: unknown, init?: { body?: unknown }) => {
  const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
  requests.push({ url, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
  const content = url.includes("openai") ? openaiReply || '{"verdict":"pass","issues":[],"note":""}' : reply;
  const body = url.includes("openai")
    ? { id: "stub", object: "chat.completion", created: 0, model: "stub", choices: [{ index: 0, message: { role: "assistant", content, refusal: null }, finish_reason: "stop" }] }
    : { choices: [{ message: { content } }] };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

// After the stub and the keys, so that the config reads them.
const { config } = await import("../src/config.js");
const { TOOLS } = await import("../src/tools/registry.js");
const { templateRecordFromDir } = await import("../src/templates/registry.js");
const { parseTranscript } = await import("../src/transcripts/parse.js");
type Archetype = import("../src/types.js").Archetype;

const typed = templateRecordFromDir(path.join(config.templatesDir, "god-protocol-editorial-v1"));
const role = templateRecordFromDir(path.join(config.templatesDir, "bold-quote-v1"));
const starters = (JSON.parse(fs.readFileSync(path.join(config.root, "archetypes", "starters.json"), "utf8")) as { archetypes: Archetype[] }).archetypes;
const withSteps = starters.find((a) => a.steps) ?? null;
const noSteps = starters.find((a) => !a.steps) ?? null;
const input = "Faith grows while you wait. Abraham waited twenty five years. Waiting is not passive. Pray. Serve. Hope.";
const transcript = Array.from({ length: 14 }, (_, i) => `[${i}:0${i % 10}] Sentence ${i} about faith and waiting.`).join("\n");
const segments = parseTranscript(transcript).segments;
const slide = path.join(config.templatesDir, "god-protocol-editorial-v1", "fixtures", "reference");
const slideImage = path.join(slide, fs.readdirSync(slide).find((f) => f.endsWith(".png"))!);

const recorded: Record<string, unknown> = {};
async function record(name: string, replyText: string, call: () => Promise<unknown>): Promise<void> {
  requests.length = 0;
  reply = replyText;
  const output = await call();
  recorded[name] = { requests: structuredClone(requests), output };
}

const variants: Array<[string, typeof typed, number, Archetype | null]> = [
  ["typed, no archetype, first variant", typed, 0, null],
  ["typed, no archetype, second variant", typed, 1, null],
  ["typed, locked order", typed, 0, withSteps],
  ["typed, archetype without order", typed, 1, noSteps],
  ["roles, no archetype", role, 0, null],
  ["roles, archetype, third variant", role, 2, noSteps],
];
for (const [name, t, variantIndex, archetype] of variants) {
  await record(`write_slides: ${name}`, "{}", () =>
    TOOLS.write_slides({ inputText: input, schema: t.slot_schema, variantIndex, archetype }),
  );
}
for (const [name, t, archetype] of [["typed", typed, withSteps], ["roles", role, null]] as const) {
  await record(`rewrite_slot: ${name}`, "Shorter text", () =>
    TOOLS.rewrite_slot({ inputText: input, schema: t.slot_schema, archetype, slideIndex: 2, slotName: "body", currentText: "A long body text here", targetChars: 12 }),
  );
}
await record("find_ideas", JSON.stringify({ ideas: [{ title: "T", summary: "S", ranges: [[0, 1]], archetype: starters[0]!.key, archetype_reason: "Fits." }] }), () =>
  TOOLS.find_ideas({ segments, maxIdeas: 4, archetypes: starters }),
);
const lastSegment = segments.length - 1;
await record(
  "find_arcs",
  JSON.stringify({
    sections: [{ first: 0, last: lastSegment, teaching: true, label: "L" }],
    arcs: [{ title: "T", central_idea: "C", primary: [[0, 1]], context: [] }],
  }),
  () => TOOLS.find_arcs({ segments }),
);
await record("refine_idea", JSON.stringify({ title: "T2", summary: "S2", ranges: [[0, 1]], archetype: null, archetype_reason: "" }), () =>
  TOOLS.refine_idea({
    segments,
    idea: { title: "T", summary: "S", ranges: [[0, 2]], archetype: starters[0]!.key },
    otherRanges: [[[5, 6]]],
    note: "make it shorter",
    archetypes: starters,
  }),
);
await record("check_slide", "", () => TOOLS.check_slide({ imagePath: slideImage, slideIndex: 1 }));
openaiReply = JSON.stringify({
  hook_text: "Faith waits well",
  hook_mechanism: "Contrarian claim",
  narrative_arc: "Claim to proof to action",
  visual_style: "Dark serif layout",
  cta_mechanism: "Save prompt",
  why_it_performed: "Clear tension",
  slides: [{ slide_index: 1, role: "hook", extracted_text: "Faith waits well", word_count: 3 }],
});
await record("analyze_carousel", "", () =>
  TOOLS.analyze_carousel({
    platform: "instagram",
    kind: "carousel",
    authorHandle: "thegodprotocol",
    outlierReason: "4.0× creator median",
    metricsSummary: "5,000 likes · 200 comments",
    caption: "Faith grows while you wait.",
    totalSlides: 5,
    imagePaths: [slideImage],
  }),
);
openaiReply = "";
await record(
  "write_carousel_study",
  JSON.stringify({
    headline: "Distinctions win",
    executive_summary: "Short hooks won.",
    hook_patterns: [{ name: "Contrast", formula: "X is not Y", why_it_works: "Clear", examples: ["@a"] }],
    pacing_and_structure: { ideal_slide_range: [5, 7], density_rule: "Short", progression_patterns: ["A->B"], cta_patterns: ["Save"] },
    visual_principles: ["High contrast"],
    topic_and_angle_signals: ["Key terms"],
    proposed_archetypes: [{ name: "Contrast Arc", description: "D", instruction: "Open with contrast.", min_slides: 5, max_slides: 7 }],
  }),
  () =>
    TOOLS.write_carousel_study({
      studyTitle: "Faith study",
      posts: [
        {
          platform: "instagram",
          kind: "carousel",
          externalId: "1",
          url: "https://www.instagram.com/p/abc/",
          authorHandle: "thegodprotocol",
          authorFollowers: 10000,
          title: "Faith waits",
          caption: "Faith grows while you wait.",
          publishedAt: null,
          slideUrls: ["https://example.com/1.png", "https://example.com/2.png"],
          metrics: { views: null, likes: 5000, comments: 200, shares: null, saves: null },
          engagementValue: 5600,
          outlierMultiplier: 4,
          outlierScore: 16,
          outlierReason: "4.0× creator median",
        },
      ],
      deconstructed: [],
    }),
);

/** A top post from one creator with its analysis, as find_writing_style reads it. */
const studiedPost = (n: number, authorHandle: string) => ({
  post: {
    platform: "instagram" as const,
    kind: "carousel" as const,
    externalId: String(n),
    url: `https://www.instagram.com/p/${n}/`,
    authorHandle,
    authorFollowers: 10000,
    title: "",
    caption: "Faith grows while you wait.",
    publishedAt: null,
    slideUrls: ["https://example.com/1.png", "https://example.com/2.png", "https://example.com/3.png"],
    metrics: { views: null, likes: 5000, comments: 200, shares: null, saves: null },
    engagementValue: 5600,
    outlierMultiplier: 4,
    outlierScore: 16,
    outlierReason: "4.0× creator median",
  },
  analysis: {
    visual_inspected: true,
    hook_text: `Faith waits well ${n}`,
    hook_mechanism: "Contrarian claim",
    narrative_arc: "Claim to proof to action",
    visual_style: "Dark serif layout",
    cta_mechanism: "Save prompt",
    why_it_performed: "Clear tension",
    slides: [
      { slide_index: 1, role: "hook", extracted_text: `Faith waits well ${n}`, word_count: 4 },
      { slide_index: 2, role: "proof", extracted_text: "Abraham waited twenty five years for the promise", word_count: 8 },
      { slide_index: 3, role: "cta", extracted_text: "Save this", word_count: 2 },
    ],
  },
});
await record(
  "find_writing_style",
  JSON.stringify({ rules: [{ kind: "hook", rule: "Open with a short claim.", posts: [1, 3] }] }),
  () => TOOLS.find_writing_style({ posts: [studiedPost(1, "thegodprotocol"), studiedPost(2, "thegodprotocol"), studiedPost(3, "gracechurch")] }),
);
const writingStyle = "- First slide: Open with a short claim.\n- Words on a middle slide: 8.";
await record("write_slides: typed, brand writing style", "{}", () =>
  TOOLS.write_slides({ inputText: input, schema: typed.slot_schema, variantIndex: 0, archetype: null, writingStyle }),
);
await record("rewrite_slot: roles, brand writing style", "Shorter text", () =>
  TOOLS.rewrite_slot({ inputText: input, schema: role.slot_schema, archetype: null, slideIndex: 2, slotName: "body", currentText: "A long body text here", targetChars: 12, writingStyle }),
);
const matchInput = {
  request: "sermon recaps",
  authorHandle: "cci_global",
  caption: "Here are the key points from Sunday's message.",
  totalSlides: 8,
};
// MATCH_POST_VISION is "deepseek", so DeepSeek reads the slides.
await record(
  "match_post: slides",
  JSON.stringify({ match: true, confidence: "high", reason: "Slide 1 says Sermon Recap.", cover_text: "Sermon Recap" }),
  () => TOOLS.match_post({ ...matchInput, imagePaths: [slideImage, slideImage] }),
);
await record("match_post: caption only", JSON.stringify({ match: true, confidence: "medium", reason: "The caption sums up a message." }), () =>
  TOOLS.match_post({ ...matchInput, imagePaths: [] }),
);

const json =JSON.stringify(recorded, null, 2);
fs.writeFileSync(outFile, json);
const count = Object.values(recorded).reduce((n, r) => n + (r as { requests: unknown[] }).requests.length, 0);
const fingerprint = crypto.createHash("sha256").update(json).digest("hex").slice(0, 16);
console.log(`${count} model requests in ${Object.keys(recorded).length} records -> ${outFile}`);
console.log(`fingerprint ${fingerprint}`);
