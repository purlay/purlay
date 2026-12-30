# D-428. A mutation run stopped at its time limit is timed out, not caught — amends D-47

**Decided under the owner's standing instruction to decide and proceed (2026-12-16)**, from #1838. D-47's amendment
says `bun run mutate` reports caught or survived, and stale for an entry that no longer applies. The runner also killed
a run at its 180 s limit and counted that as caught, though no test had been seen failing. The last three weekly runs'
logs show eight entries whose verdict was that kill: three mutants that hang their tests (a loop on an empty body, a
migration with no lock timeout holding the migrator's advisory lock, a wait that ends at once while the node tests
poll for it), three that ran all sixteen cross-tenant parts, and the two D-423 entries on a document-check test file
that had grown to about 185 s alone.

**What changed.**

1. A run stopped at its limit is `timed-out`: not caught, since no test was seen failing, and not survived, since the
   mutant may well be noticed given the time. It fails the run like a survivor or a stale entry, and its line names the
   entry and the limit (`scripts/mutate.ts`). The baseline run keeps its own, longer limit and says when that was hit.
2. The weekly run (`mutations.yml`) lists `timed-out` entries in its tracking issue with survivors and stale ones.
3. The fix for a timed-out entry is a faster, focused test file for it, or, for a mutation that hangs its tests, a test
   that bounds its own wait or a mutation that does not hang (`CONTRIBUTING.md` §5). The eight were fixed so.

**Amended (2026-12-30, #2966).** An entry's run stops at its first failed test (Bun's `--bail`), since that is all `caught`
means. `--bail` ends the process before any `afterAll`, so an entry that names an integration test, or a directory, still
runs to its end: nothing else drops the databases it cloned. And a node of the test DOM says itself in a few words where
it is printed (`apps/web/src/testing/element-words.ts`): a failed `toBeNull()` on an element printed all of happy-dom, 31 s
on a project's List, which took one entry to its limit. `toEqual` and its like do not ask a value for its words and are as
slow as before; three lines of the web's tests hand them an element, too few for a lint rule.

**Amended (2026-12-30, #2976).** Three weekly runs left 874, 914 and 643 entries untried and said nothing of them: a test
file that fell without a mutation ended its whole part, and two entries took the machine down with their memory. So:

1. An entry whose test file does not pass unmutated is `untried`, each file is run for itself first, and the entries of the
   other files go on. A run over 8 GB of memory is stopped and is `out-of-memory`: like a timeout, no test was seen failing.
   Both fail the run.
2. The report starts from the list and looks for each entry's verdict in the logs of the parts
   (`scripts/mutation-report-run.ts`). What has none is untried and is named. A log outlives its machine; an uploaded file does not.
3. The two entries filled the memory through `toEqual` on an element: 7 and 8 GB, and 0.32 and 0.44 GB once the assertion
   named it in words. There were 37 such lines, most behind a function, not the three counted above, so lint refuses them by
   the type of what `expect` was given (`purlay/element-by-value`).

**Rejected.**

- **Counting a timeout as caught, as before.** Any entry pointed at a file slower than the limit then passes whatever
  it mutates.
- **Counting it as survived.** It sends the reader after a test that stopped catching, when the cause is the file's
  time or a hang, and a slow runner would report survivors a faster one catches.
- **Reading a `(fail)` line from the killed run's partial output as caught.** It ties the verdict to the test runner's
  output format, and a hang that a test's own timeout notices still leaves a run that never ends.
- **Trying a fallen test file once more.** One that falls now and then "catches" its mutations the same way, and the second
  run hides what is to be mended.
- **Starting a lost part again on another machine.** The entry that took the first one down takes the second.
- **A per-entry time limit.** No entry needed one once its tests were focused; one would let a slow file hide behind it.

**Cost of reversing.** One branch in `scripts/mutate.ts` for each outcome, and the weekly job's report; the entries fixed under
it stay faster either way.
