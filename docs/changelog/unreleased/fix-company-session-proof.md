### Fixed

- **Company sign-in** — a request of somebody signed in through their company no longer has the same check of that sign-in worked out twice before it starts, and each check takes the database about a quarter of the time; the sign-in ends exactly as soon as before when the person, the connection or the directory is withdrawn, #2796 (D-309)
