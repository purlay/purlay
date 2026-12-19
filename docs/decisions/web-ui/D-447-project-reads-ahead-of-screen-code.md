# D-447. A project's reads are asked for with its route, and its waiting head draws the places the overview already says — amends D-441

**Decided (the owner, 2026-12-19: the optimization round after v0.17.0).** D-441 left two shifts that depend on what a project is:
a project with saved views lost the line under the views bar that says how a view is made when its views landed, and an empty
project, with no due day and no work, drew a shorter meta line than the head that waited for it. Measured cold at 390 in Turkish
(`layout-shift`, 5 runs, the preview world), the first moved the toolbar and the view 48 px up, 0.0062–0.0317 (0.08 in one run
in English), the second the views bar 64 px up, 0.0146–0.0159; at 1440 the first was 0.0011–0.0111. Both landed at the same
moment, about 430 ms in: the project's three reads (its detail, its snapshot, its saved views) were only asked for once the
project screen's code had come, so the screen always drew its waiting shape first and the reads always moved it.

**What changed.**
- **The project's route asks for its reads** as it is matched, from the module's chunk, while the screen's code is still on
  its way (`useProjectReadAhead`, the sidebar's read ahead of a project reached for, now one hook for both). On a cold load the
  reads land before the screen's code, so the screen draws the project, its views and its head as they are, with no waiting
  shape to move. Measured the same way: every Projects page at most 0.0003, at 1440 and 390, English and Turkish.
- **The waiting head draws the places the overview's row says** (a due day, a stage, any work to show progress of) when that row
  is already read as the head is first drawn, as it is when the project is opened from the Overview or the sidebar. The row is
  read once: one landing while the head waits would move everything under the head, as the project landing would.

**What it does not remove.** The order is not promised. A project whose reads come after the screen's code (a slow network
with the code cached) still draws the waiting shape, and the hint line stands under the views bar while the views are read:
with the views held 600 ms back, a project with views shifts 0.030 at 390 in Turkish, as before. A project opened by its
address before the overview is read draws every place while it waits, as before.

**Rejected.**
- **Reserving the hint's line for every project.** It would leave an empty line under the views bar of every project with
  views of its own, a change to the screen the approved design does not have.
- **Reading the overview's row again while the head waits.** Tried first: the row landed about 460 ms in, under a waiting view,
  and shrank the head then, 0.049 at 390 instead of 0.015 at the project's landing.
- **The project's saved views counted in the overview's row.** A change to the overview's contract and query for a guess the
  read ahead already removes in the usual order.

**Cost of reversing.** Small: the route's effect and the head's row are a few lines each; without them the shifts above return.
