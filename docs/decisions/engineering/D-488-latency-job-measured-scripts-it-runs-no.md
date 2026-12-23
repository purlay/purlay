# D-488. The API's latency is measured for the scripts its job runs and for no other — amends D-442

*Amended by D-496: of `ci.yml` its own job is the input, not the whole file, and `scriptsOfJob` is `filesOfJob`.*

**Decided under the owner's standing instruction to decide and proceed (2026-12-23).** `api-measurements` compares the change with
main unless the two have the same inputs (D-399, D-442), and every file of `scripts/` but the mutation list was an input. #2454
changed the demo's server, its tests and a document, which no process of the job starts or imports, and was put out of the
merge queue by it: `projects/linkWrite` p95 at 103.0 and 108.0 ms on the two looks, against main at 59.3 ms and, measured again,
68.9 (run 51352574537). The two entries behind it began their 25 minutes again.

**What changed.** Of `scripts/`, the comparison reads what the job itself runs, and nothing else. `scripts/job-scripts.ts` works
that out each time: the commands of the job's steps in `ci.yml`, through `package.json`, through every import, and through every
process a loaded file starts, those of the API included. Today it is eight files.

- **Nothing is listed.** A measurement that gains a script, by a step, an import or a spawn, has it as an input on the same day; a
  test adds one in each of those ways to a small repository of its own.
- **What cannot be followed is measured**: an import that resolves to nothing or whose name is worked out while it runs, a
  Python script, a job that is not there. The closure is of this tree only, and that is enough: main's can differ only
  by a file that is in it, or by the workflow or `package.json`, which are inputs whole.
- A file of `scripts/` that is not source (`.json`, `.sql`) is always an input, for who reads it is not looked for.
- An unknown path outside `scripts/` is an input as before, and so is everything of `apps/api`, `packages` and the dependencies that
  D-442's rules do not name.

**In the queue** an entry is compared with its group's base, the entry before it, as its measurement is. Every entry must pass its own run
(`ALLGREEN`), so a slowdown in the entry ahead fails there and is not carried past by the ones behind.

**What it saves.** Of main's last 300 commits 56 changed an input of the job, and 47 would with this. Few, and each is a measurement
that could only fail on noise.

**Rejected.** *A list of the scripts nobody measures:* each new script would be measured until somebody added it, #2454's own among them.
*A list of the scripts the job runs:* a script added and not listed would never be measured, and nothing would say so.
*Comparing a queue entry with main's head:* it would measure the entry ahead twice, once under the wrong name. *A wider limit:* the
number is as noisy as it was, and D-477 says when that is looked at again.

**Cost of reversing.** Remove `RUNS_SCRIPTS_OF` from `scripts/ci-proof.ts` and `scripts/job-scripts.ts` with its test; every change to
`scripts/` is measured again.
