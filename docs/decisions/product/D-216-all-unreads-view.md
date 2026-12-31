# D-216. All unreads: what is new, everywhere, read only as far as it was seen

*Amended by D-282: Catch-up reads only the displayed range, with a join scope and independent thread receipts.*

**Decided (the owner, 2026-10-30).** Fifth of the core features the owner asked for (Slack's "Unreads").

- **One screen** (`/w/:slug/unreads`), reached from a row at the head of the sidebar's lists — there only
  while a channel waits, with no count of its own (D-110) — and from the palette.
- **Which channels**: joined, unread, and not set to tell nothing (D-107: a quiet channel is not asking to
  be caught up on), in the sidebar's order. The state is the channels' cache, so reading one anywhere
  takes it off this screen.
- **What is shown**: each channel's roots after its read position, oldest first — the feed's own `after`
  page (D-8), twenty at a time, with "More in #channel" when more waits; a channel never read shows its
  newest page. Mentions are drawn as the feed draws them.
- **Mark read reads what was shown**, up to its newest root, and no further: nothing the person did not see
  is marked read. Found end to end: a channel whose unread are replies — unread by D-147 although the feed
  is read past them — showed a count and nothing under it; it now says the replies wait in their threads,
  and opens the channel, since a reply is read in its thread.
- **A card keeps what it shows while it is asked again** (#2560): a new message joins it with its answer. The list is kept by
  channel and read position, not by the count: keyed by both, each message was a new list, so the card fell back to its
  loading shape and what was under it moved twice. An answer that fails leaves the messages, says so and offers Retry; one
  that says the channel is closed to the person (403, 404) takes them out of the cache, until an answer brings some again; another read position starts anew. **Mark read** goes by
  the messages drawn, never by the count, which can be ahead of them for a moment.
- **The page keeps its place** when a card above what is read grows or goes, or the page's head gets another height: the screen does it in every
  browser (`held-place.ts`), at once for what the page draws and otherwise after a layout and before it is painted, so that a jump
  made as a card above loads is not moved on by what that card grew, and the browser's own scroll anchoring is off here.
  It was left to the browser where `CSS.supports` knew of it, until WebKit 27.2 once painted the page a message lower on a
  busy machine (#3091). Safari before 27 has none by MDN's data, and the client supports 17.2 on (D-113).
- **A channel is asked for as its card comes near what is in view** (#2619): within half a screen's height, and once. Every
  waiting channel has its card, its name and its count from the start; the rest is a loading shape with room for as many
  messages as wait, so little moves when they come. All were asked for together before, one request each, so the screen opened slower the more there was to catch up on. The browser's
  own find in page finds only what has been drawn. A card near as the page opens is read twice: again once the socket has
  subscribed, since what changed in between is in no frame.
- **What has the focus keeps its place while cards above it load** (#2619), when it is in view; otherwise the first line in
  view does. A browser's own scroll anchoring does not look at the focus, and loses its hold when the shape cut by the top
  edge gives way to its messages. Holding everything ourselves was first not taken, since a place set by the page can get in
  the way of a wheel or a finger; #3091 took it, as a page that jumps under the reader is worse. The page is moved only when
  something above grew or went, never by the person's own scrolling: a wheel in Chromium goes its whole way while messages
  arrive; a finger's momentum on a phone was not tried. Room for the messages alone was not enough, since words wrap and files and replies are not known before.
- **No endpoint was added.**

**Considered and rejected.** Reading the whole channel from here (it would mark read what was not shown);
listing muted channels; a numeric badge on the row (D-110).

**Cost of reversing.** The screen, its row and the rule in `waiting.ts`, a route, a palette entry, a cache
key and the strings.
