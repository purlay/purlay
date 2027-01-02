# D-568. Whether a workspace stands is asked in one place — amends D-242, D-278, D-503 and D-567

*Amended by D-569: the three questions differ now, with a fourth for what is suspended; the guard says why.*

**Decided (2027-01-02, #2518).** Every place that reads, writes or sends something for a workspace asked `deleted_at is null` for itself: about eighty conditions, by hand, in several spellings. A door that asks for itself is not asked when what closes a workspace changes, and nothing showed which doors meant "those inside may use it" and which only "it still exists". Which is which is decided now, while a wrong choice changes nothing.

**What changed.** A refactoring: no request is answered differently.

1. `apps/api/src/platform/workspace-standing.ts` is the one file that writes a condition on `workspaces.deleted_at`, but for those at 3. It gives three, each "not deleted" today:
   - `openWorkspace`: for whoever reads, writes, is told or is sent something inside. It is asked for whether the workspace is open to those inside.
   - `existingWorkspace`: for the console, bookkeeping, sign-in, the rules about who owns, and a lock that the guard follows. It is asked only for whether the workspace exists.
   - `retainableWorkspace`: for the two removals by age (D-9, the trash). It is asked for whether what is in it may be removed by age.
2. `workspace-standing.test.ts` reads the source. It fails on a condition written by hand elsewhere, in a query or in a `sql` template, with the table's name or its alias, and on a use of `existingWorkspace` that its list does not name with a reason. A lock that takes `existingWorkspace` because the guard follows it says so there. It reads words and not types, so a few ways of writing one slip by it; its head names them.
3. Still named by hand, each listed with its reason: the deletion itself and its purge (D-242), the console's columns, its `deleted` filter and its counts (D-278), and the column an erasure reads to count owners (D-139).

**Rejected.** *One function for every door*: the doors do not all mean the same, and the difference would have to be found again later, from the code. *A view or a database rule*: the console and the purge must read what is deleted, and a rule that hides rows from some sessions is a second authority to keep right. *A lint rule on the words*: a condition hides behind an alias or inside a template, and a use of `existingWorkspace` needs its reason, which a lint rule cannot hold.

**Cost of reversing.** Writing the condition back where it is asked. No data, contract or migration.
