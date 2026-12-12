# D-393. The item picker writes the id and the key, opened by a key, # or /item; a key is found by its start

**Decided (the owner, 2026-12-11).** D-391 recorded the grammar and the API of item references and built the chip (its pull
request 2a). How a person writes one was left to the approved design (archive `2026-12-10/item-refs-v1-231142.html`), with
open questions the owner then answered: a key's start is searched too (`WEB-1` offers WEB-12); the comment box, a plain
textarea, offers no picker for now (option c); a pasted item link becomes a chip; `/item` is a chat command; the `#` that
costs a chord on a Turkish keyboard (Option+3, AltGr+3) needs no other shortcut, since a key and `/item` open the picker
without it; a refusal at send (`409 REFERENCED_ITEM_BUSY`) is a button to send again, not a silent resend.

**What changed.**

- **Where it opens.** In the formatted editor (chat's composer and an item's description, D-384) and in chat's Markdown
  field: a `#` at the start or after a space, then the words up to the caret (no space; `#` and a space is still a heading);
  a word shaped like a key's start, in capitals (`WEB-`, `WEB-12`); `/item` and its words at the start of a message. Never in
  code. One pure reading of the text before the caret, shared by both editors (`content/references/reference-trigger.ts`).
  A key's start typed bare is a search for keys alone and opens only when a key starts so, so a word such as `UTF-8` stays a
  word and Enter still sends it. It never converts on its own: a key typed and left stays words (D-391 refuses autolinking); only Enter, Tab or a press makes
  a reference.
- **What it asks.** `GET …/work-item-reference-candidates?q=`, 120 ms after the last key, a newer answer replacing an older
  one, the last list kept on screen while the next loads. The server now finds a key by its start: the project by
  `(workspace_id, key)`, then its items whose number starts with the digits typed, as one range per length of number on
  `(project_id, number)`, lowest number first, so the whole key is first; no migration. A rare start reads the project's numbers in order until
  its eighth match, at most the 5 000 items a project may hold (D-366). At 5 000 items of one project the
  search answers in a few milliseconds (`references-volume.integration.test.ts` prints the medians and the plan).
- **What it writes.** the reference, the key in brackets and `purlay:item/<id>` as its address, and a space: the key the server answered, escaped by `itemReferenceMarkdown`,
  never the title. An item in no project has no key; its label is the word for an item in the author's language.
- **Who is offered it.** Only where projects runs for the reader (`useRunsIfAny('projects')`) and its routes answer: a guest
  let into chat alone is never asked, nothing opens, and a typed key stays words. Where it is not offered the `/item` command
  is not listed.
- **In the editor** a reference is one unit: one caret step over it, one Backspace or Delete for all of it, drawn live as the
  chip is (D-391) but as no link. A copy puts the stored grammar in `text/plain` and the label alone in `text/html`; a paste of
  that grammar, or of an item's address in this workspace that the author may see, becomes a chip, with the key the server
  answered as its label. Anything else stays words or a link.
- **Comments** offer no picker: a reference pasted into one is kept as written and drawn as a chip (D-391).
- **At send.** More than `ITEM_REFERENCES_PER_TEXT_MAX` references is refused before sending. A message the server refuses for
  its references (`400 VALIDATION_FAILED` on the words, `409 REFERENCED_ITEM_BUSY`) comes back into an empty composer with
  the reason under it; a 400 names the keys the author can no longer refer to, a 409 has Send again.

**Rejected.**

- **A shortcut for the picker (⌘⇧K):** a key and `/item` already open it on any keyboard; one more chord to learn is not worth
  its place in the key list.
- **The picker in the comment box (options a, b):** moving comments to the formatted editor is its own change, and writing the
  address as words in a textarea shows a person the grammar they are never meant to type.
- **A silent resend of a 409:** the person sees what happened and decides; a second refusal would otherwise be a surprise.
- **Searching a key's start as text (`number::text like '1%'`):** it cannot use the index; the ranges read it in order and stop
  at the eighth.

**Cost of reversing.** The search's key start is one function in `references.ts`; the picker and its triggers are the
composer's and the description's, removable without touching stored text, since every reference written is the D-391 grammar.
