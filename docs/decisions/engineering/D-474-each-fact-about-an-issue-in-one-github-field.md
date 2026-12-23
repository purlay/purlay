# D-474. Each fact about an issue is in one GitHub field, and the board is the organization's — amends D-32, D-313, D-74

**Decided by the owner, 2026-12-23** (#2294). Project management moves to GitHub's own fields. What an issue is, waits on and
belongs to was written in its text and its labels, where our scripts parsed it and GitHub could not filter, sort or check it.

| Fact | Its one place |
|---|---|
| What kind it is | the issue's type |
| How urgent | the organization's Priority field |
| How big | the organization's Effort field; CONTRIBUTING §7 says how long each value is |
| Which version | the milestone, titled as the release's tag (`v0.20.0`) |
| What it is part of | the parent issue |
| What it waits on | GitHub's "blocked by" links |
| How far it is | derived, as in D-313, and written to the board's Status; nobody moves a card |
| What it is about | one to three labels of one word |

Which types, priorities and efforts there are, and what every issue must have, is in `scripts/board-rules.ts`; which labels there
are is in `scripts/issue-labels.ts`. `issues:check`, `claim`, `queue`, `check:pr` and `release` read them there, and no document lists them
again. The issue forms offer the labels, and a test holds them to the set.

The `> **Epic**` line, the `**Blocked by** #n` line and the `bug` label are read by nothing any more. The board is
https://github.com/orgs/purlay/projects/1.

**Every issue is in a version** (the owner, the same day): a milestone that is none, as "v0.x later" was, is a place where work is
put to be forgotten, so it is as good as none. **Every issue has a Priority and an Effort, an epic too**, and neither is ever a
label: a label would be a second place that can disagree with the field. `bun run queue` puts the smaller of two equally urgent issues first, so what can
be finished soon is not kept waiting by what cannot. `bun run claim` refuses an issue that lacks either and says which; one you
already hold is still yours.

**`bun run issues:check`** lists the open issues that lack a type, a priority, an effort, a version or one to three labels of
the set, and names a label that says how urgent or how big the issue is (`priority…`, `effort…`, `low`, `medium`, `high`, `urgent`). The board
workflow runs it when an issue changes and once a day, and says what is missing in one comment on the issue. The comment is for a
maintainer and says that whoever opened the issue has nothing to do: an outsider cannot set a field, a milestone or a label. It is
rewritten as things change, which notifies nobody, and only the workflow's own comment is ever written over. A blank issue stays impossible, because only a form gives an outsider's issue its type.

**A number counts only with its repository.** The organization's repositories share the board, and a "blocked by" link or a pull
request can name an issue of any of them. Only this repository's cards are written. An open blocker elsewhere keeps an issue
waiting and is named in full (`purlay/purlay-apple#5`). An open issue the board does not hold is added, an epic too; an epic's card
shows no stage, and an issue made an epic loses the one its card showed.

**A released version's milestone is closed** by the board workflow's daily run (`bun run release:milestone`). `deploy` succeeds on
every push and publishes on few, so following it would be some ninety runs a day for nothing. What is still open in it goes to the
next version that has a milestone first: a version that is out can hold no work, so this is no guess, and a person can move an issue
on from there. One that somebody holds or that has an open pull request goes too: it did not make that version either, and its
assignee and its pull request stay as they are. All are named before the first one moves, in one comment on the closed `Release v…`
issue of that version, so none moves unsaid, and a run that stops half way is completed by the next. Nothing is moved when the list
is not as long as GitHub's own count of the milestone (it was read in part), and no issue that somebody moved or closed meanwhile;
that one is taken out of the comment at the end of the run. The count is the limit, not a fixed number: v0.20.0 had 46 open issues
on the day of this decision. Without a later version or a closed release issue the run warns and leaves the milestone.

**A closed milestone is looked at as well.** An issue can be put in a version that is out, or opened again there, and no turn would
come for it. The daily run hands it over like the rest, `issues:check` says it needs a version still to come, and `queue` counts it
as unscheduled and never takes a closed version for the current one. A closed milestone whose version never came out is only named
by the check: where its work belongs is a person's decision.

**A patch (`v1.2.3` with a last number above zero) is handed nothing.** It is cut for a few fixes a person chose, and forty issues
left by the version before would bury them. Work goes to the next `v1.3.0`, past any patch that has a milestone, and so does what is
still open in a patch when it is out. An issue a script opens goes to no patch either, but for the patch's own release issue.

**A version is checked beside the others.** `issues:check` also names an issue that waits on one planned for a later version, and
one planned for a later version than its parent: neither plan can be kept. It is said in the same comment and never repaired, because
which of the two should move is a person's decision. An issue of another repository is not compared: its versions are its own.

**The board's workflow repairs what is certain, and calls a guess a guess** (the owner, the same day: nothing that repeats is left to
be done by hand, and nothing is done wrongly by itself). Beside the stages and the handover above:

- *Labels* (`labels:sync`, daily): one missing on GitHub is made. One outside the set is deleted only when GitHub's own count says that no
  issue and no pull request, open or closed, carries it, counted again right before; deleting takes it off all of them and cannot be
  undone. One in use, one whose count cannot be read, and one with a comma in its name stay, with a warning.
- *The author of a pull request* (`board:authors`) is given the issue it closes when nobody holds it. Every run looks at every open
  pull request, the newest first, so a run that gave way to a newer one loses nothing (#2368). An author somebody took off since is
  not put back, and one GitHub lets hold nothing here is named and keeps no other waiting. It never stops the board, nor the board it.
- *Defaults* (`issues:check --comment`): an empty Priority is Medium, an empty Effort Medium (an epic's High), an empty version the one
  after the version under way (never a patch, never one that is out, its milestone closed or not). When that would break a plan that
  can be kept now, the issue's own or that of an issue waiting on it or a part of it, no version is given and it is asked for. They
  come a day after the issue was opened, since whoever opened it may still be filling it in. A default fills only a field that never
  had a value: GitHub's history of the issue says so, not our comment, so what somebody cleared is asked for and never given, also
  when the comment is gone. The comment calls each one a default. A type and the labels are only asked for.

What holds them all (`scripts/repairs.ts`): one step makes 20 repairs at most, a comment on an issue being one. More defaults or
labels than that are a sign that something was read wrong: none is made, the job fails and lists them, and if they are right the
workflow is started by hand with a higher limit, 100 at most; a longer list is done a hundred a run, by as many runs with 100. Comments and authors past the limit wait for the next run, which finds
them again. One repair that fails keeps no other waiting, and the job is red at the end. The handover has GitHub's own count as its limit instead. What a repair writes over is read
again right before the write, a list shorter than GitHub's own count writes nothing, each repair is a line on the run's page, and
`--dry-run` takes the same path. Writing the stages is no repair: they are derived whole at every run and nobody sets them.

*The alarm*: a daily run that breaks twice in a row opens one issue, and the first that does all its work closes it. A daily run that
is refused for the hourly allowance did not work, so it ends red. The alarm's own job is not counted: when it breaks, the work is done
all the same. GitHub calls a job that ran out of time
`cancelled`, as it does one that gave way to a newer run (measured on a runner, 2026-12-23); only the second has no steps, so that
is what is looked at. A daily run that GitHub no longer starts cannot say so itself, so the alarm also looks when an issue is opened
or closed: no run of the last 50 hours that is not broken is an alarm too (two days, and two hours for a late start). A run
by hand counts when it did all the work, so what it closed stays closed; one that did not says nothing. With the whole workflow disabled, or no such event, nothing looks.

**An issue a script opens is complete** (`scripts/file-issue-run.ts`): the release's own, and the weekly mutation run's, which goes to the
version under way. `gh issue create` has no flag for the organization's fields, so they are set right after, and the type
with them: asked for a type, it can make the issue, fail and not say which one it made (cli/cli#14703). The workflow's token is
refused the organization's list of fields, and may read them through the repository and set them (measured on a runner, 2026-12-23).
`bun run release` also makes the version's milestone when nobody planned it, as with a patch.

**Labels tools read.** `exclusive` (D-313) goes, with its rule in `claim`: the label was never made on GitHub, so no issue ever
carried it. A claim still names the work under way in the same area, and still refuses a second `database` issue. `large-change`
goes: nothing has read it since the line budget was removed (D-74), and how big an issue is, is its Effort. `ci` is cross-cutting,
as `infra`, `testing` and `security` are.

**The workflow's token reads, and a GitHub App of the organization writes the board** (`docs/runbooks/board-app.md`). Measured on a
runner with `issues: write`: `GITHUB_TOKEN` reads an issue's type, Priority, Effort and blockers, and does not see the project. The App
may write the organization's projects and read this repository's issues. Its token is made for one run and revoked after it. A person's
token would expire, would stop with the person, and would spend that person's hourly allowance. That these permissions are
enough is GitHub's documentation, not our measurement.

**The board is read cheaply.** The issues come from GitHub's REST list, a hundred a request with every field and the count of open
blockers; one GraphQL query then names the blockers of the issues that have any. Measured with 190 open issues and 199 cards: an
update cost 12 GraphQL points, 9 of them for the issues, and now costs 5 and 3 REST requests. The board's 3 are the App's, the rest
the workflow's own, whose hourly allowance on our plan (Enterprise) is 15,000 points and 15,000 requests by GitHub's documentation.
Only a card that shows the wrong stage is written, and a run waiting behind another is replaced by the next, so a burst of
events ends in one more run. When GitHub refuses a call because an hourly allowance is used up, the scripts of an event's run say so
and end well: what is written is right, and the next run derives the rest. The daily run is that next run, and ends red. Only the refusal is believed: on 2026-12-23 `rate_limit` said 4,912
points were left while calls were refused. Any other refusal is red.

**Rejected.** GitHub's own issue status in place of the board's (public preview since 2026-11-23): the workflow's token can set it,
so no secret would be needed. But it has no Ready, its values and names may still change, and GitHub moves it by itself: taking #2294 made it
Todo while the board said In progress, and writing the board did not change it. The App without a private key, by the workflow's own identity (OIDC): nothing would have to be kept, but it is in
public preview, and it trusts a workflow file on one branch, which a pull request's event is not. Making the
check a red run: the missing milestone is not the fault of whoever's event started it. Reading labels out of a form's answer: a
choice in a form is a hint, and the maintainer who reads the issue knows better.

**What would remove the secret.** GitHub's own issue status, once it has left preview, has a value for Ready (or Todo can stand for
it), is no longer moved by GitHub against ours when somebody takes an issue, and is what the board shows. The stages would then be
written with the workflow's token and the App deleted. Before that, OIDC out of preview would replace the App's key.

**Cost.** GitHub starts no workflow when a "blocked by" link changes, so the board learns of it at the next event or the daily run.
`bun run claim` reads the links themselves, so it is never late. The issue's page also shows GitHub's own status, which nothing here
writes.

**Cost of reversing.** The fields stay on the issues; the scripts would have to parse text again. No schema, no runtime code, no
product behaviour.
