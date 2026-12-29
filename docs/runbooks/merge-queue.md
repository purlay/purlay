# Runbook: the merge queue

Status: **enabled on `main` (2026-12-10)** by the ruleset `main merge queue`: rebase method, build concurrency 4, merge
at most 1 entry at a time, wait 5 minutes, status check timeout 90 minutes (#1713). Build concurrency was 3 until 2026-12-23:
an entry waited up to 48 minutes for its first build (20 or more in one of ten) while a job waited at most 0.3 minutes for a
runner. Set it back to 3 if jobs then wait minutes for a runner, since every entry is slower for it. The workflows answer a queue entry
(the `merge_group` event). To turn it off, first set the repository variable `CI_PROOF_REUSE` to `off` (a pull
request's own job proofs are safe only while the queue proves what lands, D-399), then delete that ruleset.

## What the queue replaces

Today `main` requires every check to pass on a head that is up to date with `main`, so each merge sends every open
pull request back through a 25–45 minute run. With a queue, GitHub builds a temporary branch
(`gh-readonly-queue/main/pr-<number>-<sha>`) of `main` plus the queued pull requests, runs the required checks on it,
and merges it only if they pass. Strict semantics stay: what lands on `main` is what was tested.

## The required checks

The queue waits for the same check names branch protection requires today. None was renamed for it:

| Check | Workflow |
|---|---|
| `verify` | `ci.yml` (the roll-up of `scope`, `static`, `schema-area`, `schema`, `light-suite`, `api-measurements`, `changes`, `browser`, `modules`, `module-suites`, `cohort-measurements`, `mutations-changed`) |
| `documents` | `ci.yml` |
| `schema` | `ci.yml` |
| `audit` | `supply-chain.yml` |
| `licences` | `licences.yml` |
| `analyze` | `codeql.yml` |
| `build` | `image.yml` |
| `rehearse` | `restore-rehearsal.yml` |

`webkit` is reported and **not** required (`CONTRIBUTING.md` §5), and does not run for a queue entry: the pull
request's run and the weekly run are its signal. A workflow that is not listed (`mutations`, `board`, `deploy`) does not run for the queue.

## How a queue entry is checked

`scripts/merge-queue-workflows.test.ts` holds each of these:

- Every workflow above has `merge_group` beside `pull_request`. A required check that never reports would block the
  queue forever, one that is skipped would count as passed.
- **An entry with its pull request's very tree is proved by that pull request's run (D-469).** When `main` has not moved
  since the branch was rebased, `scope` looks for the one `ci` run of its head and, if that run is certain to have proved
  this tree, the heavy jobs and the measurements are left out and `ci` takes about two minutes. The step `scope` prints
  `the pull request's run <id> proved this very tree`, or `every job runs:` and why. A run that was run again never counts.
- **Otherwise the full suite runs, but for legs proven on exactly these inputs.** `scope` says "nothing reused", and
  `changes` says every area changed, so no heavy job is skipped unless the entry is light (D-410). A browser suite leg, a cell of `module-suites` or the `web` area whose fingerprint
  main or the queue already passed this week does none of its work and names that run (D-399); a pull request's own
  proofs are never believed here. `image` and
  `restore-rehearsal` decide whether the image or the backups were touched from the group's diff
  (`git diff --name-only <base_sha> <head_sha>` in a checkout one commit deep, the base fetched alone by the step before), and
  fail closed (`relevant=true`) when it comes back empty or the base could not be fetched.
- The pull request rules (`check:pr`, `check:cla`) stay on the pull request run: a queue entry has no pull request
  number, and its content is the one those rules judged. `check:branch` recognises `gh-readonly-queue/*`.
- The scale ratchet runs against the group's base branch, `mutations-changed` against its base commit, and
  `api-measurements` compares with the base commit on the same runner, as a pull request does.
- A checkout that stands still is ended after a minute and made once more, for two minutes at most (#2648, #2714). About one in three
  hundred did, for two to thirty minutes, and a job of five minutes was cancelled there with its whole run. Every job of every workflow
  has the same three steps, held by `scripts/checkout-again.test.ts`: the checkout; the stopping of an ended one's git, which the end of the
  step does not stop, and the removal of the token it leaves (`scripts/checkout-again.ts`; red there when git does not go within ten
  seconds); and the second checkout. A file writes them once (`&checkout`, `&checkout-token`, `&checkout-again`) and its other jobs name them (`*checkout`
  and so on); a checkout with other inputs is written out beside them. When the second fails too, the job is
  red at the step `check out again, the first having failed`: that is GitHub or the network and not the change, and the failed jobs may
  be run again.
- Every workflow with a required check also sets `GIT_HTTP_LOW_SPEED_LIMIT` and `GIT_HTTP_LOW_SPEED_TIME`, held by
  `scripts/merge-queue-workflows.test.ts`: git, which waits for ever by default, then ends a transfer that stands still for a minute, in any
  step. It counts only once a request is under way and not while the connection is being made, so a checkout does not rely on it.
- A cancelled job is a refusal in the `verify` gate, exactly as before. Concurrency never cancels a queue entry:
  each has a ref of its own, and `cancel-in-progress` is for pull requests only.
- `deploy` reacts only to a `push` run on `main`; a queue run is not one. `release-image` is started by `deploy` when it published a release.

## Turning it on (owner)

Needs repository admin. Do it when no pull request is in the middle of a run you care about.

1. **Settings, Rules, Rulesets** (or **Settings, Branches**, the rule for `main` if branch protection is used).
2. Keep the existing rule: no direct pushes, linear history, the eight required checks above.
3. Enable **Require merge queue**. Suggested starting values, all the owner's call:
   - Merge method: **Squash and merge** (the repository requires linear history; a merge commit is refused).
   - Build concurrency: 4 (each entry runs the full suite, so this is also the runner cost).
   - Group size: minimum 1, maximum 3; wait time 5 minutes. Use maximum 1 first to see one entry through.
   - Status check timeout: 90 minutes (`verify` takes 35 minutes or more, plus the wait for a runner).
   - Only merge non-failing pull requests: on.
4. **Require branches to be up to date** may stay on; the queue makes it unnecessary, since it rebuilds on the
   current `main` itself.
5. Check that the required checks above are **selected by name** in the rule, with no app restriction that the
   `merge_group` run could not satisfy.
6. Try it with a small documents pull request: **Merge when ready** puts it in the queue; watch the
   `gh-readonly-queue/...` run of `ci`, then `main`.

To turn it off, set the repository variable `CI_PROOF_REUSE` to `off` first (D-399), then clear **Require merge
queue**; the workflows need no other change.

## Caveats

- **An entry its pull request did not prove runs the full suite but its proven legs**, 25–45 minutes, with the rehearsal and the measurements (a
  measurement whose base has exactly the change's inputs is not taken: the same code can differ only by noise).
  The documents-only shortcut (`light`) applies when the entry's base is proved on `main` (D-410). Plan runner minutes accordingly.
- **After the merge, `ci` runs again on the push to `main`**, and reuses the queue's run of that very commit: the queue
  moves main to the commit it tested, so `static`, the suite, the browser suites and the suites per cell are not run
  again. Nor is what the queue measured (D-472): `promote-browser` and `promote-latency` put the queue's numbers where main's
  own would go, and a release or a documents entry measures nothing. Main measures for itself when it cannot be certain:
  `scope` prints `main measures:` and why. The common reasons are a base whose own push run had not passed yet (merges
  close together), and an entry its pull request's run proved (D-469), which the queue did not measure; there main reuses
  that pull request's run for the heavy jobs, and runs everything if GitHub has not linked the commit to it yet.
  A promotion that failed leaves main's run red and the next push measuring. Running the job again does not promote: it is
  skipped on every attempt but the first, so that an older commit never replaces what a newer push wrote. The run turns green
  and the commit's numbers are only missing from the history. So read the log before running it again: a promotion red for a
  number that is missing says a measurement stopped, and the green run after it does not. `deploy` waits for the run.
- **A push of `main` red in its own measurements: use "Re-run failed jobs", never "Re-run all jobs".** The first measures
  again. The second asks `scope` again too, and if the base's run has turned green since, `scope` takes the queue's
  measurements in place of the red ones, promotes nothing (it is not the first attempt), and the run is green with nothing measured.
- Budgets: the browser measurements read `main`'s last measurement from the Actions cache, which a queue ref may
  not restore the way a pull request does. If a queue run reports "no baseline", the first merge to `main` writes one.
- **`analyze` in the queue judges and uploads nothing** (D-486): the queue's branch can be gone before the upload. Main's push
  publishes the queue's file for the same commit in seconds. When it cannot, the step before says `no analysis of the queue's to
  take`, and main analyses the commit itself, about eight minutes.
- **A job added to the queue or to main's push** is listed in `scripts/ci-jobs.test.ts` with what keeps it from repeating.
- A required check named in the rule that no queue run reports (a renamed or removed job) blocks the queue until the
  rule is edited. Renaming any job in the table is a protection change.
- A failed entry removes itself and the entries behind it are rebuilt; rerun a flaky job from the queue run's page.
- **Decision numbers.** A gap in the decision numbers is not an error (D-423): pull requests holding different
  numbers land in either order. Two that took the same number both pass alone, and the queue's `documents` refuses
  whichever lands second ("two files hold the same decision") until it is renumbered. `documents` also holds every
  number of the commit an entry was built on: a decision renumbered or deleted fails there.
- **Changelog entries.** Each pull request's entry is a file of its own in `docs/changelog/unreleased/` (D-424), so
  two entries, or a release and an entry, land in either order. Two pull requests that chose the same file name
  conflict and the second rebases; together, more than three Featured entries fail the queue's tests. A release
  entry that lands on a main holding an entry it did not gather (merged after `bun run release` read main) fails
  `documents` ("an entry was merged after the release read main"): close the release pull request and run
  `bun run release` again, which gathers it.
- **Proofs.** To make every leg run for real (after a fingerprint missed an input, say), set the repository variable
  `CI_PROOF_REUSE` to `off`; delete it to reuse again. It also stops a pull request's run standing for its queue entry
  (D-469), and main taking the queue's measurements (D-472) and its code scan (D-486). Proofs expire with the ISO week in their key.
