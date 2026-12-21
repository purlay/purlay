# D-366. Projects and their work grow together: three levels, blocking dependencies, time, and views, and the interface moves — amends D-364

*Amended by D-457: point 9's "no custom-field builder" is lifted: a project defines up to 8 typed fields (text, number, date, select, multi-select, person, checkbox, URL, e-mail), and a template carries their definitions and options, not their values; the rule engine stays out.*

*Amended by D-376: under reduced motion the left menu's transitions are a plain 120 ms fade (`duration-calm`, the one length the reduced-motion rule keeps); every other motion is still 0ms there.*

*Amended by D-434: under reduced motion the sign-in card's arrival, steps and answers, and its hand-off to the workspace, fade over `duration-calm` too.*

*Amended by D-429: the List's column heads are a real head row inside its scroller (sticky, reached from the keyboard), the List is a tree grid in every grouping, and `aria-selected` says which rows are chosen, `aria-current` the one open in the panel.*

*Amended by D-446: at a desk an item row's cells take the focus (the APG tree grid): → on a leaf or an open branch enters Item rather than the first child, and the row of totals is a stop below the rows.*

*Amended by D-448: the List's title and estimate are edited in place, and an item row is carried from its grip alone (in Manual order at a desk), no longer from anywhere on the row.*

**Decided (the owner, 2026-11-30).** D-364 built projects with two levels and left dependencies, the Gantt and time tracking
out of its cut. The owner judged that items which cannot be nested, ordered or timed make a project a list, and set that tasks
and projects are built together, one slice at a time, each ending on the preview. The same day the owner required the
interface to be animated, smooth and fluid, dark first, and fast with thousands of items and a large timeline. The design is
`docs/specs/2026-11-29-projects-module-design.md` (decisions 10–16, §6.11–§6.25); its plan, from M3 on, holds the tasks.

**What changed.**

1. Items nest at most three levels, held by a check and a deferred key on `work_items.depth`; containers (stage, epic,
   milestone) only at the first level; no `done` over an open child at any level; only a container's close is the lead's or
   an admin's sign-off, and a task with sub-tasks closes by anyone once they are done.
2. Items link as *blocks* or *related*, across projects within a workspace; a blocked item cannot reach `done` while a blocker
   is open, but by the project's lead or an admin with a mandatory reason, kept as a comment of its own kind that is never
   edited or deleted alone, and audited; the wait graph (links and child to parent) has no cycle, checked under the
   workspace's row. A blocker in an archived project keeps blocking.
3. Items have a start, a due date, an estimate (time only, no points), a remaining and time entries (a day and minutes)
   written by hand or by one timer per person; a person reads their own entries, the lead and admins everyone's, every member
   the totals; nobody sees a running timer; no notice or ranking about time. The working week is Monday to Friday, eight
   hours, with no holidays, and there is still no workspace time zone.
4. Rollups and health are derived on read by pure functions in `packages/types`; health gains `blocked_by_late`,
   `short_of_time` and a blocker chain in its reason; *Late* stays a missed date.
5. Items have comments, mentions and followers of their own; where chat runs, its thread stays an optional conversation, not
   mirrored.
6. Views are the registry's: List (tree or grouped), Board, Timeline, Calendar, saved views, My work, Workload. A project's
   views derive from one snapshot of its items in the browser, drawn in windows, with optimistic changes the server's answer
   settles or moves back. The Board's drag is the browser's own drag and drop beside a status menu.
7. **The interface moves.** `UX.md` §9's "Motion: quiet" is replaced by a motion system: duration and easing tokens, a spring
   as a CSS `linear()` curve, `transform` and `opacity` only, layout moves by FLIP, skeletons in each view's shape, every
   duration 0 under reduced motion, dark first in three themes, and frame budgets measured in a real browser each milestone.
   The token gate allows 300 ms for layout moves; the celebration stays its one exception.
8. A project holds up to 5 000 items (was 2 000).
9. No rule engine, workflow scripting, custom-field builder, scheduler, timesheet approval or activity monitoring.

**What stands of D-364.** Everything not named here: the absorption of issues, copied templates, gates, the derived overview,
chat optional, Projects a grant.

**What is amended.** D-364 (2) "nesting is two levels" becomes three; (7) "no dependencies, Gantt, time tracking" becomes built
as above; its "comments stay out" of D-254 §1 becomes comments in. The per-project cap rises from 2 000 to 5 000.

**Rejected.** Stored rollups (a hot row per stage and a second lock path; an item's own logged minutes are kept, being no
ancestor's). Paged trees for a project (no keyset orders a tree, a cross-level grouping or a sort by remaining). Locking only
the two items of a new link (a cycle closes across four items). A workspace time zone in this decision (a core decision of its
own). Estimates in points. An automatic scheduler. A motion or virtualisation library assumed up front: one is considered only
with its measured size and frame time beside the no-dependency alternative, within 6 KB gzipped for both primitives.

**Cost of reversing.** Every migration is additive; before release, reverting commits. After, the columns and tables stay inert
under an older image for reads (`MODULES.md` §5), though an older image cannot write a sub-item once the depth checks hold
(design §6.18); removing the features is a data migration of their rows.
