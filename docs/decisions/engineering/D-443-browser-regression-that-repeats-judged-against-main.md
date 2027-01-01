# D-443. A browser regression that repeats is judged against main measured on the same runner — amends D-49, D-227

*Amended by D-473: the first two looks take the machine's speed out of the numbers, and a jump past main's on the same runner must clear 5 ms and be past 10, not 10 and 20.*

*Amended by D-497: the change's second look is gone, main and the change are measured in turn up to three times each, only the tests of the numbers that jumped, and the middles are compared by 1.25.*

*Amended by D-564 (#3154): the weekly run takes for main the commit the last weekly run measured, and measures every number beside it.*

*Amended by D-564: a number is called slower after four rounds only; with fewer it was not judged, which fails the queue and main and passes a pull request with that said.*

**Decided under the owner's standing instruction to decide and proceed (2026-12-19)**, with the owner's leave to change
D-49 and D-227 if the evidence supports it (#1933). `budget:browser` judged a run against the slowest of main's last five
kept runs, measured on other machines, and D-227's second look measured the change again **on the same machine**. A slow
machine is not a bad minute: it is slow for the whole job, so it regressed twice and failed changes that could not have
moved what it measured. The queue entry of #1929 (test files only) measured the projects' List scroll at 4× CPU at 186.9
and then 167.9 ms against a kept 58.0 ms, the branch at 247/242 ms against 144, while the entry beneath it, started the
same minute on another runner, measured 53.5 ms; #1934 (the chat feed's motion) measured 112.0 and 84.0 ms against 55.1.

**What was measured.** Every measuring leg of every `ci` run from 2026-12-13 to 12-19, 424 runs and 2,353 legs, as their
`budget:browser` step printed them, replayed through both verdicts:

- 42 legs regressed at the first look and 12 again at the second: those 12 failed. **All 12 were the runner.** Ten
  passed on a re-run of the identical commit, same leg; the other two were #1929's entry and a pull request that changed
  only screenshot baselines.
- A slow machine stays slow. On the same runner, the second pass divided by the first was 0.93, 1.00 and 1.01 at the
  quartiles, over 634 pairs of numbers of identical code. The slowdown is not one factor: on #1929's runner the List
  scroll was 3.2× its kept number, the branch 1.7×, the first panel at 1× CPU 1.25×, the frames tied to the display
  1.0×. Across runners the List scroll at 4× ran from 23.8 ms (p10) to 63.7 ms (p90) and 186.9 at worst, the tail on a
  few regions.
- It is not the dark theme, nor the split of #1917: before it the second shard's first look regressed in 17 of 308 dark
  legs and 13 of 313 light ones, after it 3 of 35 and 0 of 35 (the third shard 4 and 2 of 35); the List scroll's median
  was 42.6 ms dark and 41.7 light.
- A bad minute exists too, and D-227's second look is what clears it: "card put back with Escape on a full column" read
  65–140 ms on a first pass and 13–32 ms on the next, on the same machine, in 15 legs.

**What changed.**

- The two looks of D-227 are unchanged. Numbers that regressed on **both** are judged a third time, against main's code
  measured alone on the same runner: `budget:browser -- --remeasure --needs-main` says so (`main=true`) and passes, the
  pipeline checks out main into `.budget/main-source`, installs its pinned dependencies, measures that shard alone, and
  `budget:browser -- --main <folder>` fails a number only if the second look's value is also past the limit of main's
  own value there, by the steady rule (1.5×, 10 ms, the 20 ms floor). A slow machine slows main as much; a slower change
  is slower than main wherever it runs. The numbers that held are printed beside main's and not judged.
- A missing number still fails at once: main cannot explain a measurement that stopped. Main measured nothing on the
  runner, or its measuring step failed, is a failure, never a pass, and so is an ask for main with no `GITHUB_OUTPUT` to
  write it to. A leg the third look failed keeps main's numbers as an artifact of their own. A pull request that
  changes the Playwright version cannot measure main against the browser server its own version started; if its numbers also regress twice, it fails.
- Main is the commit `api-measurements` measures as main (`ci:latency-reference`, D-49 as amended 2026-12-12): a pull
  request's base, a queue entry's group base, the weekly run the commit before main's head, and a push the last commit
  whose push passed these measurements, kept a leg each (`budget-browser-passed-s<shard>-<project>-`). A regression that
  reached main is so measured against the code before it and is not cleared by itself. Amended by D-472: a push whose numbers
  are the queue's, promoted, is such a commit only for the legs whose numbers the history took; for the others the one before
  it stays.
- A run cleared by main is never kept: the history stays what ordinary runners measured. Adding a slow runner's numbers
  would make the slowest of five a slow machine's, and the first look blind for the next five pushes.
- The measuring legs have 40 minutes (the suite keeps 20). Amended 2026-12-23 (#2246): they had 25, from a leg that
  measured twice in 11.4 minutes. On a slow runner, the case the third look exists for, one look takes about ten
  minutes, so three never fit: three legs were cancelled during the third on 2026-12-22, their changes not judged.

**The replay, old verdict and new.** Main measured on the same runner is modelled by the identical code's other pass on
that runner, the only same-runner number the logs hold:

- Of the 12 legs that failed, 11 pass. The twelfth was judged on a frame median, before #1770 judged the mean.
- No leg that passed fails: a third look only runs where the second already failed.
- Slowdowns injected into every judged number, main left as measured: a 2× slowdown is caught in 12,880 of 19,146
  numbers against 12,906 before (99.8% of what was caught), 1.6× in 5,526 against 5,664 (97.6%), +60 ms in 11,654
  against 12,245 (95.2%). What is no longer caught is under 1.5× of main on the same runner, which the factor says is
  not a regression; it was caught only because that runner was slower than the history.
- **The rejected design.** One pass of main instead of D-227's second look would have failed 19 legs against 12: the
  bad minute of the Escape measure is not on main's pass, so a first pass that met it failed against main.

**The experiment** (runs 50462092493 and, with the hog on half the CPUs, 50462706083; the second shard, chromium-dark,
three legs each; a slow host modelled by a busy loop on every CPU for the whole job, a real regression by a fixed amount
of CPU work on every scroll event of the List's rows, which the 4× throttle scales):

| Code, runner | Old verdict | New verdict | List scroll at 4×, the change's second look against main on the runner |
|---|---|---|---|
| identical, a history of 1 ms forcing all three looks | red 3 | green 3 | 38.4 vs 53.2, 34.7 vs 33.9, 53.8 vs 52.5 ms |
| identical, the hog, main's real history | red 3 | green 3 | 107.6 vs 118.3, 84.0 vs 65.8, 87.4 vs 91.7 ms |
| slowed, main's real history | red 3 | red 3 | 101.9 vs 45.4, 112.3 vs 57.1, 159.6 vs 73.8 ms |
| slowed, the hog | red 3 | red 3 | 103.7 vs 52.6, 170.7 vs 119.3 (its Board column scroll failed, 66.3 vs 20.2), 271.5 vs 172.4 ms |
| identical, the hog on half the CPUs | red 1, green 2 | green 3 | 86.4 vs 75.6 ms (the two others held at a look) |
| slowed, the hog on half the CPUs | red 3 | red 3 | 255.5 vs 88.3, 201.6 vs 131.9, 158.3 vs 103.4 ms |

The hog reproduced #1933 on unchanged code, 70.5 to 147.2 ms against the kept 53.1, on both looks. The runners were
four kinds of CPU (AMD EPYC 7763, 9V74 and 9V45, Intel Xeon Platinum 8573C); main's List scroll on them, unhogged, ran
from 33.9 ms on a 9V45 to 73.8 on a 7763, which is the spread the kept history cannot carry. A leg that took the third
look ran 13.8 to 15.7 minutes, 16.3 to 21.4 under a hog; main's install took seconds and its pass 4.3 to 6.8 minutes.

**Cost.** Nothing on a leg whose numbers held at either look, which in the week was 2,341 of 2,353. The 12 that
regressed twice would each have spent one checkout, one install and one measuring pass more (a shard's pass was 222 to
282 s at the median): about an hour and ten runner-minutes in the week, ten a day. The two looks, the factors, the
floors and the five-run history are not loosened.

**Rejected.** *A calibration workload measured in the same job, and the numbers scaled by it:* one factor does not
describe a slow machine, which slowed one number 3.2× and another 1.25× in the same job. *Remeasuring on another runner,
in a second job:* a minute or more of queueing on every regression, and the second runner can be slow too; it still
compares across machines. *A wider factor for the 4× CPU numbers:* it lets a real slowdown through to hide a comparison
that should not be made (D-227). *Judging only the measures whose code a change touches:* a change to the projects on a
slow runner fails exactly as before, and the browser's inputs are not walked as D-442 walks the API's. *Measuring main
on every run:* it doubles every measuring leg to settle the twelve that needed it.

**Amended 2026-12-20 (#1937): the Escape measure's "bad minute" was the measure, not the runner.** It read 13–40 ms or
65–143 ms, nothing between (187 first looks of 2026-12-18 and 19: 15 at 65.3–139.7, none from 40 to 65), and from
2026-12-19 on its second look met the high value too (#1994's leg read 143.2 then 125.7). Traced in Chromium at 4× CPU, the
cancel's frame restyles and lays out the board, about 40 ms, then pre-paints and paints, about 25. "To the frame" is read
in the frame's animation callbacks, which come before that work, so it held none of it, unless a task between the key and
the frame forced the style and layout first. One did: Playwright's `press` sends the key-up straight after the key-down,
and the key-up's task forced them whenever it ran before the frame. Locally on the Linux key path that was 4 of 24 turns
(59–71 ms against 11–25), with the key-up held until the reading none of 60 turns (10–22 ms); on macOS, where the
key-down's own editing command forces them, 9 of 9 turns (74–86 ms). The measure is now judged to its frame **painted**
(`toPainted`: the first task after that frame, once its style, layout and paint are done, wherever they ran), under its
new name, "... to the frame painted, median": one mode on both key paths locally, 75–111 ms a turn and 85–102 ms a
median of three (45 turns each), where `toFrame` read 15 and 72 ms at the median. On a hosted runner it read 158.2 and
186.0 ms (dark and light, #2013's legs) against `toFrame`'s 19.8 and 25.9, the frame's work being heavier there. It is
several times the old value because it now holds that work, so it starts a new history rather than being compared with
the old one. The
other latencies keep `toFrame`; a keyed one whose frame is heavy can split the same way, and would move to `toPainted` too.

**Cost of reversing.** Remove `--needs-main` and `--main` from `budget:browser` and the steps after its first step in
the measuring legs (`ci.yml`), with their tests and mutations; a slow runner then fails an unchanged change until it is
re-run.
