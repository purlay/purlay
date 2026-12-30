# D-399. A job leg is not run again on inputs a trusted run already passed; main reuses the queue's run of its very commit; a pull request may number its decision past an open one — amends D-332

*Amended by D-423: a gap in the decision numbers is no longer an error anywhere, so neither the pull request's tolerance of item 6 nor whichever-merges-second renumbering is needed; the base branch's numbers are held instead.*

*Amended 2026-12-22: WebKit no longer runs for a merge queue entry. It is reported and not required, so there it stopped nothing and repeated the pull request's run; the pull request's run and the weekly run of item 8 are its signal.*

*Amended by D-469: a queue entry whose tree is its pull request's own is proved by that pull request's run, read from GitHub's record of it and never from the cache. Item 3 and the first rejection below hold for every other entry, and for every proof kept in the cache.*

*Amended by D-496: the browser measurements read what their own tests and server run, not all the browser suite reads, and a measurement reads its own job of `ci.yml`, not the whole file.*

*Amended by D-472: main's push of the commit the queue measured takes the queue's measurements, and the queue's run is believed once `verify` passed, while a job outside it still runs (item 5). The last rejection below stands: what is taken is the measurement of the same commit, not the proof of an earlier one.*

*Amended by D-442: the api-measurements family also leaves out the tokens, the module templates, the browser budget and the top-level documents, and a test walks the measured processes' imports to hold that.*

*Amended by D-505: `cohort-measurements` is a family of its own (item 1 said it is never proven, and it is not): its job measures nothing when the main it is compared with has the same inputs, as item 7 has it for the latency.*

*Amended 2026-12-23: every family also leaves out the size ceilings (`scripts/size-ceilings.json`, D-475). Each pull request that makes a file smaller changes them, and only lint and the ceilings' own commands and tests read them.*

*Amended 2026-12-28: `module-suites` leaves out `apps/web` but what `bun test` preloads from it by `bunfig.toml`, which its suites load; a test holds every family whose job runs `bun test` to those files (#2580).*

**Decided under the owner's standing instruction to decide and proceed (2026-12-12)**, from the request to stop
re-running CI work whose inputs did not change, without lowering what a change must pass (#1713). Measured over the 37
pull requests merged from 2026-12-09 to 12-12 (`ci` runs only): a median of 8 runs per pull request, 303 run-attempts
in all; a merged pull request costs about 450 runner-minutes on its green path alone (209 for its own run, 205 for the
merge queue's run of the same content on the new main, 38 for the push); 37% of all minutes went to failed runs and 15%
to cancelled ones; and `documents` failed 17 runs in 10 pull requests on a decision number another open pull request
held. A fix-up push that changed a test, a decision or a screenshot baseline ran every browser suite, WebKit and the
suites per cell again on inputs nothing had touched.

**What changed.**

1. **Proof of a job leg** (`scripts/ci-proof.ts`, `bun run ci:proof`). The browser suite legs, WebKit, the suites per
   cell and the `web` area each fingerprint what they read: every tracked file, by path, mode and blob (`git ls-files
   --stage`), but those its *family* provably never reads, with the leg's name, the runner's image family and
   architecture, and a version. The workflow, the actions, the lockfile, `package.json`, the compose file and the
   script itself are in every fingerprint (a test holds that no family leaves one out). What a family leaves out is a
   short list in the script, each with why, and a test is a tripwire on it: a file the family loads that names a
   left-out path fails until it is made an input again or listed with why it is no read.
   - *browser* (the Chromium suites and WebKit) leaves out `bun test` files and their snapshots, the decision record,
     the plans, specs, spikes and runbooks, and the mutation list.
   - *module-suites* leaves out the client, its tests and the browser tests with their baselines (`apps/web`; only
     the module generator's test reads the client, and it needs chat and projects: no cell runs both), the decision
     record (read by the same test), the working documents and the mutation list.
   - *schema-web* leaves out the API, the browser tests, the `scripts` tests, the integration suites, the decision
     record, the working documents and the mutation list.
   - *api-measurements* (item 7) leaves out the client, the `bun test` files and their snapshots, every document and
     the mutation list.
   - The `api` and `scripts` areas, `static`, `modules`, `cohort-measurements` and `mutations-changed` are never
     proven: the first two read the whole repository (`module-new.integration.test.ts` copies it, the `scripts` tests
     read every document), and `static` reads pull request data. The measurements are never proven either; item 7.
2. **A proof is a cache entry GitHub vouches for.** A leg that succeeds keeps an Actions cache entry
   `ci-proof-v1-<ISO week>-<leg>-<fingerprint>-<run>-<attempt>`. Its content is not read: a later leg lists entries
   with that exact prefix through the API and believes one only when GitHub says it was kept on a ref this run trusts,
   by a run of `.github/workflows/ci.yml` in this repository with the event that ref implies (`push` on main,
   `merge_group` on the queue's branch, `pull_request` on a pull request's ref), whose job of that exact name
   succeeded *without* itself reusing a proof, whose own work step (named per job in `PROOF_WORK_STEP`: a job whose
   steps were all skipped concludes `success` too) succeeded and was not skipped, and which began in the ISO week the
   key names. The run, its jobs and the step are read for the attempt the key names (`/runs/<run>/attempts/<n>`), never
   the run's latest; for the `web` area the coverage artifact must still be there to download and must have been
   uploaded within that attempt's job (an artifact belongs to the run, so its time is the attempt's proof). On main and in the queue the run's own commit (its `head_sha`, the commit it ran on) is listed through the
   API and fingerprinted again, and must give the same fingerprint: an entry is an index to a run, never a claim, so
   one written by anything else (a workflow dispatched on a branch named like the queue's, say) names a run of other
   inputs and proves nothing. Then the leg runs none of its work, succeeds, and says which run stood for it in a step of its own ("an
   earlier run proved this job on the same inputs"); otherwise it runs, and keeps a proof if it succeeds.
3. **Who believes whom.** Every run believes main and the merge queue: what runs there was reviewed and approved. A
   pull request believes its own earlier runs and no other's. The queue and main never believe a pull request's proof:
   its code runs in the job that keeps the proof, so it could keep one for any fingerprint it liked. A pull request
   that fools itself only loses its own early warning; the queue proves what lands with its own runs. That holds only
   while the queue runs: before the merge queue is turned off, `CI_PROOF_REUSE=off` is set, or a pull request's own
   proofs would stand between it and main.
4. **No chains, no old proofs.** A job that reused a proof keeps none, and a proof whose job reused one is not
   believed. The ISO week is in the key, so the first run of every week proves each leg from nothing: what a
   fingerprint cannot see (the date, the network, a runner image within its family) is met within a week, and by the
   weekly scheduled run of item 8. The repository variable `CI_PROOF_REUSE=off` turns every lookup off at once.
5. **Main reuses the queue's run of its very commit** (amends D-332). The queue moves main to the commit it tested (in
   8 of 8 measured merges the push's commit was the queue run's head), so `scope` first looks for a `merge_group` run
   of exactly the pushed commit whose `verify` succeeded with every heavy job succeeded; its legs may have reused
   proofs, since the queue believes only main's and its own. D-332's other proof, a pull request's run on the same
   tree, now counts only when no job of that run reused a proof: a pull request's proofs are its own code's to write.
6. **A decision numbered past an open one.** On a pull request, `documents` is told the highest decision of the
   branch it merges into (`bun run decisions:base`) and `check:docs` passes a gap *above* it: the missing number is
   another open pull request's. A gap at or below it, and any gap in the queue or on main, still fails, so what lands
   is contiguous and whichever pull request merges second renumbers. The repository README states no decision count
   any more: the record's index, generated, counts them, so two pull requests adding a decision no longer edit one line.
7. **A measurement of the same code is not taken.** The measurements compare a change with a base: `api-measurements`
   with the commit it measures as main on the same runner, a browser measurement leg with main's kept measurement of
   its project. When the base has exactly this tree's inputs for the family (the *api-measurements* family for the
   API's latency, the *browser* family for the browser's), the two sides are the same code, so any difference is the
   runner's noise and a regression has no code to come from: the comparison is not taken, and the step says so
   (`bun run ci:proof -- --unchanged`, the base's tree read through the API and fingerprinted). The API's idle memory
   is a line, not a comparison, and is measured every time. Seen on 2026-12-12: the Timeline grid (#1749), a client
   change, was dropped from the queue by `api-measurements` on two different metrics in two measurements (list p95
   34.3 against 32.6, then link write 104.9 against 100.5), on an API identical on both sides.

8. **Images by digest, and a weekly full run.** `postgres` and `redis` in `docker-compose.yml` are pinned by digest
   (`postgres` to the digest production already runs): a tag that moves is other inputs the fingerprint cannot see, and
   the compose file is in every fingerprint, so a changed digest is a new proof. `ci` also runs on a schedule, Monday
   03:00 UTC, on main's head, in a concurrency group of its own (in main's it would replace a push run waiting its
   turn): every leg runs and none looks for a proof (the lookup is made only for a pull request, the queue and a push),
   and no measurement is skipped as unchanged. Its comparisons need a base and a scheduled run has none of its own:
   `api-measurements` measures against `HEAD^` of main's head, and `mutations-changed` diffs against it. Main's last
   passed commit is not used: it is usually the head itself, and a commit compared with itself measures nothing. The
   deploy workflow acts on `push` runs only, so a scheduled run publishes nothing.

A test holds the `module-suites` matrix to `none`, `chat` and `projects`, the last two in two parts each, a leg and a proof for each part (#2851): the exclusion of the decision record above
rests on no cell running chat and projects together, so a cell added fails it until the exclusion is weighed again.

The required checks keep their eight names; a cancelled or failed leg is still a refusal; no threshold, floor or
budget moved. `verify` and `schema` are unchanged: a proven leg succeeded, and a leg is proven only by an exact match.

**Rejected.** *Trusting a pull request's run in the queue, bound to its workflow's hash:* the run's checked-out merge
commit is not something GitHub reports, and code that runs in the job can write the cache, so a proof from a pull
request is the pull request's word. *Restoring proofs with `actions/cache/restore`:* a queue ref cannot restore
another queue ref's entries, and the scope rules would decide trust implicitly; listing through the API names the ref
GitHub recorded, and the code decides. *Path filters in place of fingerprints:* D-332 rejected them for `schema`,
and they are still a guess; a fingerprint over every file but a short, tripwired list is a claim about that list
alone. *Proving the `api` area by its own imports:* its tests copy and check the whole repository. *Only the week in
the key to re-prove every leg:* the first run of a week that happens to be a documents change proves nothing about
the legs it skips; the scheduled run does. *Reusing a measurement's proof:* a measurement
compares with main as it is now, so a proof of an earlier pass says nothing; only a base of exactly the same inputs
does, and then there is nothing to compare.

**Cost of reversing.** Delete the proof steps from the four jobs (or set `CI_PROOF_REUSE=off`) and the queue lookup
from `scripts/ci-scope.ts`; every leg runs as before. The gap tolerance is one environment variable on `documents`.
The README's count can be written back by hand.
