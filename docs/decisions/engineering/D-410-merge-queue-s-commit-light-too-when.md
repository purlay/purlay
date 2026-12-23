# D-410. The merge queue's commit is light too, when it only adds documents or a version line to a commit main has proved — amends D-409

*Amended by D-472: until then the push of a release also measured the browser, the API and the cohort again, which the third point below left out. It measures nothing now, as no code moved.*

**Decided (the owner, 2026-12-14: "verimliliği arttır, süreleri düşür, sürümü çıkart").** D-409 let a light pull request skip the
jobs that run the code, and left the merge queue's run of the same commit as the full proof. For a release that is the whole
cost: v0.11.0's pull request and its queue run each re-ran the suite that had passed on main minutes before, because the version
line is an input of every proof (D-399), and the push of the merged commit then waited on a third run. Two release queue runs
in a row also fell to the registry stalls the heavy jobs bring with them.

**What changed.**

- **`scope` calls a queue commit light** (`ci-scope.ts`, `merge_group`) when the files that differ between the group's
  `base_sha` and the commit are all light (D-332: documents, or `package.json` with only its version line) **and** that base is
  content main has proved: its own push run on main succeeded, or it is itself reused (D-332). A group built on another group's
  commit, which is not on main yet, a comparison that fills GitHub's 300 files, and an answer that cannot be read are "not light":
  the full run, as before. The base is judged without waiting for GitHub to link it to its pull request.
- **A light queue run is judged as a light pull request is:** `light-suite` runs, `schema` and the heavy jobs are skipped, and
  `verify` accepts the skips only because `scope` succeeded and said so (D-409's gate lines, unchanged).
- **The push of that commit reuses the queue's run** (`reuses`): its `verify` and `light-suite` succeeded, `schema` was skipped,
  and its parent is proved on main (the same test as for the base), so main's own run skips the heavy jobs as it does for content
  already verified. A release is then `light-suite` and the cheap checks in the queue. On main it was the cheap checks and every
  measurement; since D-472 it is `documents` and `changes` alone.
- **A stalled image pull gives up after 60 seconds, not 150** (D-409's three attempts): a pull ordinarily ends in about thirty, and
  a stalled connection stayed stalled for the three attempts on the same runner.

**Rejected.**

- **Calling every queue commit with a light diff light, whatever it is built on:** a group behind another builds on a commit that
  may still fail; what it adds would be judged against nothing proved.
- **Taking the diff against `main`'s head instead of `base_sha`:** main may have moved since the group was built; the commit's
  parent is what the group's proof is about.

**Cost of reversing.** Delete the `merge_group` branch of `main` in `ci-scope.ts` and `queueLightProved` from `reuses`; the queue
runs everything again, as after D-409.
