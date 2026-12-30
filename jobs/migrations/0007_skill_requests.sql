-- Skills people asked to have listed on /add. A repo is reviewed once: while it waits, so
-- does everything asked for from it, and once approved the rest goes straight in.
CREATE TABLE requested_repos (
  -- "owner/repo", lowercase, as skills.sh writes it.
  source TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'approved', 'rejected')),
  requested_at INTEGER NOT NULL,
  decided_at INTEGER,
  -- For the review: what GitHub said when it was asked for.
  stars INTEGER,
  -- "YYYY-MM-DD"
  account_created TEXT
) WITHOUT ROWID;
CREATE INDEX requested_repos_waiting ON requested_repos (requested_at)
  WHERE status = 'waiting';

-- The skills still to be listed. jobs/src/add-requested.ts takes them out once they are.
CREATE TABLE skill_requests (
  source TEXT NOT NULL REFERENCES requested_repos (source),
  skill_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  -- The file that was shown and reviewed, so that no other can be found for it.
  file_url TEXT NOT NULL,
  requested_at INTEGER NOT NULL,
  PRIMARY KEY (source, skill_id)
) WITHOUT ROWID;
