# D-513. WebKit's browser tests are served without the opener policy — amends D-102

**Decided under the owner's standing instruction to decide and proceed (2026-12-28)** (#1368). A WebKit test sometimes stood on an
empty page until its time limit, on the first page it opened, though the server had answered within milliseconds. The cause is in
the engine. A document with `Cross-Origin-Opener-Policy: same-origin` (D-102) makes WebKit go on in another process, and a late
message from the first process then cancels the load. Playwright drops the engine's word of it, so the test only waits. WebKit
knows the fault (bug 325840) and has a fix that is not merged (its pull request 75569, open on 2026-12-28).

**What changed.** The browser tests' servers leave that one header out for the WebKit project (`--no-opener-policy`, a preload of the
test server). The product sends it always and has no switch for it; Chromium and Firefox are tested with it. The job also prints each
load the engine cancelled or failed by itself, and a silent page is no longer taken for a living one because another page of the same
session asked for something.

**What was measured.** First navigations of new contexts in CI's browser image, 6,000 a row, on a small server:

| Engine | Header | Stalled | Loads the engine cancelled |
|---|---|---|---|
| Playwright 1.65.1 | sent | 8 | 8 |
| Playwright 1.65.1 | left out | 0 | 0 |
| Playwright 1.66.1 | sent | 2 | 2 |

And on the browser tests' own server, with Playwright 1.65.1, where the fault is rarer:

| What each page did | Header sent: stalled | Header left out: stalled |
|---|---|---|
| opened, then closed | 0 of 6,000 | 0 of 6,000 |
| loaded whole | 2 of 6,624 | 0 of 7,910 |
| loaded whole on a busy machine | 0 of 3,234 | 0 of 5,026 |

The engine said of both that it had cancelled the load. Together that is 2 of 15,858 and 0 of 18,936, too few to decide by themselves;
the small server's 8 and 0 are what the cause rests on.

**What is lost.** No WebKit test runs under the header, so a page that breaks in WebKit because of it is not seen by the tests. The
header's presence is still held, by `serving-the-client.test.ts` for the product and by `frame.e2e.ts` for each engine's server.
It does nothing for a person on Safari, whose engine has the same code.

**Taken back when** Playwright brings a WebKit with pull request 75569 in it. `webkit-opener-policy.test.ts` names the Playwright
version this was measured with and fails when it changes, so each update has to ask. #2305 brought 1.66.1 and asked: it is not such a
version (measured above; the pull request was still open on 2026-12-30), so the exception stays.

**Rejected.** *Opening the page again when it stalls:* a retry, which hides the next cause too. *A longer time limit:* the load is
cancelled and never comes. *Waiting for the engine:* there is no date for it, and each case turns an unrelated change red. *Leaving
the header out of the product:* it guards the page from a window that opened it, and that is a decision about people, not tests.

**Cost of reversing.** Delete the preload, the flag in `demo.ts`, `fresh-server.ts`, `fresh.ts` and `playwright.config.ts`, the test
with its mutation, and the branch in `frame.e2e.ts`. The printed loads can stay.
