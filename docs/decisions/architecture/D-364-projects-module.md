# D-364. Purlay Projects replaces Issues: projects, typed work items, copied templates, gates and a derived overview — builds on D-250, D-283, D-289, D-291; amends D-250, D-254

*Amended by D-457: point (7)'s "no custom fields" is lifted: a project defines up to 20 typed fields, each value a row of its own.*

*Amended by D-376: Projects' sidebar is a declaration the shell draws, with a project's own level (back, switcher, List and Board) in place of the in-place views.*

*Amended 2026-12-03 by D-375:* a project's health is still derived on read, and a change of it is now also recorded as it happens, in an append-only log.

*Amended by D-366: items nest three levels, link and block, carry time and comments, and the interface moves; a project holds 5 000 items.*

**Context.** Issues (D-254) was built as the smallest module that exercises every seam, and has done that job. Teams need
projects with stages, an overview of which are late, and conversation tied to work, and the repository's next step (a module
linking to issues, D-291 §5) would have split one idea across two modules.

**Decision.** (1) One module, `projects`, absorbs `issues`; issues become work items with no project, the table renamed in
place (on every database that applied the issues set, whatever `MODULES` says, amending D-250 rule 5 for a retired
module's tables), the id `issues` read as `projects` for one release and then refused, and reserved for good. (2) One work-item table;
an item's type comes from its project and differs only by name, icon and "may contain items"; every container is a gate that
cannot close while a child is open, and nesting is two levels. (3) Templates are copied into a project at creation and never
linked; workspaces save their own from a project; the product ships three generic ones. (4) Project health — late, at risk, on
track, done — is derived from due dates and item state by one pure function, against the viewer's date, and never stored or
hand-set. (5) Chat lists `projects` as optional: it turns messages into items, keeps the thread of a project or item in a
table of its own, and posts status lines on a fact; projects knows nothing of chat. (6) Projects is a grant; the owner requires Projects-only per
workspace, which waits for chat to become a grant, a separate decision; until then it runs as `MODULES=projects`. (7) No custom fields, dependencies, automation, Gantt,
capacity, time tracking, AI or token API in this cut.
The module is described in `MODULES.md` §11 and was made by `bun run module:new projects`.

**What stands of D-254.** §2 (any member writes, last write wins, real deletes); §3's keys to the core only, with D-355;
**§4 entirely** (hooks held whether or not the module runs); §5 (an erased author's text stays, assignments go; the formats;
audit by id; a count under the workspace lock); §6's plain `404` for a module not run; §7's chunk and gate; the rejected list.

**What is amended.** §1: the record gains a project, a type, a status, a parent and a due date; attachments stay out
until `AttachmentOwner` is decided; comments stay out (the conversation is chat's thread); no link to an outside service. §3: the table
is `work_items` in `projects`' set. §5: `ISSUES_PER_WORKSPACE_MAX` / `ISSUES_LIMIT` become `WORK_ITEMS_PER_WORKSPACE_MAX`
(50 000) / `WORK_ITEMS_LIMIT`; actions become `work_item.*`, the old `issue.*` rows stay readable. §6: the routes are
`projects`' (§6.6 of the design). §7: the screen is `/w/:slug/projects`, and `/w/:slug/issues` redirects.

**Rejected.** Growing `issues` in place (a name and a decision that describe something else); a second module over issues
(a boundary crossed by every overview row and every gate, with no transaction over both); live-linked schemes; hand-set
project status; a warning-only gate; projects knowing chat (the registry allows one direction, and the posting is chat's).

**Upgrading.** The one exception to the rolling upgrade of `ARCHITECTURE.md` §11: a backup is required before it, and every
node of the old release, and its scheduler, is stopped before the new one migrates, not drained while it does, since an old node writing during
`0138_projects_absorb_issues` leaves rows that name `issues` after they were renamed, which nothing reads (`DEPLOY.md`,
*Upgrading from a release that ran issues*; the release notes say it).

**Cost of reversing.** Before release, deleting a folder. After, restoring the backup taken before the upgrade (no down
migrations, D-86), losing later writes; once projects hold items, going back to Issues is a data migration of its own.
