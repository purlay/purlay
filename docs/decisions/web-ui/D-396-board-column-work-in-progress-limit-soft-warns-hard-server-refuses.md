# D-396. A Board column's work-in-progress limit: soft warns, hard is refused by the server on every path into the status

**Decided (the owner, 2026-12-10 and 2026-12-12, approving the Board design v1, variant A, its WIP meter and its soft and
hard states, and deciding that a hard limit is the server's; the words, the count rule and the rest are the builder's
choices within it).** The Board had no limit on a column. The design draws one per status, set from the column's menu,
metered in its head, and in two modes: one that warns and one that refuses. D-392 left teal and pink for the migration this
needs.

**What changed.**

1. **A limit is a status's** (`projects/0028`): `wip_limit`, 1 to 99 or none, and `wip_mode`, `soft` (the default) or `hard`.
   A Board column is a status, so the limit is the project's, seen by everyone and set by whoever may change its statuses,
   through the existing whole-list write (`PUT …/statuses`). Left out of that write, a kept status keeps its limit and mode,
   so a rename from the column's menu, which names no limit, and an older client lose nothing; `wipLimit: null` clears it.
2. **What a limit counts** is the Board's cards: every item of the status whose type holds no others, whatever a view's filter
   hides. A stage has no card on the Board, so it is neither counted nor refused. The server and the meter read this one rule
   (`wip-limit.ts`, `wip-meter.ts`).
3. **Soft only warns.** The head says the last place, the limit and past it, in words and in amber; nothing is refused.
4. **Hard is the server's.** A make in the status, a change of status, a change of state (which lands in the first status of
   that category), and a move from another project (its first status of the item's category) are refused
   `409 WIP_LIMIT_REACHED` with `{ statusId, limit, count }` when the status's cards already reach the limit. The Board's drag,
   its number keys, its card menu, the List's status pill, the panel and the bulk bar all go through the item's `PATCH`, so
   each is refused the same way; there is no import. A change of an item already in the status (its title, a reorder, its
   status named again) is never refused, so a column over its limit is not frozen.
5. **Race-safe.** The status's row is held for no key update, then the cards are counted in a statement of their own, last
   before the write and after every item, link and sibling the write holds (`lock-order.ts`). Two writes into the last free
   place take turns, and the second is refused (a concurrency test holds it). The placing write already holds every status of
   its project for key share, which this lock does not conflict with, and a change of the statuses waits for both. A soft
   limit, or none, takes no lock.
6. **A limit below the count is taken.** The status is over it until cards leave; the head says by how many, red for a hard
   limit.
7. **The head** (variant A): the count badge becomes `cards/limit`, amber past a soft limit and red at or past a hard one; a
   third line holds a meter (a place per card the limit holds, one bar past twelve) and the state in words: `2 of 4`, `1 place
   left`, `At limit` (with a lock where it refuses), `1 over limit`. The meter is a `role="meter"` named with the count, the
   limit and the mode. On a Board where some column has a limit, every head holds the line, so the cards still start at one
   height. The state's words sit on the table's white, so amber and red read on every tone (`pairs.ts`).
8. **The column's menu** gains *WIP limit…*, which opens a small card beside it: the limit (a whole number, 1 to 99, said in
   the field when not), *Warn* or *Refuse* with what each does, *Save*, and *Clear limit* when there is one. A reader's menu
   does not have it; their head shows the meter.
9. **A refused drag** goes back as every refused move does, and the toast says the server's reason: "*To do* is at its limit of
   2 items. Move one out of it first, or raise the limit in the column's menu."
10. **Teal and pink** widen `STATUS_TONES` and the tone's check in the same migration, with their badge, dot, edge and column
    tint tokens in every theme; the Colour menu offers the eight.

**Across a deploy.** The migration only adds: two columns with constant defaults and a wider check, no row rewritten. A tab
opened before this release reads a status with a limit as it always did (the fields are extra) but cannot read a project with
a teal or pink status, nor a `WIP_LIMIT_REACHED` refusal (it says the answer was not understood), until it is reloaded. Going
back is in `docs/changelog/migrations-0.10.3.md` (moved beside the changelog, #2323).

**Rejected.** The limit on a saved view: a hard limit is a rule of the project's work, not of one person's way of looking at
it, and the server could not hold a view's. A client-side check of the drag before the server: two sources of one rule, and a
second person's move would pass it; the server's answer is the one said. Counting stages: the Board draws none, so a column
could be full with room on the screen. Refusing every write while a column is over: a card already there could not be renamed.
A WIP limit in templates: not asked for; a project's statuses start without one.

**Cost of reversing.** A later migration drops the two columns and narrows the tone check after giving teal and pink statuses
another tone (the runbook's statement); the API's fields and refusal and the web's meter and card go with them. No other data
depends on them.
