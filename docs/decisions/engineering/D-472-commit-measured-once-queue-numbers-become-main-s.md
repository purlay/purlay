# D-472. A commit is measured once: the merge queue's numbers become main's — amends D-399, D-410, D-332

**Decided under the owner's direction of 2026-12-22** (what is green is not run again, and the gates stay reliable). The queue
moves main to the very commit it tested, and main's push then took every measurement of it again, because main's numbers are
the next baselines (D-332): about 58 runner-minutes and 10 to 30 minutes of waiting per merge. A release, which moves no code,
paid them too, though D-410 said it ran the cheap checks alone. A second look at the same commit also went red on noise: on
2026-12-22 `api-measurements` failed on main for a commit that changes three web test files (#1439).

**What changed.** On main's push `scope` asks whether the queue's run of this commit can stand for its measurements
(`queueMeasurements`, `scripts/ci-scope.ts`). If it can, `measured` leaves out the browser jobs, `api-measurements` and
`cohort-measurements`, and `promote-browser` puts each leg's numbers into main's history, under the keys the leg itself would
have written. `promote-latency` writes only which commit passed: the API's latency is compared with main measured on the same
runner, so no number of it is worth keeping. All of this must hold, or main measures:

| What is asked | What it keeps out |
|---|---|
| The queue ran this very commit, and `verify` passed | Another commit, a red run |
| The commit the entry was built on has a push run on main that passed | A regression already on main, which the queue compared with and called unchanged: promoted, it would be what the next change is held to (#73) |
| Every browser leg, `api-measurements` and `cohort-measurements` ran and passed in it | An entry its pull request's run proved (D-469): the queue did not measure it, so main does |
| Every leg that took numbers kept them as an artifact, not expired, in a list GitHub did not cut short | Numbers lost, and those of a slow machine: see below |
| `CI_PROOF_REUSE` is not `off` | The switch |

An answer GitHub did not give is a no. The job's log says `main measures:` and why.

**A light entry** (a release, documents; D-410) has no code to measure and the queue measured none. When its base passed on
main, main measures nothing and promotes nothing: the baseline stays its base's.

**`modules` and `mutations-changed`** compare with nothing of main's. They are left out by `settled` when the queue ran every
leg of them on this commit, whatever is decided about the numbers.

**The queue's run is believed while WebKit still runs in it.** The queue moves main when `verify` passes. In 4 of the last 40
pushes a job outside `verify` was still going, so the run did not count as finished: main fell back to the pull request's run
for the suites, where there was one to believe, and would have measured. What is asked now is that `verify` succeeded, which is after every job it judges.

**One measurement from a slow machine.** A leg keeps its numbers only when they held against main's history by themselves. When
they did not and main had to be measured beside them (D-443), nothing is kept and main measures. Promoting them is judged once
more, against the history as it is by then, and a run past its limit is left out, as main's own is. So a promoted number is
held to what a number of main's was. Replayed on the kept runs of 2026-12-13 to 12-23, over the 1,112 pairs of a commit and a leg
that both the queue and main had measured, the queue's numbers over main's were 1.00 at the median (0.69 to 1.46 from the 5th to
the 95th percentile):

| History fed by | Legs past the line on the first look | On both looks | Runs not kept | Slowdown of two times caught |
|---|---|---|---|---|
| main's push | 66 of 3,787 (1.74%) | 23 | 8 | 69.1% of the numbers |
| the queue | 73 of 3,785 (1.93%) | 13 | 16 | 69.2% of the numbers |

That some numbers, the List's scroll above all, swing between machines more than their budget is as true as before and is #2252's.

**Asked of the last 40 pushes** to 2026-12-22, through the function itself, taking a leg's numbers as kept where it measured and was not
cleared by main: 23 would have measured nothing. Those pushes cost 1,306 of the 2,089 runner-minutes, red ones run again
included; a push that promotes should cost about four, eight jobs of some twenty seconds beside the cheap ones, which
the first of them will show. The other 17 were built on a commit whose push run had not passed yet when theirs began. With a
push run of three minutes, which is what a promoted one should take, 27 would have measured nothing (1,542 minutes).

**What is accepted.** Noise on main gets no second chance to be seen, nor does a regression that one measurement missed; the
weekly run still measures everything. A run on main that is cancelled by a newer one (merges close together) proves nothing, so
the push after it measures. The promoting jobs are not in `verify`, which holds no push. One that fails reddens the run, so the
commit did not pass on main and the next push measures.

**Rejected.** *Promoting when the base had not passed on main, if the queue had proved it:* the queue proved the base against
its own base, and a chain of comparisons lets a slow drift through that a history of main's holds. *Holding the queue until
main's run ends:* it costs every merge what this saves one. *Taking the numbers of the pull request's run for a D-469 entry:* its own code
could have written them. *A stricter line now that one number stands for two:* the second slowest of the five
caught 81.1% of the injected slowdowns, and sent three times as many legs to a second look (6.03%).

**Cost of reversing.** Set `CI_PROOF_REUSE` to `off`, or delete the call in `scripts/ci-scope.ts` and the two jobs: main measures every
commit again, on the history it has.
