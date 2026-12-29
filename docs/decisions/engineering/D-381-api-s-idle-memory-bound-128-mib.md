# D-381. The API's idle memory bound is 128 MiB, the cost of the Projects module — amends D-49

**Decided (the owner, 2026-12-07).** The idle-memory budget of D-49 (`bun run budget:api`, 120 MiB, `PRD.md` §5) is
exceeded by the work-module change. Measured on Linux in a container with the repo's pinned Bun, cold, three runs each:
the release before it read 120.3 MiB (the same measure as CI's 117.1 MiB, which reads a little lower than the container),
and this change reads 123.9 MiB, about 4 MiB more (3.7 with the module on, 4.2 with `MODULES=none`). The owner chose to
move the bound rather than hold the merge.

The growth is the Projects module's own code, not a stray import or table. It loads even with `MODULES=none` by design:
erasure, purge, export and the routes use every module the build carries, so a lazy load gated on `MODULES` would not move
the number the budget takes (it runs with `MODULES` unset). The earlier audit already found the bound inside the noise of
the measure (112 to 129 MB read by the owner, 120.6 to 122.7 MiB in the audit), and `docs/MODULES.md` and D-295 left the
bound to the owner.

**What changed.**

1. `BUDGET_BYTES` in `scripts/budget-api.ts` is `128 * 1024 * 1024`, and its report lines say 128 MiB.
2. `PRD.md` §5 says `< 128 MB`, and `CONTRIBUTING.md` and the CI comment say 128 MiB.
3. The budget keeps its meaning: a real API, started and settled, read once (five times since 2026-12-29, below); it blocks a
   merge at or above the bound.

*Amended 2026-12-29 (#1314, #2733): the middle of five readings is judged, in one place.* The bound was judged twice in a run, each
time from one reading: by `budget:api` in `api-measurements` and by the integration test inside the suite. On one commit the first
read 124.2 MiB and the second 128.06, and a change that touched the client alone left the merge queue. Measured afterwards on four
of CI's Linux runners, on one commit: 40 readings in a row outside the suite were 124.3 to 126.9 MiB, 20 inside `bun test` alone
123.0 to 124.6, and 40 beside the whole `scripts` area 120.9 to 125.0. So the suite does not read higher and 128.06 did not come
again: it is one reading out of the ordinary, whose cause is not known. `budget:api` now starts five processes one after the
other, prints every reading and judges the middle one; the integration test only shows that what is read is a real process's
memory. Growth moves all five, so it is not hidden: the middle of five was 124.9 to 125.5 on each of those runners. The bound stays.
**Rejected:** the lowest reading, which hides growth until every reading is over; the mean, which one reading moves; and a second
try after a failure, which a coin toss also passes. It costs about 20 seconds more in `api-measurements`.

**Rejected.**

- *Merging with the gate red and an issue:* leaves CI red on every push to main.
- *Holding the merge to cut about 4 MiB:* the audit found no behaviour-preserving cut, and a module of this size costs
  this much.
- *A per-module budget or a `MODULES=none` measure:* the product is sold as modules, but one process carries them all, and
  the measure that matters to an operator is the whole process.

**Cost of reversing.** Put `120 * 1024 * 1024` back, which needs about 4 MiB to be found in the module's code first. Each
module added later moves this bound again, and that is this record's reason to say so here.
