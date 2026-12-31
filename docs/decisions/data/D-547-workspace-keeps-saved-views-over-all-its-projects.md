# D-547. A workspace keeps saved views of its own, over the items of all its projects, in a table of their own

**Decided (2026-12-31, #2386).** The items of every project a person sees come together in one list, and its filters are kept as a
project's are (D-377): under a name, personal by default, shared by choice. This records how the API and the database hold that; the
read of the items and the screen follow.

**What changed.**

- **A table of its own**, `workspace_saved_views` (`projects/0038`), with the columns of `project_saved_views` but the project. Its
  key is the workspace and the id, so an id taken in one workspace is free in another and no refusal tells one of the other.
- **One shape for a view.** A workspace's view is `SavedViewDefinition`'s own clauses, `v: 1` and at most 4 096 octets, less what one
  project alone can answer. Its filter takes projects (`null`: in no project), assignees, makers, priorities, due, start, estimate,
  "hide finished" and two to five "or" sets of them; its order is due or newest; its columns are the built-in ones. **Statuses,
  types, labels, a project's own fields, blocked, a grouping, a Board's lanes and calculations are refused** (`400` on
  `definition`), never dropped: a view that quietly asked less than it was sent would show other items than its maker chose.
  The names, the folding, the limits of a name and the refusals are the project's views' own (`saved-view-rules.ts`).
- **A list only** for now; the column holds any of the five view types, so another needs no migration.
- **Who may do what**, at the server: any member makes a view, personal or shared. A personal view is its maker's alone, `404
  SAVED_VIEW_NOT_FOUND` to anybody else, an owner included. A shared view is changed and deleted by whoever shared it, or an owner
  or an admin (`projects.delete-any`), and made personal by its maker alone. The shared views' order is an owner's or an admin's.
  A project's lead steers none of them: they are of no one project. A guest reads the shared views and changes nothing (D-371).
- **Limits**: `WORKSPACE_VIEWS_PER_PART_MAX = 50` shared in a workspace, and a person's own there (`409 SAVED_VIEWS_LIMIT`); at most
  `WORKSPACE_VIEW_PROJECTS_MAX = 100` projects named in one filter.
- **Concurrency.** Every write holds the workspace's row for no key update (`lock-order.ts`, level 0), so two makes at a limit or of
  one name, and two saves of one reading, take turns.
- **The trail** records what is done to a shared view as `saved_view.*` on the workspace, and never a personal one.
- **Data.** A person's own views go with their erasure and their departure; one they shared stays the workspace's. The workspace
  export holds the shared views, a person's own export their own.
- **No duplicate and no default** yet: neither is asked for by the screen, and each is a route to add, not a shape to change.

**Rejected.** `project_saved_views` with an empty project: its names, its order and its deletion are all by the project, the project's
key would become nullable in a table an older image reads, and that image would then meet rows it does not know. A project's views
offered over the whole workspace: their statuses, labels and fields mean nothing in another project.

**Cost of reversing.** A later migration drops the table (the statement is in `projects/0038`'s header, rehearsed by
`projects-migration.integration.test.ts`); every workspace view is lost, and no project's view, project or item changes
([migrations-0.22.0.md](../../runbooks/migrations-0.22.0.md)).
