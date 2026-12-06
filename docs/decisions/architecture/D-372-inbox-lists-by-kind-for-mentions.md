# D-372. The inbox lists by kind, so Mentions holds every module's mentions

**Decided (the owner's fix round after the G0 tester, 2026-12-01).** The rail's Mentions read only chat's `mention`
notifications (`/api/notifications?types=mention`), so a person named in a project's comment was told "nobody mentioned
you" while the mention waited under Updates. The core's inbox (`GET /api/workspaces/:workspaceId/inbox`, D-286) now takes
`?kinds=`, one CSV value of the kinds to list, and the client's Mentions asks for both: chat's mentions and the modules'
mention kinds (projects' `work_item_mentioned`). `unreadCount` stays the whole inbox's, as the rail's dot reads it.

A kind is a module's word (D-286); the filter is a pattern, not a closed list, so a module adds a mention kind without a
change here, and a kind nobody declares lists nothing.

**Rejected.** Writing projects' mentions into chat's `notifications`: those are bound to a message and a channel (D-106),
and projects must not reach into chat. A `mentionsOnly` flag the server resolves from the manifests: the inbox's route would
need every module's declarations for one word the client already knows.

**Cost of reversing.** One optional query field, one `where` in `modules/inbox/inbox.ts`, and the client's second query.
