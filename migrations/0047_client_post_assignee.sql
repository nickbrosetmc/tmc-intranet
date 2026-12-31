-- Who a client's content posts are assigned to. New weekly blocks go to this
-- person instead of the planner's default assignee; null uses the default.
ALTER TABLE recurring_clients
  ADD COLUMN post_assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
