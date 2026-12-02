# D-373. Projects: a project's key and its archive are its governors', its lead is told of a moved due date, and the trail names what changed — amends D-254

**Decided (the owner, after four people used Projects for a day, 2026-12-02).** An IT reviewer, as a member who neither
made nor led a project, renamed somebody else's project, changed its key (`IZM` to `IZX`: every item's key changed with
it, and links to the old keys in chat, mail and documents named nothing after, D-366 decision 22), and archived and
restored it. None of the rename, the key or the statuses and types was on the trail, and a deleted project's entry was
`{}`: its id then named nothing, so the trail could not say what had been deleted. A project manager asked who may
change a project's shape; a coordinator asked to hear when a date she plans by moves.

**What changed.**

1. **Open editing of a project's plain fields stays** (design §6.7, D-254 §2): any member changes its name, description,
   dates, types and statuses.
2. **Its key and its archive mark are its governors'**: the one who made it, its lead, or whoever holds
   `projects.delete-any` (an owner or an admin) — the rule that already decided who deletes it (`mayGovern`,
   `apps/api/src/features/projects/projects.ts`). Anyone else's change of either is `403 FORBIDDEN`, asked only when the
   value differs from what the project holds, so a save of the same key or mark stays `200`. It is asked before the
   archived rule of D-371: a member's restore is refused for who they are (`403`), their change of an archived project's
   words for the project's state (`409 PROJECT_ARCHIVED`). The web offers Archive, Restore and Delete only to them
   (`useCanGovernProject`); the web never offered a change of the key.
3. **The lead is told when somebody else moves the due date**: a `project_due_changed` notice in their inbox (an update
   line: not `needsYou`, not pushed, not mailed), its subject the project, its params the project's name (`title`) and the
   two days (`from`, `to`, empty for none). Nobody when the lead moved it, when there is no lead, or when the lead no
   longer reaches projects. It opens the Overview with the project marked.
4. **The trail says what changed**: `project.renamed` and `project.key_changed` (`from`, `to`), `project.statuses_changed`
   and `project.types_changed` (`from`, `to`: the list's names in their order, joined by `, `), and `project.deleted`
   carries `name`, `key`, `items` (every item that went with it) and `open` (those of them open). These are the project's
   own words, recorded as a channel's rename and removal are; never what anybody wrote in it. The process log's line of
   each entry still carries ids only (D-222).
5. **An archived project stays frozen whole (the owner upholds D-371)**: an item is not moved out of it nor given back to
   nobody while it is archived; it is restored first. No code changed for this.

**Rejected.** *Restricting every field of a project to its governors*: the teams left tools where every change waited
for one person (PRD §1); a name or a date is the team's. *A project-level permission in the roles*: that is G3.2's
door, and the custom-role work rides it then. *Telling every follower of the project of a new due date*: projects have
no followers, and the lead is who answers for the date. *Keeping the old key as an alias*: decision 22 stands until a
renamed key's old links are missed.

**Cost of reversing.** The governor check in `updateProject` and its two web places; the notice kind in
`PROJECTS_NOTIFICATION_KINDS`, its web words and its row in the manifest; four audit actions in `AUDIT_ACTIONS`,
`PROJECTS_AUDIT_ACTIONS` and the audit page's words. Entries already written stay readable: an action the page does not
know is said as an unknown one.
