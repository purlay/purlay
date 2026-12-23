# D-493. The API and the packages are two areas of the suite, divided by folder — amends D-341

**Decided under the owner's standing instruction to decide and proceed (2026-12-23), #2328.** The `api` area of D-341 is the longest
job of every pull request and queue entry. After its slowest files were made faster (#2446) it still took 16:41 to 24:20 on eight
runs of 2026-12-23, 20:06 in the middle, under a time limit of 40 minutes.

**What changed.** `schema-area` has four jobs: `web`, `scripts`, `api` and `projects`. The last two divide what `api` had.

- **The border is by folder, in one place** (`OWNERS` in `scripts/test-area.ts`). `projects` has `features/projects`, `modules/push`,
  `realtime`, `system`, `testing` and `cli` of `apps/api/src`, and `packages`; `api` has the rest of `apps/api`. A new file has its area by
  where it is, a folder nobody named is `api`'s, and a test holds that every test file is in one area.
- **The floor is where it was**, and each file meets it on the tests of its own area, as D-341 has it. A border that leaves a file short is
  answered by putting its test where the file is, or by a test of what the file does, never by the floor.
- **Tests stand with what they test.** Those that go through the real socket door are in `ingress/ws/`, beside the door, and `realtime/`
  keeps the hub's, the router's and the shared bus's own. `system/` is new: tests of the whole server that are about no one file, as two
  processes on one database, or a volume.
- The time limit of the four is 30 minutes, where it was 40.

**What was measured.** Both halves and the single job of main beside them, twice in one run (51372882942), the whole job each time:

| | first | second |
|---|---|---|
| the single job | 20:54 | 22:41 |
| `api` | 9:11 | 12:46 |
| `projects` | 13:09 | 10:55 |
| the two together, over the single job | 6.9 % | 4.4 % |

A slow runner makes either half the longer one. What is asked of the longer half is 13 minutes in the middle of its runs and 14 at worst.
Three tests of `projects` that waited 41 seconds on a real clock were changed after this and are not in the numbers.

Two other borders were tried. *Without `realtime` on the side of `projects`* the halves took 13:43 and 9:33. *With chat there too*, 12:34 and 11:00, and 50
files were under the floor, for chat is covered by the HTTP tests of `ingress/`.

**Rejected.** *A list of files, balanced by time:* it is out of date with each new test, and a file would be covered by tests of the other
half. *A third worker in the job:* files that clone the integration template at once wait on each other past a hook's five seconds
(D-228). *Adding up the coverage of the two:* D-341 measured that it cannot be done.

**Cost of reversing.** Give the folders of `projects` back to `api` in `OWNERS`, take `projects` out of `AREAS` and of the matrix in `ci.yml`,
and raise the limit. The tests that moved and the new ones stay right where they are.
