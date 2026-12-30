-- Categories come from another model now (shared/categorize.ts), and from 100 installs
-- instead of 500, so every skill is judged again. Skills keep their old tags until then.
-- The daily sync takes the ones under the floor out of the queue.
--
-- Deploy the jobs Worker before the next daily sync: the old one would ask the old model.
UPDATE skills SET needs_tagging = 1
WHERE is_delisted = 0
  AND (installs >= 100 OR is_github_only = 1 OR curated_owner IS NOT NULL);
