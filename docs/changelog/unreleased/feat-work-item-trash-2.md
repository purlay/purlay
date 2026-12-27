### Changed

- **Deleting a task answers with what was deleted (API)** — `DELETE /api/workspaces/:workspaceId/work-items/:itemId` answers `200` with `{ "deletionId": "…" }`, where it answered `204` with no body: the id puts the deletion back or deletes it for good. A program that checks for `204` exactly has to take `200` too (D-508)
