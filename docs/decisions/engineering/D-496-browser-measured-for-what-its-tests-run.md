# D-496. The browser is measured for what its measuring tests run and for nothing else — amends D-399, D-488

*Amended by D-497: four ways of starting a script that were passed over in silence are followed, or are an error.*

*Amended by D-505: of a change to the server alone, only the cold load is measured.*

**Decided under the owner's standing instruction to decide and proceed (2026-12-23).** The browser's measuring legs compare a change
with main's kept numbers unless both have the same inputs (D-399), and those inputs were everything the whole browser suite can
read. #2478 divides the API's test job and touches no product code. It was measured all the same, and was put out of the merge
queue by it: the List's scroll at 150.0 and 195.1 ms on the two looks, against 128.6 ms for main on that machine (run 51386695076).

**What changed.** `browser-measurements` is a family of its own in `scripts/ci-proof.ts`. What it reads is worked out as the API's
latency job is (D-488): the commands of the job, every import and every process, and now Playwright's configuration, which names
the measuring tests and starts the server they measure.

- **Three folders are narrowed to what is run**: `scripts/`, `apps/web/e2e/` and `apps/api/src/testing/`. Another browser test, a
  screenshot's baseline or a helper of the API's own tests is no input. The measuring tests, their helpers, the demo that builds
  and seeds, the volume it seeds and the budget that judges are.
- **Documents are no input**, but the notes of released versions, which the build carries.
- **Of `ci.yml` only the job itself is an input**, with what the workflow sets for every job; the API's latency is compared the same
  way. The two versions are read as YAML, and a version that cannot be read is a change.
- Everything else is an input as before: all of `apps/web`, `apps/api`, `packages`, the lockfile and `package.json`.
- **What cannot be followed is measured**, as in D-488. The weekly run measures whatever changed.

**What it saves.** Of the 950 commits that reached main from 2026-12-16 to 2026-12-23, 799 changed an input of the measurements, and
at most 583 would with this. That is by commit; a pull request is measured if any of its commits is.

**What it does not do.** A change to the product is measured as before, and as noisily: how it is judged is decided apart.

**Rejected.** *A list of the measuring files:* a helper added and not listed would never be measured, and nothing would say so.
*Following the client's imports as well:* nearly every file of `apps/web/src` is in the build, so it would save little.

**Cost of reversing.** Set `PROOF_FAMILY` back to `browser` in the step that asks; the family and its rules can then go.
