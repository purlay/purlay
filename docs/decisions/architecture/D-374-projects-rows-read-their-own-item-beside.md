# D-374. Projects rows read their own item beside the snapshot cache

*Amended (#2333): the five focus handles in `WorkActions`, each a slot any code could fill and a view could leave empty, are one
handle in `WorkActions.view` (`views/view-handle.ts`). A view gives it whole at each drawing, saying `null` for what it does not
do, and it is taken back as the view goes; before, the List's stayed after a switch to another view and was asked still. Who
asks is given a `DrawnView`, which can only be read. My work, which has no panel, needs its first part alone (`ItemView`). The
slot is one object while the screen shows the project, so a new handle draws no row.*

**Decided (the pre-G1 architecture refactor, 2026-12-03, from the architecture audit's first finding; the owner reviews it).**
A status change at 5 000 items was drawn top-down: the snapshot patch replaced the cached snapshot, the project's screen and
the List rendered again for one row, and four places walked all 5 000 items by identity to find which row had changed. The
header's progress was a fifth full pass. Measured at 4x CPU in `projects-performance.e2e.ts`: the change was in the document
at p95 20.3 ms against D-369's 16 ms line. The first change of a page was the slowest (24-29 ms), because those walks ran
before the engine had optimised them.

**What changed.**
- **The query cache stays the one state and `patchSnapshot` the one write path** (`project-store.ts`). Beside a patch that
  replaces a row in place, the store does two things:
  - it tells that project's row readers at once;
  - it records the step: the items the patch was made from and the row it replaced (`rowChangesBetween`).

  Only the newest step is kept, so no chain of older item lists stays alive.
- **A List row reads its own item by id** (`useSnapshotRow`, `useSyncExternalStore`), so a change of it is drawn in that row
  in the change's own task. The screen, which may move other rows, counts, groups or a Board card, is still told at the end of
  the same turn (D-369's scheduler swap stays), so what a change moves is drawn in the same frame as the change.
- **What a change moves around its row is worked out from the told rows, not by a walk.** That covers the tree, the List's
  lines, the overdue count, the assignees, the progress and the current stage. Where the step is unknown (a read from the
  server, a row added or removed, two patches before a render), each still walks the items as before.
- **A view takes three things, not one bag**: `ProjectWork` (data), `WorkView` (the address's grouping, sort and open item),
  and `WorkActions` (open, change, dismiss and the focus handles). `WorkActions` is one object while the screen shows the
  project. Views set their handles once drawn, in a layout effect.
- **A row takes the workspace from the List's shared row context, never from the workspace's React context.** That context's
  value is made anew on every navigation. Read in each row, it drew every row again when the panel opened, measured as
  +15 ms at 4x.

**Rejected.**
- **Rows reading their item while the screen does not render at all.** This needs every reader of `work.items` re-plumbed:
  the Board, the panel, the filters and the stage counts. A change that moves a row (grouped by status, a sort key, a filter)
  must still move it in the same render.
- **Deferring the screen with `useDeferredValue` alone.** The four walks stay, only later.
- **Telling the screen on the cache's own timer, the row alone in the change's turn.** Measured: a Board drop's card reached
  its column a task later (drop to frame 13 → 24 ms at 1×), and a grouped List's row would show its new status in its old
  group first.
- **A store separate from the cache.** That is a second source of truth beside the snapshot's `ETag` and `304`.

**Cost of reversing.** Read `line.item` in `RowBody`, take the row readers out of `patchSnapshot`, and drop the `told`
arguments. The walks they replaced are still there as the fallback.
