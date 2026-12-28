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
- **The page keeps its place** when a card above what is read grows or goes: the browser's scroll anchoring does it, and
  where `CSS.supports` says there is none, the screen (`held-place.ts`). By MDN's data Safari has it since 27, and the
  client supports 17.2 on (D-113). Tried in WebKit 27.2, which has it, and in both engines with it turned off; no Safari
  without it was tried.
- **A channel is asked for as its card comes near what is in view** (#2619): within half a screen's height, and once. Every
  waiting channel has its card, its name and its count from the start; the rest is a loading shape with room for as many
  messages as wait, so little moves when they come. All were asked for together before, one request each, so the screen opened slower the more there was to catch up on. The browser's
  own find in page finds only what has been drawn. A card near as the page opens is read twice: again once the socket has
  subscribed, since what changed in between is in no frame.
- **What has the focus keeps its place while cards above it load** (#2619), when it is in view; otherwise the first line in
  view does. A browser's own scroll anchoring does not look at the focus, and loses its hold when the shape cut by the top
  edge gives way to its messages: for those two the screen holds the place and the browser's is off, otherwise it is left to
  the browser, which does not get in the way of a wheel or a finger. Holding everything ourselves was weighed and not taken
  for that reason; room for the messages alone was not enough, since words wrap and files and replies are not known before.
- **No endpoint was added.**

**Considered and rejected.** Reading the whole channel from here (it would mark read what was not shown);
listing muted channels; a numeric badge on the row (D-110).

**Cost of reversing.** The screen, its row and the rule in `waiting.ts`, a route, a palette entry, a cache
key and the strings.
