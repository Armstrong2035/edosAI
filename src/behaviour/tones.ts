/**
 * Built-in writing tones and custom-tone building blocks.
 *
 * Lives in the Behaviour Manifest (`src/behaviour/`) because every string here
 * directly shapes how `write_slides` writes slide copy. Must import nothing
 * from outside `src/behaviour/`.
 */

export type ToneReadingLevel = "ultra_simple" | "everyday" | "smart_crisp";
export type ToneRhythm = "short_punchy" | "balanced" | "flowing";
export type ToneTraitId =
  | "warm"
  | "direct"
  | "calm"
  | "story_led"
  | "witty"
  | "no_hype"
  | "speak_to_you"
  | "grounded";

export interface ToneOptionMeta<T extends string> {
  id: T;
  label: string;
  hint: string;
  instruction: string;
}

export interface PresetTone {
  id: string;
  name: string;
  tagline: string;
  bestFor: string;
  sampleLine: string;
  readingLevel: ToneReadingLevel;
  rhythm: ToneRhythm;
  traits: readonly ToneTraitId[];
  rules: string;
  beforeAfter: {
    raw: string;
    better: string;
  };
}

export const DEFAULT_TONE_ID = "plain_simple";

export const TONE_READING_LEVELS: readonly ToneOptionMeta<ToneReadingLevel>[] = [
  {
    id: "ultra_simple",
    label: "Ultra-simple",
    hint: "Everyday Grade 6–7 words anyone can scan in 2 seconds.",
    instruction:
      "Write at a Grade 6–7 reading level. Use short, everyday spoken words. Translate academic, corporate, or heavy theological terms into plain language unless the speaker is explicitly defining that word.",
  },
  {
    id: "everyday",
    label: "Everyday clear",
    hint: "Natural spoken English — clear, human, never stiff.",
    instruction:
      "Write in natural, clear everyday English. Keep sentences easy to scan on a phone screen and explain any specialized term in plain words.",
  },
  {
    id: "smart_crisp",
    label: "Smart & crisp",
    hint: "Sharp editorial vocabulary with zero academic bloat.",
    instruction:
      "Write with crisp, intelligent clarity. Precise words are welcome, but cut all academic padding, throat-clearing, and multi-clause sentences.",
  },
];

export const TONE_RHYTHMS: readonly ToneOptionMeta<ToneRhythm>[] = [
  {
    id: "short_punchy",
    label: "Short & punchy",
    hint: "Under 10–12 words per sentence. Clean line breaks.",
    instruction:
      "Keep sentences short and punchy (aim for 6 to 12 words per sentence). Prefer one clear thought per sentence instead of chaining clauses with commas.",
  },
  {
    id: "balanced",
    label: "Balanced",
    hint: "Mix of short hooks and one fuller supporting line.",
    instruction:
      "Use a short hook sentence followed by one clear supporting sentence. Keep every sentence under 16 words.",
  },
  {
    id: "flowing",
    label: "Measured & calm",
    hint: "Unrushed cadence with room to breathe.",
    instruction:
      "Use a calm, unhurried cadence. Vary short and medium sentences smoothly, but never write dense walls of text.",
  },
];

export const TONE_TRAITS: readonly ToneOptionMeta<ToneTraitId>[] = [
  {
    id: "warm",
    label: "Warm",
    hint: "Human, caring, approachable.",
    instruction: "Sound warm, human, and encouraging — never cold or clinical.",
  },
  {
    id: "direct",
    label: "Direct",
    hint: "Says the point cleanly with zero hedging.",
    instruction: "State the point directly. Drop hedging words like 'perhaps', 'maybe', or 'sometimes'.",
  },
  {
    id: "calm",
    label: "Calm",
    hint: "Steady and composed, never shouting.",
    instruction: "Keep a calm, grounded voice. Avoid exclamation marks, ALL CAPS hype, or clickbait urgency.",
  },
  {
    id: "story_led",
    label: "Story-led",
    hint: "Opens with a concrete moment or person.",
    instruction: "Anchor abstract ideas in concrete moments, people, or scenes from the talk.",
  },
  {
    id: "witty",
    label: "Playful wit",
    hint: "Light, sharp personality without cringe slang.",
    instruction: "Bring light, confident wit and memorable one-liners without forced slang or corny jokes.",
  },
  {
    id: "no_hype",
    label: "No hype",
    hint: "Zero buzzwords or dramatic exaggeration.",
    instruction: "Avoid hype, hustle clichés, and empty superlatives.",
  },
  {
    id: "speak_to_you",
    label: "Speak to 'you'",
    hint: "Direct second-person conversation.",
    instruction: "Speak directly to one reader using 'you' instead of lecturing an abstract crowd.",
  },
  {
    id: "grounded",
    label: "Grounded",
    hint: "Honest, humble, lived-in wisdom.",
    instruction: "Sound honest and lived-in, like someone sharing a lesson they earned, never lecturing from above.",
  },
];

export const PRESET_TONES: readonly PresetTone[] = [
  {
    id: "plain_simple",
    name: "Plain & Simple",
    tagline: "Easy to read in 3 seconds. Turns dense talks into clear everyday lines.",
    bestFor: "Sermons, teaching, deep talks, everyday readers",
    sampleLine: "You're exhausted because you keep rehearsing yesterday's battles. That door is already closed.",
    readingLevel: "ultra_simple",
    rhythm: "short_punchy",
    traits: ["direct", "speak_to_you", "no_hype"],
    rules:
      "Prioritize effortless readability above everything. Break complex ideas into one simple claim per slide. Keep the speaker's vivid everyday images and key terms, but strip out long clauses, formal syntax, and heavy jargon so a busy reader understands every slide on the first glance.",
    beforeAfter: {
      raw: "The fundamental reason believers experience persistent spiritual fatigue is that they continue rehearsing past conflicts in seasons God has already concluded.",
      better: "You stay exhausted because you keep rehearsing yesterday's battles. God already closed that door.",
    },
  },
  {
    id: "warm_pastoral",
    name: "Warm & Pastoral",
    tagline: "Gentle, grounded, human warmth without sounding academic or preachy.",
    bestFor: "Faith, devotionals, reflection, coaching",
    sampleLine: "Peace rarely shows up when life gets quiet. It grows when you stop carrying what isn't yours.",
    readingLevel: "ultra_simple",
    rhythm: "balanced",
    traits: ["warm", "grounded", "speak_to_you", "calm"],
    rules:
      "Speak like a wise, caring friend sitting across the table. Keep the depth of the message while making every sentence soft, plain, and personal. Use contractions naturally. Never sound like a textbook or a stern lecture.",
    beforeAfter: {
      raw: "Authentic interior peace is not contingent upon the cessation of external turbulence, but rather upon relinquishing misplaced burdens.",
      better: "Peace doesn't wait for life to get quiet. It starts when you put down what was never yours to carry.",
    },
  },
  {
    id: "sharp_direct",
    name: "Sharp & Direct",
    tagline: "High-conviction, punchy lines with zero fluff or softeners.",
    bestFor: "Founders, leadership, strategy, Dark Editorial",
    sampleLine: "Most teams don't lack effort. They lack one decision they refuse to undo.",
    readingLevel: "smart_crisp",
    rhythm: "short_punchy",
    traits: ["direct", "no_hype"],
    rules:
      "Lead with bold, clean assertions and sharp contrasts. Cut every filler word, qualifier, and soft transition. Every slide should feel like an underlined sentence from an operator's notebook.",
    beforeAfter: {
      raw: "In many organizations, the challenge is often less about how hard people are working and more about a lack of firm commitment to prior strategic choices.",
      better: "Most teams don't lack effort. They lack a decision they refuse to undo.",
    },
  },
  {
    id: "friendly_chat",
    name: "Friendly & Conversational",
    tagline: "Like texting a smart friend. Relaxed, spoken, relatable.",
    bestFor: "Personal brands, Quote / Post Cards, podcasts",
    sampleLine: "Honestly, most good advice sounds boring until the day it saves you.",
    readingLevel: "everyday",
    rhythm: "short_punchy",
    traits: ["warm", "speak_to_you", "grounded"],
    rules:
      "Write the way real people actually talk. Use contractions ('don't', 'you're', 'it's'), occasional rhetorical questions, and everyday phrasing. Never sound stiff, corporate, or overly polished.",
    beforeAfter: {
      raw: "Sound counsel frequently appears mundane at the moment it is delivered, yet proves indispensable during periods of crisis.",
      better: "Good advice sounds boring — right up until the day it saves you.",
    },
  },
  {
    id: "storyteller",
    name: "Storyteller",
    tagline: "Leads with a human moment or tension before landing the takeaway.",
    bestFor: "Testimonies, interviews, founder journeys",
    sampleLine: "He stood on stage for forty minutes and never once looked down at his notes.",
    readingLevel: "everyday",
    rhythm: "balanced",
    traits: ["story_led", "warm", "grounded"],
    rules:
      "Open with a real scene, tension, or concrete detail from the speaker's story. Let the reader feel the moment first, then land the meaning cleanly on the later slides. Keep sensory verbs and concrete nouns.",
    beforeAfter: {
      raw: "Preparation yields confidence under pressure, as demonstrated by the speaker's effortless delivery throughout the keynote.",
      better: "Forty minutes on stage. Zero notes. That kind of calm is built months before the lights turn on.",
    },
  },
  {
    id: "practical_teacher",
    name: "Practical Teacher",
    tagline: "Clear, concrete, actionable. Turns big ideas into 'do this, not that'.",
    bestFor: "Tutorials, playbooks, frameworks, educators",
    sampleLine: "Before you hit publish, delete your first sentence. That's where the warm-up hides.",
    readingLevel: "everyday",
    rhythm: "short_punchy",
    traits: ["direct", "speak_to_you", "no_hype"],
    rules:
      "Make every slide usable today. Favor concrete verbs, clear contrasts ('stop doing X — do Y'), and specific examples over abstract theory. Every takeaway should answer 'what do I actually do next?'",
    beforeAfter: {
      raw: "Eliminating introductory preamble enhances reader engagement by accelerating exposure to the core proposition.",
      better: "Delete your first paragraph. Most drafts warm up for three lines before saying anything real.",
    },
  },
  {
    id: "editorial_calm",
    name: "Editorial & Calm",
    tagline: "Thoughtful magazine clarity. Understated, sharp, zero clickbait.",
    bestFor: "Essays, newsletters, Editorial Paper",
    sampleLine: "Quiet clarity outlasts loud volume.",
    readingLevel: "smart_crisp",
    rhythm: "flowing",
    traits: ["calm", "no_hype", "grounded"],
    rules:
      "Write with the quiet authority of a print essay. Let strong ideas carry their own weight without exclamation marks, clickbait hooks, or dramatic filler. Crisp, memorable phrasing with generous breathing room.",
    beforeAfter: {
      raw: "You won't believe how much better your writing gets when you stop chasing viral noise and focus on being super clear!",
      better: "Quiet clarity outlasts loud volume.",
    },
  },
  {
    id: "playful_bold",
    name: "Playful & Bold",
    tagline: "Cheeky, energetic one-liners with strong brand personality.",
    bestFor: "Consumer brands, food/lifestyle, Revibe",
    sampleLine: "Your hot sauce shouldn't need a disclaimer. Ours does.",
    readingLevel: "ultra_simple",
    rhythm: "short_punchy",
    traits: ["witty", "direct", "speak_to_you"],
    rules:
      "Keep lines tight, bold, and fun to read aloud. Use crisp setups and punchy payoffs, vivid everyday comparisons, and real confidence. Never slip into corporate-speak or try-hard internet slang.",
    beforeAfter: {
      raw: "Our artisanal chili condiment delivers an exceptionally intense flavor profile crafted for adventurous palates.",
      better: "Mild is a polite word for boring. One spoon and you'll get it.",
    },
  },
];
