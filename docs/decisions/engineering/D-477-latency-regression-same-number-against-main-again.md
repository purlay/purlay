# D-477. A latency number fails only over on both looks, and past main measured again — amends D-49, D-227

*Amended by D-491: the third look compares the middle of the change's six trials with the middle of main's six, not the lowest.*

**Decided under the owner's standing instruction to decide and proceed** (#1439). `api-measurements` measures main and then the
change on one runner, and measures a regression again (D-227). It kept failing changes that touch nothing the API runs, the
merge queue's entries of #2047, #2206 and #2363 among them.

**What was measured.** The log of every `api-measurements` job that measured, from 2026-12-16 to 12-23: 403 of them.
GitHub lists 420, 65 of them over on the first look: running a workflow's failed jobs again lists its other jobs a second time under
new ids, and those 17 copies, 3 of them over, are counted once here.

- 62 (15.4%) regressed on the first look and 19 (4.7%) on the second too: 18 failed, and one was cancelled with the regression
  already printed. **None of the 19 is known to be a slowdown**: 11 passed on another run of the identical commit, 5 on a later commit of their branch, and the other three are
  those entries, which merged when they were queued again.
- In 6 of the 19 **the second look flagged another number than the first**. About twelve are judged, any one over was a
  regression, and so one stall on each look failed the run.
- In the other 13 the same number was over twice, while the job's other numbers stood where main's did (0.9 to 1.1 times): it is one
  number's noise and not a slow machine. **Both looks stand on one measurement of main.** In six of the 13 that was among
  the lowest sixth of all main's (a link's write at 43.5 ms in a run whose trials reached 75.7), and measuring the change again
  cannot move a limit drawn from it. In the others main was ordinary and the change's number high on both looks.

**What changed.**

- A regression is **the same number over on both looks**. Only the modules whose numbers regressed are measured again.
- A number over on both is judged a third time, against **main measured again on the same runner**, and fails if the second look
  is past the limit of that too. It is D-443's rule for the browser: `budget:latency -- --needs-main` asks (`main=true`), the
  pipeline measures main from the checkout it already has, and `-- --against-main <file>` gives the verdict.
- The limits are untouched: 1.5 times, 10 or 20 ms of spread, the 20 ms floor (D-267, D-333). On a developer's machine, with no main
  to ask, a number over on both looks fails.
- Main failing to be measured, main lacking the number, or a record that names none, is a failure and never a pass.
- Starvation (`MODULES.md` §7) is judged as it was: none of the 19 came from it.

**The replay.** The logs hold no second measurement of main, so what it clears is modelled: jobs drawn from main's own trials in 286
kept artifacts, one real phase at a time, so that a stall that lasted a phase still does. The two ends of each range are the
trials as recorded and with a fifth more scatter; they stand on either side of the 15.4% and 4.7% the real jobs had.

| | Real jobs over | Drawn, identical code | One number, 1.5 times | 2 times | 3 times | Every number, 1.5 times | 2 times |
|---|---|---|---|---|---|---|---|
| Any number on the second look (before) | 19 of 403 | 3.4–6.6% | 29–30% | 80–83% | 95–97% | 99% | 100% |
| The same number twice | 13 of 403 | 3.0–5.4% | 28% | 79–82% | 94–97% | 94% | 100% |
| The same, the machine taken out (D-473) | — | 2.3–4.2% | 21% | 77–81% | 94–96% | **4–7%** | **49–56%** |
| **The same, then main again (chosen)** | — | **0.15–0.5%** | 17% | 76–80% | 93–96% | 83–84% | 100% |

At 1.3 times one number was caught in 6 to 8% of jobs and is in 2%: under the limit of 1.5, what was caught was mostly the
noise. **What is given up** is at the limit itself: a slowdown of a half in one number was caught less than one time in three and
is now caught one in six, and a slowdown of a half in every number falls from 99% to 83 or 84%. At two times it is three or
four points for one number and nothing for all.

**The model flatters the third look**, for it knows no number that stays high for a whole job. Put to the 13 real jobs, with main's
second value taken from what main measured in the others, two to six of them would still fail: **0.6 to 1.5% of jobs, from 4.7%**.
That is the figure to expect.

**What it does not see** is a slowdown that builds up in small steps, for each change is compared with the commit before it. A step of
20% in one number was caught 3.1% of the time and is now caught 0.6%; five of them, 2.5 times as slow in all, were caught about 15% of
the time and now about 3%. No limit on one step can see that. #2415 (v0.21.0, not built yet) is to measure main against the last release every
week.

The only jobs that did measure main twice are #1908's: six of identical code and three with 60 ms added to a link's write. With one
runner's four phases given their roles in every order, the identical ones failed 6 of 144 times before, 2 by the same number
twice and none by this rule; all three slow ones fail by each. Six runners bear the table out and do not prove it.
**So it is looked at again** once 400 more jobs have measured, if more than six of them failed with no slowdown found. The next thing to
try is the middle of the trials beside the lowest: of the 13, the four whose trials are still kept would all have passed by it, two
would not, and the logs cannot say for seven. Each job keeps main's second measurement with the others.

**The time.** A second look took 110 s, about 34 of them chat's. Fifty of the 62 flagged projects alone and need no more than
its 76 s; main measured again takes two minutes in three jobs of a hundred. Over the 403 jobs that is 14 s a job in place of 17, worked
out and not yet measured, and the jobs that no longer fail are not run again. The job's limit is 15 minutes and not 10, a ceiling and not a cost: the slowest
second look already ended at 10.1.

**Rejected.** *The same number twice alone:* it saves a third of the failures. *Taking the machine out as D-473 does:* here the
noise is one number's and not the machine's, and a change that slows everything would pass as a slow machine. *Judging the
middle of six trials, the change's and main's:* no better in the model, and it measures main again for runs that pass today or needs a
second statistic beside the lowest. *A wider limit:* it gives up real slowdowns for noise that measuring main again removes. *Measuring main twice
in every run:* two minutes on every job for what three in a hundred need.

**Cost of reversing.** Two steps of `api-measurements`, `--needs-main` and `--against-main`, and the line that compares the two
looks' names. Nothing kept changes its shape.
