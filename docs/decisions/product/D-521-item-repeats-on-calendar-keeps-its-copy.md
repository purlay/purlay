# D-521. An item repeats on the calendar, and keeps a copy of what it makes

**Decided (2026-12-29).** A weekly report, a monthly invoice and a backup to check were made again by hand each time (#2278). The
projects' design left recurring items out of its first release for want of "a scheduler of its own, and the first job beside the daily
line" (§6.22 of the design, 2026-12-02). That reason is gone: projects runs workers of its own in the API today. This records what a
repeat is, on which days it falls, how it is kept and who sets it. The worker that makes the items (below) and the screens came in pull
requests of their own, each held to this.

The maintainer has not yet said a last word on four points, built as recommended, each kept in one place so that another answer
is a small change: the next item comes though the last is still open; every full member may set a repeat; it follows the calendar and
not the day the last one was finished; and the table is made in this release.

**What changed.**

- **A repeat keeps its own copy** of what it makes, in the form an item template has (`ItemTemplateDefinition`, D-516): the item with
  what is under it, people and settings by id, days as days after the day it is made on. A template or an item it was read from can
  change or go, and the repeat does not. What its project no longer has is left out when it is made, by D-516's rules, and said
  where the repeat is read.
- **It may stand under an item** of the project (`parent_id`), which a template cannot. The parent is named with no key: one that is
  done, in the trash, moved or gone never ends the repeat, whose item is then made at the top of the project.
- **How often is one of three shapes** (`ItemRepeatRule`): every so many days; every so many weeks on chosen days of the week; every so
  many months on a day of the month. More shapes can be added without changing what is stored, so a client that is answered a
  `unit` it does not know says only that the item repeats.
- **A day is the workspace's** (D-375). Only calendar days are compared, never hours, so a change of the clocks moves nothing.
- **Every day is counted from the first**, never from the last one made. The 31st is the last day of a shorter month and the 31st
  again after it; 29 February is the 28th in other years. `dayOnOrAfter` and `dayOnOrBefore` answer for the server and for the
  screens alike.
- **A day is made once.** `project_item_repeat_runs` has the repeat and the day as its primary key, written in the transaction that
  makes the items, so two processes at once cannot make a second one. The day stays when its item is deleted for good.
- **After a standstill the newest day missed is made and the others are not**, whatever stopped it: five daily check lists at once help
  nobody, and none at all would lose a month's invoice to one bad night. What fell while a person had it paused is not made.
- **It is the project's work, not its setter's.** It goes on when they leave or are erased; the rows go on naming the anonymised
  account (D-256). It is in the workspace's export, with the days it was made on, and in no person's.
- **Its items are made for its setter and done by nobody.** An item is its setter's (`created_by`; they follow it, and may delete it)
  while they are a full member whose account is neither suspended nor erased, asked under the locks that hold them there; after
  that it is nobody's, and made all the same. The trail, the project's log, a reference and `updated_by` name nobody, for nobody did
  it at midnight. An item that holds others needs its gate when the repeat is set, not again each time (`item-maker.ts`).
- **Any full member sets one**, of an item they may make: one that holds others is its gatekeeper's, as making it is. Who set it, the
  project's lead, and an owner or an admin change, pause and delete it. A guest sees none.
- **The item it is set on is the first one.** That day is written as made with it, so it is not made twice and the item says that it
  repeats; an item belongs to one repeat at the most.
- **The next day is worked out by a person's change, and only when the rhythm changes or a pause ends**: the first day of the rhythm
  from today on, past any day already made. Another rule is counted from today. Another last day alone keeps the day it has, so one
  that was missed is still made up for. A paused repeat says no next day.
- **A person's change clears the last refusal**, so what they mended is tried at once and not an hour later. `updated_at` is moved by
  people alone, and a change names the one it read: the second of two is told.
- **Fifty repeats a project and five hundred a workspace**, counted under the workspace's row.
- **One a later release wrote**, met after a rollback, is in no list and is said by a code of its own (`ITEM_REPEAT_UNREADABLE`); giving
  it a new rule and definition mends it, and it can be deleted.
- **It goes** with its project, with the workspace's purge, or when somebody who may deletes it. The items it made stay.

**Amended (2026-12-29): the worker.** `make:repeats` of projects makes what is due, every minute, in the API's process.

- **One transaction for each repeat and day**: the row of the day, the items, the trail, the notices and the next day, all or none.
  What it read before is compared under the project's row and the repeat's; one that somebody changed meanwhile is the next pass's.
- **At most a hundred of a workspace in one visit**, those never refused first. A pass starts on nothing further once three quarters
  of its deadline have gone, and the next one goes on where it ended (D-289's walk, for every module), so the thousandth workspace
  has its turn on the busiest midnight too.
- **What cannot be made is kept with its reason and tried again** after a wait that doubles from five minutes to an hour. The wait is
  worked out from the day and the last try; no column counts tries. The reasons are the codes of a make's own refusals
  (`PROJECT_ITEMS_LIMIT`, `WORK_ITEMS_LIMIT`, `WIP_LIMIT_REACHED`, `VALIDATION_FAILED`, `ITEM_REPEAT_UNREADABLE`), `BUSY` for one that
  waited too long for what somebody else held, and `ERROR` for what nobody foresaw, which is logged by its ids and counted.
- **It is said once**, by `item_repeat_refused`, to whoever set it, or to the project's lead once they may not act here; again only
  after it was made or changed. It is a line of the inbox and never pushed, nor counted as something that needs the person: a full
  project at midnight is nothing to wake anybody for. The inbox keeps one unread notice of a project to a person, so it speaks for all of
  theirs there that cannot be made: the newest by its title, and how many more (`others`). `BUSY` is said to nobody, and neither
  takes the place of a reason that was kept before it nor has it said again.
- **Whom an item is given to is told that it was made again**, by `work_item_repeated` and not `work_item_assigned`: nobody gave it to them,
  so the words name nobody, and the setter is told of their own too, since they did nothing at midnight.
- **Somebody suspended is left out**, as somebody who left is: an item given by nobody to somebody who cannot sign in would lie unseen.
  A person may still give one to them. The list of repeats says it before (`left`), and the trail of the item afterwards.
- **The trail** has `work_item.created` with no actor, and `repeat`, `day` and, where something was left out, `left`: the kinds of it.

**Amended (2026-12-30): the window.** An item is set to repeat from its own menu (*Repeat…*), and one that repeats says so on its page,
in a line that opens the same window. Nothing else of the project's screens says it yet.

- **The form is a sentence, and is read back as one**: how often, on which days and until when, then the same in words with the next
  three days. A day of the month that some months lack is said with what becomes of it.
- **What is said before a save is what the save gives.** `nextDayOf` works out the next day for the server and for the window, and
  `dueTurn` what a day that has come gives, for the worker and for the window: of several that were missed the newest alone is promised.
  The window is told the last day it was made on (`madeOn`), so a day that was made already is never promised again. The days are the
  workspace's, wherever the browser is.
- **What a person might not expect is said where they decide**: that another rhythm is counted from today and may pass over a day, that
  the copy is kept as it was, whom it is given to, and that the next is made though the last is open. Why it was not made comes with
  what to do about it.
- **Pause, resume and delete are done at once** and leave what is typed as it is. The rhythm and the last day are saved together.
- **Somebody else's change is shown before it is replaced.** A save that touches nothing of theirs goes through; one that would replace
  their rhythm or last day says so, and another press sends it. The rhythm is one field, so nobody's is half of another's.
- **What was begun is kept** when the window is closed by anything but Cancel (D-520).

**Amended (2026-12-30): all of a project's.** *Repeating items…* in the project's menu lists every repeat of it, for every member. One whose
item is finished, moved or deleted could be reached from nowhere else, and it goes on.

- **The copy is replaced as a whole, from an item**, and what goes and comes is shown first. The days stay as they are; the place is the
  new item's. A change of the days that somebody made meanwhile stays and stands in nobody's way; another copy of theirs is shown
  before it is replaced. So is one this person's own press may have made, its answer lost: nothing of a repeat says who changed it, and
  a copy that looks the same is not taken for theirs. What comes is read anew as it is chosen, with everything under it.
- **What the server would refuse is not offered**: no menu on a repeat a member did not set, and no item that holds others to who may not
  make one.
- **An item a repeat made says so** in its activity, and names nobody: the read of an item has `madeByRepeat`, taken from the trail, so it
  stays when the repeat is deleted. A client that does not know it goes on naming the setter. A guest is told neither.
- **The list has no pages**: a project keeps at most fifty.

**Rejected.**

- **Naming a template.** Deleting or changing one would silently change work that comes back, and a member's repeat would hang on what
  only the lead may manage.
- **Copying the last item each time.** What somebody typed into last week's report would come back for ever, and deleting that item
  would end the repeat.
- **Counting from the day the last one was finished.** It suits one person's chores; a team's reports, invoices and reviews follow
  the calendar, and one that is forgotten would stop all after it. It can be one more shape of the rule.
- **A next day worked out from the last one made.** 31 January, 28 February, then 28 March: the rhythm would lose its day at the first
  short month.
- **A scheduled job in place of a worker.** It would run in another process, a server that runs one alone would have none, and a day would
  begin when the job does.
- **Making what is due when somebody opens the project.** No worker at all, and nobody told of a morning's work until somebody looked.
- **Pausing a repeat that could not be made.** One full column on a Monday at midnight would end a team's weekly report until somebody
  notices. The refusal is kept (`refused_at`, `refusal`) and it is tried again.
- **A mark on the item instead of a row for each day.** An item deleted for good would take the mark with it, and the day would be made
  again.

**Cost of reversing.** Both tables are dropped, and every repeat with them; the items they made stay as they are.
