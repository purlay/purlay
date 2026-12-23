# D-442. The API's latency is not measured again for the tokens, the module templates, the browser budget or a top-level document — amends D-399

*Amended by D-488: of `scripts/`, only the files the job itself runs are inputs, worked out from the workflow and the imports.*

**Decided under the owner's standing instruction to decide and proceed (2026-12-19)**, from optimization round 2. D-399
item 7 skips the API's latency comparison when the base has exactly this tree's inputs for the *api-measurements*
family, and that family left out only the client, the `bun test` files and their snapshots, `docs/` and the mutation
list. A change to the design tokens, to a file `module:new` copies, to the browser budget or to a top-level document
was taken as a change to the API, and measured it against main on the same runner.

Seen on 2026-12-15..19: #1820 and #1866 (tokens), #1890 (tokens and a module template), #1892 (the browser budget) and
#1904 (tokens) took the comparison 20 times on their pull request runs, attempts included (240 to 420 s a job, where a
job that skips it takes about 40 s), and each of the five was refused by it once on an API identical on both sides: runs
49710734014 (`projects/dashboardUnchanged`, p95 42.7 ms against 14.6 ms), 49925153230, 50252543494, 50259602811 and
50386568135, each passing on a later run or attempt (#1439). Of the 100 pull requests merged up to 2026-12-19, 38
changed nothing the family read (their file lists against these rules); with this change 60 do, of which three change
only documents and were light already (D-409).

**What changed.** The *api-measurements* family (`scripts/ci-proof.ts`) also leaves out:

- the tokens' sources and data (`packages/tokens/{src/**,tokens.json,exceptions.json,scale-debt.json,README.md}`): the
  visual values. The client and the tokens' own commands load them; in `apps/api` only the contract bundle
  (`apps/api/src/contract/bundle.ts`, a command) imports `@purlay/tokens`. The package's `package.json` and
  `tsconfig.json` stay inputs: the job's install reads the manifest, and a script added there would run in it.
- `apps/api/src/testing/module-new/templates/**`: what the module generator copies into a new module; only the
  generator reads them, and production code may not import `testing/` (`purlay/no-test-code-import`, D-47).
- `apps/api/src/cli/budget-browser.ts` (and `budget-browser-machine.ts`, D-473): the browser measurement's budget, which the
  browser legs run.
- `*.md` at the top of the repository: the README, CONTRIBUTING and the other documents, which the running API reads no
  more than `docs/`. A Markdown file deeper down stays an input.

The claim is now checked by imports, not only by names: a test walks every import (Bun's own transpiler and resolver)
from what `budget:api` and `budget:latency` run and from each process they start (the throwaway database, the latency
harness, the API), and fails if anything reachable is a file the family leaves out. The walk must reach the API's
modules and the workspace's packages, each spawned file must still be named by the file said to start it, and every
source file a loaded file names in quotes, as a spawned process is named, must be one the walk starts from. What a
process reads by path rather than imports (the migrations' SQL, `released-manifests.json`) is not walked; none of it
is left out. The name tripwire of D-399 covers the new rules too. The other families are unchanged: the tokens stay inputs of the
browser suites and of the `web` area, which load them.

The *api-measurements* family keeps no proofs (it is used only by `ci:proof -- --unchanged`, which fingerprints both
sides with the same rules in one run), so `VERSION` is not bumped. `scripts/ci-proof.ts` is itself in every family's
fingerprint, so this change proves every other leg once more from nothing on its first runs.

**Rejected.** *All of `apps/api/src/testing/**`:* the lint rule that keeps production code out of it would back the
claim, but over the same hundred pull requests it would have spared one more (#1732, the planner statistics): the
three others that touched it changed the workflow or the scripts too. D-399 asks a rule to be narrow, so it waits for a
measurement that needs it. *All of `apps/api/src/cli/**`:* the latency harness and the throwaway database live there
and are loaded. *A path filter on the job:* D-399 rejected it; a fingerprint over every file but a short, tested list is
a claim about that list alone.

**Cost of reversing.** Remove the four rules from the family and the walk's test; every such change is measured again.
