# D-529. An item's menu is seen whole where the window has the height, and holds the copies under one entry — amends D-524

**Decided (the builder's choice within the owner's full authority for #2374, 2026-12-30, #2929).** An item's menu grew to 17 entries for a
lead (572 px), and to 22 on a Board card with five statuses (769 px). Radix keeps a menu above or below what it opens from and cuts it to
that side's room, so one opened at the middle of a 1440×900 window showed 446 px of it, scrolled, and had Delete out of sight while half of the window
was free. At 1280×720 it was 430 px. Nothing said that there was more.

**What changed.**

- **Too long for the room above and below, the menu goes beside what it opens from** and moves up or down until it is whole
  (`parts/menu-beside.ts`), as a Mac's and Windows' own menus do: to the right of the pointer, to the left of a ⋯ button, on the other side
  where the window ends. Shift+F10 on a List row as wide as the page has it over the row's start. One that fits above or below is where
  it was, and is measured and drawn once.
- **Never over the button that opened it.** A mouse opens a menu at the press, and the same press let go over an entry chooses it. Where
  there is no room on either side of a button, the menu stays above or below it.
- **Copy ID, Copy link, Copy branch name and Copy as Markdown stand under one entry, Copy**, by the same words. The card's menu is then
  673 px, which 1280×720 holds; with the four in a row it would not be. Copy link stays one press away on the List's row and
  in the panel's head, and ⌘K lists all four as before. Two copies or fewer (rows chosen, an item in no project) are listed.
- **On a phone the four are listed**: there is no room for a menu beside a menu, and a finger has no hover.
- **Where no window holds it** (a card with eight columns at 1280×720, a card's on a phone) each edge with more past it has the sign a chat
  message's menu has (D-466).

**Rejected.**

- **The menu always beside the pointer.** Under or above it, where it fits, is where people have had it.
- **Moving the menu only, with the copies in a row.** It is enough for the List at 720 px, not for the Board.
- **Copy ID and Copy link in the menu, the two others in a submenu.** It saves one row, and splits one question over two places.
- **Lower rows**, or statuses in a submenu. The first is a smaller target for everybody; the second takes a card's daily move a level deeper.

**Cost of reversing.** `menu-beside.ts` and the `besideWhereLong` prop go, and the `copy` mark of the four actions. Nothing is stored or sent.
