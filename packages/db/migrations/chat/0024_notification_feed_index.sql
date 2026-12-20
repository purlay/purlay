-- purlay: no-transaction
-- chat/0024_notification_feed_index
--
-- The notification feed (`inboxOf`, D-455) reads one person's notifications in one workspace newest first, ordered by
-- `created_at DESC, message_id DESC, id DESC` and paged by the row-value cursor `(created_at, message_id, id) < cursor`. No
-- index carried that order: `idx_notifications_unread` has only `created_at`, and only for unread rows, so a page sorted every
-- notification the person has. This one is the order itself, so a page reads its rows from the index in sequence and stops
-- at its limit, and the cursor is an index condition. Built CONCURRENTLY, outside the migrator's transaction (D-86), so the
-- build does not block the writers of `notifications`; a build that failed half way leaves an invalid index, which is
-- dropped and built again when the file runs again.
--
-- There is no `lock_timeout` here, on purpose: the build waits for every transaction that began before it, readers too, and
-- measured on a rehearsal a 10 s timeout cancelled it behind a read-only transaction that stayed open, and left the index
-- invalid. Waiting blocks no writer; a start that waits too long is ended and run again.
--
-- Nothing else is changed. `idx_notifications_unread` stays though this one starts with its columns: the feed's unread filter
-- reads from it only the unread rows, where this one would read and discard every read one (D-455).
--
-- Undone by a later migration, never by editing this one: `DROP INDEX CONCURRENTLY IF EXISTS idx_notifications_feed`. The
-- feed then sorts again; nothing is lost.

DROP INDEX CONCURRENTLY IF EXISTS idx_notifications_feed;
CREATE INDEX CONCURRENTLY idx_notifications_feed
    ON notifications (user_id, workspace_id, created_at DESC, message_id DESC, id DESC);
