# D-563. Rows of every project are chosen together, and the bar says what some of them do not take — extends D-511, D-550

**Decided (2027-01-01: the builder's choice, issue #2386).** The Overview's Items lists the items of every project, a page at a
time (D-550). Its rows are now chosen as a project List's are, for the same bar (D-511). Two things a project List never met
needed a rule: the chosen items have different projects, and not every item of the list is read.

**The projects differ.**

- **One act is one run.** The server takes items of any project in one request and judges each by itself, so there is one
  request for up to five hundred, one toast and one Undo, whatever their projects.
- **What means the same in every project is offered for all**: Mark done (each to its own project's first done status), assignee,
  priority, due date, estimate (#2939), Delete.
- **Status is offered where all of them are of one project.** Statuses are a project's own; matching them by name would change
  an item to what nobody chose. Otherwise it stays in its place, off, and says why. So does any action that none of the chosen
  takes: hidden, the person would look for it.
- **Where only some of them do not take a change, the others get it** and those are named with why: an item of an archived
  project, a delete of an item somebody else made. They are not sent, as the answer is known, and they stay chosen.
  A chosen sub-item of an item that stays is deleted by itself, as the server judges it (D-511).
- **Move, labels and a project's own fields are not offered here**: each means something in one project alone. The project's own
  List has them.

**"All" is what is read.** The head's box and Ctrl or ⌘ A choose every row read so far, and never a row the person could not have
seen. While there is more, the box's name has the number, and choosing them says that the rest are not among them. Reading
every page first was left out: it is an unbounded read for one key press, and would let a person change thousands of items
they never saw.

**A row's keys and menu are a List row's** (D-417, D-531), from the same list of actions and the same runs as the bar: on the
rows chosen where the row is one of several chosen, else on that row alone, which leaves the choice as it is. The menu has
Open, Assign to me, Change due date, the copies and Delete. Move, duplicate, repeat, reminders and templates are the project's
own screen's and are left out. A held finger on a phone keeps choosing the row, as on the List (D-415, D-417): the bar is the
phone's way to the actions.

**A guest** has no boxes here, as on a project's List (D-556).

**Cost of reversing.** The bar is one file (`all-items/all-items-bar.tsx`) over the runs every list shares.
