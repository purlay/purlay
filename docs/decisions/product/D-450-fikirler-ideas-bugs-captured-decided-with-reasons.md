# D-450. Fikirler: ideas and bugs are captured, decided with reasons and handed on as work

**Decided (the owner, 2026-12-20, on the approved design and a round of five real scenarios).** Ideas and bugs lived in chat
messages and in heads: nothing recorded who decided what, why, or what became of it, and nothing turned a "yes" into work
without retyping it. **Fikirler** (ideas) is a place in Projects where an idea or a bug is captured, scored, decided with a
reason, and handed on as work in a project, with its life after the decision readable at a glance. The product page is
[`docs/product/ideas.md`](../../product/ideas.md); the screens are in `docs/UX.md` §13.

**What changed.**

1. **The place.** **Fikirler** is the fifth place of Projects' rail (D-451). It is a place of the Projects module, not a module
   of its own. A guest never sees it: no place, no route (the server refuses a guest before it reads the body), and a direct link
   says it is not open to guests.
2. **Who may do what.** Every full member captures, votes, follows, scores and writes notes; the author edits an idea while it is
   still new. **Owners and admins decide, change a decision, reconsider, merge, convert to work and open GitHub issues.** There is
   no setting for it: admins already convert work, so they decide. A member sees "Decisions are made by owners and admins" where
   the decision bar would be. Authority is checked on the server.
3. **The key.** Each idea has `F-n`, a number counted per workspace, given by the API, never given twice (a deleted idea's
   number included). A project key is two to ten characters (`^[A-Z][A-Z0-9]{1,9}$`), so `F-n` cannot collide with `P-n`: no
   rule and no migration for it.
4. **The score.** Impact x Confidence / Effort, each of the three on three steps (1 to 3), one shared score per idea, its changes
   in the history; the score is for sorting and runs from 0.3 to 9. No score per person and no average.
5. **Kinds.** An idea or a bug. Only a bug has severity (unset by default, low, medium, high, critical), environment, steps,
   expected and actual. Bugs may skip evaluation: a bug is decided straight from new, and its score is optional. The review queue
   shows critical, then high bugs first, then the oldest.
6. **The decision.** **Yap** (do), **Sonra** (later) or **Hayır** (no). A reason is **required on Sonra and Hayır**, optional on
   Yap, and **required on every change of a decision**, which is written to the history ("changed the decision: Hayır to Yap.
   ..."). A decision that changes while its work is open does not close the work, and says so. A first decision can be undone
   from its toast for a short time; after that only by changing it. *Pinned by the API (2026-12-20):* the toast lives 12
   seconds and the server allows an undo for a minute by its own clock (`IDEA_UNDO_WINDOW_MS`), only of the idea's latest line
   and only by whoever wrote it; a change and a "reconsider now" are undone the same way. A decision is sent with the decision
   line the client saw (`basedOn`), and one made over another nobody saw is refused. A notice already sent is not taken back
   by an undo.
7. **Sonra always returns, and always has a day.** Two weeks, one month (the default) or three months, counted in calendar
   days of the workspace's time zone; there is no undated Sonra. That day the idea goes back to evaluating, with its old reason,
   marked "returned from Sonra", and its author is told. "Reconsider now" returns it early.
8. **Stages are derived, not stored.** What is stored is what a person set: new, evaluating, decided (with its decision), merged.
   What is shown after a Yap is derived from the linked work: planned (work made), in progress (any work started), shipped (all
   work done **and** the milestone above the work done), stopped. "Done, awaiting release" is a state of in progress: all work
   is done and a milestone above it is not. Work with no milestone above it ships when it is done. The target version of
   the owner's sketch is the work's ancestor milestone, which is the product's existing type; there is no release entity.
   *This reading of "shipped" is the one point the owner is asked to look at once.* Stopped has no producer in the first
   release: it comes from a GitHub "not planned" close (W1).
9. **The rail's count.** Only owners and admins see it: ideas they have not opened and did not write, plus ideas returned from
   Sonra that they have not opened since. A member sees no count. Opening is one row per person and idea; a return counts again.
10. **Merge.** A deciding person merges an idea that is still awaiting a decision into another: votes and followers are
    united, notes stay where they were, both histories say so, and it can be undone from the toast. *Pinned by the API
    (2026-12-20):* the idea kept may be decided already but not merged itself; the undo takes away exactly the votes and
    follows the merge added. The design's "from the history for 30 days" is not built: after the toast a merge stays.
11. **Convert.** Only on an idea decided Yap with no work, by a deciding person: one work item, or an epic with at least one
    named sub-item, in a project. The work is made first and only then GitHub (D-454). One idea is converted once.
12. **Idempotent capture.** The client makes the idea's UUIDv7, as labels and views do: a repeated request with the same id
    answers 200 with the same idea (201 when it made it); with other content, by another person or in another workspace it
    is `409 IDEA_ID_REUSED`, one answer wherever the id is held, so it tells nothing of another workspace (amended
    2026-12-20 by the API). There is no `Idempotency-Key` header.
13. **Lock order.** Ideas sit after the workspace row and before projects in `lock-order.ts`: a convert locks the idea, then the
    project, then its items. Written into that file's comment by the change that first takes the lock.
14. **Notifications.** `idea_decided` (author, voters and followers), `idea_returned` (author), `idea_shipped` (author, voters
    and followers), through the existing notification channel; Sonra's return has no setting of its own.
15. **First release, left out on purpose** (the next wave, each its own decision): GitHub's two-way state and `not planned`
    (Durdu), GitHub sub-issues, an offline queue, the share target and the app shortcut, attachments, personal tokens with a
    CLI and an MCP tool, similar-idea suggestions beyond a plain title match, and a note under a converted message that every
    member sees.

**Four additions to live chat screens, approved by the owner on 2026-12-20.** Each is its own commit in the change that builds
it, so any can be dropped alone.

- **Message to idea in one step:** "Convert to idea" in a chat message's menu (full members only) saves at once, in two taps,
  with Edit and Undo in the toast, instead of a sheet with a Save button (three taps). One idea per message: a message already
  converted shows "Open idea F-59" in its menu.
- **The note under the message** ("added to ideas as F-59"), drawn only on the converting person's screen in the first release;
  a note every member sees needs chat to carry a per-message mark (next wave).
- **A filled `+` ("New idea") in chat's phone header.**
- **A "New idea" button at the head of the phone drawers** (Chat and Projects).

**Rejected.**

- **A setting that lets admins decide:** a new setting for what admins already do (converting work), against YAGNI.
- **Guests seeing their own ideas:** a customer-feedback path nobody asked for; a guest is a flag on a member, not a role of
  its own, and the server already refuses it.
- **Reach in the score (RICE):** the audience is one workspace, so it never varies, and it cannot be estimated. A per-person
  score and its average add data and ceremony for a number that only sorts.
- **An undated Sonra:** a Sonra with no return is a Hayır nobody admits to; an idea would be lost.
- **A reason on every decision:** triage of a clear Yap slows for a record nobody reads.
- **Storing the stage after a Yap:** it would go stale against the work it reads; derived, it cannot disagree.
- **A workspace-wide counter taking the project's row lock:** the counter is its own row and one upsert, so two captures never
  wait on a project.
- **`IDEA-n` instead of `F-n`:** longer in every row and a worse fit next to `P-n`; the collision that argued for it does not
  exist.

**Cost of reversing.** Before the migration, deleting the contract and the pages. After it, the eight tables hold people's
ideas, votes, decisions and notes: undoing the migration deletes every one of them, and the work items made from ideas stay. An
export first, or hiding the place and keeping the rows, is the safe way out. A few days for the code, and the data question
is the owner's.
