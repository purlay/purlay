# D-460. Chat turns a message into an idea through a port projects provides — builds on D-450, D-291, D-283

**Decided (the coordinator for the owner, 2026-12-22).** Fikirler's "Fikre dönüştür" (D-450 §3, plan PR 9) needs one question
answered before a message's id is stored: may this person read this message? Only chat can say. The plan had projects' `POST
/ideas` accept `source: 'chat'` and ask a chat port; that cannot be built. A `chat.*` capability that projects `uses` makes chat
an `optional` partner of projects, and chat already lists projects as its own (`optional: ['projects']`, D-391): mutual optional
partners are a cycle, which the registry refuses at start (`MODULES.md` §9, "one must be the one that knows the other"). Chat is
the one that knows: projects knows nothing of chat (design §6.9).

**What changed.**

1. **Chat owns the door.** `POST /api/messages/:messageId/idea` is chat's route. In one transaction it settles the session,
   finds the message as `requireMessageById` finds it for the caller (one `404 MESSAGE_NOT_FOUND` for a message that is not there,
   is deleted, is in another workspace or in a channel the caller cannot read), mints the caller's context for the message's own
   workspace, and asks the door. Where projects is not run or not granted to the workspace there is no door: `404
   ROUTE_NOT_FOUND`, as projects' own routes answer then. Only then is the body (`IdeaFromMessageRequest`: `id`, `title`) read.
2. **Projects provides `projects.ideas`** (`MessageIdeas`, `platform/ports/message-ideas.ts`): `capture` checks the context was
   minted and is no guest's (`403 FORBIDDEN`), and captures in the caller's transaction (`atomicallyOn`). It stores the message's
   id alone, no key across modules (D-291). The caller vouches for the message; the port says so.
3. **One message, one idea.** A capture from a message looks for the idea the message became after it holds the workspace's
   counter row, where every capture already takes turns, and answers that idea (`200`) whoever made it; the same id again is
   answered first, as any capture's. Two at once make one idea and spend one number. The unique index of `0030`
   (`uq_ideas_source_message`) is the backstop; no migration.
4. **`POST /ideas` keeps refusing a client's `source: 'chat'`** (`400` on `source`): an id that no one checked is never stored.
   The wire's `CaptureIdeaRequest` keeps its chat shape (`origin` reads the same), so nothing a client sends changes.

**Rejected.**

- *Projects asks a chat port* (the plan): the cycle above. Breaking it by letting `startOrder` start mutual optional partners
  would make every port of each module possibly absent during the other's start, for one feature.
- *A core slot chat fills and projects reads*: the same edge, undeclared, which `uses` exists to make visible.
- *The client proves it read the message* (a token from chat): a second mechanism and a secret for what one transaction does.
- *Projects reads chat's tables*: refused by the typed handle (D-271) and by D-250.

**Cost of reversing.** Small: one chat route, one port and its implementation, one endpoint row. A client that already calls the
route would need the old refusal again; the stored rows are ordinary ideas with `source: 'chat'` and stay readable.
