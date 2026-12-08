# D-382. Projects health says why from the overview, and the week records dates

**Decided (the builder of plan G5, 2026-12-08, for the owner's confirmation).** Plan G5 ("Health says why") adds the rules
`blocked_by_late` and `short_of_time` and the blocker chain (`cause`) of design §6.15 and §6.31. Four things the plan leaves open
or says two ways were settled while building it.

**What changed.**

- **The recorded week judges by dates alone.** `projectFactsOf` and `workspaceFactsOf` keep reading only §6.4's facts for the
  event log (D-375); the widened facts (work left, cross-project blockers, chains) are the overview's. So a "Got worse" line is
  never written for `blocked_by_late` or `short_of_time`. Three reasons: the log's `project_event_cause` is a database enum with
  no value for either rule (adding one is a migration, which needs the owner's approval); a blocker's write in project B moves
  project A's health, and no trigger of the log watches A, so lines for these rules would be written late or not at all; and a
  guess (estimates against an assumed working day) may warn on the overview but is not a recorded fact. Needs attention and the
  Table show the rules at once; the week shows the date rules as before.
- **`cause` is given whenever an open item of the project waits on open work, whatever the health.** §6.15 says it is absent
  "when no open item is blocked by anything overdue", and §6.31 draws an On-track row saying "Waiting on Brand photography (Ürün
  fotoğraf çekimi), due Dec 9", a blocker not yet late. On an On-track row the item's own blocker is never overdue (an overdue
  item of its own is `items_overdue`, one of another project `blocked_by_late`), so the first reading would never draw what §6.31
  draws. Further down a chain it may be: A waits on B, not late, which waits on C, five days late; `blocked_by_late` reads the
  direct blockers only, so A's project is On track and its quiet line says "Waiting on C (…), 5 days late, via 1 more". Whether a
  late item further down a chain should make a project at risk is the owner's to say.
  The pick stays §6.15's: the chain whose last step is due first ("most days late", negative when not yet late, undated last),
  then the blocked item due first, then by id. Its words say "*n* days late", "due *day*", "due today" or "no due date".
- **Who reads a blocker's name.** Every member, and a guest let into projects, reads every project and item of the workspace
  (design §6.7; no private projects yet), and a project's snapshot already names the items of other projects at the far end of
  its links (§6.29). The overview names the same: a blocker of another project, of no project or of an archived project, by
  title and project name. Every read is bound to the workspace (links join items by `(workspace_id, id)`, D-378), a stranger is
  `404` before anything is read, and a guest whose access does not reach projects is refused as for every projects route. When
  private projects come, the blocker's name must follow the snapshot's rule for a far end the viewer cannot open.
- **The words are §6.31's**, not dashboard v1.7's ("Waiting on a late item in *project*: *blocker*, 5 days late"): the plan and
  §6.31 name the item that waits, which v1.7's sentence drops. The pills' Turkish ("Geciken bir işi bekliyor", "Zaman yetmiyor")
  are v1.7's own.
- **The two depths are two requests on the Overview screen** (the screen's with the chains, the sidebar's without), each answered
  `304` while nothing changed, as §6.15 draws them; sharing one cached answer between them is left for when it is measured.
- **Blocked work's due-first list follows a chain** only for the task the project's `cause` names: the dashboard's first blocked
  task and the overview's cause are two picks, and when they differ the list names the task's direct blocker alone. A chain per
  listed task would be a field of the dashboard's answer, a change of its own.
- **Left for the owner, not built:** the plan's amendment of 2026-12-03 (enough overdue items make a project Late) needs its
  numbers (how many items, how many days late) and its words from the owner; nothing changes before then. The design and the
  approved v1.7 words for a stage due soon with nothing open ("ready to close the stage", plan G1) are not part of G5.
- **Amends design §6.15:** `crossProjectBlockerDueDates` and `latestCrossProjectBlocker` became one input,
  `firstCrossProjectBlocker`, the overdue cross-project blocker due first, read from the overdue items and their links (the
  per-date count said nothing the first blocker did not, and at the workspace's hundred thousand links it cost 68 ms); the chains
  are one ranking statement and a statement a step (`BLOCKER_CHAIN_MAX`), not one recursive statement, whose estimates had the
  planner compile it on every read; only tasks and sub-tasks are held (a template's stages each wait on the one before); and
  §6.14's rule is `workLeft` in `projects-health.ts`.

**Rejected.** Recording the two rules in the week with no cause: the log's lines for them would be incomplete for the reason
above, and a "Got worse" with no why reads as a fault. Mapping them onto an existing cause (`item_overdue`, `stage_window`): a
line that names the wrong reason. Holding `cause` only for an overdue blocker: §6.31's On-track line could never be drawn.

**Cost of reversing.** Recording the rules in the week is a migration adding two enum values and the overview's reads in the
log's judge, plus a trigger for a blocker's write in another project. The others are a change to `projectHealth` and its
words.
