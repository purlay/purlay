# D-491. A latency number's third look is judged by the middle of its trials — amends D-477

*Amended by D-552: the third look measures main and the change afresh, in turn, and compares the middle of those trials.*

**Decided under the owner's standing instruction to decide and proceed** (#2470). A number of the API's latency that regressed on
both looks is judged a third time, against main measured again on the same runner (D-477). That look too compared the lowest of
three trials with the lowest of three, and one quick trial of main's drew a limit that main's own others were past.

**What happened.** #2454 changed nothing the API runs and was put out of the merge queue. `projects/linkWrite`, in ms: main 93.7, 71.3
and 59.3; the change's second look 111.3, 108.0 and 126.4; main again 112.4, 116.6 and 68.9. The limit was 1.5 times 68.9, 103.4, and 108.0
was past it, as were two of main's three.

**What changed.** The third look compares the middle of the change's six trials, both looks, with the middle of main's six, both
measurements. The run that asks for main keeps its first look beside its second for that. The first two looks are judged by the
lowest trial as before (D-267), and no limit moved. A measurement without its trials, or without the number, is a failure and never a pass.

**The replay**, with D-477's recorded data and its model (40,000 jobs drawn from main's own trials in 286 kept artifacts; the two
ends of a range are the trials as recorded and with a fifth more scatter):

| Third look | Identical code failed | One number, 1.5 times | 2 times | 3 times | Every number, 1.5 times | 2 times |
|---|---|---|---|---|---|---|
| The lowest of three (before) | 0.15–0.50% | 17% | 76–80% | 93–96% | 83–84% | 100% |
| **The middle of six (chosen)** | **0.07–0.19%** | 18% | 78–82% | 94–96% | 83% | 100% |
| Both of them over | 0.04–0.10% | 13% | 75–79% | 93–96% | 73% | 100% |

- **Real slowdowns missed: none, and that rests on three jobs.** The only recorded jobs with a known slowdown are #1908's three, 60 ms
  added to a link's write: all three fail, in all 12 orders their phases can be given. Its six jobs of identical code fail in none of 144.
  No other recorded failure is known to be a slowdown, so the record can say no more than that.
- The model knows no number that stays high for a whole job, as D-477 says of itself. Of the 13 real jobs over twice, the four whose
  trials are kept would pass by the middle, two of chat's ACK would not, and the logs cannot say for seven.

**Rejected.** *Both the lowest and the middle over:* half the false failures again, for a slowdown of a half in every number caught in 73% of
jobs and not 83. *The middle on the first two looks as well:* no fewer false failures, 0.20–0.64%, and main measured again in every job that
is flagged once. *A wider limit:* it gives up real slowdowns for one number's noise. *More trials in every run:* time on every job for what
three in a hundred need.

**It is looked at again** as D-477 says: once 400 more jobs have measured, if more than six of them failed with no slowdown found.

**Cost of reversing.** `middleOfBoth` in `budget-latency-verdict.ts`, `firstLook` in the record, and `--baseline` on the pipeline's last look.
