-- Categories come from another model now (shared/categorize.ts), and from 100 installs
-- instead of 500, so every skill is judged again. Skills keep their old tags until then.
--
-- Deploy the jobs Worker before the next daily sync. The old one would take the skills under
-- 500 installs out of the queue, and nothing puts them back until their file changes.
-- Running this UPDATE again does.
UPDATE skills SET needs_tagging = 1
WHERE is_delisted = 0
  AND (installs >= 100 OR is_github_only = 1 OR curated_owner IS NOT NULL);
