# D-514. A change of a project's fields reaches open screens, as a hint to read again

**Decided (the maintainer, 2026-12-28).** Projects sent nothing over the socket: another person's open List, Board or panel showed
a field or an option made, renamed, ordered or deleted only once their window took the focus again, and an open editor offered an
option that was gone (#2503).

**What changed.**

- **One frame,** `PROJECT_CHANGED { workspaceId, projectId, what }`, after each committed write of a project's fields and
  options. `what` is the server's word on how much moved: `values` where the write changed items' values (a field or an
  option deleted; nothing else does), `fields` otherwise. It carries no content.
- **Who is told:** every member of the workspace who reaches projects, and a guest whose access is live and names projects, each on
  their own `user:` topic, the writer included (their other tabs). Read in the write's transaction. A project has no narrower
  audience than that, so the frame tells nobody of a project they may not see. Each socket is asked again as the frame is written,
  by the gate every frame of a workspace passes (its sign-in policy, a company sign-in's one workspace, a guest's modules: for
  this frame projects, not chat).
- **Under a sign-in policy** a session is judged as for every other frame of a workspace (its age, the second step, a
  suspended account, an admission ended or run out), and those waiting are asked together: one snapshot, up to 100 sessions,
  a number of statements that does not grow with them (`readAdmittedSessions`). Asked session by session, 500 open screens
  had writes refused, sockets closed to read again and `/api/me` seconds late. A session that is not admitted is told so,
  as for any frame, and nothing of the project. The frame says `readWithinMs` 5 000, and a client spreads the reads that
  follow over that long instead of two seconds: a read there asks more of the database, and in CI (500 screens, 20 changes)
  one machine of six had 7 % of the reads refused at two seconds, none of twelve at five.
- **Waiting and age.** One read at a time for a workspace and module. Nobody waits longer than one delivery may take
  (3 s, `FRAME_DELIVERY_MS`) from when they asked, however many are ahead; who has given up is not asked, and a read that
  fails refuses those behind it, who reconnect and read again. An answer is read once for up to 100 sessions, so it can be
  up to 3 s old when the frame leaves: a member removed, a session ended or a policy tightened in that time can still be
  given one frame, which asking each session alone would have refused. The frame carries no content, and the read it
  leads to is judged anew. A last look before sending would cost a statement a session, which is what was taken out.
- **Where a company sign-in is in force, and no policy beside it,** the frame is told as anywhere else (#2796), and says the
  same `readWithinMs`. A company session hears of its own workspace and of no other, and is judged with the rest of its
  hundred: its proof, its membership and its own row. Who was removed, whose connection was closed or whose company
  session ended before the delivery asks is told nothing of the project. A session of the product itself is not read again
  by the delivery, here or elsewhere: signing out and every other way of ending it closes its socket at once, and one whose
  row alone is deleted from the database still hears until its socket closes. **Once the delivery has asked, a session withdrawn after it can
  still be given that one frame, without content**, as said above; none where the person signed out, for the end of a session
  goes ahead of a frame that waits. It was not live before because the proof was planned anew three times in every request; a
  request now asks it once and once more in its guard, each planned in a quarter of the time or less (D-309). Measured twice
  on each of six machines, as below but within five seconds: no write refused, 1,439 to 1,461 reads, none refused, the last
  screen right 4.6 s after the last change, `/api/me` p50 6 to 9 ms against 5 to 7 without the frame. On the server before
  that proof was made cheap the same change had some 3,000 of 5,600 reads refused and the last screen right after a minute.
- **Where a policy stands beside a company sign-in, nobody is told,** as before, and a screen reads when it did. There a
  request asks the proof a third time, for the policy, and some 18 statements where 8 do without one. The bound is `/api/me`
  p50 at most twice what it is without the frame, on every run of six machines: spread over five seconds, three machines
  went past it, up to 3.5 times; over ten, one run of twelve did (13 ms against 6), all else within its bound. **A workspace
  that has a company sign-in and has ever had a policy is not told, for good, though the policy is off now:** a
  reload shows what has changed by then and starts nothing, and a policy is known by the access epoch, which only rises. #2848 is to end both.
- **The policy asks the proof for itself, last, and is not given the session's earlier answer,** though that would take the
  third ask away. A connection closed after the membership's guard has answered and before the policy reads is refused today
  (403); with the earlier answer it would be let in. A test holds it, for a removed person and an ended session too.
- Chat's frames are asked session by session still (#2763).
- **Measured** with 500 screens already open and quiet and 20 changes in ten seconds: no write refused, three reads a screen,
  none refused, the last screen right 2 s after the last change. While 500 screens open at the same moment, what their opening
  tells everyone is still on its way: the last screen is then right after 30 to 49 s, and up to 21 % of reads were refused.
- **Nothing for nothing:** a write that is refused, and one that leaves the fields as they were (a make sent again with the same
  id, a save of what already stands), tell nobody.
- **A client reads only what moved.** On `fields`, the definitions alone (`GET …/projects/:projectId/fields`, the
  snapshot's own projection and gate) and puts them into the snapshot it holds, each value found by its field's and option's
  id; on `values`, the items. A read of the items on its way is followed by another instead, a later answer is never put
  under an earlier one, and definitions that cannot be had alone are read with the items. The project itself is read again
  with its items only (a change of the definitions says nothing else of it than how many fields it has), and every project held, items and all, each time the socket opens, as a frame told while it was down is lost.
- **The definitions say nothing of the items.** Putting them into the held snapshot leaves its age, its stale mark and its
  last failure as they were, and an answer asked for before the items were last written is asked for anew. A failure that may
  pass is waited out, never sooner than the server asks, rather than answered with a read of the items.
- **The person's own write of a field** drops a read of the definitions on its way, asked before it, and asks anew.
- **Spread and paced.** The first read begins after a random wait of up to two seconds, one wait a project, so those told at
  once do not ask at once. While changes go on, the next waits until five seconds have passed since the last, and the last
  change is always read; a tab out of sight reads when it is seen, and leaves the items to the read the window's return makes of them.
- **Not under the person's own save.** A read begun before a save is answered would put the old words back over it, and a save
  cancels the read on its way. So nothing of the items is read or put while one is under way, and it is read once when the
  last one ends.
- **The core carries the event,** as it carries `INBOX_UPDATED` for a module. A module a workspace is granted declares no event of
  its own, since the socket closes per process and not per workspace (D-289); this one is sent only by a write that has just passed
  the grant, and holds nothing open for a withdrawal to close.

**Rejected.**

- **The changed field in the frame.** A client would patch what it holds from it, and two frames out of order would leave it
  wrong.
- **Reading the items on every frame.** Every reader of a large project asked for all of it at once for a renamed field.
- **A topic for each project** that open screens subscribe to. It tells fewer sockets, and asks for a subscription, its refusal and
  its closing as access changes. Field writes are rare.
- **Making projects a module that is always granted,** to list the event in its manifest.
- **Gathering frames on the server,** one a project a burst. Field writes come one at a time, and each client already takes
  those told within its wait as one; it is for when items are told (#2385).
**Cost of reversing.** Nothing is stored. An older client ignores an event it does not know (D-82).
