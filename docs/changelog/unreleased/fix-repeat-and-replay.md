### Fixed

- **API** — a text with a NUL character in it, in a body or a query, is answered `400` and names its field on every route; some searches, the note of a report and the title of a bookmark answered `500`, #2768 (D-78)
