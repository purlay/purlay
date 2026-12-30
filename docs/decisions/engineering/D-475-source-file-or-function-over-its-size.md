# D-475. A source file or function over its size limit may shrink but not grow

*Amended by D-498: the list also counts what in a test waits on the clock. The change that introduces a measure brings that
measure's entries once, its sizes compared as in any other change, and no limit may be taken off the list.*
*Amended by D-538: the list also counts what the API does out of its place, and the routes without a contract.*

**Decided (the owner, 2026-12-22)**: the limits, that what is over them is frozen, and that a ceiling only goes down.
The shape below was chosen while building it (2026-12-23, #2324). Nothing stopped a file from growing. `tree-view.tsx`
went from 1,401 to 2,804 lines in sixteen days, and its one component to 2,240 lines of code; every change to the List
edited that function, and so conflicted there with every other, until #2401 divided it.

**What changed.**

1. **The limits.** A source file has at most 500 lines of code (blank lines and comments are not counted), a function
   150, a complexity of 20 with a `switch` counted once, and 3 levels of nesting. They are in `scripts/size-ceilings.json`, and
   `CONTRIBUTING.md` §1.14 states them, held to the file by a test. They were set where the outliers begin, not at a size
   somebody likes. Measured on 1,695 files: 91 are over the limit on lines (the 94th percentile), 235 of about 16,000
   functions over 150, 203 over the complexity, and 106 blocks nested deeper than 3. At 300 lines 264 files would be
   over, and the list would be the ordinary case; at 1,000 there would be 17, and a file could double before anything
   said so. The number of parameters is not held: 354 functions take more than four, mostly by the convention of an
   executor and a context first.
2. **What is over a limit is listed with a ceiling, its size rounded up to a step.** For each file the list has a ceiling
   for every size over a limit, largest first: `"functions": [1000, 170]`. 296 files are on it, 83 of them for their
   length. The step for a count of lines is the largest of 5, 10, 25, 50 and 100 that is at most a twentieth of the size,
   so a file has less than 5% of room, and a function too: 25 lines at 500, 50 at 1,000, 5 for a function of 151. A
   complexity and a nesting are held at their number. The room is for the small fix, and it does not refill: what grows
   into it stops at the step, and the next step is never given. The lint rule `purlay/size-ceiling` refuses a size over
   its ceiling and one more size than the list has. A shrink stays because the change that made it lowers the ceiling:
   `bun run size:lower` writes the new ones, the list changes only when a step is passed, and `size:ratchet` (item 3)
   refuses a pull request that touches a file and leaves its ceiling a step or more too high. Every
   size is listed rather than the largest, or a file with one function of 952 lines could grow all its others up to that.
   A function is not named in the list, so renaming one or moving it within its file changes nothing.
3. **A ceiling is not raised.** Lint reads one tree and cannot see that a change raised the ceiling along with the file.
   `bun run size:ratchet`, in CI's `static` job on a pull request and in the merge queue, compares the list with the
   commit the tree was built on (HEAD's first parent, as D-423 reads it), and refuses a ceiling, an entry, an
   exemption or a limit that is not there. A queue entry of several commits has its own earlier commit as first parent, so
   there it is the pull request's run, built on `main`, that compares the whole change. A comment cannot disable the rule
   either, an issue number or not (D-48's exception is for a rule with exceptions; this one has a list). Three kinds of
   comment silence this rule and the one that judges disables together, so that lint alone cannot refuse them: a disable
   that names no rule, one that names the judge, and one that configures a rule (`eslint <rule>: off`).
   `scripts/lint-silencers.ts` reads the source as text for them, and `scripts/escape-hatches.test.ts` refuses every one.
4. **A revert is let through.** Undoing a change that shrank a file grows it back. `size:ratchet` accepts that when the
   file's content and its entry are both exactly what one commit of the base's history had: debt `main` already carried,
   with nothing new in it. One line more, or a ceiling the file never had with that content, is refused. A file changed
   since is not a plain revert, and stays within its ceiling. CI's clone is one commit deep, so the history is fetched then,
   and only then, without the files' content (2 s, measured on this repository); if it cannot be, the step fails and says so.
5. **A move is not a way out.** A file at a new path has no entry, so lint refuses it. Its entry may be moved to the new
   path with it: `size:ratchet` accepts a new entry only in the place of one whose file is gone, and only if no size
   is larger. An entry whose file is gone is refused too, so none waits to be used.
6. **What comes out of a frozen file is within the limits.** A new file gets no entry, even if all of it came from a
   frozen one. A feature that touches a frozen file moves out at least as much as it adds past the ceiling.
7. **What is left out, by place.** Tests, and what only tests use (`testing/`, `*.testing.ts`): a test file grows by a
   case, and splitting one by size hides which cases exist. So that this is not a place to put a screen, the client may
   not import test-only code, or a test, as the API already may not (D-47). What a command generates has the size of its source.
   Migrations are SQL, which ESLint does not read, and are never edited (D-45). `scripts/` and the browser tests are not
   product source, which is what was measured.
8. **What is exempt from the limit on lines, by name**, each with its reason, in the same file: the four translation
   catalogues over it, `errors.ts` and `api.ts`, which a feature cannot avoid adding to, until #2334 splits them by area;
   and two data tables, the endpoints and the colour pairs, where a row is the unit and there is nothing to extract.
   The limits on functions hold in them too. The list of exemptions only shrinks as well: one ends when its file is
   within the limit, or by freezing the file where it is.

**What the steps change.** The last 60 pull requests merged by 2026-12-23 were replayed, each against the ceilings its
base would have had:

| Step for a file / a function | Refused | of them not a feature |
| --- | --- | --- |
| none, the exact size | 29 of 60 (48%) | 14 |
| 25 / 5 | 26 (43%) | 12 |
| 25 / 10 (over 5% for a function under 200) | 25 (42%) | 11 |
| 50 / 25 (over 5%) | 24 (40%) | 11 |
| **the largest up to 5%** | **24 (40%)** | **10** |
| no ceiling on lines at all | 17 (28%) | 6 |

The aim was 20%. No step on lines reaches it: 17 of the 60 brought a file or function newly over a limit, or a higher
complexity, and those have no room by intent. Of the 24 still refused, 14 are features; all were written before there was
a limit to write them to. The 40% stands and neither of those two rules is loosened: refusing them is what the rule is for,
and lint says so on the author's machine in 0.4 s, before a push.

**Measured again (2026-12-30, #2430): the steps stay.** The same two gates, lint's and `size:ratchet`'s, were replayed
on the first version each pull request pushed (what merged had passed them, so it would refuse nothing), against the
commit it was branched from, for pull requests whose first push already had the list.

| Pull requests, in the order merged | Refused | of them not a feature | by lines / function / complexity / nesting | features among all judged |
| --- | --- | --- | --- | --- |
| the first 60 (#2507 to #2651) | **0 (0%)** | 0 | 0 / 0 / 0 / 0 | 7 |
| all 250 merged by then | 2 (0.8%) | 2 | 0 / 1 / 0 / 0, and one new entry | 46 |

The two: #2643 had a function two lines over its ceiling, and took a list of classes out of it, fitted rather than
divided; #2804 moved a function still over the limit into a new file with a ceiling of its own, and what merged has
that file, one list of a project's shape, as a unit within the limits. Apart from the two, 4 of the 250 shrank a file
past a step and left its ceiling, which `size:ratchet` refuses too and `size:lower` mends. The number is a lower bound:
what an author mended before the first push is not seen. Beside the 40% of the first replay, whose changes were written
before there was a limit, it gives no reason to move a limit or a step.

ESLint's own four rules do the counting, inside the one rule; the numbers are the ones `max-lines`,
`max-lines-per-function`, `complexity` and `max-depth` would report.

**Two changes at once.** Each file's entry is on lines of its own, so changes to different files merge, neighbours in the
list included. Two that lower one file to different steps conflict in the list, and the second rebases and runs
`size:lower`. Two that lower it to the same step write the same line and merge, and the file may then be a step under its
ceiling. So may a file one change made smaller while this list, or an entry of it, was on its way in. Every such change was
right by itself, so in the queue a ceiling left high is a warning, and a pull request is asked only for the files it
touches. The next change to that file lowers it, or anyone's `size:lower`. The price is a ceiling that is loose until then,
by what the two took out together. It was a refusal in lint first, everywhere: on 23 December two pull requests
waiting in the queue (#2468, #2471) made listed files smaller, and would have turned this very list red behind them.
Growth has no such leave. Two that each fit in a file's room and together do not are refused
there, and so are two that each keep an unlisted file under a limit and together pass it: the queue lints the tree both
are in, and a run is reused only for the very same tree (D-469).

**Why this does not go against D-370.** D-370 removed the byte limits on the web build: each feature that grew past
one needed a dated raise, and they measured weight instead of the speed a person feels. That stands, and nothing here
measures the build. This measures how the source is divided, which speed says nothing about, and has no raise: a file at
its ceiling is divided before it grows.

**What it costs.** A revert that conflicts, because the file changed since, has to keep the file within its ceiling. An ESLint
version that counts differently would need the list written again, and `size:ratchet` would refuse that; such a bump amends this
decision. A new entry may take the place of an unrelated file deleted in the same change, if it is no larger: the debt
does not grow, and a reviewer sees both.

**Rejected.**

- *ESLint's bulk suppressions* (`eslint-suppressions.json`): they count the violations of a rule in a file, not their size,
  so a function of 2,240 lines could reach 3,000.
- *The four rules with a `max` for each file in the configuration*: they refuse growth and are silent about a ceiling left
  too high; and one `max` for a file lets every function in it grow to the largest.
- *The exact size as the ceiling*: it was built first, and the replay above refused 14 changes that were not features, some
  for one or two lines.
- *A tolerance above whatever size the file has now*: it is room to grow by as much, again and again. A step is not: the
  ceiling stays where it is while the file grows into it.
- *A file of ceilings for each source file*, to avoid conflicts: entries for different files do not conflict
  as it is, and changes to one oversized function conflict in the code anyway.
- *Pairing a moved file by git's rename detection*: it is a guess from how alike two files are, and a file moved and
  divided in one change stops looking alike. The sizes are what matters.
- *Freezing the catalogues like any file*: every text a feature shows needs a line in them.
- *A job or a script that measures the whole tree by itself*: it would parse every file a second time. Inside lint, the rule
  reads what the linter has already built. `size:ratchet` measures only the listed files a change touches.

**Cost of reversing.** Small: the rule's block in `eslint.config.mjs`, `scripts/size-ceilings.*`, `scripts/size-ratchet.ts`
and one CI step. The code it kept small stays as it is.
