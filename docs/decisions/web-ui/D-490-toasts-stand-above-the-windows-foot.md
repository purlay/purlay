# D-490. A toast stands above what is at the window's foot — amends D-322

*Amended by D-541: at a desk too both stacks stand in the page’s middle, over the composer.*

*Amended by D-494: on a phone Chat's composer, or what a channel has in its place, stands at the foot too, and a bar under a dialog does not.*

**Decided 2026-12-23, under the owner's mandate for the v0.20 chat work (#2433, part of #2218).** On a phone a toast is as wide
as the window. Projects' lay over the last button of a row's sheet, Chat's over the last two and over all four buttons of the
bar for chosen items, for up to 12 seconds. Each knew a part: Projects' toasts a bar at a desk, Chat's nothing.

**What changed.**

1. **What stands at the foot is said in one place** (`ui/window-foot`). A bar, a panel's foot or a sheet says it with its `ref`;
   its top is measured there, and again as it, its box or the window changes.
2. **Projects' toasts stand 8 over it**, at a desk over a bar as before, and on a phone over a dialog's sheet too. They no longer
   come down from the top of a phone while the bar is shown.
3. **On a phone Chat's toasts do the same.** On a wider window they keep their corner (D-322).
4. **Where both show at once on a phone, Projects' stand over Chat's**, 8 apart, beside a tall sheet too; before, one lay on the
   other.
5. **A sheet that leaves less than 240 over it has the toasts over its row of buttons** (`SHEET_BUTTONS`), not over its head,
   where they covered the title being written in New item. Buttons that scroll with the sheet are followed; while they are out
   of view the toasts stand at the window's foot.
6. **What has the focus is never under a toast**, nor behind the buttons while one is shown. On a phone the sheet slides until the field, or the caret's line, is 8 over
   the toasts, and moves its buttons off where it has nothing left to slide by. It slides once for each focus and
   once for each toast that comes or grows. The person's own scrolling is not answered, though the toasts move with the buttons
   as it goes; nor is a toast that leaves another behind. At a desk nothing slides.
7. **A stack stops 8 from the window's top.**

The height is known only once it is drawn, so it reaches the stylesheet as a property: the named exception `toasts-foot` of the
design gate. The 240 a sheet is measured against is `toasts-room`.

**Known limits.** In a window too low for the buttons and both toasts (some 360 high), the two toasts lie on each other. The
height is measured in the window `fixed` is placed in. A phone's keyboard that covers the window's foot
covers a sheet and its toast alike, as it did.

**Cost of reversing.** One file, a `ref` at each bar and sheet, and a mark on its buttons and on each toast.
