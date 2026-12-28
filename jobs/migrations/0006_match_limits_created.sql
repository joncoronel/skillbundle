-- When a visitor's counter was first made. The privacy page promises these go within a
-- week, and one that is used every day would never look old by `updated_at`.
ALTER TABLE rate_limits ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
