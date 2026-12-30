# D-522. A reminder on an item is its person's alone, and follows the due date by itself

**Decided (2026-12-30).** A person who wants to come back to an item of work at a moment had nowhere to say so: a due date is
everybody's, and a message can be reminded of but an item could not (#2279). The projects' design left reminders out while the module
had no worker (§6.8 and §6.21 of the design); it has had them since D-521. This records what a reminder is, whose it is, when it is
told and how many there may be. The screens come in pull requests of their own, each held to this.

**Amended (2026-12-30): the worker.** How a reminder is told, below, and that one at a moment is dropped where its item sleeps then.

**What changed.**

- **It is the person's alone.** Nobody learns that somebody else has one: not the project's lead, an owner or an administrator, the
  trail, the project's log, a notice, an event over the socket or a change of the item. It is in its person's own export and never in
  the workspace's. A guest let into projects may have one, as they may follow. To remind somebody else is to give them the item or to
  mention them.
- **An id is one person's in one workspace.** The primary key is the person, the workspace and the id the client made. With the id
  alone, setting one under an id that somebody else's reminder has would be refused, and the refusal would say that there is one. Now
  such a request is made, and a change or a removal by it is answered as by an id nobody ever had, in the same words, by the same
  statements.
- **It is one of two kinds:** at a moment, a minute to 365 days ahead; or 0 to 30 days before the due date, told at 09:00 in the
  workspace's zone, in which a due date is a day (D-375). Where the clocks change, the hour is the one the day has.
- **The second kind keeps its days and no moment.** When it is told is worked out from the due date as it is read, so it is right
  wherever the date is written and when the workspace's zone changes. `told_for` keeps the date it was told for: the same date is not
  told twice, and another one is told again. Without a due date it sleeps.
- **A moment that is past as it is set is refused**, for days before the due date as for a moment: it would be told within the minute,
  as if by itself. A due date that moves later so near that the moment is past is another matter: it is told at once, since the person
  asked to know before it. `daysBefore` on an item with no due date is refused.
- **On a finished item, in an archived project and in the trash it sleeps**, and none is set or changed there. It wakes when the item is
  opened again or put back, or the project restored. It may always be removed by its person, wherever its item is: that changes nothing
  of the item or the project.
- **Asked for twice, it is one.** The same id answers what is there, before its time is looked at, so a lost answer is no error while the
  reminder is there, though its moment has come. One at a moment is deleted as it is told: a request sent again after that is refused as
  one for a time that is past, and the notice is in the person's inbox. Another request for the same moment, or the same days, on the same item answers the one there is. A unique key holds
  it in the database, `NULLS NOT DISTINCT`, since one of the two kinds is always empty.
- **Three limits, each refused by its own name** (`409 ITEM_REMINDERS_LIMIT`, `details.scope`): five on an item (`item`); two hundred in a
  workspace on open items (`open`); and a thousand kept in a workspace in all, those on finished items and in the trash too (`kept`). The third bounds
  what a person's read can come to, since the second does not count what sleeps. `GET …/item-reminders?items=finished` lists what
  sleeps with its item, so a person finds what to remove; one on an item in the trash is there with no word of the item (`item: null`).
  They are counted under a lock of the person's own that nobody else takes, so two requests at once take turns.
- **It goes** with the person's membership of the workspace, with their account, with the item when that is deleted for good, and with the
  workspace. What ends a membership or an account has the workspace to itself (D-139), so a reminder set at that moment is before it and
  goes, or is refused.
- **A read never goes over the workspace's reminders**, whatever the statistics know (#2837): a person's rows are read by their key and the
  items by their ids, one table a statement. The two indexes the worker reads by are partial, so that no read of a person's can use them.

**How it is told.**

- **By `deliver:item-reminders`**, a loop of the projects module in the API's process, every minute in every workspace that has projects. No table
  and no column came with it. Two servers may both run it: each passes over a reminder the other holds, and the notice and the end of the reminder are
  one transaction, so one cut off has done neither and the next pass does both.
- **It is judged again as it is told**, by the rule the API answers with (`toldAt`): the item open, not in the trash and in no archived project, the due
  date as it is now, and its person a member or a guest who gets into projects today and is not suspended. Whoever does not is told nothing.
- **One at a moment that comes while its item sleeps, or its person does not get in, is dropped** and nobody is told. Told when the item is
  opened again, it would come weeks after the moment they chose. One before a due date waits for both, since it is of the date and not of a moment.
- **Late after a stop, and once.** Everything that came due meanwhile is told by the first passes, the oldest first, and at most 5,000 of
  each kind in a workspace a pass. The inbox keeps one unread line of an item, so several on it are one line, and pushes keep to the bound they
  have for a person. A time that no longer matters is not left out: the person asked, and the line says when the item is due.
- **The notice** is `work_item_reminder`, a kind the inbox's dot counts and a device is told of, held for Deep Work and quiet hours as any other; no mail.
  It names nobody, for nobody did it, and carries the item's title and its due date where it has one. A push has neither. A guest has the inbox alone, as
  for every push. A web page or an app from before the kind says that Projects has an update.
- **Nobody else can tell that it was told.** The trail, the project's log, the item and everybody else's sockets have nothing. The server's log names a workspace
  and a number; the metric counts notices by module and kind, for the whole server.
- **Only the last date told for is kept.** A date that moves away and, once told for, back again is told for once more.

**Rejected.**

- **Locking the item as it is told.** A write of the item would wait for the notices of up to two hundred reminders, for a judgement that a
  moment later could be another either way.

- **Counting under the person's membership row.** It was built so first. A write of the item, a change of the person's role and their
  reminder then waited for each other in a circle, and the database ended one of the three with an error, a colleague's as well as theirs.
- **A stored moment (`fires_at`) for the days before a due date.** Every place that writes a date would have to write it again, the
  single change, the change of many, an import, and a change of the workspace's zone every row; the one that forgets is silent.
- **The lead or an administrator seeing how many there are.** A count is a fact about a person's plans.
- **Reminding somebody else.** It is a mention or an assignment, which they can see the sender of.
- **Refusing a repeated request.** The screen would show an error for something that was done.
- **Counting only what is open.** A person who finishes what they are reminded of would keep more rows each month, without end.
- **An error for an id that is taken.** It says that somebody has a reminder.
- **A line in the trail**, as for a private plan of My work (D-386) there is none.

**Cost of reversing.** The table is dropped, and every reminder with it; no item changes.
