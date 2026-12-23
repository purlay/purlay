# D-490. A toast stands above what is at the window's foot — amends D-322

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2433, part of #2218).** On a phone a toast is as wide
as the window. Projects' lay over the last button of a row's sheet, Chat's over the last two and over all four buttons of the
bar for chosen items, for up to 12 seconds. Each knew a part: Projects' toasts a bar at a desk, Chat's nothing.

**What changed.**

1. **What stands at the foot is said in one place** (`ui/window-foot`). A bar, a panel's foot or a sheet says it with its `ref`;
   its top is measured there, and again as it, its box or the window changes.
2. **Projects' toasts stand 8 over it**, at a desk over a bar as before, and on a phone over a dialog's sheet too. They no longer
   come down from the top of a phone while the bar is shown.
3. **On a phone Chat's toasts do the same.** On a wider window they keep their corner (D-322).
4. **Where both show at once on a phone, Projects' stand over Chat's**; before, one lay on the other.
5. **A stack stops 8 from the window's top.** Under a sheet too tall to leave a toast's height, the toast lies over the sheet's
   head, not its last buttons.

The height is known only once it is drawn, so it reaches the stylesheet as a property: the named exception `toasts-foot` of the
design gate.

**Known limits.** The height is measured in the window `fixed` is placed in. A phone's keyboard that covers the window's foot
covers a sheet and its toast alike, as it did.

**Cost of reversing.** One file, and a `ref` at each bar and sheet.
