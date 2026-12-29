### Fixed

- **Server** — a database connection lost while a request uses it, as when PostgreSQL is started again, refuses that request alone; the server no longer ends and starts again with everybody's connections, #2822 (D-87)
