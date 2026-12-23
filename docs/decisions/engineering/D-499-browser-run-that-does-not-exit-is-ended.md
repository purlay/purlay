# D-499. A browser run that has its result and does not exit is ended, and its result stands

**Decided under the owner's standing instruction to decide and proceed (2026-12-23).** A measuring leg said "3 passed (23.1s)" and
then nothing for 39 minutes, until its job's limit ended it and the pull request left the merge queue (run 51406662534, #2504).
Two `bun` processes and Node were still there; why is not known. Playwright ends itself after 30 seconds, but only once its
reporters are done, and only while its event loop turns.

**What changed.** `bun run test:e2e` and its kin start Playwright through `apps/web/scripts/e2e-run.ts`, a process apart. A reporter
(`e2e-ended.ts`) writes how far the run got, and each stage has a limit:

- **Every test has ended, no result yet:** 180 seconds, for hooks, servers and browsers to close. Past it the run fails.
- **The result is there, the report is being written:** 60 seconds.
- **Every reporter is done:** 25 seconds, before Playwright's own 30, or what held the process would never be said.

Past a limit it prints what is still running, its sockets and what Node holds open, ends all of it, and applies the result that was
written: green only if the status is passed and every test ran, and then with a warning on the run's page. Anything else is red.
A failure Playwright reports after the result, such as a reporter's own, takes "passed" back; a run that ends by itself while it
is being looked at keeps its own exit code.
Playwright's UI mode (`--ui`) is not watched: it stays open on purpose, and each run in it ends like a run of its own.

**What it does not do.** It does not find why the process stayed; it leaves the evidence. A run that hangs before its last test has
ended is still ended by the tests' own limits or the job's. #1368 looks like another fault: there a page's request goes unanswered
inside a test, in WebKit.

**Rejected.** *A shorter limit for the job:* it drops a run that passed, and says nothing. *Running the tests again:* it hides the
fault and costs a leg. *A failure whenever the process stays:* the tests' answer is known, and the queue would pay for the runner.

**Cost of reversing.** Point `e2e` and `e2e:update` in `apps/web/package.json` back at `playwright test`, and take out the reporter.
