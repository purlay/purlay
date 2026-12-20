### Changed

- **Chat** — the notification feed reads a page from an index that holds its order, so a page reads the same rows however many notifications the person has: 9.6 ms to 0.45 ms at 5 000 on a rehearsal. The index is built without blocking writes when the server updates; the steps are in `docs/runbooks/migrations-notification-feed.md` (D-455)
