# D-455. The notification feed has an index of its own — amends D-89

**Decided (the owner approved the index migration, 2026-12-20, and applies it on the server; keeping
`idx_notifications_unread` and the exception to D-89 are the coordinator's decision, under the full authority the owner gave
it, on the measurement below).** The notification feed (`inboxOf`) reads one
person's notifications in one workspace newest first, ordered by `created_at DESC, message_id DESC, id DESC` and paged by the
row-value cursor `(created_at, message_id, id) < cursor`. No index carried that order: `idx_notifications_unread` has only
`created_at` and only the unread rows, so a page read every notification the person has through the
`(user_id, message_id, type)` unique index, sorted them, and kept 51. Measured on a private PostgreSQL (a laptop, 2026-12-20),
one person's 5 000 and 50 000 notifications among nine other people's in one workspace and channel, `EXPLAIN (ANALYZE,
BUFFERS)` of the statement `inboxOf` sends (its text taken from the server's log while the inbox test ran, with the
visibility and hidden-message conditions; the first page is the cursor on the newest row, so it is one row short):

| Notifications of the person | First page | Page after a cursor |
|---|---|---|
| 5 000, before | 9.6 ms | 9.3 ms |
| 5 000, after | 0.45 ms | 0.35 ms |
| 50 000, before | 6.8 ms | 7.0 ms |
| 50 000, after | 0.49 ms | 0.37 ms |

The "before" at 50 000 is a parallel plan (three workers sorting the person's rows) and so is not slower than at 5 000; it
reads 17 000 rows a worker where the new plan reads 51 in all. These are a rehearsal's figures, not the server's (the
release's own measurement was 13.8 to 2.9 ms at 5 000 notifications on a database with more channels and members): the
shape, a plan that stops at the limit and reads the same at either size, is the result.

**What changed.**

1. **`chat/0024_notification_feed_index`** builds `idx_notifications_feed` on `(user_id, workspace_id, created_at DESC,
   message_id DESC, id DESC)`: the feed's equalities, then its sort exactly, so the plan is an index scan that stops at the
   limit and the cursor is an index condition (`ROW(created_at, message_id, id) < ROW(…)` in the plan). It is not partial: the
   feed lists read and unread notifications alike.
2. **Built `CONCURRENTLY`**, outside the migrator's transaction (`-- purlay: no-transaction`, D-86), as `chat/0016` and
   `projects/0018` are, **with no `lock_timeout`**. `chat/0020` sets one (a `SET LOCAL` outside a transaction does nothing, so
   it is a session `SET`); measured on a scratch database of this table, with the timeout a build behind a read-only
   transaction that stayed open was cancelled at 10 s ("canceling statement due to lock timeout") and left an invalid index,
   so did one behind a transaction holding `ROW EXCLUSIVE` on the table, and so did the first statement, the `DROP INDEX
   CONCURRENTLY`, when an index already stood; without it the same build waited 28 s for the transaction and finished valid.
   The wait blocks no writer (PostgreSQL's documented behaviour for this lock; not measured here). The file drops the index first so a build that failed half way, which leaves an invalid index,
   is built again when the file runs again.
3. **`idx_notifications_unread` stays (amends D-89).** The new index starts with its columns, so the schema test's rule (D-89)
   that no non-unique index is a prefix of a whole one flags it. The rule holds while the whole index answers as cheaply as
   the partial one, which fails when the predicate keeps few rows: the exception is named in `schema.integration.test.ts` with
   this measurement, and a later one needs its own. The feed's
   unread filter (`unreadOnly`) reads the unread rows from it. For a person whose 50 000 notifications are all read, which
   is the common one, the page of unread is 0.06 ms from it and 8.7 ms without it: the whole index serves the order but
   reads and discards every row, 2 015 buffers, and the cost grows with the history again. The partial index is also the
   smaller (2.9 MB beside the new index's 45 MB, with one notification in ten unread). "Mark all read" would not miss it:
   without it the planner takes `idx_notifications_channel_unread` (measured, 0.1 ms).
4. **Write cost.** One more index to maintain on `notifications`: each notification written (a mention, a reply, a message to a
   person who asked for every message) inserts one more entry, and so does a read: `read_at` is in the predicate of two
   partial indexes, so marking a notification read is not a heap-only update and already writes an entry to every index.
   91 bytes an entry on the rehearsal: 45 MB for 500 000 notifications. The write cost was not measured apart from the build.

**Rejected.**

- **Replacing `idx_notifications_unread`.** See 3: the unread list gets slower and larger scans for a saving of a few
  megabytes.
- **A partial index of unread only.** It would not serve the full feed, which is the measured cost.
- **`INCLUDE` columns for the page's fields.** The page reads `type`, `read_at` and the message from other tables anyway;
  the index-only scan would need them all and cost more on every write.
- **Building it inside the migration's transaction.** A plain `CREATE INDEX` takes `SHARE` on `notifications` and holds it to the
  commit: every notification written waits for the build (`migration-safety.test.ts` refuses it without the opt-out).

**Cost of reversing.** `DROP INDEX CONCURRENTLY IF EXISTS idx_notifications_feed` in a later migration (never an edit of the
file, D-86): the feed sorts again, the 45 MB per half a million notifications are freed, and nothing is lost. The runbook
(`docs/runbooks/migrations-notification-feed.md`) carries the applying and the way back.
