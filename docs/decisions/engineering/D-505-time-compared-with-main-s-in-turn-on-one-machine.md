# D-505. A time is compared with main's in turn on one machine, and not at all when main is the same code — amends D-227, D-333, D-399, D-472

**Decided under the owner's standing instruction to decide and proceed (2026-12-24)** (#2559, #2562). The workspace cohort was held to
200 ms on whatever runner it got (D-227): a slow runner fails unchanged code, as in run 51507958232, and a fast one hides a change a
half slower. A browser measurement refused a change whose client was byte for byte main's, after 34 minutes (job 159193763713).

**What was measured.** The 160 cohort jobs of 2026-12-23 12:01 to 12-24 05:31, four cases each, and 27 browser legs with main's trials
beside the change's (117 passes).

- From one job to the next the cohort's p95 differs by a standard deviation of 18%; inside one job, the same code twice, by 5.5%. The
  middle is 112 ms with independent sessions and 146 with company ones. Five of the 160 jobs were over 200 ms at the first look and
  one failed.
- In the browser, the same code on one runner runs 1.2 to 1.6 times apart from one pass to the next.

**What changed.**

1. **One rule for two times taken on one machine** (`budget-in-turn.ts`). Main and the change are measured in turn, main first, up to
   four times each. The change is refused only after all four, when the middle of its trials is more than 1.25 times the middle of
   main's **and** its quickest more than 1.15 times main's quickest, each also more than 5 ms above and past 10 ms. Noise adds time and
   never takes it away, so a stall moves the middle and leaves the quickest where it was. It is cleared when its first round is within
   1.05 of main's, or as soon as no trial still to come could refuse it. No time is refused on fewer than four rounds. A trial that
   fails or measures nothing on either side is no time: it is a failure at once, never a pass.
2. **The workspace cohort is judged by it**, case by case. Every job that measures measures main as well. **The 200 ms line stays**: a
   change over it in all four rounds is refused if main is under it in all four, however little slower it is. So a first round near
   main's is not the end where the line lies between them: the case is measured on, and by the later rounds like any other. A run that
   is cancelled drops the databases it made, and one that was killed outright has them dropped by the next on that server.
3. **Main's cohort is comparable when its fixture is the same file**, byte for byte, and main has the modules of the cell. Where it is
   not, and on a developer's machine, the line alone judges as before: a first look over it is measured once more (D-227).
4. **Nothing is measured when main has the same inputs** (D-399). The family `cohort-measurements` in `scripts/ci-proof.ts` names what
   the job never reads, and everything else is an input: the lock file, the Bun version, the database images, the migrations, the
   packages, the measurement itself, its job, and a folder nobody has named yet. Tests hold that: one follows what the job loads,
   the other walks the repository's top folders.
5. **Main is the commit the change lands on**: in a pull request the one GitHub merged it into, read from the checkout; in the queue the
   entry's base; on a push the last commit whose push passed this job, so what slipped in is not what the next push is held to
   (#73), and the commit before it while none is kept. The latency and the browser measurements read a pull request's main the same
   way now. Each of the three keeps its own commit, and a push the queue measured keeps the cohort's as well (D-472).
6. **Small steps are reported, not refused.** Each change is held to the main under it, so ten changes of 3% pass one by one. The
   job's summary gives each case as a multiple of its level above, which does not move. One run says little there: the runner's speed is
   in it. Refusing on it needs a comparison with the last release on one machine (#2502).

The browser's trials take the rule over in a change of its own (#2562). `budget:latency` keeps its own trials and D-333's spread: this
decision changes what is asked of two sides taken in turn, and the latency's are taken one after the other.

**What it does, by a model** drawn from those jobs and legs. These are rates of the model, not failures counted in CI:

| Cohort | Before | Now |
|---|---|---|
| Unchanged code refused, a job | 1.4% (seen: 1 of 160) | 0.02% |
| 1.25 times as slow in every case, caught | 37% | 94% |
| 1.25 times as slow in one case, caught | 2 to 33% | 47% |
| 1.3 times as slow in one case, caught | not modelled | 83% |

| Browser, the trials alone, a number | D-497 | This rule |
|---|---|---|
| Unchanged code refused | 3.4% | 0.34% |
| 1.3 times as slow, caught | 81% | 81% |
| 1.5 times as slow, caught | 96% | 95.6% |
| Rounds taken of unchanged code | 2.1 | 1.4 |

**What it does not do.** The browser's first look is unchanged, and it decides what reaches the trials: from end to end about 75% of
slowdowns of 1.5 times are caught, and about a third of those of 1.3 (D-497). A better rule for the trials does not raise that. The cohort
has no first look and no such loss. Its 47% is what one case, 1.25 times as slow, leaves: that is the limit itself.

A slow minute of main's own in the first round clears a slower change: the rule spends one round on what looks alike, and the model's
rates have that in them.

While the cohort's own process fails on main, every change that would be measured against it is refused, the repair and a revert too:
there is no time to compare with. What to do then: the repair adds a check of what was broken to the cohort's test as well. Its test is
then not main's, and it is held to the line alone (item 3).

**Cost.** Four cases take about 36 s a side. A job that compares measures for 106 s on average and takes about 137 s, where it took 61;
four rounds of every case take about six minutes, and the job's limit stays at ten. Of 234 earlier
runs of the job, 111 were of a change with main's inputs, by its paths: nothing would have been measured in them.

**Rejected.** *A higher line:* it hides the slowdowns the line is for (D-48). *Measuring again until it passes:* D-49; here main is
measured as often as the change, and four rounds are the most. *Main kept from another run:* the runners differ more than the
slowdowns looked for. *Dividing by how long the fixture took to prepare:* that is product code too, and a change to it would move
its own yardstick. *The middle alone, of more rounds:* a machine that is slow for minutes is slow in the middle as well.

**Cost of reversing.** The cohort's job in `ci.yml` without main's steps, the command without `--main-source`, and the family in
`ci-proof.ts`; the 200 ms line alone is still in the command.
