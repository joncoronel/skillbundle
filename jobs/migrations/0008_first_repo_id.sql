-- A GitHub name can be taken by someone else once its owner gives it up, and `repo_id`
-- follows whoever has it now. /add lets skills from a repo we know straight in, so it has
-- to know whether this is still that repo.

-- The first repo we found under the name. Never replaced.
ALTER TABLE repo_identities ADD COLUMN first_repo_id INTEGER;
UPDATE repo_identities SET first_repo_id = repo_id;

-- The repo that was asked for, and so the one an approval is about.
ALTER TABLE requested_repos ADD COLUMN github_repo_id INTEGER;
