# D-438. Chat's rail as it was, Projects' places only on a Projects screen — amends D-437

*Amended by D-451: a Projects screen has five places, not four — Overview, My work, No project, **Fikirler** and Search — Fikirler's count drawn for owners and admins only.*

**Decided (the owner, 2026-12-18, after v0.15.0 shipped D-437).** The left menu was to stay as it was, and only a move to
Projects was to bring Projects' own places. D-437 rebuilt the whole rail instead: chat's places went under its door on a
tray, Search and Saved alone, and Inbox and Mentions moved to the rail's foot as places every product shares. In Projects
that left two links to chat's inbox above the person's face, which is what the owner saw and rejected. Chat's rail had
changed too: the order of its places, their ground, its hover, the inbox count's ring and the Tab order.

**What changed.**

1. **One layout, v0.14.0's, on every screen.** The workspace's mark, the doors (Chat, Projects) together with the tint that
   slides between them, a hairline, then **the open module's places** in its manifest's order, the core's Updates where chat
   does not run, and the person at the foot. No tray, no places under a door, no shared foot (`shared` is gone).
2. **Chat is v0.14.0's, place for place.** On a chat screen, and on a core screen (Settings, Updates) where the first door is
   chat's: **Inbox** (with its count), **Search**, **Mentions**, **Saved**, on the rail's ground. The hover is `nav-hover`
   (D-437's `nav-rail-hover` is retired with its pairs), the inbox count's ring is the `border-marker` in the rail's colour,
   each place is its own Tab stop, and a place on a phone is a finger-wide square with no name under it, all as before D-437.
   In a workspace without chat a core screen draws no product's places: its doors, the hairline and Updates, as v0.14.0
   drew it (the owner, 2026-12-18). The rule names no module: a core screen opens the places of the module whose door is
   the core's front door (chat's), and none where no running module's is.
3. **Projects shows Projects' places and nothing of chat's.** On a Projects screen: **Overview**, **My work** and
   **No project** with their counts (D-437's neutral chip, ringed in the rail's colour as the inbox count is) and **Search**,
   which opens the command palette. No Inbox, Mentions, Saved or chat's Search. The Chat door stays: it is the way back.
4. **Kept from D-437:** the one navigation family (the four `work-nav-*` tones stay retired), Projects' sidebar of projects
   alone, and the manifest's `door`, `alsoOn`, `counter`, `railCounts` and `opens: 'palette'`. Not kept: D-437's drawer
   that a door left open. On a phone a door closes the drawer, Chat's included, and focus goes to the page, as v0.14.0 did
   (the owner, 2026-12-18).
5. **Motion, as v0.14.0.** The tint slides between doors as before, and the places change with no motion of their own (the
   owner, 2026-12-18). D-437's 300 ms of ghosts, tray and sliding doors is gone, and so is its fix for a slide turned back
   part way: with no slide, nothing can be part drawn. Focus on a place that leaves with its module goes to that module's
   door.
6. **No inbox count in Projects.** The inbox's count is drawn only on chat's Inbox place. A Projects screen shows it nowhere,
   and a new assignment is seen back in chat (the owner, 2026-12-18).

**Rejected.**
- **D-437's tray kept for Projects alone**: two layouts for one rail, and the left menu would still not be as it was.
- **Chat's places on every screen, as in v0.14.0**: that is the link to chat's inbox in Projects that the owner rejected.
- **Inbox and Mentions kept at the foot**: the same.
- **The places dropping in on a module change, a door keeping the phone's drawer open, Projects' places on a chatless core
  screen**: built and then turned down by the owner (2026-12-18), as changes to the rail as it was.

**Cost of reversing.** Going back to D-437 is `git revert` of this change: the manifest's `shared`, the tray, its motion
and the rail as one Tab stop come back, with their tests and the phone's name exception. Half a day.
