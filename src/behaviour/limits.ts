/** The numbers that bound a model step or a reply. */

// A DeepSeek call waits this many seconds for the reply. A call that raises the
// output cap expects a long reply, so it waits LONG_MODEL_CALL_SECONDS.
export const MODEL_CALL_SECONDS = 120;
export const LONG_MODEL_CALL_SECONDS = 300;

// Spec section 9: a reply that breaks the schema gets one more try. So a model
// step makes at most this many calls.
export const MODEL_ATTEMPTS = 2;

// The idea finder. It finds at most MAX_IDEAS ideas, and DEFAULT_IDEAS when the
// person does not choose a number.
export const MAX_IDEAS = 10;
export const DEFAULT_IDEAS = 5;

// The shortest and the longest transcript that the idea finder accepts, in characters.
export const MIN_SOURCE_CHARS = 200;
export const MAX_SOURCE_CHARS = 200_000;

// The output cap of the idea finder. A list of ideas is longer than the default.
export const IDEAS_MAX_OUTPUT_TOKENS = 4000;

// The longest title, summary and archetype reason of an idea, in characters.
// The idea prompt tells the model these numbers, and the code cuts a longer reply.
export const IDEA_TITLE_CHARS = 80;
export const IDEA_SUMMARY_CHARS = 200;
export const IDEA_REASON_CHARS = 160;

// An idea with no title gets the first words of its text, up to this many characters.
export const IDEA_FALLBACK_TITLE_CHARS = 60;

// An archetype with no description shows the model the start of its instruction,
// up to this many characters.
export const ARCHETYPE_EXCERPT_CHARS = 160;

// The output cap of the layout checker. The schema keeps the reply short.
export const VISION_MAX_OUTPUT_TOKENS = 600;
