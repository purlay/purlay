# D-423. Decision pull requests merge in any order: the index is not committed, and a gap in the numbers is not an error — amends D-345, D-399

**Decided under the owner's standing instruction to decide and proceed (2026-12-16)**, from the request to stop
rebasing pull requests only for the decision record (#1825). On 2026-12-16 eight pull requests that each added a
decision (#1792, #1798, #1807, #1808, #1813, #1816, #1820, #1821) needed five rebase cycles in one afternoon, each
followed by a CI round of 30 to 60 minutes. Two causes, both reproduced in a scratch clone of main with two branches
that each add a decision through `bun run decision:new`:

- The generated index in `docs/decisions/README.md` (D-345) gave every such pull request the same lines to edit: the
  count, the category's count, the last row of the category's table, and the "Amended by" cell of any decision it
  amended. Two decisions in one category conflicted in git. Two in different categories merged cleanly into an index
  `decisions:index --check` refused, because each branch had written the same count.
- A gap in the numbers failed `check:docs` in the merge queue and on main, and D-399 tolerated one only on a pull
  request. A pull request holding D-n+1 could not land before the one holding D-n. Whichever landed second had to
  renumber or wait.

**What changed.**

1. **The committed index names the categories alone.** It is still generated between the README's two markers by
   `bun run decisions:index` and held by `decisions:index --check` inside `check:docs`. It now lists each category's
   directory and what belongs in it, and changes only when `CATEGORIES` in `scripts/decisions.ts` does.
   `bun run decisions:list` prints what the tables showed (every decision by category, with its day and the decisions
   that amended it), read from the files on demand and never committed. A list nobody commits cannot be stale.
   `decision:new` and `module:new` now write the decision's file and edit nothing else.
2. **A gap in the decision numbers is not an error.** A gap is a number another open pull request holds, or one a
   pull request took and never landed. The invariants are still numbered without a gap.
3. **What the gap check used to catch is held directly.**
   - *A citation of a missing number* is refused by the identifier check in documents and in source, as before.
   - *Two files of one number*, as two pull requests that each took the next number make once both land, are
     refused as before. The merge queue refuses whichever lands second. (Amended 2026-12-23: it happened with three
     numbers in one day, found after a whole run each time. `decision:new` now also counts the numbers of main and of the
     open pull requests, and `check:pr` refuses the later of two open ones that hold one number.)
   - *A decision renumbered or deleted* is held against the commit the change's tree was built on: HEAD's first
     parent, which is the base GitHub merged a pull request into, or what a queue entry was built on. It is not held
     against the branch as it is when the check runs, since a decision landing on main after the merge commit was
     built (or before a rerun) would read as one the change lost. On a pull request and in the merge queue,
     `documents` runs `bun run decisions:base` and passes that commit's decision numbers to `check:docs`
     (`DECISIONS_BASE_NUMBERS`). Each of those numbers must still be in the change, and
     `merge-queue-workflows.test.ts` holds the wiring. The step fails when it cannot read
     the base, so the check is never told less than it needs. This is stricter than the gap check, which could not see
     the highest decision being deleted.
   - *A typo in a number* (a stray digit) is refused when the number is more than 20 past the base branch's
     highest. The busiest afternoon so far, 2026-12-16, had eight decision pull requests.
4. **Tests only.** The `schema` areas and `light-suite` no longer fetch the base branch: the document check's own
   tests no longer depend on which numbers the tree holds.

**Rejected.**

- *Keeping the tables committed and resolving them with `merge=union` in `.gitattributes`, or a custom merge
  driver.* Tried with local git in the same scratch clone: with `merge=union` the two branches merged without a
  conflict in either category case, but the index still failed `decisions:index --check`. Both branches had written
  the same new count, so the union kept one count line and it was one short. The conflict only moves to the merge
  queue. Whether GitHub's merge and its merge queue apply `merge=union` at all was not tested: once the tables are not
  committed, neither option is needed.
- *A bot that regenerates the tables on main after each merge.* It needs a token that writes to the protected branch,
  and a commit after every merge for a table `decisions:list` prints on demand.
- *Reserving numbers (an issue, a counter file, a number per category).* A counter file is the same one line every
  pull request edits. Per-category numbers would rename the thousands of citations that name a decision by number
  (D-345).
- *Tolerating a gap only for numbers open pull requests hold.* That depends on what is open on GitHub when the check
  runs, so a closed pull request would turn main red. A number that never lands harms nothing that is not already
  refused: nothing may cite it.

**What remains, and what is given up.** Two pull requests that amend the same decision still both add an
`*Amended by*` line under its title, and git conflicts there (tried in a scratch clone: "Automatic merge failed"), so
the second rebases. Two that each add a bullet to the same category of the changelog's Unreleased section conflict too:
a separate cause, not changed here. The README is no longer one page that lists every decision, so a reader on GitHub opens a
category's directory (files sorted by name, not number) or runs `bun run decisions:list`. A pull request that never
lands leaves its number unused for good, so the record's highest number is no longer its count. The base's numbers are held
in CI alone, on a pull request and in the merge queue: `check:docs` run locally, in `bun run verify` or in the weekly
scheduled run is not told them, and does not see a renumbered or deleted decision. A push to main is not held to them
either: what reaches main has been through the queue, which was.

**Cost of reversing.** Small. Restore `renderList` as the committed index between the markers. Restore the
contiguity check in `check-docs.py` and D-399's tolerance of a gap above the base's highest on a pull request. Then
renumber nothing: any gap left by then has to be filled by a decision or tolerated by name.
