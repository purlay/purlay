# D-564. A browser number is called slower on four rounds only, and the queue judges what a pull request could not — amends D-443, D-469, D-497, D-537

**Decided under the owner's standing instruction to decide and proceed (2027-01-01)** (#3131). When the time was up, D-537 refused a
number on two rounds or three by the factors made for four. Job 164153434026 (2026-12-31) called *projects sub-group fold* slower that
way: 595.6 and 631.1 ms against main's 398.7 and 550.1, on a runner where main's own code took 4.42 times its kept runs and the change
4.03 times. The change does not touch the fold, and its next run passed.

**What changed.**

1. **A number is REGRESSED after all four rounds or not at all.** With the time up sooner, the rounds there are may still clear it, by
   D-537's rule. If they do not, it is **NOT JUDGED**, which the log says with its rounds and how many there were.
2. **What is not judged fails the merge queue, main's push and the weekly run**, as it did. The log says to run it again, which is on another
   runner. Nothing judges it between there and main.
3. **On a pull request it passes, and is said** (`--judged-later`): a warning on the run, the step *what this runner had no time to judge, the
   merge queue has to*, and the lines in the log. **The merge queue judges it.** It measures the same content again before main has it,
   and a run with that step never stands for the queue's entry (`pullRequestProof`, D-469). A number that is slower fails the pull
   request as before, whatever else was not judged.
4. **The numbers in doubt are measured first.** Each test has its first round before any has a second, as before. Then come the tests with a
   number that the rounds so far would not clear, and the others after them.

The lines, the factors, the four rounds, the 50 minutes and what is measured are as they were. With time enough no verdict is different.

**What was measured.** The trials of every measuring leg GitHub still kept on 2027-01-01, from 2026-12-27 on: 296 legs, 652 numbers, 166
of them with two rounds or more. Those 166 are kept beside the test (`budget-in-turn-recorded.json`) and replayed through the verdict.

| Recorded legs | Before | Now |
|---|---|---|
| The client made 80 ms slower on purpose (#2610), four rounds | 6 of 6 REGRESSED | 6 of 6 REGRESSED |
| The leg of job 164153434026 | REGRESSED | NOT JUDGED |
| The other 289 | none refused | none refused |

Of the 160 numbers that are not #2610's, two were past both factors on their first two rounds, the fold among them, and two on their
first three. The rounds after cleared each that had them. Every one of #2610's was NOT JUDGED when it was cut after one, two or three rounds,
and none was cleared.

Rounds drawn from the recorded ones of the same number, 40,000 a cell, either side as main. These are rates of a model, not of CI:

| Past both factors | Two rounds | Three | Four |
|---|---|---|---|
| The same code | 0.77% | 0.28% | 0.11% |
| 1.3 times as slow | 67% | 66% | 70% |
| 1.5 times as slow | 97% | 97% | 97% |

A slow leg has a dozen numbers, so two rounds refuse the same code in about one such leg of eleven. D-537's model gave a round 8% of
noise, and the runners that run out of time have more. A slowdown of 1.5 times is past both factors as often on two rounds as on
four: it is so NOT JUDGED there, and seldom cleared.

**What the order gives.** By the times of its passes, the job would have had three rounds of the fold in place of two: it measured the
Calendar a second time, which its first round had cleared, and the labels a third. Four would not have fitted.

**The price of the order.** Where the time is cut, measuring the doubtful first is biased: a number that looks slow gets more rounds, and
so more chances to be cleared. By the review's model (12 numbers in 6 tests, time for 16 passes; not measured in CI), against the old order:

| Of a hundred | Old order | Doubtful first |
|---|---|---|
| Numbers 1.3 times as slow, cleared | 24 | 35 |
| Numbers 1.5 times as slow, cleared | 3.1 | 4.5 |
| Legs of the same code, red | 45 | 14 |

With time enough there is no difference.

**The price of passing a pull request unjudged: one look fewer.** That the pull request suspected the number is not handed on, so the queue's
first look has to suspect it by itself, which it does for a slowdown of 1.5 times in about 77% of cases (D-497). Before, the red leg was
run again, and a run that was run again proves nothing for the queue (D-469), so the queue looked too: two new looks. Now it is one.
About 23 of a hundred such slowdowns get by it where about 5 did (reckoned from the 77%, not measured). Any pull request
that was judged once has the same.

**What still looks after that, and how it is seen.** Less than it seems:

- *Main's push* measures for itself when it cannot take the queue's numbers, as when the queue had to measure main beside them. It compares with the last commit whose push
  passed, so a slowdown it suspects and confirms is a red measuring leg of main's run. Otherwise it only promotes the queue's numbers (D-472): past
  the limit of main's history they are left out, `promote-browser` says *not kept* in its log and stays green, and the older commit
  stays the one the next push that measures is held to. Numbers within the limit are taken, and the slowdown is then main's.
- *The weekly run* measures everything and prints each number against main's history, but its trials compare with the commit before main's
  head. It is red only for what the newest commit did. An older slowdown shows as a number REGRESSED at the first look, in the log of a green leg.

Neither is a second gate. An entry on a runner this slow leaves the queue with nothing wrong in it, as before. A run that was not
judged costs the entry its proof, so the queue runs everything.

**Rejected.** *Two rounds with every trial of the change past every one of main's:* the fold's were. *The same on three rounds:* one of the
two that three rounds were wrong about was so as well. *A wider factor for fewer rounds:* it clears what it hides. *Passing in the queue
and leaving it to main's push:* the slowdown is then on main before anybody is told. *Failing the pull request too:* its author can only
run it again, which the queue does anyway. It would keep the second look, at the cost of a red for every innocent change on a slow
runner. *Handing the suspicion to the queue:* it needs the pull request's numbers carried to another run, a new path for an artifact.

**Cost of reversing.** `verdictCutShort` in `budget-in-turn.ts` says REGRESSED again. Without `--judged-later` in `ci.yml` a pull request fails
too; the step after it, `UNJUDGED_STEP` in `ci-scope.ts` and the exception in `merge-queue-workflows.test.ts` go with it.

## Amended 2027-01-01 (#3154): the weekly run looks for the week's slowdowns

*Replaces what is said above of the weekly run.* A slowdown that got by the queue was red nowhere: main's history had taken it, or
left it out in the log of `promote-browser`, and the weekly run compared main's head with the commit before it.

**What changed**, in the weekly run alone:

- **Main is the commit the last weekly run measured** (`ci:latency-reference -- --week`): the newest scheduled run of `ci` before
  this one that was not cancelled, whatever it said. No day between two runs is left out, however late GitHub starts one, and the
  same run run again compares with the same commit.
- **Every judged number is measured beside it** (`budget:browser -- --week`), not only those past main's history, by the same
  trials, factors and rounds.

**A slowdown accepted on purpose** is red in one weekly run, the one whose week it landed in. The next compares with a commit that
has it. There is no list of accepted numbers to keep. The other side of it: one red run is the only call, and nobody is reminded.

**What the older commit cannot do.** It is built and measured by its own tests, so a screen that is new, or a measure renamed or a
test retitled since, is not in what it writes. Such a number is **NOT COMPARED**, as is one whose test fails there: it is named in a
warning on the run, and the others are judged. A leg that could compare **none** is red and says that this is no slowdown: its
server does not start, its dependencies do not install, or a change of Playwright's version since leaves it without a browser
server. A measure that changed what it times under the same name is compared as if it had not: a measure that changes takes a new
name (D-443).

**Not measured.** No weekly run has run this way. With every number measured again, a leg takes what D-505 reckons for all of the
longest shard to be run again, about half an hour on a slow runner, inside the 50 minutes; a number the time is up for fails the
weekly run as NOT JUDGED, as before. No pull request's or queue entry's leg runs anything it did not.

**Rejected.** *The last release:* it is hours old or weeks old, so a slowdown before it is never compared, and one accepted after
it is red every week until the next. *The commit of seven days ago by date:* a run GitHub starts late leaves hours no run looks
at. *A list of accepted slowdowns:* the rolling week needs none. *The API's and the cohort's times too:* the issue is the
browser's; they compare with the commit before main's head as before.

**Cost of reversing.** Take `--week` out of `ci.yml` (both commands), with the tests and mutations of it.
