# D-478. A person may block another, for the whole server, and the other is never told

**Decided (the owner, 2026-12-23).** A person who is bothered by another has no way to stop reading them: muting a
channel mutes everybody in it (D-107), and deleting a message for oneself (D-103) is one message at a time, for ever. The
App Store's review guideline 1.2 asks an app where people write to each other for a way to block an abusive person. The
owner decided what blocking does; the rest below was decided in building it, and is open to their reversal.

**What changed.**

1. **A private list, for the whole server.** `person_blocks`, chat's own table: whose list it is, who is on it, since when.
   `GET /api/me/blocks`, `PUT` and `DELETE /api/me/blocks/:userId`. Only somebody the caller shares a workspace with can be
   blocked, and a guest only somebody they share a channel with; anybody else is the `404` of an id that does not exist.
   Workspace-independent, because the same person in two workspaces is one person to be bothered by. At most
   `BLOCKS_MAX` people, so the list is bounded and not paged. Nobody else can read it, no administrator either.
2. **Everything is decided when a message is read, and nothing is written over.** Hiding a message (D-103) deletes its
   saves and reminders and reads its notifications, because it is for ever. A block may be lifted, and lifting it brings
   everything back, so a block changes no save, no notification and no position. The two counters of a membership are the
   one stored thing it moves, and they are recounted from the rows both ways.
3. **In a conversation the message keeps its place, without its words; everywhere else it is left out.** In a channel, a
   thread, around a link, a replay and a live frame the blocker gets the message with `blockedSender: true`: its author,
   its time and its place in the thread, with no words, files, mentions or reactions. A client draws a placeholder. In a
   list of finds (search, saved, pins, files, shared links, mentions of a record, open questions, followed threads, the
   inbox, what is unread) it is absent before the page is cut, as a hidden one is. It counts as unread for nobody who
   blocked its author, and tells them nothing: no notice, no push, no mail. A reminder set before the block that falls due
   meanwhile reaches no device, and is in the inbox when the block ends. `deletedAt` is filled on the placeholder with the
   time it was written, so a client older than the flag draws a deleted message and not an empty one; a client that
   knows the flag reads it first.
4. **A direct message of two is closed both ways.** The blocker is told so in as many words, `403 PERSON_BLOCKED`, since it
   is their own act. The other person is answered `403 CONVERSATION_UNAVAILABLE`, *This person cannot receive messages in
   this conversation right now.* That refusal is not a block's: it is what every write to a direct message answers when its
   other person cannot read it, because the account is suspended or erased, or no longer has the workspace. Before this, such
   a message was written to nobody and looked sent. It covers sending, replying, editing, reacting, pinning and scheduling,
   and opening the conversation; a scheduled message that comes due meets it as any refusal (`failureCode`).
   Reading what is there, and taking back one's own message, stay.
5. **A group of three or more goes on** as a channel does: a refusal there would tell the others, and stopping one person's
   words for one reader is what the placeholder does. A blocked person cannot open a *new* conversation with the blocker in
   it, whatever its size.
6. **Told to the blocker's own devices**: `BLOCKS_UPDATED` with the person and whether they are blocked, then
   `CHANNEL_STATE` for each channel whose numbers moved. A client that was away compares `GET /api/me/blocks` with the list
   it kept, and reads again what it holds of the people that differ. The walk of changes (`GET …/changes`) shows
   every message as the caller may read it now, and does not list a block as a change to each message it covers.
7. **A block and a send take turns.** The block writes its row, then locks the person's memberships in the order every other
   writer takes them, then recounts. A send counts its reader after it holds the same lock, and looks at the block again
   there, so a message is either before the block or refused by it.
8. **Administration is not a conversation.** Roles, removal, invitations, assignment and Projects do not look at blocks. What a
   blocked person writes in Projects is shared work and is not hidden.
9. **Erasure.** The list goes with the person whose list it is. Where an erased person is on somebody's list the row stays,
   naming the anonymised account: without it their words would come back to the one who blocked them. A person's export of
   their data holds their list. A workspace's export does not: it is no workspace's.
10. **Discovery.** `capabilities.personBlocking` on `GET /api/client`. The wire contract stays version 1.

**Rejected.**

- *Leaving a blocked person's roots out of the feed as a hidden message is.* The answers of others would stand beside
  nothing, the count of a thread would not match, and a live frame and the next read would disagree.
- *Reusing `hiddenForMe`.* A client keeps it for ever, by its meaning: unblocking could not bring the words back.
- *Accepting the message and showing it to nobody.* It is the quietest answer, and a lie: the writer would wait for an answer
  from somebody who never received it. The owner's design says they cannot write.
- *Answering `USER_NOT_FOUND` or `CHANNEL_NOT_FOUND`.* The person is in the member list and the conversation in the sidebar;
  a refusal that contradicts the screen says more than one that does not.
- *A code used for blocks alone, however vague.* The code is public, so it would be the word *blocked* spelled another way.
- *Hiding the answer in the client.* Every client would have to do it, on every read, and the words would still be sent.
- *Stamping every message of the person as changed, or keeping a row of each lifted block, for the walk of changes.* The first
  is a write per message ever sent; the second keeps what the person took back.

**What it cannot hide.** Somebody who was answered yesterday and is refused today, while the other person is plainly
online, may guess. A second account in the same conversation would settle it. Nothing the server says confirms it.

**Cost of reversing.** Dropping one table and the predicate `notHiddenBy` carries. No message was changed.
