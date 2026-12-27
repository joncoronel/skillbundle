-- Groups of new sources whose GitHub accounts were created on one day
-- (convex/lib/sourceHold.ts). SQLite can't change a CHECK, so the table is rebuilt.
CREATE TABLE held_sources_new (
  -- Lowercase: GitHub names ignore case, so one decision covers every spelling.
  source TEXT PRIMARY KEY,
  -- 'unchecked': small and new, until its GitHub account has been looked up.
  status TEXT NOT NULL
    CHECK (status IN ('held', 'approved', 'rejected', 'unchecked')),
  held_at INTEGER NOT NULL,
  decided_at INTEGER,
  skill_id TEXT NOT NULL,
  installs INTEGER NOT NULL,
  -- The day its GitHub account was created, "YYYY-MM-DD".
  account_created TEXT,
  account_gone INTEGER NOT NULL DEFAULT 0,
  -- Several new sources share that day. Never let in without a review.
  same_day_batch INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
INSERT INTO held_sources_new
  (source, status, held_at, decided_at, skill_id, installs)
  SELECT source, status, held_at, decided_at, skill_id, installs
  FROM held_sources;
DROP TABLE held_sources;
ALTER TABLE held_sources_new RENAME TO held_sources;
