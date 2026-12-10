-- Daily task digest: a 9am weekday email of each person's open work, for
-- the people who turn it on (off by default).
--
-- digest_sends logs each one, one per person per day, so the Worker
-- checking at both 14:00 and 15:00 UTC (9am Central in summer and in
-- winter) can never send twice.

ALTER TABLE users ADD COLUMN daily_digest INTEGER NOT NULL DEFAULT 0;

CREATE TABLE digest_sends (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sent_on TEXT NOT NULL,
  item_count INTEGER NOT NULL,
  sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, sent_on)
);
