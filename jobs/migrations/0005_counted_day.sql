-- The day this skill's install count was last taken, "YYYY-MM-DD". Install history has
-- a row only for days the count changed, so this is where a chart ends. `last_seen_at`
-- can't say: a sync that starts before midnight files its counts under that day but
-- sees skills after it, and the official feed sees skills without counting them.
ALTER TABLE skills ADD COLUMN counted_day TEXT;
-- Close enough for what staging already has. The next count sets it exactly.
UPDATE skills SET counted_day = date(last_seen_at / 1000, 'unixepoch', '-8 hours');
