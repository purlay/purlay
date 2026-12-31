### Changed

- **CI** — an integration test that stands still while a database connection opens says so twice, half a second apart, with the connection's age and its locks, and whether the disk took a new directory meanwhile, #2937 (D-46)
