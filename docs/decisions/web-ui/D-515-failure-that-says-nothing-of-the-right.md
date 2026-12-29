# D-515. A read that fails without saying anything of the right leaves what is held on screen

**Decided (#2730).** A screen that holds what it read keeps it when a later read fails on the network, on a timeout, on a 429 or on a
5xx. Every other answer (401, 403, 404, 410 and the rest) takes it away as before: the person's session, membership or right is
gone, or the thing is. A read that never succeeded says its failure as before.

**One rule.** `failureInPlace` (`apps/web/src/data/held-read.ts`) is what a branch that draws an error in place of content asks,
in place of the query's `isError`. A banner beside the content still reads `isError`.

**Read again by itself.** Held data over such a failure is read again after 2 s, then twice as long each time up to 60 s, no sooner
than a 429 asks, and on coming back to the window or the network. A further page that failed is left to its own Retry. This is the
query client's default, so no screen arranges it.

**Said nowhere new.** Screens that already say their data is old, or that the connection is lost, go on saying it; no element is
added for it.

**Left as they were.** The rail's counts show no number over any failure (they are never stale), and what a suspension would take is
said as unknown until it is read afresh (it is asked before a destructive act).

**Cost of reversing.** One pull request: the branches ask `isError` again and the client's default loses the rereading. Nothing is
stored and no contract changes.
