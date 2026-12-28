# D-395. "Mentioned in" is two groups that fail apart, each row a jump to where the item was named, with an excerpt of the words

**Decided (the owner, 2026-12-12).** D-391 built the data and the API of an item's backlinks and D-393 the way a reference is written;
this is the screen that reads them, the third pull request of the package. The approved design (archive `2026-12-10/item-refs-v1`,
"Mentioned in") drew two groups and one open question: the projects list returned no text, so a Projects row had nothing to say
of what was written. The owner answered it with a small additive change: an `excerpt`.

**What changed.**

- **Where.** A section of the item panel after Dependencies and before Activity (`features/projects/item-mentions.tsx`), headed
  "Mentioned in" with no count: there is no total to show and D-391 asks for none.
- **Two groups, two cursors.** "Messages" (chat, `GET …/record-mentions`; asked only where chat runs for the reader) and "In
  Projects" (`GET …/work-items/:id/mentions`: descriptions, comments and finishing reasons). Each loads, pages and fails on its own:
  a failed group is its own alert with Try again and the other stays. The first page is five rows, each Show more reads 25 more of
  that group alone. Empty in both is one sentence that says what to type (the key and `#`, or only comments and descriptions where
  chat is not run).
- **The fixed line.** "Only places you can open are listed." is under the groups in every state, for every reader: it says nothing
  about this item. Rows come only from the two filtered answers; nothing is counted, hinted or drawn as a placeholder for a place
  the reader may not open (a private channel leaves no trace, D-391).
- **A row.** A message: author, channel or "thread in #channel", time (the tooltip has the full time), one line of the message read
  into plain words around the reference, the key set in mono; the whole row is a link that opens the message in its channel or
  thread, scrolled to and marked (D-149). A Projects place: "Comment on" or "Description of", the source's key and title, who
  wrote the reference when the server says, the time, the excerpt; the whole row is one link that opens that item, and for a
  comment scrolls to it and marks it (`&comment=<id>`, dropped from the address once shown; a comment deleted since is no error).
  This replaces the design's "the chip is the action": one target for the row, not two.
- **The excerpt (API, additive, no migration).** `ItemMention.excerpt`: one line of plain text of at most
  `ITEM_MENTION_EXCERPT_MAX` (160) characters around the first reference to the target, ellipsis where cut, on whole characters.
  Built from the stored body, never from a lookup of items: every reference reads as the label its author typed (a description is read as
  Markdown, a comment as plain text), a mentioned person by name only while a member of the workspace (one who left is the bare
  mark), direction marks and zero-width spaces dropped. So it holds no
  item's title and nothing the reader may not read: the text of a description or comment is what any reader of the workspace's
  projects may read already. Chat's rows carry the message as stored and the client reads it into a line as it reads every list
  of messages (`excerptOf`, then the same cut, `excerptAround` in `@purlay/markdown`).
  *Amended 2026-12-28 (#2352):* `excerptOf` sets " · " between a list's items, those of a list inside an item too, wherever a
  message is one line: Search, Saved, Pins, a notification, a mail, an idea's title.
- **Audit follow-ups of D-393 in the same change.** Labels lose zero-width characters; a `400` on a message's words is shown as a
  refusal of references only when an item is left out of the resolve, otherwise it is the feed's own failure with Retry; a mouse
  click on a row of an out-of-date list is held like Enter; the copy test asserts the copied HTML holds no title; the picker's
  photographs wait for a state, not a fixed time.

**Rejected.**

- **A count in the heading, or "some mentions are in places you cannot see"** (the design's rejected variant): even a count says
  the item was talked about somewhere the reader cannot go.
- **The server building the excerpt of a message** (chat's list): the server parses no body for it (D-391); the client has the one
  reading of a body (D-101).
- **Resolving titles in an excerpt** (the source item's title for a reference): a title copied into a line outlives the reader's right
  to see it; the label is what the author typed.
- **All pages at once, or 50 rows open at first:** a panel is not a feed; the list asks five.
- **The chip as the row's only action:** two targets in one row (the chip and the row) and a smaller press area on a phone.

**Open for the owner.** The first page of five rows and 25 more at each Show more (the design's page of 50 was a product number
beside its three rows); the whole row as one link, replacing the design's chip as the only action; the group name "In Projects"
for descriptions, comments and finishing reasons; the "Messages" group hidden where chat is not run rather than drawn empty.

**Cost of reversing.** The section is one component and one line in the panel; the excerpt is one function and one field the
client may ignore. No stored data changes.
