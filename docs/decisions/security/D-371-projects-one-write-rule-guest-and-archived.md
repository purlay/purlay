# D-371. Projects' one write rule: a guest and an archived project are refused before the body is read

**Decided (the owner's fix round after the G0 tester, 2026-12-01).** Every write of projects passes one rule first, at the
route, after the session and the membership and **before the body is read against the contract**:

- **A guest changes nothing** (design §6.7): every make, change and delete of an item, a comment or a project is
  `403 FORBIDDEN`, whatever the body says. Following stays a guest's, as before: it is not a change of the project.
- **Nothing of an archived project changes** (design §6.4): a make in it, a change of one of its items (its title, its
  status, its assignee, a move out of it), a move into it, a delete of one of its items, a comment written, edited or
  deleted on one of its items, a follow or an unfollow of one, a change of its types or statuses and a change of the project
  itself are `409 PROJECT_ARCHIVED`, "This project is archived: restore it first.". Its restore (`archived: false`, with
  other changes beside it if the client sends them), a save of the mark it already holds, and its delete are not.
- `400 VALIDATION_FAILED` is a body's, for a writer of a project in use: a business refusal is never dressed as a broken
  contract again.

**Asked again under the row (2026-12-29).** The route's look holds nothing, so a change that then waits for the project's row
behind an archiving would be written to an archived project. A change of the project's settings (its types and statuses, its
labels, its fields, its saved views, its item templates) reads the mark again once it holds the row, in one function for all
of them (`settings-hold.ts`), and is refused with the same code and words.

**Why.** The G0 tester found the screen and the server disagreeing: the archived project's screen was read-only, but a title
change and a comment were accepted (`200`, `201`), and an item made or given there was refused as a `400` on a field. A
guest with a broken body was shown the contract (`400`) and with a valid one refused (`403`). One rule, in one place
(`apps/api/src/features/projects/write-rule.ts`), with one code for each reason, is what the web maps to one sentence and
hides its controls by.

**What changed.** Earlier, an archived project's items could still be worded, finished and moved out, and given back to
nobody; that is gone: the project is restored first. The `400 VALIDATION_FAILED` on `projectId` (a make or a move into an
archived project) and on `assigneeId` (giving one of its items) are `409 PROJECT_ARCHIVED`.

**Rejected.** A `403` for an archived project: the caller may write here, the project is only put away, and a restore is
the way on, which is a conflict's answer. Checking the rule inside each write, after its body: a broken body then answers
before the refusal, and two refusals of one request would depend on the order of the checks.

**Cost of reversing.** One file and its calls in the routes of items, comments, followers and projects; the error code in
`@purlay/types`; the web's sentence for it.
