# D-424. Changelog entries are one file per pull request, gathered by the release — amends D-185

**Decided under the owner's standing instruction to decide and proceed (2026-12-16)**, from #1829. D-185 kept the
entries a release has not yet shipped under `## Unreleased` in `docs/changelog/changes.md`, written by hand in the
pull request that made the change. Two pull requests that each added a bullet to the same category edited the same
lines, so whichever merged second needed a rebase and a full CI round for one line of prose. Measured while doing
#1828: after D-423 removed the decision record's causes, two branches that each added a decision and a changelog bullet
still conflicted on `changes.md` in both merge orders. The release itself conflicted too: `bun run release` rewrote
Unreleased to `_Nothing yet._`, and the v0.13.0 release pull request conflicted with #1828 on that file.

**What changed.**

1. **An entry is a file.** The pull request adds `docs/changelog/unreleased/<branch>.md`, the branch's name in lower
   case with `/` written as `-`, holding one category heading and one bullet in the shape `changes.md` describes:
   `- **Area** — sentence (D-n)`. A second entry of the same pull request (a Featured card and its details under
   Added) is a second file. A pull request with nothing a person would notice adds none, as it added no bullet
   before; whether a change is notable is still the reviewer's judgement, not a check's (MODULES.md §9 item 7).
2. **`changes.md` holds the rules and no entry.** It has no Unreleased section, and `scripts/changelog.test.ts` refuses
   one coming back, a category heading, or an entry-shaped bullet in it.
3. **The release gathers and deletes.** `bun run release` lists `docs/changelog/unreleased/` on `origin/main`
   (`git ls-tree`, then `git show` of each file, never the disk), judges every file and that each decision it names
   is in the record on `origin/main` (`git ls-tree -r docs/decisions`), gathers them into
   `docs/changelog/v{x.y.z}.md` with each category once in Keep a Changelog's order and, within one, the files in
   the order of their names without `.md` (so a pull request's `<branch>-2.md` follows its `<branch>.md`), judges the gathered notes again (Featured holds at most three, which no single file
   shows), and deletes the files it gathered and no other. `--dry-run` prints the notes the files would make. Git keeps no empty directory, so after a
   release `docs/changelog/unreleased/` is gone until the next entry; `check:docs` names it as a path that may be
   absent, and nothing else reads it from the disk without asking whether it is there. The GitHub Release's body is
   still the notes file (`scripts/release-publish.sh`), and the client still reads only `v*.md`.
4. **A release that left an entry behind is sent back.** An entry merged to main after the release read the list is
   not on the release's branch, so git sees no conflict, and the release would land with notes that leave it out; the
   next release would call it new. The single file used to force a new release through its conflict. Now the
   `documents` job runs `bun run release:leftovers` (`scripts/release-leftovers.ts`) on a pull request and in the merge
   queue: against the commit the tree was built on (HEAD's first parent, as `decisions:base` reads it), a change that
   moves `version` in `package.json` while a file still waits in `docs/changelog/unreleased/` fails, saying to close
   the release pull request and run `bun run release` again. A base it cannot read fails the step.
5. **The test judges each file.** `scripts/changelog.test.ts` holds every file waiting to a name made from a branch
   (lower-case letters, digits, `-` and `.`, ending `.md`, so two names cannot differ by case alone; `_` is written as
   `-`), to LF line endings, to one category
   and one bullet, to the area in bold and a dash at the bullet's start, to a citation `(D-n)` or `(D-n, D-m)` at its
   end that names a decision in the record, and the files together to the shape of release notes. A fix that no
   decision of its own explains cites the decision that governs its area, or takes a new one with
   `bun run decision:new`; the refusal says so.

The experiment, in a scratch clone with branches made from one base: two branches each adding a bullet under
`### Changed` in Unreleased conflicted on `changes.md` in both orders, by `git merge` and by `git rebase`; so did a
release that emptied Unreleased against a branch that added a bullet. Two branches each adding a file in
`unreleased/`, and a release that deleted a file against a branch that added one, merged cleanly in both orders, by
merge and by rebase, and the merged tree passed `scripts/changelog.test.ts`.

**Rejected.**

- *`merge=union` on `changes.md`.* Local git keeps both bullets, but D-423's experiment showed that union can leave
  ordered or generated content wrong, and whether GitHub's merge queue honours a `.gitattributes` merge driver is
  unverified.
- *An Unreleased section generated from the files and committed.* Every pull request would regenerate the same lines,
  which is the conflict this removes (D-423 made the same choice for the decision index).
- *Several categories or bullets in one file.* The file would again be shared by every later edit of any of its
  entries; one file per entry keeps an edit to one entry from touching another.
- *Binding the file's name to the branch in a check.* The merge queue builds on a branch of its own, so the name is
  held to the shape of a branch name, not to a particular one. Two pull requests that pick the same name add the same
  file and conflict, which git says plainly.
- *A check that every user-visible pull request has an entry.* What is user-visible is a judgement; D-185 left it to
  the author and the reviewer, and so does this.

**What is given up.** Within a category the release orders entries by file name, not by when they merged or how an
author placed them; the release pull request is where that order is changed by hand. Requiring a decision citation
is new: the rule was a sentence in `changes.md` that most entries followed (367 of the 455 bullets in the release
notes so far end with one) and no test held. A fix that no decision explains now cites the decision that governs the
area it fixes, or gets one.

**What remains.** A release pull request is one commit (`bun run release` makes it so), and the queue's rebase builds
it on the entry ahead, so its first parent is what it lands on. A release pull request that gains a second commit is
judged in the queue against its own first commit, which has the same version, and a late entry there passes; its pull
request run, built on main by GitHub's merge commit, still sees it when it runs after the entry merged. Two pull
requests that reuse one branch name (one merged, its branch deleted, the name used again before a release) write the
same file name; the second edits the first's file, which git shows as a conflict or a reviewer sees as a changed
entry, and nothing else catches it.

**Cost of reversing.** Small. Put an Unreleased section back in `changes.md` with the waiting files' bullets, restore
`rollChanges` in `scripts/release-prepare.ts` from history, and delete `docs/changelog/unreleased/`; the release notes
already written do not change.
