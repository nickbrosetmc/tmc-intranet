-- Content backlog: every content request a client makes, kept until it's
-- posted or dropped, so ideas raised weeks ahead aren't forgotten.
--
-- client_id is null only when a meeting couldn't be matched to a client; the
-- item is flagged and can't be placed until someone picks one. priority is
-- the team's own choice; null means the default worked out from the request
-- and dates. post_count is null until someone sets it, and counts as 1.
-- source_ref is the recording's id, for meeting items.

CREATE TABLE backlog_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER REFERENCES recurring_clients(id),
  idea TEXT NOT NULL,
  request TEXT,
  source_type TEXT NOT NULL DEFAULT 'manual'
    CHECK (source_type IN ('manual', 'meeting', 'portal', 'holiday')),
  source_title TEXT,
  source_date TEXT,
  source_url TEXT,
  source_ref TEXT,
  submission_id INTEGER REFERENCES client_submissions(id) ON DELETE SET NULL,
  event_date TEXT,
  post_by_date TEXT,
  no_date_needed INTEGER NOT NULL DEFAULT 0,
  priority TEXT CHECK (priority IN ('high', 'medium', 'low')),
  heavy_promotion INTEGER NOT NULL DEFAULT 0,
  post_count INTEGER CHECK (post_count BETWEEN 1 AND 30),
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'placed', 'approved', 'done', 'dropped')),
  status_changed_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX backlog_items_client_status ON backlog_items (client_id, status);
CREATE INDEX backlog_items_source_ref ON backlog_items (source_ref);
-- A portal request goes into the backlog once.
CREATE UNIQUE INDEX backlog_items_submission ON backlog_items (submission_id);

-- The backlog item a post was made from. An item can fill several posts.
ALTER TABLE content_posts
  ADD COLUMN backlog_item_id INTEGER REFERENCES backlog_items(id) ON DELETE SET NULL;
CREATE INDEX content_posts_backlog_item ON content_posts (backlog_item_id);
