# D-500. On a phone a channel's header is its name and one menu, and its composer is the words — amends D-107, D-150, D-181

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2350, part of #2218), from before and after pictures.**
Measured with a channel named *mobil-uygulama*: at 390 px its name read "mobil…", at 360 "m…", beside six finger-sized buttons. The
composer took 186 px of 844, a third of it a formatting row. In a direct message at 360 Send stood past the card's edge.

**What changed.**

1. **How the channel notifies and Add people are in Channel menu** on a narrow window (under 900 px), as its panels and star already
   were. The level is an item that says it, *Notifications: mentions and replies*, and opens one submenu with the three levels and
   the spans of a mute under them. It is the same in a direct message. Changing it takes three taps where it took two.
2. **A channel that tells nothing says so beside its name** there: the 16 px struck-through bell, not a button, named as the bell is
   (*Notifications: nothing until 14:00*). It is drawn only for Nothing or a mute. The name gives way first; the mark is never cut.
3. **A phone's formatting row is behind `Aa`** (720 px and under). It is closed at first and stays as this browser left it, one choice for every composer on the page, kept as
   the Markdown choice is. Its keys work either way. A wider window always draws the row. Where the buttons under the text
   have no line between them, what sends takes a second one, at its end, and none is past the card: with the delivery choice
   narrower than 360 px (a direct message, or a channel as soon as a name is being written, `@b`), and near the length
   limit, its count showing, up to 390 px.
4. **A phone's delivery choice is its glyph alone**: a flag for Standard, as the plane is Send's beside it. Important and Urgent keep
   their bells, each on its filled tone, and the button's name says which.
5. **On a touch screen a message's bar is React, Reply and More**; Save and Pin are in More, by name, as they were already.
6. **A reaction is 32 px high on a touch screen, and pressed 44 by 44** in the room between the chips, which is 12 px between lines
   there so that no press meant for one is another's.
7. **A followed row's time keeps the first line's end**, and on a narrow window no line of its names begins with the dot between them.
8. **Everything pressed in the header is 44 by 44** on a narrow window, a short name and *Open questions* without a count too.
9. **A wide window's header too narrow for the name gives up what is used least**, by its own width: under 720 px the topic
   goes and Files, Pinned, Incident and Add people move into the menu a phone's header has (at 640 the English head still
   ran past the window). The views keep
   their words and stand where Open questions has them: there the side after them is two controls wide on both
   screens (the menu and the bell), the bell's room held where none stands, and the name takes the rest; so the track
   moves as the window crosses that width, and not between the two screens. The menu repeats neither the star nor the
   bell, which stay on the head. Beside a panel or a thread the views are a glyph and the name has
   their room, so the buttons move only under 360 px, where none fits: a window of 1200 and up is as it was. Since #3166 a
   panel stands beside only where the conversation keeps 360 px or more, and under that lies over the head too (D-122).

**Rejected.** The bell and Add people inside the channel's details, as first planned: the level stood below the fold of a long
dialog, and a direct message has no details. A submenu inside the submenu for muting, as the wide bell's: a third menu over two on a
phone. Colour alone for the muted channel or the delivery.

**Known limits.** A name longer than about twenty letters is still cut on a phone. A window from 721 to 899 px has the menu, and the
formatting row too.

**Cost of reversing.** `channel-header.tsx`, `panel-controls.tsx`, `notification-level-menu.tsx`, the composer's `Aa`, `priority.tsx`,
`reactions.tsx` and `message-actions.tsx`; nothing is stored but the row's choice in the browser.
