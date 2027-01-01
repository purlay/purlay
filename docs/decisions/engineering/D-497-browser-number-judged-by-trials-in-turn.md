# D-497. A browser number that jumped is judged by trials of main and the change in turn, in one theme — amends D-49, D-227, D-443, D-473, D-496

*Amended by D-505: the trials are up to four a side, against servers that stay up, and the change's quickest has to be slower than main's quickest as well. The first look is as it is here.*

*Amended by D-564: a number is called slower after all four rounds only, and the numbers in doubt are measured first.*

**Decided under the owner's standing instruction to decide and proceed (2026-12-23)** (#2481). A number that regressed on two looks
was judged against main measured once on the same runner (D-443). One pass against one is not a comparison when the same code
differs that much from pass to pass: #2478 divides the API's test job, and failed in the merge queue with the List's scroll at
150.0 and 195.1 ms against 128.6 for main on that machine.

**What changed.**

- **The first look only suspects.** With the machine taken out (D-473), a number is suspected from 1.2 times the slowest of main's
  kept runs; it was 1.5. It fails nothing by itself: past it, main is fetched and the numbers are measured again. A number that
  stopped being measured still fails at once.
- **Main and the change are measured in turn**, main first, up to three times each, and only the tests that wrote the suspected
  numbers run. A third turn is taken only where it could change a verdict. The middle of the change's trials fails when it is more
  than 1.25 times the middle of main's, more than 5 ms above it and past 10 ms. It is the API's rule for its own last look, from
  the same code (D-491).
- **The change's second look is gone** (D-227), and so is main's pass over the whole shard: the trials are both.
- A trial that fails, a number a side did not measure and a number whose test is not known are failures, never a pass. Each number
  is kept with the full title of its test, by which that test alone is found.
- **The dark theme alone is measured**, wide and narrow. A theme changes colours, not what is computed.
- The measuring legs have 50 minutes; they had 40. If every judged test of the longest shard has to run again, that is 27 minutes
  after a pass of 10 on a slow runner. A leg with nothing to run again takes 5 to 13.

**What was measured.** Every measuring leg from 2026-12-16 17:24 to 12-23 17:06: 3,726 legs, 3,535 of them judged. The data of
2026-12-23 is not complete: from some point on, only runs that ended in failure were collected. Legs that were cancelled or ran
out of time are not counted.

**The seven failures of that week.** Five were the runner; two were one real slowdown, caught.

| Failed leg | Cause |
|---|---|
| 12-17 02:48, `feat/list-multi-sort`, light 2 | A machine 1.5 times as slow. The commit's other legs were ordinary |
| 12-18 06:34, `fix/projects-audit-smalls`, light 2 and dark 2 | **A real slowdown**: the Calendar's change of month at 1.3 to 1.7 times its usual, the machine taken out, in all four legs of that commit and in no other of 1,114. The next commit replaced a tooltip on every row and the number went back |
| 12-18 07:46, main, light 2 | The List's scroll at 62.1 ms against a kept 40.5, and as much in the commit's other legs: main's kept runs had been fast ones |
| 12-19 05:45, #1929 in the queue, dark 2 | A machine 1.5 times as slow, and test files only (the case of D-443) |
| 12-19 06:45, `fix/feed-burst-late-arrival`, dark 2 | A machine 1.3 times as slow. The commit's other legs were ordinary |
| 12-23 16:51, #2478 in the queue, light 2 | A machine 1.4 times as slow, and no product code |

The real one also passed: run again 35 minutes later on faster machines, the same commit was under the line in both themes. That a
commit passes elsewhere is so no proof of noise.

**The same legs under this rule.** The nine legs, the seven and those two, are kept as they were recorded beside the budget's test
and go through the first look as it is (`budget-browser-week.json`). It suspects the Calendar in **all four** legs of the slower
commit, the two that passed among them: 146.0 ms was under the old line of main's 113.8, and 106.2 ms was faster than main's
slowest, 117.5, but with the machines taken out they are 167.2 against 101.7 and 146.9 against 113.8. Against the middle of main's
runs, the machines out of both, all four are past 1.25. The five of the runner are suspected as well, and not for the Calendar: a
first look cannot tell them, so main's trials have to. What main would have measured on those runners is not recorded, but for one
pass beside #2478.

The Calendar was in one leg with the List then and is in the third shard now. Of the numbers recorded that day, that shard would
have too few to tell the machine by, and the two fast legs would be missed. It measures more now, and on 462 of its legs since, the
Calendar's change of month made 1.6 times as slow is suspected in 97%, on machines faster than main's in 93%; made 1.33 times as
slow, the least of the four, in 67% and 50%.

**How often a slowdown is caught.** A slowdown put into the week's first looks, and into a model of three trials a side drawn from the
19 legs that hold main's numbers beside the change's:

| Factor of the first look | Legs of unchanged code measured again | 1.3 times | 1.5 times | 2 times |
|---|---|---|---|---|
| 1.5 (before) | 1.0% | 5.3% | 23.1% | 93.0% |
| 1.3 | 2.9% | 21.8% | 66.6% | 97.4% |
| 1.25 | 4.0% | 31.4% | 73.3% | 98.0% |
| **1.2** | 7.4% | 43.3% | 77.7% | 98.2% |

| The trials alone, middle of three past 1.25 | Unchanged | 1.3 times | 1.5 times | 2 times |
|---|---|---|---|---|
| frames | 0.2% | 75.4% | 99.2% | 100% |
| script | 0.1% | 80.1% | 99.8% | 100% |

**From end to end**, both looks together: a slowdown of 1.3 times is caught in about 33% of cases, where it was under 1%; one of 1.5
times in about 77%. **Unchanged code fails** when it is suspected and the trials agree: 7.4% of legs are suspected, and 0.1 to 0.2% of
the numbers measured again are called slower. The trials' rates are a model, not failures seen in CI. A slowdown of 1.3 times
is so not held here. It is left to a nightly comparison with the last release, a change of its own.

**Seen in CI (2026-12-23, probes).** Unchanged code was sent to the trials whatever it read: all four legs passed. One of its
first trials was a cold load of 281.6 ms against main's 195.4, 1.44 times, and one pass of each would have failed it; the middles were
226.8 and 216.4. Then the Calendar's change of month was given more work, and each leg measured beside main:

| The trials' middles | Times main | Suspected by the first look itself | Verdict |
|---|---|---|---|
| 114.0 and 95.3 ms | 1.20 | no, it was sent | passed, under the line |
| 114.0 and 90.3 ms | 1.26 | yes | **failed** |
| 118.0 and 84.2 ms | 1.40 | yes, though as measured it was under main's slowest | **failed** |

These are single runs: they show that the trials work on a runner, not how often a slowdown is caught. An earlier one (run
51405093187) passed at no slowdown at all: its work had been put on opening the Calendar and not on changing the month.

**What it does not see.** A change that slows every number of a run together, by less than 1.5 times, is put down to the machine
and main is not asked (D-473): one run cannot tell the two apart. Main and the last release measured in turn on one machine can, so
the nightly comparison is of the numbers as measured. A number that has no history yet is recorded and not judged, so a new one is
compared from its second run on, against whatever its first was.

**What a job runs is followed further** (D-496). Four ways to start a script were passed over without a word, so a change to it would
not have been measured: a path whose folder is given apart from its name, a name made by a template, a script run by an action of
this repository, and tests that Playwright's configuration takes by a pattern or a regular expression. A name is now looked for by
how it ends, one with a hole is every file it could be, an action's steps are the job's, and a pattern is the tests it takes. What
is left of the four that cannot be read is an error, which measures. A name whose end is not written, as `'scripts/' + name`, is
still not seen. The API's job follows the same 670 files as before, the browser's one more.

**What one theme loses.** At the old factor 20 legs were suspected in the dark theme alone, 16 in the light alone and none in both: the
themes disagreed because the runners did. The slowdown above was past the line in both. A slowdown that only the light theme has is
no longer seen.

**Cost.** Four measuring legs fewer, the light theme's three and its narrow one: in run 51372654967 the eight took 45 runner-minutes
and these four 22. A suspected leg spends about 18 seconds of setup a trial and the time
of its tests, 11 to 96 seconds each, up to six times.

**Rejected.** *A cap on how many tests are measured again:* what is past it would pass unjudged. *Main beside every run:* it doubles
every leg for the few that are suspected. *A first look of 1.3:* fewer legs measured again, and half as many slowdowns of 1.3
times caught. *A wider factor for the trials:* it hides the slowdowns this is for (D-48).

**Cost of reversing.** Restore the light legs in `ci.yml`, the second look and main's own pass, with their tests; the trials then go
from `budget-browser-trials.ts`.
