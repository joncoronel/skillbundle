-- The catalog database (D1). Plan: plans/012-move-off-convex.md.
--
-- D1 bills rows read and rows written, and every index on a changed column adds
-- a written row. The daily sync touches ~103k skills, so `last_seen_at` and
-- `install_rank`, which it changes on all of them, are in no index. The daily
-- scans over them read the whole table instead: ~120k rows, against 25 billion
-- included a month.
--
-- Booleans are 0/1. Times are Unix milliseconds. JSON columns hold text.

CREATE TABLE skills (
  id INTEGER PRIMARY KEY,
  -- "owner/repo", or a bare domain for a well-known source.
  source TEXT NOT NULL,
  -- skills.sh's slug. Matched exactly, so it is case-sensitive.
  skill_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  created_at INTEGER NOT NULL,
  -- Which feed first listed it: all-time, curated, manual or github. Set on
  -- insert, never changed.
  origin TEXT NOT NULL,

  installs INTEGER NOT NULL DEFAULT 0,
  install_rank INTEGER,
  trending_rank INTEGER,
  trending_installs INTEGER,
  hot_rank INTEGER,
  hot_change INTEGER,
  hot_installs_yesterday INTEGER,

  -- Last time any skills.sh feed listed it. 30 days without one delists it.
  last_seen_at INTEGER NOT NULL,
  is_delisted INTEGER NOT NULL DEFAULT 0,
  is_duplicate INTEGER NOT NULL DEFAULT 0,
  -- Added from a GitHub repo and not on skills.sh at all.
  is_github_only INTEGER NOT NULL DEFAULT 0,
  -- Left by the public add page (removed Dec 2026). Doesn't make its source a
  -- known one for the new-source hold.
  is_public_add INTEGER NOT NULL DEFAULT 0,
  curated_owner TEXT,

  -- Finding and fetching the SKILL.md. '' means looked for and not found.
  skill_md_url TEXT,
  content_hash TEXT,
  github_blob_sha TEXT,
  content_fetched_at INTEGER,
  content_updated_at INTEGER,
  needs_discovery INTEGER NOT NULL DEFAULT 0,
  needs_content_fetch INTEGER NOT NULL DEFAULT 0,
  has_content_fetch_error INTEGER NOT NULL DEFAULT 0,
  discovery_fail_count INTEGER NOT NULL DEFAULT 0,
  content_fetch_fail_count INTEGER NOT NULL DEFAULT 0,

  needs_audit INTEGER NOT NULL DEFAULT 0,
  audit_fetched_at INTEGER,
  worst_audit_status TEXT,
  worst_audit_risk_level TEXT,

  -- The vector itself is in Vectorize, under this row's id.
  needs_embedding INTEGER NOT NULL DEFAULT 0,
  has_embedding INTEGER NOT NULL DEFAULT 0,
  embedding_mode TEXT,
  embedding_skip_reason TEXT,

  needs_tagging INTEGER NOT NULL DEFAULT 0,
  tags TEXT,
  tag_scores TEXT,
  primary_category TEXT,
  primary_category_confidence REAL,
  tags_model TEXT,
  tags_version INTEGER,
  tagged_at INTEGER,
  tag_skip_reason TEXT,

  -- GitHub's stable repo id and current name, for finding renames and copies.
  needs_repo_resolution INTEGER NOT NULL DEFAULT 0,
  github_repo_id INTEGER,
  repo_live_name TEXT,
  copy_count INTEGER
);

CREATE UNIQUE INDEX skills_source_skill ON skills (source, skill_id);
-- Popular lists and the sitemap. Written when a count changes.
CREATE INDEX skills_installs ON skills (installs) WHERE is_delisted = 0;
-- "A more popular skill has this name."
CREATE INDEX skills_skill_id ON skills (skill_id) WHERE is_delisted = 0;
CREATE INDEX skills_repo ON skills (github_repo_id, skill_id)
  WHERE github_repo_id IS NOT NULL;
CREATE INDEX skills_content_hash ON skills (content_hash)
  WHERE content_hash IS NOT NULL;
CREATE INDEX skills_curated ON skills (curated_owner)
  WHERE curated_owner IS NOT NULL;
CREATE INDEX skills_trending ON skills (trending_rank)
  WHERE trending_rank IS NOT NULL;
CREATE INDEX skills_hot ON skills (hot_rank) WHERE hot_rank IS NOT NULL;

-- Work queues: each holds only the rows still waiting.
CREATE INDEX skills_needs_discovery ON skills (id) WHERE needs_discovery = 1;
CREATE INDEX skills_needs_content ON skills (id) WHERE needs_content_fetch = 1;
CREATE INDEX skills_needs_audit ON skills (id) WHERE needs_audit = 1;
CREATE INDEX skills_needs_embedding ON skills (id) WHERE needs_embedding = 1;
CREATE INDEX skills_needs_tagging ON skills (id) WHERE needs_tagging = 1;
CREATE INDEX skills_needs_repo ON skills (id) WHERE needs_repo_resolution = 1;
CREATE INDEX skills_fetch_error ON skills (id)
  WHERE has_content_fetch_error = 1;

-- The SKILL.md body without its frontmatter. Apart from `skills` so reading a
-- list never loads it.
CREATE TABLE skill_content (
  skill INTEGER PRIMARY KEY REFERENCES skills (id) ON DELETE CASCADE,
  body TEXT NOT NULL
);

-- Install history. A row is written only when the count changed, so a day with
-- no row had the count of the last day that has one.
CREATE TABLE install_history (
  skill INTEGER NOT NULL REFERENCES skills (id) ON DELETE CASCADE,
  -- "YYYY-MM-DD" in Los Angeles time (convex/lib/appDay.ts).
  day TEXT NOT NULL,
  installs INTEGER NOT NULL,
  PRIMARY KEY (skill, day)
) WITHOUT ROWID;

-- One row per SKILL.md change we saw. The raw file is in R2 under `file_hash`.
CREATE TABLE skill_versions (
  id INTEGER PRIMARY KEY,
  skill INTEGER NOT NULL REFERENCES skills (id) ON DELETE CASCADE,
  changed_at INTEGER NOT NULL,
  -- SHA-256 of the raw bytes, ours. `content_hash` can be skills.sh's.
  file_hash TEXT NOT NULL,
  file_bytes INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  previous_content_hash TEXT,
  frontmatter_version TEXT,
  previous_frontmatter_version TEXT,
  description_before TEXT,
  description_after TEXT,
  description_changed INTEGER NOT NULL,
  content_changed INTEGER NOT NULL,
  -- A starting point rather than an edit: there was nothing to compare with.
  is_baseline INTEGER NOT NULL
);
CREATE INDEX skill_versions_skill ON skill_versions (skill, changed_at);
CREATE INDEX skill_versions_changed ON skill_versions (changed_at);

CREATE TABLE skill_audits (
  skill INTEGER PRIMARY KEY REFERENCES skills (id) ON DELETE CASCADE,
  -- JSON list of each provider's verdict.
  audits TEXT NOT NULL,
  worst_status TEXT NOT NULL,
  worst_risk_level TEXT,
  fetched_at INTEGER NOT NULL,
  -- The verdict before the current one. Not shown yet, but it can't be
  -- recovered later.
  previous_worst_status TEXT,
  previous_worst_risk_level TEXT,
  worst_status_changed_at INTEGER
);

-- New sources that arrived already popular, waiting for review on /dev.
CREATE TABLE held_sources (
  -- Lowercase: GitHub names ignore case, so one decision covers every spelling.
  source TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('held', 'approved', 'rejected')),
  held_at INTEGER NOT NULL,
  decided_at INTEGER,
  skill_id TEXT NOT NULL,
  installs INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE curated_owners (
  owner TEXT PRIMARY KEY,
  skill_count INTEGER NOT NULL,
  repo_count INTEGER NOT NULL
) WITHOUT ROWID;

-- What each well-known site's skills index lists. NULL index_url: none found.
CREATE TABLE well_known_indexes (
  source TEXT PRIMARY KEY,
  base_path TEXT,
  index_url TEXT,
  skill_names TEXT NOT NULL,
  checked_at INTEGER NOT NULL
) WITHOUT ROWID;

-- The daily freshness sweep's ETag for each repo.
CREATE TABLE repo_sweeps (
  repo TEXT PRIMARY KEY,
  branch TEXT NOT NULL,
  etag TEXT,
  swept_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE repo_identities (
  repo TEXT PRIMARY KEY,
  repo_id INTEGER,
  live_name TEXT,
  resolved_at INTEGER NOT NULL
) WITHOUT ROWID;

-- Repo matching: a visitor's file list and its match, both short-lived.
CREATE TABLE repo_match_cache (
  repo TEXT PRIMARY KEY,
  branch TEXT NOT NULL,
  etag TEXT,
  scan TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  embedding TEXT NOT NULL,
  recommendations TEXT,
  cached_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE rate_limits (
  -- "<limit name>:<visitor key>"
  key TEXT PRIMARY KEY,
  tokens REAL NOT NULL,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;

-- Skill pages whose cached copy has to be cleared on the site.
CREATE TABLE pending_purges (
  tag TEXT PRIMARY KEY,
  queued_at INTEGER NOT NULL
) WITHOUT ROWID;

-- Single values: the skills.sh token, the last sync's stats.
CREATE TABLE app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;
