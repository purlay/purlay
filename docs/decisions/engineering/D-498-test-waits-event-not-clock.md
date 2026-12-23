# D-498. A test waits for an event, not for the clock, and what waits today only gets fewer

**Decided (2026-12-23, #2326).** `CONTRIBUTING.md` §5 already said that a test moves a fake clock and does not wait for the
real one, and that a sleep is not a fix. Nothing held it. A fixed wait is slow on every run and too short on a loaded
machine; a bound on elapsed time fails on such a machine with nothing wrong.

**What changed.** The lint rule `purlay/clock-wait` holds tests and what only tests use (`*.test.ts`, `testing/`,
`*.testing.ts`, the browser suite) to no more than what is there today.

1. **A wait** is `page.waitForTimeout` of any length, and a sleep of 50 ms or more: `Bun.sleep` (or `sleep` imported from
   `bun`), the `setTimeout` of `node:timers/promises`, or a timer that resolves a promise. A shorter one gives a turn to
   something else, as a loop that asks again does. A length the file does not say (a variable, an import) counts, or a
   variable would be the way round the rule. A helper that sleeps for its parameter is counted at each call in its file, by
   the length given there, so ten waits through one helper are ten; one that is exported or handed on is counted itself. A
   deadline that rejects is no wait.
2. **A time bound** is an `expect(…).toBeLessThan(…)`, or one of its three relatives, `expect.soft` too, on the difference of
   two readings of the machine's clock (`performance.now()`, `Date.now()`, `Bun.nanoseconds()`, `wallClock()`), by name,
   rounded, or read in the page. A stored date compared with now is not one, nor is a time under a fake clock.
3. **What is there today is in the list of D-475**, `scripts/size-ceilings.json`, as a number for each file: 256 waits in 105
   files and 42 bounds in 33. The number has no step above it. The same commands serve it: `size:lower` writes a lower
   number, `size:ratchet` refuses a higher one, a new entry, and a pull request that removed a wait and left the number. A
   file that moves brings its entry, and a revert is let through, as for sizes. A comment cannot disable the rule.
4. **The files that measure the browser are left out**, because waiting and timing is what they do. They are named once, in
   `apps/web/e2e/measuring-files.json`, which `playwright.config.ts` reads to run them apart; a test holds that list, so a
   file is not freed by a line there alone. The API's tests of volume and budgets are not left out, but the rule sees few of
   their bounds: most take a time back from a helper such as `timed()`, or gather times in a list and bound its median, and
   neither is followed. Only the bounds it sees are in the list.
5. **A measure may be introduced once.** `size:ratchet` compares only the measures its base has a limit for, so this change
   could bring these entries and no size with them. A limit cannot be taken off the list, or the next change could bring the
   measure back with more in it.

**What the rule does not see.** A wait another file does (an imported helper is counted once, where it is written), a duration
a function hands back, a comparison no matcher makes (`expect(took < 500).toBe(true)`), and a timer whose callback settles
the promise in a branch. Nor, as known limits: `Bun.sleep` under an alias, taken apart or read by brackets, `node:timers`
and `scheduler.wait`, `promisify(setTimeout)`, a `resolve` carried outside its promise, and a difference of `new Date()`s.
A person who wants to go round it can; it is there for the wait written in a hurry.

**What it counts too much.** A sleep under a fake clock (`jest.useFakeTimers`) costs nothing and counts all the same, so a test
that takes the fake clock moves it and drops the sleep. A timer that lets go of what a test held, and is cleared when all
goes well, counts if it only resolves; made to reject, it does not.

**What it asks of a split.** A test file divided in two has no entry for the second half, so the waits that move there are
mended then. A file that moves whole keeps its number.

**Not here.** Workspaces, members and users that tests insert by hand (503 rows in 226 files by a first count) were in the
same issue. That is another rule and makes no test flaky, so it has an issue of its own (#2494).

**Rejected.**

- *A second list and a second pair of commands*: the same ratchet written twice, to be mended twice.
- *`no-restricted-syntax`*: it cannot read a length, so it would refuse a turn of 5 ms or accept a sleep of a named constant.
- *A disable with an issue for each of today's waits*: 298 comments, and a new one would look like the old.
- *Fixing them all first*: the number would go on growing meanwhile. #2327 takes the ones flaky tests came from first.

**Cost of reversing.** Small: a block in `eslint.config.mjs`, `scripts/clock-waits.mjs`, two measures and their entries.
