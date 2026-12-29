# D-515. A read that fails without saying anything of the right leaves what is held on screen

**Decided (#2730).** A screen that holds what it read keeps it when a later read fails on the network, on a timeout, on a 429, on a
5xx, or on a `403` that only asks a step of the person (their password again, a second factor). A read that never succeeded says
its failure as before.

**A refusal takes it out of the cache.** An answer of 401, 403, 404 or 410 removes what the read holds where the query client hears
of the failure (`apps/web/src/app/query-client.ts`), so no later failure can draw it again and every screen, however it asks,
has nothing to draw. It comes back with the next read that succeeds. A further page that answers 404 leaves the pages held: that is
a cursor gone, not the list. The person's own record is the session's to judge and is not touched.

**One rule for the error in place of content.** `failureInPlace` (`apps/web/src/data/held-read.ts`) is what a branch that draws an
error in place of content asks, in place of the query's `isError`; a button that would close with nothing said beside it asks it too. Where a banner says the read failed, a write may stay closed until it succeeds.

**Read again by itself.** Held data over such a failure is read again after 2 s, then twice as long each time up to 60 s, plus up to
half as much at random so that those refused together do not all ask together, and on coming back to the window or the network. A
server that asks for a wait is given it: nothing is retried or read again before it has passed. A further page that failed is left
to its own Retry. This is the query client's default, so no screen arranges it.

**Said.** The project screen says what it shows is old, with the other screens' banner and its Retry, once a second read in a row
has failed; a screen reader is told once. Screens that already say their data is old, or that the connection is lost, go on saying it.

**Left as they were.** The rail's counts show no number over any failure (they are never stale), and what a suspension would take is
said as unknown until it is read afresh (it is asked before a destructive act).

A change painted ahead of its answer and then refused puts the old value back only where something is still held
(`putBack`): a read refused meanwhile has taken it away.

**Cost of reversing.** One pull request: the branches ask `isError` again, and the client's default loses the rereading and the
removal. Nothing is stored and no contract changes.
