# D-413. My work shows the last seven days done and which items are blocked

**Decided (2026-12-15: the builder's choices for G4.4 of plan G4, whose API D-386 left ready, `completed_from=`).** My work
showed only open work, so a person finishing an item saw it leave and nothing say what they had got through, and a row whose
work waited on another item looked like any other: the List's Blocked chip (G2.6) was not drawn there, though `GET my-work`
already named the page's blocked items. D-386's three open questions (To plan's name, a guest placing, the manual order) are
not touched: Done lately is not a section and places nothing, and Blocked reads what the list already reads.

**What changed.**

- **Done lately, under Do later.** The work assigned to the person and finished **in the last seven days, today included, by
  the workspace's day**: `state=done&completed_from=` the first instant of the day six days before today in the workspace's
  zone, the dashboard's "Finished, last 7 days" window (`dashboardWindow(today).since`, the helper the server's count reads), so the two never
  count a different week. The list is paged in due order, which says nothing of when an item was done, so every page is read (the open
  list's ceiling of ten pages of 100) and the client orders it **newest finish first**, then by id. Past that ceiling of 1000 finishes in a week the rest are not
  read, so the newest may be missed and "of n" is a lower bound; the open list says so above itself (D-386), Done lately
  does not, a week that busy for one person being out of scale for this screen.
- **Ten rows at most** (`DONE_LATELY_SHOWN`), the newest; past ten, a line says "Showing the newest 10 of n". No "see all":
  no address lists one person's finished work (the dashboard's drill is the workspace's), so none is invented.
- **A record, not a section.** A finished row draws the open row's columns (the project with its health, the status, the due
  day, the priority) with "Done today" or "Done" and its day beside the title, and nothing where the box is (a mark there
  reads as chosen). In the frame under "No open items", which has no header, the due day and priority are left out rather
  than drawn under no name. It has no box, no drag, no Move to, no Mark done and no Alt+↑/↓ (taken and ignored, so it never reaches chat's next unread); a click or Enter
  opens the item, where it is reopened. Choosing every row chooses the open rows only. Its placement is kept by D-386 and not
  shown. The title is in the secondary ink, not struck through, so a row people read stays 4.5:1.
- **A drag let go over it is a drag past the last line**: Done lately's lines are not places, so the item goes to the end of
  Do later, the last section, as below the list. Refusing the drop there would leave a dead band under the list that a
  person carrying a row to the end of Do later overshoots into.
- **It folds** as a section does (its chevron, Enter or Space on the heading, Left and Right), open by default; the search
  narrows it as it narrows the sections.
- **Its own states, on its own line,** so the open work never waits on it or fails with it: "Loading what you finished",
  "What you finished couldn't load." with Retry, and "Nothing finished in the last 7 days". With nothing open, the same heading
  and rows stand under "No open items" in a frame of their own, each row a button that opens its item; nothing finished lately
  draws nothing there.
- **Read again** when any item changes (its query sits in the items' family, `myWorkDone`), so Mark done from a row brings the
  item into it; a placement, which changes nothing done, does not read it again.
- **Blocked on the row.** An open item with an open blocker carries the List's chip, the same component and red pill with its
  lock and word ("Blocked", "Blocked 3"), so it never rests on colour alone; beside the title at a desk, first on the second
  line on a phone. A screen reader hears the row's one sentence ("Blocked by TED-9 Supplier sign-off", "… and 2 more"), and the
  pointer resting on a chip shows the list's one tooltip ("Waiting on", the first blocker, "and n more"). The page names the
  first blocker alone, by key and title (`BlockedBy`), so the tooltip names one and counts the rest, without its project.

**Rejected.**

- **A window by the count alone** (the last ten done, whenever): the API's order is due, so the newest ten need every page of
  all done work, unbounded; seven days bounds the read and matches the dashboard's week.
- **Asking one page of 10:** the first ten by due day, not the ten finished last.
- **Done lately as a fifth section**: a section is where a person places work (D-386), and every way of moving would have to
  refuse it.
- **A link to the dashboard's Finished drill** as "see all": it lists everybody's finishes, not the person's.
- **Struck-through titles in the tertiary ink**, as an open row draws an item marked done for the moment before it leaves:
  under 4.5:1 for text a person is meant to read.
- **A Blocks chip** (what the item holds back) on My work's rows: the page does not carry it, and what waits on a person is
  theirs to find on the project.

**Cost of reversing.** Take the Done lately lines and block out of the screen (`done-lately.tsx`), `useDoneLately` and the
`myWorkDone` key, and the chip out of `my-work-row.tsx`; nothing is stored and no route or type changes.
