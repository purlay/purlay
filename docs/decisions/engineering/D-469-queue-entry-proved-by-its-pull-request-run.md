# D-469. A queue entry with the very tree of its pull request is proved by that pull request's run — amends D-399, D-332

*Amended by D-564: a pull request’s run in which a measuring leg had no time to judge a number is no proof either.*

**Decided by the owner (2026-12-22):** a test green on the pull request is not run again in the queue on the same content,
and the gates stay reliable. When main has not moved under a pull request, the queue builds a commit with exactly the
tree the pull request ran, and ran all of it again: about 200 runner-minutes and 23 minutes of waiting for the same answer.
D-399 had rejected trusting a pull request's run in the queue, for two reasons: GitHub does not report the merge commit the
run checked out, and code in the job can write the cache a proof is kept in. Both are answered here for one case only, the
identical tree; for every other entry D-399 stands.

**What changed.** On a `merge_group` event `scope` asks whether the pull request's own `ci` run proved this very entry
(`pullRequestProof`, `scripts/ci-scope.ts`). If it did, `reuse` leaves out `static`, `schema` with its areas and the suites
per cell, and a new output, `measured`, leaves out the browser jobs with their measurements, the API's measurements and the
cohort's. `verify` accepts those skips only when `scope` succeeded and said so. `documents`, `changes`, `modules`,
`mutations-changed` and the other workflows' required checks run as before, and no check is renamed. All of this must hold:

| What is asked | What it keeps out |
|---|---|
| The entry's tree is the tree of the pull request's head | Main moved, another entry is under it, any other content. The workflow, the lockfile, the pinned images and actions are files of the tree, so another version of one is another tree |
| The head is `ahead` of the entry's base commit | A run that tested another merge: see below |
| The pull request and the run's head are of this repository | A fork |
| The head has one `pull_request` run of `ci.yml`, finished, and GitHub ties it to this pull request into main alone | A run of another pull request or base, one still going, two runs that may disagree |
| The base branch was not changed after the run began | A pull request run against another branch and then pointed at main |
| It is the run's first attempt | Green after red: a tree that answered both ways |
| No other run of the branch had this tree and ended otherwise than green at its first attempt, and GitHub listed all of the branch's runs (a hundred at most) with their trees | The same, across commits: an amend without a change gives the red tree a new commit, whose run is a first attempt again |
| It began in this ISO week | What a tree cannot show: the date, the network, a newer image of the same system (the bound of D-399) |
| Every job of the attempt is listed, none only reused a proof, and `verify` and each job left out ran and succeeded | A skipped, cancelled or missing job; a proof the pull request's earlier code could have written |
| `CI_PROOF_REUSE` is not `off` | The switch, which turns this off with every other reuse |

Whatever is not certain, an answer GitHub did not give included, is the full run. The job's log says which run stood for the
entry, or why none did.

**Why the merge commit need not be reported.** The run checked out the head merged into main as main then was. Main only
moves forward and the entry's base holds all of it, so a head built on that base already held whatever main had when the run
began: merging it in changed nothing, and the tree that ran is the head's.

**Why the cache is not the evidence.** `scope` reads GitHub's record of the run and how its jobs ended, and no proof or
file the run kept. One job's end can still rest on a cache: a browser measurement is not taken when the kept baseline is of
a commit with exactly its inputs (D-399), and a pull request's code could keep a baseline under its own commit, which the queue
could not have read. That is accepted. Asking that every measurement was taken would refuse each pull request that cannot move
one, where the queue would not measure either; and main's push, which reads main's baselines alone, measures the commit
right after the merge. The rest of the code is the same in both places, so a change that could make its own jobs pass
falsely would do so in the queue too.

**The runner is in the tree.** `ci.yml` said `ubuntu-latest`, which GitHub moves to a new system on its own day, between a
pull request's run and the queue's. Every job of it now names the version it already ran on, `ubuntu-26.04`, and a test
holds that. Moving to the next is a change like any other.

**The push that follows** finds no heavy job in the queue's run, so it looks to the pull request's run by D-332's rule, and
measures as before: main's numbers are the next baselines.

**Replayed** over the 215 finished queue entries of 2026-12-15 22:00 to 12-22 UTC, with this function and GitHub's records as
they stood when each entry was made. 61 had the pull request's tree. 15 were proved, and `verify` was green in the queue for each; none of the 21
entries whose `verify` was not green was. Two of the 15 (#1979, #1916) had a red WebKit leg there, which gates nothing and no
longer runs in the queue. They would have saved 2,793 runner-minutes of 46,900 (184 each at the median), and
`ci` would have taken 1.9 minutes in place of 23.3 at the median. The entry then waits for `analyze`, about 8 minutes. At
most 112 minutes would come back, as legs of the next entry that had reused a proof this one would not have kept. Of the 46
not proved, 13 pull requests had not run the suites per cell, 10 had reused a proof, 9 were documents, 9 had been run again.

The first attempt is asked for because of #1813: two browser legs red, green when run again, then another red in the queue on
the same tree, and green there the next time. Without that rule, the queue's red would have been called green.

The rule about the branch's other runs came from the review of this decision. It refuses none of the 15 above, so the
numbers stand.

**What is accepted.** A red of the same tree is looked for on the pull request's branch: not on another branch, and not among
the queue's own entries, so an entry that went red after GitHub failed to answer could be proved when it is queued again. For a proved entry the heavy jobs run on the `pull_request` event alone: neither the queue nor main's
push runs them, so code that behaves differently by event is met only by the next entry that is not proved, or the weekly
run. A test refuses a step in those jobs that runs on a queue entry and not on a pull request. Main's reuse of a pull request's run accepted that before the queue (D-332). A flaky test gets one chance to fail in place of two. The weekly run still
runs everything.

**Rejected.** *Leaving out only the jobs the pull request ran, and running the rest:* it would reach the 13 whose pull request
skipped the suites per cell, but two of those entries went red in the queue on a browser job their pull request had passed: #1833 on a real race in the
product (#1837) and #1896 on a test that asked more than the rule. Both are fixed; what a second run still finds is a
question for its own decision. *Believing a run that was run again:* above. *Reading the runner's image from the job's log:* a
format nobody promises. *A proof kept in the cache by the pull request:* D-399's objection holds.

**Cost of reversing.** Set the repository variable `CI_PROOF_REUSE` to `off`, or delete the call in `scripts/ci-scope.ts`: every
entry runs everything again.
