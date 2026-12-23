# D-486. The code scan runs once a commit and the release image once a release, and every job says what keeps it from repeating — amends D-262

**Decided (the owner, 2026-12-23).** The merge queue moves main to the very commit it tested, and D-399, D-469 and D-472
stopped the tests and the measurements from running on it twice. The code scan still did: about eight minutes in the queue
and then again on main's push, of the same commit. `release-image` started whenever `deploy` completed, which is twice a
push, and found nothing to do unless a release had just come out. Nothing said so, because no check asked a job what stops it from
repeating.

**What changed.**
1. **Main's push publishes the queue's analysis.** A trial on 2026-12-23 took the file the queue's run of `519b6b734` had
   kept and gave it to GitHub from another branch: accepted, the same tool and the same 201 rules, and the job took 16
   seconds. So `analyze` in `codeql.yml` looks, on a push, for the queue's successful run of that commit, downloads its file
   and uploads it, in the same job and under the same category, which is how GitHub knows it for main's. If there is no such
   run, or the file or the upload fails, or `CI_PROOF_REUSE` is `off`, main analyses the commit itself. Either way
   the file must hold no result.
2. **The queue publishes no analysis.** Its branch can be gone before the upload, and in the eight days to 2026-12-22 that failed five
   entries whose code was clean. The gate reads the file and never needed the upload.
3. **`deploy` names the image of the release it published.** `scripts/release-publish.sh` says which release the
   commit is and says nothing when it is none, and only then does the `image` job call `release-image`. The permission to write packages is on
   that job alone: the one that publishes the release runs the repository's code and still may not (D-262). An
   event cannot do this. A completed `deploy` looks the same whether it published or not, and a release made with
   the workflow's own token starts no workflow. A run can make the release and end before it says so:
   the next run finds the version out, sees that its tag is at this very commit, and says it then.
4. **`scripts/ci-jobs.test.ts` lists every job of the queue and of a push,** with the condition that stops its repeat or the
   reason it runs every time. A job not listed fails, and so does one that lost its condition.
5. **The minutes are counted.** `bun run ci:cost <from> <to>` prints what a merged pull request of a period cost, by event
   and workflow.

**What it counts.** The jobs of the last commit pushed and of the commit on main. Runs of earlier pushes and of entries the
queue threw out are not in it, so it is what a merge costs and not the whole bill.

**Rejected.** *Leaving the scan of main out*: main's page would show the analysis of an older commit. *Uploading from a job
of its own*: GitHub files an analysis by workflow and job, so main's own would go stale beside it. *Reusing the pull request's
analysis*: its code can write that file. *A second trigger rule on `release-image`*: every rule starts it once a push at best.
*A line of minutes that `check:pr` asks of a pull request that changes CI*: written by hand and checked by nobody, and a
change to `ci-scope.ts` moves more minutes than most workflow lines and would not have been asked.

**Cost of reversing.** `CI_PROOF_REUSE=off` makes main analyse for itself at once. The rest is one trigger and one job.
