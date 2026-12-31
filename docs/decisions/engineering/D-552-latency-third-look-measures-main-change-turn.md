# D-552. The latency third look measures main and the change in turn — amends D-491

**Decided** (#3112). A number of the API's latency that regressed on both looks was judged a third time on the change's six
trials, taken in one stretch of the job, against main's, taken before that stretch and after it (D-477, D-491). A slow spell of
the runner that lies on one side's stretch reads as a slowdown.

**What was seen.** Job 164014031222 (#3101, which adds nothing to a message's way through the server) failed on chat's quiet
ACK and fan-out, the trials with nobody else busy: the middle of the change's six was 67.6 ms against main's 30.1, limit 45.1.
The change's six were 75.5, 46.7, 268.6, 66.6, 68.6 and 53.4 ms. Main's first three, just before, were 88.3, 30.6 and 119.4, and
its three after were 25.6, 26.5 and 29.5.

**What changed.** The third look measures both sides afresh and in turn, main then the change, one trial of each a round, each
by its own checkout's command (`budget:latency -- --trial <modules>`), and only of the numbers asked about:
`budget:latency -- --main-source <checkout>`. Six rounds, or as many, four at the least, as begin and end inside six minutes,
going by those before them; with fewer nothing is cleared. The middle of each side is compared, by the same limit as before:
a regression and never the budget's line (D-49). The first two looks are unchanged, so a run that passes them costs nothing
more.

**The time.** A trial is about 11 s for chat and 25 s for projects (D-477's 34 and 76 s for three). Six rounds are about 2 min
for chat alone, which is what measuring main again took, and 5 min for projects alone; with both asked about, four or five
rounds. The six minutes leave the job inside its fifteen where the looks before took up to nine, as job 164014031222's seven
did. A job that runs out of its time fails.

**What is not known.** The old data cannot show that taking turns would have saved the run above: no job has measured the two
in turn, and a slow spell shorter than a trial still lies on one side.

**Once, as it lands.** A main older than this has no `--trial`: a third look against one fails as not judged. It can happen to
this change's own runs, and to a push whose last passed commit is older.

**Rejected.** *A wider limit:* it gives up real slowdowns. *Taking turns in the first two looks as well:* every job would pay
for what three in a hundred need. *Six rounds whatever they take:* with chat and projects both asked about they are over seven
minutes on an ordinary runner, and the job's limit would end the look without a verdict. *Raising the job's limit.*

**It is looked at again** as D-477 says, the count beginning with this change.

**Cost of reversing.** `budget-latency-in-turn.ts`, `judgeInTurn` and the one step of `api-measurements`.
