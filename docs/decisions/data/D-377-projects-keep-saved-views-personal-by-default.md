# D-377. Projects keep saved views, personal by default and shared by choice, beside a person's and the project's default view

*Amended by D-389: + View's menu lists the types not built yet, disabled with their release; a view's menu shows the actions the person may not take, disabled, with why.*
*Amended by D-397: the API also stores Timeline and Calendar views and defaults, ahead of their screens; the web draws only the kinds it has shipped.*
*Amended by D-431: a definition also keeps a chain of up to three sorts (`sorts`, never beside `sort`), the List table's column order and widths (`columns`), and the stored sorts and groupings are lists of their own (grouping by priority and due); still `v: 1`, the 4 096-octet bound kept, `remaining` still out.*
*Amended by D-542: a definition also keeps "or" sets, relative days, a start, makers, an estimate, no label, a second level of grouping and calculations under built-in columns; still `v: 1` and 4 096 octets.*

**Decided (the owner, 2026-12-04).** The views leave the sidebar and sit above the tasks as a bar (plan G1.V, views spec v1
§1 V1–V17). The owner approved the data it needs: one migration, `projects/0023`, with `project_saved_views`,
`project_view_prefs` and two default columns on `projects`; views personal by default and shared by choice; the standard views
(List, Board, Timeline, Calendar, Workload) fixed, each shown only when its stage ships, so the API stores none of them; the
shared views in the lead's manual order. This records how the API holds that (G1.V.1); the bar is G1.V.2.

**What changed.**

- **A saved view** is a name, a base view type (`kind`) and a definition: the quick filter, More filters' clauses, the grouping,
  the sort and the hidden fields, a **versioned** JSON (`v: 1`) held to the contract (`SavedViewDefinition`, TypeBox as every
  contract of the API is) on every write and to at most `SAVED_VIEW_DEFINITION_MAX_BYTES` (4 096) octets of compact JSON. The
  table's own check is a backstop at 8 192 octets of jsonb's text, which spells the same value with spaces, so a definition the
  API takes never meets it as a 500. `kind` may be stored as any of the five standard views; the API takes only those built
  (`BUILT_PROJECT_VIEW_KINDS`: List and Board), so a stage that ships one adds a word and no migration.
- **Personal or shared.** A personal view (`owner_id`) is its maker's working state: nobody else reads it, admins and the lead
  included, and another person's is answered `404 SAVED_VIEW_NOT_FOUND`, as one that never was, so its existence never leaks.
  A shared view is the project's. `created_by` says who made or shared it.
- **Who may do what**, at the server: anyone who may write the project makes a view, personal or shared, duplicates a view they
  see into a personal copy, and sets their own default. A personal view is changed, shared, reordered and deleted by its maker.
  A shared view is saved, renamed and deleted by whoever shared it, the project's lead, or an owner or an admin
  (`projects.delete-any`, the permission that already governs a project, D-373), and made personal again by its maker alone:
  handed back by the lead or an admin, it could land with a maker who left or was erased, where nobody would see it again, and
  the checks of the maker's own part would tell somebody else what they keep. The lead or an admin deletes it instead. The
  shared views' order and the project's default are the lead's or an admin's; the defaults of anybody else that named a view
  made personal are cleared.
- **The defaults**: a person's own (`project_view_prefs`) and the project's (`projects.default_kind` / `default_view_id`), each a
  built standard view or a saved view, at most one; both unset is List. The project's default is a shared view, held to the
  project by a composite key; a deleted view clears every default that named it by its key (`ON DELETE SET NULL
  (default_view_id)`).
- **Limits**, one constant each in `packages/types/src/projects-views.ts`: `PERSONAL_VIEWS_PER_PERSON_MAX = 50` a person's own
  on a project and `SHARED_VIEWS_PER_PROJECT_MAX = 50` shared on a project (`409 SAVED_VIEWS_LIMIT`), `SAVED_VIEW_NAME_MAX = 60`
  characters, the definition's 4 096 octets (`400`). A name is unique within its part (the shared views, or one person's own) and
  is never a standard view's name in English or Turkish (`409 SAVED_VIEW_NAME_TAKEN`), compared by one folding for every
  language (`savedViewNameKey`: NFKC, then the Turkish dotted and dotless i and I as `i`, then lower case), stored as `name_key`
  so the unique indexes and the API agree; a name whose key NFKC spells out past `SAVED_VIEW_NAME_KEY_MAX` (240) is `400`.
- **Concurrency.** Every write holds the project's row for no key update (`lock-order.ts`, level 2) and touches no item, so two
  makes at a limit or of one name, two saves and a delete racing the project's delete take turns (tested with real commits). A save may carry `expectedUpdatedAt`, as an item's
  change does: changed since, it is `409 SAVED_VIEW_CHANGED`. A make is idempotent by its client-made id. **An Undo of a
  delete makes nothing again** (amended 2026-12-06, G9.6 V2): the client takes the view out of the bar at once and holds the
  `DELETE` while its Undo is offered, sending it when the toast goes or as the page is left (`keepalive`); an Undo then finds the
  view on the server as it was. A make under the same id could not: it named the undoer as the maker, put the view last, and
  could not bring back the defaults the delete had cleared by its keys, nor set the project's again for a member who does not
  steer the project. Any other write of the project's views sends the held `DELETE` first and waits on its answer, ending the
  Undo, so the server never holds a view the bar has hidden: an order names every view of its part and a deleted view's name
  and place in a limit are free; a refused `DELETE` fails that write unsent and brings the view back. Signing out, erasing the account or signing in by a
  link on the page sends it first too, under the person who deleted it, waiting at most three seconds and saying a failure to
  nobody; one still unanswered then is no longer waited on, and nothing is sent after, so none goes under the next person. Meanwhile others still
  see the view for the toast's time, about twelve seconds. The list carries a weak `ETag` of its own content, per caller, as the snapshot's does.
- **The write rule (D-371) holds**: a guest changes nothing of the views, their own default included, and nothing of an archived
  project's views changes (`409 PROJECT_ARCHIVED`); both are refused before the body is read. A guest and an archived
  project's readers still read the views.
- **The trail** records what is done to a shared view (`saved_view.created`, `.updated`, `.shared` with `to`, `.deleted`), with
  its name, the project's words. A personal view is never recorded.
- **Data.** An erased person's personal views and defaults are deleted by the module's erasure hook; a view they shared stays the
  project's, naming the anonymised account (`TABLE_LIFECYCLE`: `anonymised` and `deleted`). A person who leaves a workspace
  loses their own views and defaults on its projects with the departure fact. **The workspace export holds the shared views and
  the project's default; a person's own views and defaults go to their own export only**, as chat's per-person state does
  (`saved_searches`, `hidden_messages`), since the export is read by an owner and a personal view is nobody else's.

**Where this departs from the spec, by the owner's brief for G1.V.1.** The spec let a guest make personal views and kept an
archived project's views changing; the brief makes a guest read-only and freezes an archived project, as D-371 does for the rest
of projects. The spec's `version` column became `expectedUpdatedAt`, the project API's own token. **A guest keeps no saved view
and no default of their own (the owner, 2026-12-04):** their writes are refused, and the list a guest reads is the shared views
and the project's default, with their own default as none. A member made a guest reads the same: what they kept as a member
stays stored but unread, comes back if they are made a member again, and goes when they leave or are erased. No migration.

**Rejected.** Views kept in the browser: a shared view needs the server, and a personal one would be lost per device. Every view
shared (Asana's way): the owner chose personal by default. The shared views sorted by name (plan G7.9): the owner chose the lead's
order. Personal views in the workspace export: an owner would read what the spec says nobody else reads. A fractional rank for
the order: a part holds at most fifty views, so a reorder sends the whole part and checks it against what stands.

**Cost of reversing.** A later migration drops the two tables and the two columns (the statements are in `projects/0023`'s
header, rehearsed up, down and up by `projects-migration.integration.test.ts`); the saved views and every default are lost, which
the release that does it says. The routes, the types and the inventory entries go with them.
