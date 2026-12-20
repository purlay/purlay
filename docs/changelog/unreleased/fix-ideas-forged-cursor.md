### Fixed

- **Projects** — the API of Fikirler answers a list's cursor whose key is longer than the server ever makes with `400`, not a server fault (`500`); the cursor a page gives is accepted as before, #2057 (D-450)
