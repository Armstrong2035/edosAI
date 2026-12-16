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

-- A brand. Its styles are the templates whose schema.json names it as "group",
-- so the template files stay the one record of which style is in which brand.
-- This row keeps the details that the templates do not keep.
CREATE TABLE IF NOT EXISTS brands (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT NOT NULL UNIQUE COLLATE NOCASE,  -- the group name in schema.json
  handle             TEXT NOT NULL DEFAULT '',
  website            TEXT NOT NULL DEFAULT '',
  brief              TEXT NOT NULL DEFAULT '',
  colors             TEXT NOT NULL DEFAULT '[]',   -- JSON ["#RRGGBB", ...]
  logo               TEXT,                         -- data URI, or NULL
  direction_id       TEXT,                         -- the direction of its last style from a direction, or NULL
  direction_settings TEXT NOT NULL DEFAULT '{}',   -- JSON choices of the direction form for its next style
  writing_style      TEXT NOT NULL DEFAULT '',     -- the rules that the slide writer follows for the styles of this brand
  writing_style_source TEXT NOT NULL DEFAULT '',   -- where the writing style came from, such as a Research report
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A transcript that the arc finder (or, before arcs, the idea finder) split.
CREATE TABLE IF NOT EXISTS sources (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  text        TEXT NOT NULL,
  title       TEXT,
  timed       INTEGER NOT NULL DEFAULT 0,  -- 1 when the transcript has timestamps
  segments    TEXT,                        -- JSON [{start, end, text}]
  sections    TEXT,                        -- JSON map from the arc finder [{first, last, teaching, label}]; NULL for ideas
  template_ids TEXT,                       -- JSON [template id, ...]: the styles for the runs of its arcs
  variants    INTEGER NOT NULL DEFAULT 2,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- An arc or an idea in a transcript. Approval starts its run. The two kinds
-- share the review, so they share this table: an arc is an idea with a
-- central idea that is a claim, and with context segments.
CREATE TABLE IF NOT EXISTS ideas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id   INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL DEFAULT 'idea',  -- arc (find_arcs) or idea (find_ideas, the older transcripts)
  position    INTEGER NOT NULL,
  title       TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '',     -- one sentence. For an arc, its central idea
  text        TEXT NOT NULL,                -- the input text of the run
  ranges      TEXT NOT NULL,                -- JSON [[first, last], ...] segment numbers. For an arc, its primary segments
  context     TEXT NOT NULL DEFAULT '[]',   -- JSON ranges that give the setting of an arc. Not in the run text
  archetype   TEXT,
  suggested   TEXT,                         -- the archetype that the model suggested
  suggested_reason TEXT NOT NULL DEFAULT '',  -- why the model suggested it
  status      TEXT NOT NULL DEFAULT 'draft',  -- draft, approved or rejected
  run_id      INTEGER REFERENCES generation_runs(id),
  text_edited INTEGER NOT NULL DEFAULT 0,
  template_ids TEXT,                        -- JSON styles of this arc, or NULL for the styles of its transcript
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
  fit          TEXT,                     -- JSON [SlotFit] of the last render, or NULL from before it was kept
  edited       TEXT,                     -- JSON [slot name] that a person changed in the touch-up, or NULL
  additions    TEXT,                     -- JSON [SlideAddition]: text that goes beyond the input text, or NULL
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

-- Tracked accounts and channels for the Carousel Intelligence scanner.
CREATE TABLE IF NOT EXISTS intel_watchlist (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  platform   TEXT NOT NULL,               -- tiktok, instagram or youtube
  handle     TEXT NOT NULL,
  label      TEXT NOT NULL DEFAULT '',
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (platform, handle)
);

-- One cross-platform carousel intelligence scan and synthesized study.
CREATE TABLE IF NOT EXISTS intel_studies (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  title          TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',  -- pending, running, complete, failed
  step           TEXT NOT NULL DEFAULT 'Queued',
  config_json    TEXT NOT NULL,
  summary_json   TEXT,
  markdown       TEXT,
  post_count     INTEGER NOT NULL DEFAULT 0,
  analyzed_count INTEGER NOT NULL DEFAULT 0,
  error          TEXT,
  writing_style_json  TEXT,                -- JSON WritingStyle from the top posts, or NULL
  writing_style_error TEXT,                -- why the report has no writing style, or NULL
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at   TEXT
);

-- Scraped and ranked posts belonging to an intelligence study.
CREATE TABLE IF NOT EXISTS intel_posts (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  study_id           INTEGER NOT NULL REFERENCES intel_studies(id) ON DELETE CASCADE,
  platform           TEXT NOT NULL,
  kind               TEXT NOT NULL,       -- carousel or video
  external_id        TEXT NOT NULL,
  url                TEXT NOT NULL,
  author_handle      TEXT NOT NULL,
  author_followers   INTEGER,
  title              TEXT NOT NULL DEFAULT '',
  caption            TEXT NOT NULL DEFAULT '',
  published_at       TEXT,
  slide_urls_json    TEXT NOT NULL,
  local_slides_json  TEXT NOT NULL DEFAULT '[]',
  metrics_json       TEXT NOT NULL,
  engagement_value   REAL NOT NULL DEFAULT 0,
  outlier_multiplier REAL NOT NULL DEFAULT 1,
  outlier_score      REAL NOT NULL DEFAULT 0,
  outlier_reason     TEXT NOT NULL DEFAULT '',
  analysis_json      TEXT
);

CREATE INDEX IF NOT EXISTS idx_intel_posts_study ON intel_posts(study_id, outlier_score DESC);
