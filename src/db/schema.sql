-- Data model from spec section 3.
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS templates (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  slug           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  html_path      TEXT NOT NULL,
  width          INTEGER NOT NULL,
  height         INTEGER NOT NULL,
  slot_schema    TEXT NOT NULL,          -- JSON
  thumbnail_path TEXT,
  -- 0 when the template directory is gone. The row stays so that past runs
  -- keep a readable template name; the picker hides it.
  active         INTEGER NOT NULL DEFAULT 1
);

-- A transcript that the idea finder split into ideas.
CREATE TABLE IF NOT EXISTS sources (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  text        TEXT NOT NULL,
  title       TEXT,
  timed       INTEGER NOT NULL DEFAULT 0,  -- 1 when the transcript has timestamps
  segments    TEXT,                        -- JSON [{start, end, text}]
  template_id INTEGER,                     -- the style for the runs of its ideas
  variants    INTEGER NOT NULL DEFAULT 2,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- An idea in a transcript. Approval starts its run.
CREATE TABLE IF NOT EXISTS ideas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id   INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  title       TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '',
  text        TEXT NOT NULL,                -- the input text of the run
  ranges      TEXT NOT NULL,                -- JSON [[first, last], ...] segment numbers
  archetype   TEXT,
  suggested   TEXT,                         -- the archetype that the model suggested
  suggested_reason TEXT NOT NULL DEFAULT '',  -- why the model suggested it
  status      TEXT NOT NULL DEFAULT 'draft',  -- draft, approved or rejected
  run_id      INTEGER REFERENCES generation_runs(id),
  text_edited INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS generation_runs (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  input_text            TEXT NOT NULL,
  title                 TEXT,            -- the idea name, or NULL
  source_id             INTEGER REFERENCES sources(id),  -- the long text, or NULL
  selected_template_ids TEXT NOT NULL,   -- JSON array
  variants_per_template INTEGER NOT NULL,
  status                TEXT NOT NULL DEFAULT 'pending',
  created_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS carousel_variants (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id                INTEGER NOT NULL REFERENCES generation_runs(id) ON DELETE CASCADE,
  template_id           INTEGER NOT NULL REFERENCES templates(id),
  variant_index         INTEGER NOT NULL,
  slide_count           INTEGER,
  deepseek_raw_response TEXT,            -- JSON
  status                TEXT NOT NULL DEFAULT 'pending',
  zip_path              TEXT,
  error                 TEXT,
  archetype             TEXT,            -- the picked archetype, or NULL
  UNIQUE (run_id, template_id, variant_index)
);

CREATE TABLE IF NOT EXISTS slides (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id   INTEGER NOT NULL REFERENCES carousel_variants(id) ON DELETE CASCADE,
  slide_index  INTEGER NOT NULL,
  content_json TEXT NOT NULL,            -- JSON
  image_path   TEXT,
  UNIQUE (variant_id, slide_index)
);

-- Sampled vision-check results (spec section 4, bottom row).
CREATE TABLE IF NOT EXISTS vision_checks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slide_id    INTEGER NOT NULL REFERENCES slides(id) ON DELETE CASCADE,
  verdict     TEXT NOT NULL,
  issues      TEXT NOT NULL,             -- JSON array
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Shared narrative archetypes. Every style can use every archetype.
CREATE TABLE IF NOT EXISTS archetypes (
  key         TEXT PRIMARY KEY,          -- runs store it, so it never changes
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instruction TEXT NOT NULL,             -- for the model
  min_slides  INTEGER,                   -- NULL: the style's range
  max_slides  INTEGER,
  steps       TEXT,                      -- JSON locked order, or NULL
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_variants_run ON carousel_variants(run_id);
CREATE INDEX IF NOT EXISTS idx_slides_variant ON slides(variant_id);
CREATE INDEX IF NOT EXISTS idx_vision_slide ON vision_checks(slide_id);

-- Every live model call through src/llm/gateway.ts, for cost, latency and drift tracking.
CREATE TABLE IF NOT EXISTS model_calls (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  tool               TEXT NOT NULL,
  provider           TEXT NOT NULL,          -- deepseek or openai
  requested_model    TEXT NOT NULL,
  response_model     TEXT,                   -- resolved model name in the reply
  system_fingerprint TEXT,                   -- provider build fingerprint, when sent
  temperature        REAL,                   -- NULL when the model takes no temperature
  prompt_fingerprint TEXT NOT NULL,          -- 16-char SHA-256 of the request payload
  attempt            INTEGER NOT NULL DEFAULT 1,
  duration_ms        INTEGER NOT NULL,
  input_tokens       INTEGER,
  cached_tokens      INTEGER,
  output_tokens      INTEGER,
  cost_usd           REAL,                   -- NULL when no price entry matches
  status             TEXT NOT NULL,          -- ok, bad_reply, refused, too_long, empty, failed
  error              TEXT,
  created_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_model_calls_tool ON model_calls(tool);
CREATE INDEX IF NOT EXISTS idx_model_calls_created ON model_calls(created_at);
