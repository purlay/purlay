# D-394. A Board card in three densities kept with the view, with quick actions and its title, due day and assignee changed in place

*Amended by D-418: a card shows every priority but none as its badge (Medium and Low too), and its estimate in its foot under a new `estimate` field.*

*Amended by D-436: the List reads the view's density too, with comfortable 40 px as the default; the device setting stays for the Overview alone.*

**Decided (the owner, 2026-12-10, approving the Board design v1, variant A, its card anatomy, densities and quick actions; the
names of the densities, the contract field and the rest are the builder's choices within it).** The Board's card was one
height with a 16px inside, its density the device's (`purlay.projects.density`, shared with the List and the Overview), its
fields in a Fields button of their own, and every change of it a trip to the item panel.

**What changed.**

1. **Three densities, kept with the view.** `compact`, `comfortable` (the default) and `spacious`: the design's Compact,
   Default and Comfortable under the words the product already uses for its tables, so its "Comfortable" is our `spacious`.
   Compact is one line of title at 13/20 inside 8 by 12, comfortable two lines at 14/20 inside 12, spacious two lines at 16/24
   inside 16 with what the card is in. A saved view keeps it in its definition as `density`, an optional field added to
   version 1 (`SAVED_VIEW_DENSITIES`), as `filter.blocked` was: no migration, the definition is JSONB, and a view saved before
   it reads as comfortable. The address carries it as `density=` over a view, as `sort=` is, comfortable left out. The Board no
   longer reads the device's density; the List and the Overview still do.
2. **One fixed height per density in a windowed column** (`size-card-row-compact` 88, `size-card-row` 156,
   `size-card-row-spacious` 212: the fullest card and the gap under it). The card's hairline is a ring that takes no room, so
   each height is its lines and its air on the 4px grid. In a window a refusal takes the foot's facts' place rather than a
   line of its own.
3. **The anatomy.** Its key; its title; a row of badges (its priority when high or urgent, Blocked, Blocks), which compact
   folds into its foot as marks (the priority's bars, Blocked's lock and Blocks' arrow with their counts), its foot one line; a foot of its due day (late a red badge, today amber, within three days its weekday, later
   its day, a finished item's only a day), its sub-items done with a 32px bar (green when all are done), its comments and its
   face. 8px round inside the column's 16 and its 8 of padding; the columns 12 apart in every density.
4. **Card options** holds the view's density and fields (the Board's Fields button is gone; on a phone this is now the way
   to them), then the colour of a card's edge, the person's own on this device. Each section says which it is.
5. **Quick actions** at a card's top right on hover and focus, always on a touch screen: Assign to me, Change due date, Open
   and the card's menu; who may not change the item has Open and the menu; on a phone the menu alone, which holds the same.
   The quick buttons and the due day's and the face's pickers are drawn only for the card under the pointer, pressed or
   focused: mounted on every card they doubled the Board's first switch at 4× CPU (5 000 items: 344 ms against main's 181;
   drawn for one card, 179).
6. **Changes in place**, for whoever may change the item: F2 or a double click puts the title in a field (Enter keeps it,
   Escape leaves it, a blank or unchanged one is no change); the due day opens the day picker; the face, or an empty one,
   opens the person picker. Each is shown at once and said with Undo once the server takes it; by person, an assignment moves
   the card's column as a drop does, the focus with it. The server's write rule (D-371) refuses a guest and an archived
   project as before. The due day and the face are not tab stops: the card is the board's one stop, and D, I, F2 and its
   menu reach the same. A double click's first click opens the panel, as any click on a card does; the rename follows it,
   with no delay put on every click to tell the two apart.
7. **Quick add** at a column's top from its head's Add item, at its foot from the column's own; Enter keeps the line open for
   the next title, Escape lets it go. The item lands where the view's order puts it: the create takes no place.
8. **Turkish** says *Sütunu daralt* and *Sütunu genişlet* for a column folded and opened.

**Across a deploy.** A tab opened before this release cannot read a view saved with a density (its definition takes no field
it does not know): it opens that view as a standard one and keeps it out of its writes until it is reloaded, as with any
later definition (D-377). Nothing is lost.

**Rejected.** The design's word Default for the middle density: the product's tables already say Comfortable for it.
Keeping the device's density as the Board's fallback: two sources for one choice, where a view saved compact and a device set
compact could not be told apart. A top quick add that places its card first: the create has no place, and a second write to
reorder could fail alone; it waits for a place on the create.

**Cost of reversing.** Take `density` back out of the web's view state and the Board back to the device's density; the
optional definition field can stay unread. The tokens `size-card-row-spacious` and `text-card-title-spacious` go with it.
