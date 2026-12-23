# D-480. A workspace keeps a list of forbidden words, and refuses what holds one

**Decided (the owner, 2026-12-23).** The App Store's review guideline 1.2 asks an app where people write to each other for a
method of filtering objectionable material. The owner decided that an administrator keeps a list, that it is empty at first with
a starter list on offer, that a message or an edit with a word of it is refused with a code a client can explain, and how a word
is matched. The rest below was decided in building it, and is open to their reversal.

**What changed.**

1. **The list is a workspace's**, kept by its owners and admins at `/api/workspaces/:workspaceId/forbidden-words` and in Settings →
   General. `workspaces.forbidden_words` holds up to `FORBIDDEN_WORDS_MAX` entries as they were spelled; an entry may be a phrase. A
   change is what to add and what to take off, so two people changing it at once both have their way. A member cannot read it; whoever
   is refused is told the one word.
2. **Refused, not hidden or starred.** `400 FORBIDDEN_WORD` with the field and the list's word. Nothing is stored and nobody is told; the
   words tried are in no log and on no trail. The writer keeps their text and changes it.
3. **What is held to it**: a message, in a direct message too, sent, edited or scheduled, and a scheduled one again when it is
   due; a channel's name and topic, made or changed. These are what a person writes for others in the conversation, and what
   everybody sees who looks at the list of channels.
4. **What is not, and why.** *A person's own name and profile* belong to the account, for every workspace it is in, and one
   workspace's list cannot decide it. *Projects* (items, comments, ideas) quote what
   customers, logs and code say, and an admin can already change or delete them; the check is open to every module, so adding it is a line. *What an
   integration posts* (a webhook, a feed) has no person to tell, and a refused delivery would be lost. *Names of
   files*, *titles of bookmarks and incidents* are short, seen by the channel alone, and deletable.
   *What was written before* stays: a list is a rule from now on, and rewriting history is what D-103 refuses.
5. **A match is a whole word** (`platform/forbidden-words.ts`), so *assessment* is not *ass*. That has a cost in Turkish: a
   suffixed form is another word and is listed for itself. Case never matters. Look-alike letters of Cyrillic
   and Greek, styled and decorated letters, invisible characters, digits and signs for letters, a letter held down, letters
   spelled out one by one with one sign between them, and Markdown's marks inside a word are seen through. A run that is mostly digits is a number.
6. **Turkish is read as Turkish.** `İ` is `i`, and `ı` is another letter; so are `ç ğ ö ş ü` beside their plain letters, because *göt* and
   *got* are different words. A bare capital `I` may be either, since a keyboard without Turkish letters writes both with it: *PISLIK* is
   caught for *pislik*, and an English *I* can stand for `ı`. Whoever wants the plain spelling refused as well lists it; the starter
   list does, where it is no other word.
7. **The cost is the text's length, not the list's.** The words of a text are looked up by a key, and only what the key finds is
   compared. The list is read by the statement that writes the message. A full list over the longest message, written to be
   slow, is held under half a second by a test and is a few milliseconds in ordinary use.
8. **On the trail**, `workspace.forbidden_words_changed` says how many were added and taken off, never which. No export holds the list.
9. **Discovery.** `capabilities.forbiddenWords` on `GET /api/client`. The wire contract stays version 1.

**Rejected.**

- *One list for the server.* Its administrator may know none of the workspaces, and a word that is an insult in one is a
  product's name in another. On a server with one workspace the two are the same.
- *A list that is on from the start.* It would refuse messages of people who asked for nothing, by words we chose.
- *Matching a part of a word, or word stems.* It refuses *Massachusetts* and *classic*, and a refusal nobody understands is worse than a miss.
- *Accepting the message and starring the word.* What somebody said would be changed under their name, and search, edits and exports
  would each have to say which text is theirs.
- *Holding it for an administrator's approval.* A chat that waits is no chat; what gets past the list an admin deletes.
- *Checking in the client alone, or giving it the list.* A client can be changed, and the list would be readable by everybody it is meant for.
- *A service that classifies text.* It would send private messages to another company.

**What it does not do.** It reads no picture and no file, and a word written in a way nobody thought of passes.

**Cost of reversing.** Dropping the column, the two routes and the check. No message was changed, so none has to be repaired.
