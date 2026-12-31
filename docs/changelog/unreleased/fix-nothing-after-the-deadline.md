### Fixed

- **Server** — a request given up at its deadline no longer commits what it had begun, though the database could not be asked to cancel it, and a database connection that broke is no longer handed to the next request, #2661 (D-82, D-270)
