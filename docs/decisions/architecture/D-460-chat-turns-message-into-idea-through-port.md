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

5. **On the web, the same direction.** Chat's message menu names no module: a manifest adds an item with `messageAction`
   (its words, glyph, key and a `load` of the module's own small chunk), read through `messageActionsOf`. What the item leaves
   is the core's, so chat draws it without the module: the note under the message for the person who converted it
   (`modules/message-notes.ts`, kept for the page's life, never sent) and the edit dialog, which the shell draws inside the
   workspace (`modules/module-layer.tsx`) so it outlives the menu, the row and the toast. A guest is offered nothing and the
   chunk is never asked for. The note is the converter's alone; a note every reader sees needs a field chat stores, a later
   wave.

**Amended (the owner, 2026-12-22): a public channel's message alone.** An idea is read by the whole workspace, and a private
channel's or a direct message's words are not. So such a message does not become an idea: chat's route refuses it with `403
IDEA_SOURCE_NOT_PUBLIC` after the door and the guest check, before the body is read, and only to a caller who reads the message
(anyone else has the one `404 MESSAGE_NOT_FOUND`, so the answer says nothing they could not read). On the web the manifest's
`publicChannelsOnly` keeps the item, its `F` and its request off such a message's menu; a channel whose type is not yet known is
taken for one that is not public. A channel's type never changes (`UpdateChannelRequest` has none), so no idea comes from such a message, and `GET
…/ideas?messageId=`, which reads by the message alone, finds none for it. Were a type ever to change, that lookup would have to
ask chat whether the caller reads the message, as the capture does.

**Rejected.**

- *Projects asks a chat port* (the plan): the cycle above. Breaking it by letting `startOrder` start mutual optional partners
  would make every port of each module possibly absent during the other's start, for one feature.
- *A core slot chat fills and projects reads*: the same edge, undeclared, which `uses` exists to make visible.
- *The client proves it read the message* (a token from chat): a second mechanism and a secret for what one transaction does.
- *Projects reads chat's tables*: refused by the typed handle (D-271) and by D-250.

**Cost of reversing.** Small: one chat route, one port and its implementation, one endpoint row. A client that already calls the
route would need the old refusal again; the stored rows are ordinary ideas with `source: 'chat'` and stay readable.
