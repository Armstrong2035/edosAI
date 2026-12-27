-- Data model from spec section 3.
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- A workspace owns brands, styles, transcripts, carousels, formats and
-- reports. Each user has one workspace now. The members table lets a team
-- share one workspace later, with no move of data.
--
-- In each table that a workspace owns, workspace_id is NULL for data from
-- before workspaces. `npm run claim` gives that data to one workspace.
CREATE TABLE IF NOT EXISTS workspaces (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id      TEXT NOT NULL,            -- the id of a Better Auth user
  role         TEXT NOT NULL DEFAULT 'owner',
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_members_user ON workspace_members(user_id);

-- Settings of this install, such as the workspace that owns the styles that
-- arrive in the templates folder.
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id   INTEGER REFERENCES workspaces(id),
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
  workspace_id       INTEGER REFERENCES workspaces(id),
  name               TEXT NOT NULL COLLATE NOCASE,  -- the group name in schema.json, unique in a workspace
  handle             TEXT NOT NULL DEFAULT '',
  website            TEXT NOT NULL DEFAULT '',
  brief              TEXT NOT NULL DEFAULT '',
  colors             TEXT NOT NULL DEFAULT '[]',   -- JSON ["#RRGGBB", ...]
  logo               TEXT,                         -- data URI, or NULL
  direction_id       TEXT,                         -- the direction of its last style from a direction, or NULL
  direction_settings TEXT NOT NULL DEFAULT '{}',   -- JSON choices of the direction form for its next style
  writing_style      TEXT NOT NULL DEFAULT '',     -- the rules that the slide writer follows for the styles of this brand
  writing_style_source TEXT NOT NULL DEFAULT '',   -- where the writing style came from, such as a Research report
  tone_key           TEXT NOT NULL DEFAULT '',     -- preset tone id (e.g. 'plain_simple') or 'custom:<id>'
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, name)
);

-- A transcript that the arc finder (or, before arcs, the idea finder) split.
CREATE TABLE IF NOT EXISTS sources (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER REFERENCES workspaces(id),
  text        TEXT NOT NULL,
  title       TEXT,
  timed       INTEGER NOT NULL DEFAULT 0,  -- 1 when the transcript has timestamps
  segments    TEXT,                        -- JSON [{start, end, text}]
  sections    TEXT,                        -- JSON map from the arc finder [{first, last, teaching, label}]; NULL for ideas
  template_ids TEXT,                       -- JSON [template id, ...]: the styles for the runs of its arcs
  variants    INTEGER NOT NULL DEFAULT 1,
  tone_key    TEXT,                        -- optional per-transcript writing tone override
  feel        TEXT,                        -- optional feel for the runs of its ideas ("calm and hopeful")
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
  workspace_id          INTEGER REFERENCES workspaces(id),
  input_text            TEXT NOT NULL,
  title                 TEXT,            -- the idea name, or NULL
  source_id             INTEGER REFERENCES sources(id),  -- the long text, or NULL
  selected_template_ids TEXT NOT NULL,   -- JSON array
  variants_per_template INTEGER NOT NULL,
  tone_key              TEXT,            -- optional per-run writing tone override
  feel                  TEXT,            -- optional: how the carousel must feel. The writer and the art read it
  status                TEXT NOT NULL DEFAULT 'pending',
  posted_at             TEXT,            -- when the person marked the carousel as posted, or NULL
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

-- Other covers for slide 1 of a finished variant (src/pipeline/covers.ts). A new set replaces the
-- old one, and a rerun of the variant deletes its slides and with them the set.
CREATE TABLE IF NOT EXISTS cover_options (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slide_id      INTEGER NOT NULL REFERENCES slides(id) ON DELETE CASCADE,
  option_index  INTEGER NOT NULL,
  slots_json    TEXT NOT NULL,            -- JSON { slot: text } of slide 1: the texts and the art briefs
  additions     TEXT,                     -- JSON [SlideAddition], or NULL
  image_path    TEXT NOT NULL,            -- the preview: the option on the cover with the art of the cover
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (slide_id, option_index)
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

-- The narrative archetypes of a workspace. Every style can use every archetype.
CREATE TABLE IF NOT EXISTS archetypes (
  workspace_id INTEGER REFERENCES workspaces(id),
  key         TEXT NOT NULL,             -- runs store it, so it never changes
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instruction TEXT NOT NULL,             -- for the model
  min_slides  INTEGER,                   -- NULL: the style's range
  max_slides  INTEGER,
  steps       TEXT,                      -- JSON locked order, or NULL
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, key)
);

-- Each starter archetype that a workspace got, so that a deleted starter does
-- not come back and a new starter reaches the workspace once.
CREATE TABLE IF NOT EXISTS archetype_seeds (
  workspace_id INTEGER REFERENCES workspaces(id),
  key          TEXT NOT NULL,
  UNIQUE (workspace_id, key)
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
  workspace_id INTEGER REFERENCES workspaces(id),
  platform   TEXT NOT NULL,               -- tiktok, instagram or youtube
  handle     TEXT NOT NULL,
  label      TEXT NOT NULL DEFAULT '',
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, platform, handle)
);

-- One cross-platform carousel intelligence scan and synthesized study.
CREATE TABLE IF NOT EXISTS intel_studies (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id   INTEGER REFERENCES workspaces(id),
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

-- Current credit balance, plan, and Bachs subscription state of each workspace.
CREATE TABLE IF NOT EXISTS workspace_credits (
  workspace_id            INTEGER PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  plan                    TEXT NOT NULL DEFAULT 'free',  -- free, solo, creator, pro
  balance                 INTEGER NOT NULL DEFAULT 0,    -- usable credits, plan_credits included
  plan_credits            INTEGER NOT NULL DEFAULT 0,    -- the part of balance from plan grants: it expires when the plan ends
  held_plan_credits       INTEGER NOT NULL DEFAULT 0,    -- expired plan credits that a new plan gives back before held_until
  held_until              TEXT,
  billing_customer_id     TEXT,                          -- Bachs cust_...
  billing_subscription_id TEXT,                          -- Bachs sub_...
  billing_status          TEXT NOT NULL DEFAULT 'free',  -- free, active, trialing, past_due, unpaid, canceled
  current_period_end      TEXT,
  cancel_at_period_end    INTEGER NOT NULL DEFAULT 0,
  billing_state_at        TEXT,                          -- created_at of the newest Bachs event that set the plan state
  updated_at              TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Append-only ledger of every credit grant, spend and auto-refund.
CREATE TABLE IF NOT EXISTS credit_ledger (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id  INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  delta         INTEGER NOT NULL,             -- negative for spend, positive for grant/refund/topup
  balance_after INTEGER NOT NULL,
  plan_delta    INTEGER NOT NULL DEFAULT 0,   -- the change to plan_credits, so that a refund goes back to the same pool
  kind          TEXT NOT NULL,                -- starter_grant, spend, refund, topup, plan_grant, plan_expired, plan_restored
  action        TEXT NOT NULL,                -- starter, extract_ideas, refine_idea, standard_carousel, premium_carousel, slide_image, adjustment
  note          TEXT NOT NULL DEFAULT '',
  ref_type      TEXT,                         -- variant, transcript, idea, charge, character_sheet
  ref_id        INTEGER,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_credit_ledger_ws ON credit_ledger(workspace_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_refund_once
  ON credit_ledger(workspace_id, kind, ref_type, ref_id)
  WHERE kind = 'refund' AND ref_type IS NOT NULL AND ref_id IS NOT NULL;

-- Reusable visual assets owned by a brand (speaker/founder photos, saved cutouts).
CREATE TABLE IF NOT EXISTS brand_assets (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  brand_id     INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT 'photo',  -- photo or cutout
  label        TEXT NOT NULL DEFAULT '',
  file_name    TEXT NOT NULL,                  -- stored under storage/brands/<brand_id>/<file_name>
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_brand_assets_brand ON brand_assets(brand_id, id DESC);

-- Custom writing tones created by a workspace (reusable across brands and runs).
CREATE TABLE IF NOT EXISTS custom_tones (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id  INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name          TEXT NOT NULL COLLATE NOCASE,
  tagline       TEXT NOT NULL DEFAULT '',
  reading_level TEXT NOT NULL DEFAULT 'ultra_simple',
  rhythm        TEXT NOT NULL DEFAULT 'short_punchy',
  traits_json   TEXT NOT NULL DEFAULT '[]',
  always_use    TEXT NOT NULL DEFAULT '',
  avoid_words   TEXT NOT NULL DEFAULT '',
  rules         TEXT NOT NULL DEFAULT '',
  sample_lines  TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, name)
);

CREATE INDEX IF NOT EXISTS idx_custom_tones_ws ON custom_tones(workspace_id, name COLLATE NOCASE);

-- Hosted checkout sessions created via Bachs so webhooks always resolve workspace + item reliably.
CREATE TABLE IF NOT EXISTS billing_checkouts (
  checkout_id  TEXT PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,                 -- plan or topup
  item_id      TEXT NOT NULL,                 -- solo, creator, pro, topup_50, topup_150
  status       TEXT NOT NULL DEFAULT 'open',  -- open, completed, expired
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_billing_checkouts_ws ON billing_checkouts(workspace_id, created_at DESC);

-- Processed Bachs webhook events (idempotency guard + audit trail).
CREATE TABLE IF NOT EXISTS billing_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id     TEXT NOT NULL UNIQUE,
  event_type   TEXT NOT NULL,
  workspace_id INTEGER REFERENCES workspaces(id) ON DELETE SET NULL,
  payload_json TEXT NOT NULL,
  processed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Payment fulfillment keys (charge_id or checkout_id) so one payment never grants credits twice.
CREATE TABLE IF NOT EXISTS billing_fulfillments (
  payment_key  TEXT PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  item_id      TEXT NOT NULL,
  credits      INTEGER NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A try on the landing page: the ideas that a visitor found in a YouTube talk, with no account.
-- A claim copies a try into the workspace of an account as a transcript. Old tries are deleted.
CREATE TABLE IF NOT EXISTS trials (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  token       TEXT NOT NULL UNIQUE,         -- the secret that the browser of the visitor keeps for the claim
  visitor     TEXT NOT NULL,                -- a hash of the IP address of the visitor, for the daily limit
  video_id    TEXT NOT NULL,
  title       TEXT NOT NULL,
  text        TEXT NOT NULL,
  timed       INTEGER NOT NULL DEFAULT 1,
  segments    TEXT NOT NULL,                -- JSON [{start, end, text}]
  sections    TEXT NOT NULL,                -- JSON map from the arc finder [{first, last, teaching, label}]
  arcs        TEXT NOT NULL,                -- JSON [{title, central_idea, primary, context}]
  reused      INTEGER NOT NULL DEFAULT 0,   -- 1 when the ideas came from another try of the video, with no model call
  claimed_by  INTEGER REFERENCES workspaces(id),
  source_id   INTEGER REFERENCES sources(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trials_visitor ON trials(visitor, created_at);
CREATE INDEX IF NOT EXISTS idx_trials_video ON trials(video_id, created_at);
