-- GitHub's stable id for the repo, which a rename doesn't change. NULL until it
-- has been looked up, and 0 when GitHub has no such repo.
ALTER TABLE held_sources ADD COLUMN github_repo_id INTEGER;
