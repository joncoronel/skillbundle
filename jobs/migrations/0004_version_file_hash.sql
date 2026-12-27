-- Whose file a hash is, asked before the site hands one out
-- (src/routes/api/skill-file.$hash.ts).
CREATE INDEX skill_versions_file ON skill_versions (file_hash);
