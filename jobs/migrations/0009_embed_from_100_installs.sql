-- Vectors start at 100 installs instead of 500 (shared/aiFloor.ts). Those under 500 are
-- here and not in Vectorize, so repo matching doesn't return them (jobs/src/vectors.ts).
CREATE TABLE small_skill_vectors (
  skill INTEGER PRIMARY KEY REFERENCES skills (id) ON DELETE CASCADE,
  -- 512 32-bit floats.
  vector BLOB NOT NULL
);

-- Nothing else queues a skill whose file and installs didn't change. Deploy the jobs Worker
-- before the next daily sync: the old one would take these out of the queue again.
UPDATE skills SET needs_embedding = 1
WHERE installs >= 100 AND has_embedding = 0 AND is_delisted = 0
  AND embedding_skip_reason IS NULL;
