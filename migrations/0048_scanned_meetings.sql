-- Which recorded meetings the morning scan has read for content requests
-- (docs/meeting-scan.md), so reading one twice never adds a request twice.
-- Written in the same transaction as the meeting's backlog items. Only the
-- requests are kept, never the transcript.
CREATE TABLE scanned_meetings (
  recording_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  meeting_date TEXT NOT NULL,
  items_added INTEGER NOT NULL DEFAULT 0,
  items_updated INTEGER NOT NULL DEFAULT 0,
  scanned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX scanned_meetings_date ON scanned_meetings (meeting_date);
