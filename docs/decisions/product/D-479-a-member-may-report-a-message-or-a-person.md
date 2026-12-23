# D-479. A member may report a message or a person, to whoever runs the workspace and the server

**Decided (the owner, 2026-12-23).** Somebody who meets an abusive message could only tell an administrator in words, who
could not see it if it was in a direct message. The App Store's review guideline 1.2 asks an app where people write to each
other for a way to report objectionable content and for a timely answer. The owner decided what a report is and who sees it;
the rest below was decided in building it, and is open to their reversal.

**What changed.**

1. **Two requests.** `POST /api/messages/:messageId/report` for a message the caller can read, a direct message included, and
   `POST /api/workspaces/:workspaceId/members/:userId/report` for a person. A reason of seven (`REPORT_REASONS`) and a note of
   at most `REPORT_NOTE_MAX` characters. Reporting the same thing again while it is open is the same report, whatever the second
   says, and tells nobody twice. At most `REPORTS_OPEN_MAX` open ones per person and workspace. One's own message, oneself and
   a message no person wrote (a hook's, a feed's) are refused.
2. **Who decides**: the workspace's owners and admins, at `GET /api/workspaces/:workspaceId/reports`, and the server's
   administrator, at `GET /api/server/reports`, who sees every workspace's. **Never the person it is about**, whatever their
   role: to them the report is not in the list, nor in its counts, is told in no notice and no letter, is
   `404 REPORT_NOT_FOUND` to decide, and its line is not on their view of the audit log nor in their export of it. Where the
   reported person is the only one who runs the workspace, the server's administrator is who is left; where one person is both,
   nobody on the server is, and the contact the server publishes is.
3. **Only the reported message.** Its words, its time, its files, whether it stands, and the kind of place it is in; a public
   channel's name, and no private one's. No other person of a direct message is named, no message beside it is shown, and
   reading a report opens nothing else: the conversation stays `404` to whoever could not read it. Its files open through the
   same address as ever, for whoever may decide, while the report is open and the message stands.
4. **The report keeps the words as they stood.** Otherwise the author destroys the evidence by deleting or editing it. The copy
   has a limited life: `REPORT_CLOSED_DAYS` after the decision, `REPORT_OPEN_DAYS` where nobody decided (`sweep:reports`, daily).
   It never outlives what the workspace itself keeps: it goes with the message in the retention purge, a tombstone's too, and in
   the workspace's purge (D-139). An erasure of a person's content clears the words of theirs and the notes of theirs; an
   erased account that reported is forgotten with its note, and the report stands.
5. **Told**: one notice in the core's inbox and on their devices to each owner and admin, `content_reported`, with
   whether it is about a message or a person and the reason, no name and no words; and a letter (`mail:reports`, every quarter
   hour, where the server can send mail and the address is verified) to them and to the server's administrator, who may be in no
   workspace and have no inbox: the first within a quarter hour, then one a day while any waits. It says how many, how
   many are older than `REPORT_OVERDUE_HOURS`, and in which workspaces. The list says it of each (`overdue`) and in all.
6. **Deciding**, once: `PUT /api/reports/:reportId/decision` with `dismissed`, `message_deleted`, `member_removed` or
   `account_suspended`. Deleting the message is done by the decision, under the report's authority, since who runs the workspace
   may not be able to read the conversation. Removing a member and suspending an account are the requests that exist, with
   their own rules, and the decision records them: it is refused, `409 REPORT_ACTION_NOT_DONE`, while they are not so.
   Of two who decide at once one is told `409 REPORT_DECIDED`. The same decision again by the same person is the same answer.
7. **On the audit log**: `report.resolved` with the report, the outcome and whom it was about. Never the words, the reason, the
   note or who reported (D-26). Making a report is not an administrative action and is not on it.
8. **Neither side is told the outcome.** The reporter gets a receipt; the reported person nothing.
9. **Exports.** A person's own export holds the reports they made (which message, when, why, their note), without the copied
   words and whom it is about, which are somebody else's; and says nothing of reports about them, which would tell them. A workspace's export leaves the
   reports out: its owner, who asks for it, may be who one is about.
10. **Discovery.** `capabilities.contentReports` on `GET /api/client`. The wire contract stays version 1.

**Rejected.**

- *No copy, reading the message when the report is read.* An edit or a deletion a minute later leaves an accusation without what it
  is about.
- *A copy kept as long as the workspace.* A workspace that keeps history for thirty days would keep its worst messages for ever.
- *Reports in the core, for every module.* What is reported is a message or its author. A comment in Projects is shared
  work an admin already reads and can delete; the person can be reported.
- *Telling only the server's administrator.* On a server with many workspaces they know none of the people.
- *Letting the reported admin see it without the buttons, or leaving it out in the client.* Both tell them they were reported, and
  by the note, often by whom.
- *Showing the messages around it.* The other person of a direct message did not agree to be read; the note is where the one who
  reports says what is missing.
- *One request that also removes or suspends.* It would be a second way into two actions whose rules (an owner, the last
  administrator, a company's directory) are kept in one place.
- *Telling the reporter what was decided.* It discloses a measure taken about somebody else.
- *A free reason.* It cannot be sorted or counted, and asks more of somebody who is upset than a list does.

**What it does not do.** It hides nothing by itself: until somebody decides, the message stands. Whoever reports can also delete it
for themselves (D-103).

**Cost of reversing.** Dropping two tables, two jobs and the routes. The audit lines stay.
