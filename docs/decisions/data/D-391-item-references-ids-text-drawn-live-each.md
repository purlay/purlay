# D-391. Item references are ids in the text, drawn live for each reader, and backlinks show only what the reader may see

**Decided (the owner, 2026-12-10).** The owner approved the Notion-gap package "item references with backlinks" (roadmap
`.tmp/reports/roadmap-8w.md` lane D, decision 11) and the chat migration it needs, and asked for least privilege as the crux:
a reference never tells a reader anything of an item they may not see, search finds only items they may see, and "Mentioned in"
lists only sources the reader may read of a target they may see. Before this, comments knew `<@person>` mentions only, an item key
typed in any text was plain words, and nothing listed where an item was talked about. This records the grammar, the data, who
sees what, and the bounds. It is built in three pull requests: this record with the migrations and the API, then the composer's
picker and the chip, then "Mentioned in" in the item panel.

**What changed.**

- **One grammar, an id and the author's label.** A reference is a Markdown link, `[WEB-12]` followed by `(purlay:item/<id>)`, the address a
  lower-case UUID with nothing after it (`packages/markdown/src/item-references.ts`). It is written by the composer, the
  description editor and the comment box; a person never types the address. Every body travels to every reader of it (feed,
  push, missed mail, search, versions, exports), so the body carries the item's id and the label its author typed, the key, and
  **never the title or the status**. The markdown package reads it as its own node (`itemReference`, `tree.ts`), so every
  renderer, the excerpt (`plain.ts`, which reads the label) and the mention parser (`prose.ts`, which treats it as opaque, as a
  link) handle it by the exhaustive switch; anywhere the chip is not drawn (an excerpt, a notification, an older client) the
  address is one `SafeHref` refuses and the reader sees the label. Code spans, fences and an escaped bracket are never a
  reference. A comment is plain text and is read by `itemReferencesInPlain`, the same spelling with a label of at most 200
  characters and no bracket, backslash or line break (linear time). A description is read only when its format is Markdown
  (D-384): the editor writes Markdown, so a plain one was never written with a chip.
- **Bounds.** At most `ITEM_REFERENCES_PER_TEXT_MAX` (20) items per message, description or comment (`400 VALIDATION_FAILED` on
  the words); a resolve asks at most `ITEM_REFERENCES_RESOLVE_MAX` (100) ids; a picker answers at most
  `ITEM_REFERENCE_CANDIDATES_MAX` (8); a "Mentioned in" page is the usual page (50, at most 100). A chat line carries the message's words as stored, which the client
  reads into a line as it reads every list of messages (D-101); the server parses no body for it.
- **Two derived tables, one per module (design §6.9: projects knows nothing of chat).**
  - `chat/0023` `message_record_references (message_id, workspace_id, channel_id, module, record_type, record_id)`: the opaque
    reference of D-291 §3, no key to projects and **no label**; both keys to the message carry its channel and workspace, so it
    goes with a hard delete; the send and the edit write it in their transaction (`replaceReferences`), the tombstone deletes it
    (D-9: every soft delete, content erasure and retention purge goes through `tombstoneRows`), the workspace purge names it.
    Index `(workspace_id, module, record_type, record_id, message_id DESC)`.
  - `projects/0027` `work_item_references (workspace_id, target_id, source_item_id, source_comment_id, referenced_by,
    referenced_at)`: a description (no comment) or a comment refers to a target; both items by `(workspace_id, id)`, so a reference
    between workspaces is unrepresentable; gone with its source item, its comment or its target. `referenced_by`/`at` are who
    wrote the reference and when it was first written, what "Mentioned in" shows. Index `(workspace_id, target_id,
    referenced_at DESC, source_item_id, source_comment_id)`; unique `(source_item_id, source_comment_id, target_id) NULLS NOT
    DISTINCT`. An item's own id in its own description or comments is not indexed: an item is not mentioned in itself.
  - Both are derived and rebuildable from the bodies, so the exports leave them out with that reason and no backfill is needed:
    no body written before this release can hold the address.
- **Who sees what.** Projects has no fence narrower than the workspace: any member reads every item (D-254, D-364), a guest reads
  them where their access names `projects` and writes none (D-371), and the guard turns away whoever may not open projects as a
  path nobody has. There is no per-project access list to honour, and none was added.

  | Asked | Member | Guest with `projects` | Guest with `chat` only | Not a member / other workspace |
  |---|---|---|---|---|
  | Refer to an item in a message (chat) | items of the workspace | items of the workspace | refused, one `400` | — |
  | Refer in a description or comment | items of the workspace | cannot write | cannot open projects | — |
  | Resolve ids (`GET …/work-item-references?ids=`) | the workspace's; any other id absent | same | `404 ROUTE_NOT_FOUND` | `404` |
  | Picker (`GET …/work-item-reference-candidates?q=`) | the workspace's | same | `404 ROUTE_NOT_FOUND` | `404` |
  | Item's projects mentions (`GET …/work-items/:id/mentions`) | all its descriptions and comments | same | `404` | `404` |
  | Item's chat mentions (`GET …/record-mentions`) | messages the reader may read | same, from `guest_since` | `404 WORK_ITEM_NOT_FOUND` | `404` |

  - **One answer for what may not be seen.** An id of another workspace, of a deleted item, of nothing, and of an item the reader
    may not see are the same: absent from a resolve, the same `400` at a write, the same `404` on a mentions route. A client draws
    an absent id as one neutral chip ("Item unavailable"), so a deleted item and a private one look alike and nothing says that
    an item exists.
  - **A write may refer only to what its author may see now.** Chat asks projects through the port it `uses`
    (`projects.records`, `resolveRef`) under the author's own scope as the guard mints it, so a guest let into chat alone, a
    workspace not granted projects and a process that does not run it have no port and refer to nothing. The port is asked on the
    write's own transaction (`ModulePorts.on`), never on a second connection while the send holds one. Socket frames and
    workers carry the workspace's grants as a request does (`entitlements` in their request scope), so the socket send, the
    HTTP send and a scheduled message's delivery ask the same question. Projects checks the items are its workspace's, held for
    key share so none is deleted between the check and the row, without waiting: an item someone is changing, moving or deleting
    at that moment (held for update) is `409 REFERENCED_ITEM_BUSY`, and the text is sent again (`lock-order.ts`); a finishing reason (`override_reason`) is checked before the
    change writes anything and indexed as a comment. An edit asks only the items the text did not refer to before (projects reads them from the old words, chat from the
    message's rows, which the send wrote from its words), so fixing a typo does not fail because an item was deleted since, and a row is written only for an item
    still there. An incoming webhook has no author to ask: a post that refers to an item is `400 VALIDATION_FAILED` on `text`
    (in code it is words and posts).
  - **Backlinks on both ends.** Chat answers its list only after projects says the reader may see the item; then it filters the
    messages by the predicates the feed and Shared use (`withinMessageHistory`: channel visibility and a guest's history window;
    `notHiddenBy`; no tombstone), before the page and its cursor. A private channel the reader is not in leaves no trace, not even
    a count. Projects' list is the target's workspace's descriptions and comments, all of which the reader may read.
- **Live data, batched.** A chip's key, title, status (its name, tone and glyph, so a chip draws the mark the Board does; the owner, 2026-12-11), assignee and due day are never stored with the reference; a client asks
  projects once for every id on the screen (one statement, `id = any(...)`, at most 100), and a page of "Mentioned in" is one
  statement by its index. Socket frames reach chat's handler with the module's ports (`FrameContext.ports`, wired by the
  composition as for routes and workers), so the socket send and the HTTP send ask the same question; a scheduled message is
  asked at its delivery, as its author may see then.
- **Chat lists projects as `optional`** (`uses: ['projects.records']`, `degrades`: no message refers to a work item), the first
  optional edge of the build; `features/chat/degradation.testing.ts` holds it. The registry starts a module's partners first,
  so projects now starts before chat: the server's lists (the running modules, the find's groups) follow that start order, and
  the palette orders the find's sections itself (messages, projects, items), so the screen does not move. What else follows the
  start order moves with it, and is said here so it is seen: the order in which the purge and an account's erasure visit the
  two modules' tables, and the order of the tables in a person's export and the workspace's export (each table its own file;
  the same tables and columns), which `personal.integration.test.ts` pins anew, and the order the administration's status page
  lists the running modules in ("projects, chat"). Number: the projects design (§6.9, plan line 2439)
  named `chat/0023` for `record_conversations`; the roadmap's decision 11 gave 0023 to this, and record conversations take the next
  free number when G6 builds them. `projects/0027` was the roadmap's planning number for time (G3): whichever merges second
  takes the next number.

**Rejected.**

- **Storing the key or the title in the body, or a label beside the reference** (as D-291 keeps for a linked record): a title
  copied into a body or a row outlives the reader's right to see it and reaches every channel the text does.
- **Autolinking a bare key typed as text** (`WEB-12`) on render: the same words would be a chip to one reader and a probe to
  another, and a key changes when a project's key does (`project.key_changed`); the id does not.
- **Parsing references on read** (a scan of bodies for the address): the trigram index covers the folded description but not
  comments, and a backlink would be a scan of the workspace's text; a derived row per reference is one index lookup.
- **One table for both modules**: projects must work without chat (a Projects-only workspace has backlinks from descriptions and
  comments), and chat may not hold keys into projects' tables.
- **Indexing whatever is well-formed and filtering only on read**: it would let anyone plant rows against items they cannot see,
  and cross-workspace references would sit in the index; the write-time check refuses them with the one answer.
- **Showing a private channel's mention as "a private channel"** (the notion-gap note): even that says the item was talked about
  somewhere the reader cannot go; the owner's brief is "only those the viewer may see".

**Cost of reversing.** The two tables are derived: dropping them loses only the backlinks (`DROP TABLE` in each migration's
header). Bodies keep the address; a client without the chip draws the label, so old messages read as the key their author typed.
Removing the grammar would leave those labels as plain words. Chat's `optional: ['projects']` edge and `FrameContext.ports` would
be removed with it.
