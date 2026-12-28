# D-514. A change of a project's fields reaches open screens, as a hint to read again

**Decided (the maintainer, 2026-12-28).** Projects sent nothing over the socket: another person's open List, Board or panel showed
a field or an option made, renamed, ordered or deleted only once their window took the focus again, and an open editor offered an
option that was gone (#2503).

**What changed.**

- **One frame,** `PROJECT_CHANGED { workspaceId, projectId }`, after each committed write of a project's fields and options. It
  carries neither what changed nor why, so it serves a later change of a project's items as it is.
- **Who is told:** every member of the workspace who reaches projects, and a guest whose access is live and names projects, each on
  their own `user:` topic, the writer included (their other tabs). Read in the write's transaction. A project has no narrower
  audience than that, so the frame tells nobody of a project they may not see. Each socket is asked again as the frame is written,
  by the gate every frame of a workspace passes (its sign-in policy, a company sign-in's one workspace, a guest's modules: for
  this frame projects, not chat).
- **Nothing for nothing:** a write that is refused, and a make sent again with the same id, tell nobody.
- **A client reads again** the project's items and the project, where it holds them, and nothing else; and every project it holds
  each time its socket opens, as a frame told while it was down is lost. Nothing is patched from the frame.
- **Not under the person's own save.** A read begun before a save is answered would put the old words back over it, and a save
  cancels the read on its way. So the items are not read while one is under way, and are read once when the last one ends.
- **The core carries the event,** as it carries `INBOX_UPDATED` for a module. A module a workspace is granted declares no event of
  its own, since the socket closes per process and not per workspace (D-289); this one is sent only by a write that has just passed
  the grant, and holds nothing open for a withdrawal to close.

**Rejected.**

- **The changed field in the frame.** A client would patch what it holds, and two frames out of order would leave it wrong; values
  are keyed by a field's and an option's place, so every delete and reorder reads again anyway.
- **A topic for each project** that open screens subscribe to. It tells fewer sockets, and asks for a subscription, its refusal and
  its closing as access changes. Field writes are rare.
- **Making projects a module that is always granted,** to list the event in its manifest.
- **Gathering frames,** one a project a burst. Field writes come one at a time; it is for when items are told (#2385).

**Cost of reversing.** Nothing is stored. An older client ignores an event it does not know (D-82).
