# D-537. The trials against main end with a verdict before the job's limit — amends D-505

*Amended by D-564: two or three rounds clear a number and never call it slower; what they do not clear is not judged, which a pull request passes and the queue does not.*

**Decided under the owner's standing instruction to decide and proceed (2026-12-30)** (#2987). A measuring leg met a runner about ten
times as slow as usual. Its first look took 15 minutes where it takes 3 to 4, and 13 numbers were suspected. The trials then ran 16
passes, alike on both sides, and the job was cancelled at its 50 minutes with no verdict. Two of the five tests had been measured
three times a side by then, and the Calendar's not once.

**What changed.**

1. **The trials know when they have to end** (`--until`): three minutes before the job's limit, counted from the job's first step. A
   pass the time falls in is ended, and the round it was in counts for neither side.
2. **Every test has its first round before any has a second.** Main and the change still alternate test by test, seconds apart.
3. **What is still open when the time is up is judged on the rounds there are**, by the factors as they were (1.25 for the middle,
   1.15 for the quickest):
   - two or three rounds: refused past both, cleared otherwise;
   - one round: cleared only if the change's pass in it **and** the pass it made on this runner before the trials are both within 1.15
     of main's. Otherwise it is refused as not judged;
   - no round: refused as not judged.
4. **The runner is told by main's own code.** The log says how many times its kept runs main's code takes here, and how many the change
   does. It explains a slow leg and decides nothing: each number is still held to main's beside it.

With time enough nothing is different: no time is refused on fewer than four rounds, and the lines, the factors and the job's 50
minutes are as they were.

**What fewer rounds cost**, by a model: 200,000 draws a row, each pass drawn around its true time with a standard deviation of 8%.
These are rates of the model, not of CI. The part of changes that pass:

| The change | Four rounds | Three | Two | One, with the pass before |
|---|---|---|---|---|
| The same code | 99.99% | 99.92% | 99.76% | 85.3% |
| 1.3 times as slow | 29.4% | 33.1% | 32.1% | 6.7% |
| 1.5 times as slow | 0.31% | 0.98% | 1.26% | 0.19% |

So two rounds nearly say what four do, and the rule for one lets fewer slowdowns through than four rounds do. It pays for that with
unchanged code: on a runner so slow that one round is all there is, about one number in seven is refused, and says that it was
not judged.

**The recorded runner** is kept beside the test (`budget-browser-slow-runner.json`). On one round of each of the four tests it
reached, the change that did not touch them passes; with its Timeline made 1.5 times as slow it is refused, after one round and after
two. What the Calendar would have measured is not recorded.

**Rejected.** *Passing what there was no time for:* unknown is not green. *Clearing by the runner's slowness:* a change can be slower on
a slow runner too. *A longer job:* a slower runner still is cut, and every one is waited for. *One test's rounds before the next, as
before:* the last tests are then the ones nobody measured.

**Cost of reversing.** `budget-browser-time.ts`, the job's first step and `--until` in `ci.yml`; without the option the trials go on to
their fourth round as before.
