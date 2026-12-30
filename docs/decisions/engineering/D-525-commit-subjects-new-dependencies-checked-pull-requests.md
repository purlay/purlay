# D-525. Commit subjects and new dependencies are checked, and pull requests may be stacked — amends D-32, D-74

**Decided (#2322, 2026-12-30).** `CONTRIBUTING.md` held rules that contradicted decisions, and rules nothing checked or
nobody followed: it refused Redis, which D-201 uses; it asked for no line-count rule beside D-475's ceilings; none of the
last sixty merged pull requests pasted the `bun run verify` output it asked for; and commit subjects name decisions and
issues, which it forbade.

**What changed.**

- `check:pr` refuses a commit subject that is not a Conventional Commit (`build`, `chore`, `ci`, `docs`, `feat`, `fix`,
  `perf`, `refactor`, `revert`, `style`, `test`; a scope and `!` allowed).
- `check:pr` refuses a name new to a `package.json`'s `dependencies` (a workspace of ours is none) unless
  `## New runtime dependency?` names it and says why. That the reason is good is the reviewer's to judge.
- A pull request may be stacked on another's branch. They are queued one at a time, the lowest first, and after each
  merge the next is rebased onto `main` without the merged commits.
- The rules that nobody followed are gone: the whole `bun run verify` before every push (CI is the authority, D-47),
  and the ban on a decision's or an issue's number in a subject, which D-32 called binding.

**Rejected.**

- *A check of the diff of `bun.lock` for new dependencies:* it also names what our dependencies bring with them, which
  is not ours to explain.
- *Keeping the ban on stacking:* work too large to review at once then waits for its first half to merge.

**Cost of reversing.** Remove the two rules from `scripts/check-pull-request.ts` and restore the text.
