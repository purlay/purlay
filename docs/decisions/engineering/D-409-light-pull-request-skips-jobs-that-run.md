# D-409. A light pull request skips the jobs that run the code; the merge queue runs them on the commit it merges — amends D-332

*Amended 2026-12-22: the merge queue no longer runs `webkit`, which is reported and not required; "runs every one of them" and "run in full before main moves" below hold for the other four. Accepted risk: a WebKit failure that only the combination of a pull request with a newer `main` produces can reach `main`, and is first seen by a later pull request's run or the weekly one.*

*Amended by D-410: the merge queue's commit is light as well when it only adds light files to a commit main has proved.*

**Decided (the owner, 2026-12-14: "verimli olsun hep PR'lar … sürüm akışındaki verimsizlikleri düzelt").** A *light* pull request
(D-332: documents, or `package.json` with only its version line moved) has no code a test can have a different answer about. Yet it
ran the whole heavy side: the browser legs on Chromium and WebKit, the suites per module cell and both measurements. The release
pull request v0.10.4 (a changelog, a notes file and a version line) spent 18 minutes in WebKit's third shard and 11 in
`module-suites (chat)`, and the same commit then ran all of it again in the merge queue. A version bump also changes the
fingerprint every proof is keyed by (`package.json` is read by every leg, D-399), so no proof could be reused for it.

**What changed.**

- **On a light pull request `browser`, `webkit`, `module-suites`, `cohort-measurements` and `api-measurements` are skipped.**
  `light` is only ever said for a `pull_request` event, so the merge queue's run of the commit it is about to merge is never
  light and runs every one of them on exactly that commit, with the queue's own proofs. What is merged is therefore still
  run in full before main moves; only the pull request's own earlier, identical run is gone.
- **The gate excuses those skips, and only those.** `scripts/ci-gate.ts` lists, for each of the four gated ones, "`scope`
  succeeded and said `light`" beside the reasons it had. A skip for a change that was not light, a failure, and a cancelled
  job are all still refused; `webkit` is not gated and follows its `if` alone.
- **Main's reuse is untouched.** A light pull request's evidence is `light-suite` succeeding with `schema` skipped
  (`scripts/ci-scope.ts`), which is what it already was; a push that is the commit the queue passed reuses the queue's run.

- **The browser image is pulled in up to three attempts of 150 seconds** before the container starts
  (`.github/actions/browsers/action.yml`). Two legs of a pull request spent ten minutes in "start the pinned browser server" until the
  step's timeout, which is the registry stalling on the image's pull, not the server; a stalled pull is now tried again
  in minutes, and a third failure says that the image could not be pulled.

**Rejected.**

- **Leaving the version line out of the proofs' fingerprint:** the API, the client build and the migrator read the version at
  run time, so a proof "on the same inputs" would stand for a different build.
- **Calling the merge queue's run light as well:** it may carry other pull requests ahead of this one, and it is the only run of
  the commit that will be on main; it stays the full proof.
- **Skipping `static` too:** it holds `check:docs`, the changelog's shape and `check:pr`, which a document-only change can break.

**Cost of reversing.** Remove the `light` clause from the five `if`s in `ci.yml` and the four `light` lines in `SKIPPABLE`; a
light pull request then runs everything again, as before.
