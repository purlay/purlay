# D-397. Timeline and Calendar: the groundwork the server and the shared types carry first, and what the owner decided in the design review — amends D-377, D-389

*Amended by D-412: Ctrl or ⌘ with Left and Right moves only the start.*

**Decided (the owner, 2026-12-12).** The approved design (archive `2026-12-12/timeline-calendar-v1`) draws two planning views of
release 0.11. Its "Data and API" notes name four things the data lacks; D-389 left Timeline and Calendar as upcoming types in
"+ View" and `projects/0023` already stores their kind. This records the owner's answers from the design review and the first
pull request, which has no screen and no migration.

**What changed.**

- **Create takes `startsOn`.** `CreateWorkItemRequest.startsOn` (a workspace day, optional, `null` allowed), so a drag-create
  or a quick add on either view is one write. It is held as the update path holds it: a start after the due day is `400
  VALIDATION_FAILED` on `startsOn` with "The start is on or before the due date.", and nothing is made. A start alone is allowed.
- **`LinkedItem.startsOn`.** The item at a link's far end carries its start beside its due day, so a dependency arrow reaches
  an item of another project. Additive; read by the same statement under the same visibility rules (the snapshot's `linkedItems`
  and an item's Dependencies list name only what they named). The snapshot's validator hashes it, so a far item's start moved
  alone answers `200`, not `304`.
- **`criticalPath(items, links, isWorkday)`** in `@purlay/types` (`projects-critical-path.ts`), pure, run in the browser over the
  snapshot and held by the server's tests. Dates are workspace days; an item with one date is a one-day span, with none it is
  skipped, as are `relates` links and links to skipped or unknown items. The path is the chain of `blocks` blockers ending at the
  linked item that finishes last, each step back being the blocker that finishes latest; ties go to the smaller id. Slack is
  the working days between an item's last day and the day before its earliest successor starts, 0 when that successor starts the
  day it ends or earlier; an item with no successor has none. A loop of blockers returns `{ cycle: <one item of it> }` and no path.
  Linear in items and links: 5 000 items and 10 000 links run in about 4 ms here (test bound 50 ms).
- **`timeline` and `calendar` join `BUILT_PROJECT_VIEW_KINDS`** so the server accepts saved views and defaults of those kinds.
  The web draws only `SHIPPED_VIEW_KINDS` (`views/shipped-views.ts`): a saved view of an unshipped kind stays out of the bar and
  "+ View" keeps them disabled with the release, so nothing changes on screen until a screen lands.
- **Owner decisions from the review, for the screens that follow.** The today line in the dark theme uses the check-fill colour.
  Quarter zoom stays. Plain left and right move a bar a day, Shift a week, Alt changes only the due date. Calendar has a week
  view and start-to-due spans, with a "Show spans" switch on by default. A successor starting on the day its blocker ends is a
  conflict. Calendar's quick add goes into the project's first open stage. The week starts as the language says. Holidays come
  later, with their own migration (`workspace_holidays`); until then weekends are Saturday and Sunday. Timeline and Calendar both
  target 0.11, and each ships when it passes its frame gates.

**Rejected.**

- **The server computing the critical path:** the snapshot already holds every input, a move would need a re-read, and the
  function is the same one the tests hold; at 5 000 items it costs milliseconds in the browser.
- **A migration for a working-week setting or holidays now:** nothing draws them yet; weekends are Saturday and Sunday and
  `isWorkday` is the one place a calendar will plug in.
- **Slack counted in calendar days, or from the item's own estimate:** the design hatches the working days an item can slip
  before it holds up what it blocks; an estimate says nothing of the successor's start.
- **Making a kind appear in "+ View" as soon as the server accepts it:** a menu entry that opens nothing says "soon" before it is
  true (views spec §3); the web keeps its own list of what it draws.

**Cost of reversing.** `startsOn` on create and on `LinkedItem` are optional or additive fields a client may ignore; taking
them out is a contract change for a client already sending them. The two kinds leave `BUILT_PROJECT_VIEW_KINDS` with their saved
views and defaults, which the server then reads as absent (`toView` already passes over a kind it does not build); nothing
stored changes. `criticalPath` is one file with its tests.
