# D-375. Projects record what happened to a project as it happens: an append-only log, judged on the workspace's day — amends D-364

**Decided (the owner, 2026-12-03).** The Overview's "What changed" and the weekly review rebuilt the week from today's dates
(dashboard v1.6): a project that recovered dropped out of the week, a moved date read as a miss, and a finish never read as late,
so the owner's report could not be reconciled with what the team lived (review round 2, PM N1 and N7). The owner approved the
v1.7 dashboard with its recommendation to record the week now (spec `dashboard-spec-v1.7-20261203-2042.md` §1.2, decision 1),
rather than ship an "as things stand today" label first.

**What changed.**

- `projects/0019` adds `project_events`, append-only: a line per change of a project's health (a change, a finish, a reopen), per
  moved project or stage due date, and per archive or restore, with who made it (`actor_id`, `null` for the daily date check), the
  cause and the item or stage it names. Health stays derived on read for every screen (D-364 (4)); the log keeps only what the
  health was recorded as when it moved, so its line never changes later. Nothing is backfilled: the log starts on the release day
  (`project_events_since`), and a week that starts before it is said to be recorded in part.
- A line is written **in the transaction of the change** (an item's make, delete, status, due date or place; a project's due date,
  archive or restore), after every row the change holds, under a transaction-level advisory lock on the project taken last of all
  (`lock-order.ts` level 5; two projects' logs by id), so two writers of one project take turns at its last recorded health and neither repeats nor skips a
  line. A project with nothing recorded is judged against its health just before the change; a move between no work yet and on
  track is not news and writes nothing. An archived project has no health and the date check passes it by, so **a restore judges
  it again** against the last health recorded and writes the change as the restorer's, never as the next editor's (review round
  3, M10). A task's, a stage's or a project's moved date is a line of its own with its two days, written whatever the health
  did (`projects/0021`, `item_due_moved`, plan G1c: "who, which item, from → to"). A first date is set, not moved, and writes no
  line (review round 5, PM 1: planning a project wrote a "moved from none" line a date and buried the real moves); a date
  cleared is a move to none. `projects/0022` deletes the lines already written so. A health line it moved names whose date
  it was and never carries the days again. Health lines written before 0021 may still carry a task's two days (M4), and the
  week reads them as before.
- **A line keeps the key of the item it names, never its title** (`projects/0020`, review round 4, F3; amended 2026-12-04 by
  `projects/0022`, review round 5, F4): `subject_number`, written with the line, read with the project's key. A line outlives its
  item (`cause_ref` has no key), and read by `cause_ref` alone a deleted task's moved date passed for the project's own, with
  that task's days. The week names an existing item as it is called now and a deleted one by its key alone, marked deleted
  (`subject.deleted`, "IZM-8 (deleted)"); only a line that names no item is the project's. 0020 kept the title beside the
  number, written once: a task renamed to take a person's name out of it, then deleted, came back under its old title in the
  week, on screen and in the workspace export. `projects/0022` drops the column with its titles; the way back returns it
  empty. A line with no number either (written before 0020, its item deleted before it ran) is said as a deleted item.
- **The day a change is judged on is the workspace's** (amended 2026-12-04, plan G1c, review round 3 PM S1): today in the
  workspace's zone (`workspaces.time_zone`, core `0139`, set by an owner or admin in Settings → General), else UTC. One function
  chooses the zone (`zoneOfDays`) and one puts a moment on its day (`dayInZone`, `@purlay/types`); the API's writers, the daily
  date check, the web's today, its "finished on" and days late, What changed, the Weekly review and the Markdown, CSV and
  copied exports all use them, so the log, the screen and the file never disagree about a day. A finish's days late are
  counted from the finish and the due date the line keeps (`to_date`), not stored.
- **One zone, resolved once, by the server** (amended again 2026-12-04, review round 5, O1). The unset zone had two fallbacks,
  the lead's profile zone on the server and the viewer's own on the web, so with no zone set two viewers exported different
  files for one week and the API's line disagreed with both. The server now resolves the effective zone (the setting, else
  UTC) and sends it with the session's workspace (`Membership.effectiveTimeZone`, and with the setter's answer); the web reads
  only that and never works one out from the viewer or the browser. A week and "today" span every project, so no per-project
  zone (a lead's) can define them. **A new workspace keeps its creator's zone as its own setting** when it is made: the
  creator's profile zone, else the zone their browser sends with the request (`CreateWorkspaceRequest.timeZone`), else none.
  It is captured as a value, not read from the profile later, so an edited profile or an erased creator never moves a
  recorded day. **A workspace made before** with no zone stays UTC, with no backfill; its owners and admins see a one-time,
  dismissible notice on the Projects Overview that links to Settings → General (dismissed per device).
- **`workspaces.time_zone` is a setting of the workspace, the core's, not a module's column.** It is set on a core route
  (`PUT /api/workspaces/:id/time-zone`, Settings → General, owners and admins, audited), exported as the workspace's, and any
  module that puts a moment on the workspace's day may read it; Projects is its first reader, not its owner. So it is not
  listed in `CORE_COLUMNS_FOR_A_MODULE`, whose rule ("a new column of a core table for one module is not added") is for a
  module's own state; `MODULES.md` §5 says so beside that list.
- **The daily date check** is a worker of the module (`check:dates`, every 15 minutes, per granted workspace): each active project
  judged on its own today, a line written where the calendar moved its health past the last recorded one, keyed
  `project:date_check:day` so a restart writes one line a day. It deletes nothing.
- **A line lives as long as its project** (amended 2026-12-04, review round 5, O2): it goes with its project and with the
  workspace's purge, and an erased person's lines stay under their anonymised account, as the trail's do. The thirteen-month
  sweep the date check ran is removed: a worker runs only while the module is granted and running (D-289), so a stopped module's
  lines outlived it anyway, against D-250 rule 5. With no title kept, a line holds no free text, only ids, healths, causes,
  days and an actor erasure anonymises, so a longer life costs no personal data. Were a limit wanted again, it belongs in the
  manifest's `retention` jobs, which run for a stopped module too.
- `GET /api/workspaces/:workspaceId/project-events?today=&zone=` reads the seven days to `today` in `zone`, newest first, a page
  at a time, with a validator of its own; the web asks in the workspace's zone and reads every page of the week, since a bulk
  change of due dates writes a line an item. The dashboard's validator does not read the log.

**Rejected.**

- *Rebuild the week from state (v1.6), with a label.* It keeps the report unreconcilable, which is the defect.
- *The lead's profile zone, UTC without one* (the rule until 2026-12-04). With nobody's zone set, the log judged in UTC
  while the team's screens judged in Istanbul, so between midnight and 03:00 it named the wrong item and wrote a recovery the
  header did not show (review round 3, PM S1). It was the fallback of an unset workspace zone until review round 5 (O1),
  which made the fallback UTC: a project's lead cannot define a week that spans every project.
- *The viewer's own zone for an unset workspace zone* (the web's rule until review round 5). Two viewers exported two files
  for one week.
- *Read the creator's profile zone live as the fallback.* An edited profile, or an erased creator, would move days already
  recorded; the zone is captured once, as the setting.
- *Backfill every existing workspace from its owner's zone.* It would decide a zone for a team that never chose one; the
  owners are told instead, once.
- *Read the workspace zone from the browser of whoever opens it.* A server-side writer (the date check) has no browser, and
  two people's browsers would judge one project on two days. (The creator's browser zone is captured once, when the workspace
  is made, and kept as its setting: that is a value, not a live read.)
- *The actor's zone.* Two people in different zones would judge one project on different days, and its health would flap at
  midnight between their changes.
- *A backfill from `completed_at` and the trail.* It would invent the dates of misses and recoveries nobody recorded.
- *Netting a project's lines per week.* The meeting needs the scare and the recovery both.

- *Keep a deleted item's title for thirteen months* (0020 as built). The title is a person's words; renamed to remove them, it
  came back. The key names the item without them.
- *Update the kept title on a rename.* It mends the rename and still keeps a deleted item's last words after the person deleted
  it.

**Cost of reversing.** The workspace zone: drop `workspaces.time_zone` and the route; the days fall back to UTC. The capture at
creation: stop sending and reading `CreateWorkspaceRequest.timeZone`; settings already kept stay.
The item lines: delete the `item_due_moved` lines and make the kind type again (`projects/0021`'s header). The kept title:
`projects/0022`'s header adds the column back, empty; the titles it dropped are gone. The log itself: drop the two tables and three types in a later migration and remove the worker and the route; the screens
fall back to the v1.6 rebuild, which is still the shape of the dashboard's answer. Lines written until then are lost.
