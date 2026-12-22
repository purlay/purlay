# Fikirler (ideas) in Projects

What the product does, for the people who use it. The decisions behind it are D-450 (the product), D-451 (the rail), D-452
and D-453 (the keys) and D-454 (GitHub); the screens are mapped in `docs/UX.md` §13. Names in the interface: **Fikirler**,
the decisions **Yap** (do), **Sonra** (later) and **Hayır** (no).

## Who it is for

A workspace's owners, admins and members. Owners and admins decide; every full member captures, votes and scores. A guest does
not see it.

## The path of an idea

1. **Capture.** A title is the one required field. An idea or a bug; a bug may carry severity, environment, steps, expected and
   actual. It lands in **Pending**, in its New group, with a key `F-n` that is the workspace's own counter. Capturing the same
   idea twice (a retry, a second tab) makes one record.
2. **Evaluate.** Anyone may score: Impact, Effort and Confidence, three steps each; the score (Impact x Confidence / Effort,
   0.3 to 9) sorts. Voting and following are one tap; notes are written under the idea. A score or a note moves a new idea to
   evaluating. Bugs may skip this and be decided at once.
3. **Decide.** Owners and admins choose **Yap**, **Sonra** or **Hayır**. A reason is required for Sonra and Hayır and for any
   later change of a decision; it is kept in the history and the author is told. **Sonra** has a day to come back (two weeks,
   one month or three months) and returns to Pending on it, with its old reason; "Reconsider now" returns it early.
4. **Merge.** A duplicate that still awaits a decision is merged into another: votes and followers are united, notes stay.
5. **Convert.** A Yap with no work becomes one work item or an epic with named sub-items in a project. The work exists
   before GitHub is asked: **Open on GitHub**, or **Link an existing issue**, is a separate, optional step.
6. **From idea to product.** The idea's stage is read off its work, never typed: planned, in progress, shipped (all work done and
   the milestone above it done; work with no milestone above it ships when done). Shipping tells the author, the voters and the
   followers.

## Screens

- **Pending** (what awaits a decision), **Decisions** (Yap, Sonra, Hayır, with the reason's first line) and **From idea to
  product** (the path of each idea, grouped by what shipped).
- The idea's panel: title, author and source, stage, vote, follow, note, the score, notes and history, and a decision bar for
  those who may decide; a member sees why the bar is absent.
- **Review**: one idea at a time, in the order critical bugs, high bugs, then oldest; scored and decided by key.
- **Capture** in a dialog on a desk (key `C` in Fikirler, D-452) and in a sheet on a phone.

## What a person sees by role

| | Owner / admin | Member | Guest |
|---|---|---|---|
| The place and ideas | yes, with a count of ideas they have not opened (not their own) and returned ones | yes, no count | no |
| Capture, vote, follow, score, note | yes | yes | no |
| Edit | any idea until converted | their own, while it is new | no |
| Decide, change, merge, convert, open GitHub | yes | no, and says who may | no |

## From chat and from the phone

"Convert to idea" in a chat message's menu (full members) saves at once, in two taps, with Edit and Undo in the toast; a message
becomes one idea, and its menu then says "Open idea F-59". The converting person sees a note under the message. On a phone, a
filled New idea (Fikirler's bulb) in chat's header and a "New idea" button at the head of the drawers open the capture sheet; under
360px the drawers' alone (D-450).

## Next wave (not in the first release)

Two-way GitHub state with `not planned` as a stopped idea, GitHub sub-issues, an offline queue, the share target and the app
shortcut, attachments, personal tokens with a CLI and an MCP tool, better similar-idea suggestions, and a note under a converted
message that every member sees.
