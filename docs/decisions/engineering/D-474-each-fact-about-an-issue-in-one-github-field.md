# D-474. Each fact about an issue is in one GitHub field, and the board is the organization's — amends D-32, D-313, D-74

**Decided by the owner, 2026-12-23** (#2294). Project management moves to GitHub's own fields. What an issue is, waits on and
belongs to was written in its text and its labels, where our scripts parsed it and GitHub could not filter, sort or check it.

| Fact | Its one place |
|---|---|
| What kind it is | the issue's type: Epic, Feature, Task or Bug |
| How urgent | the organization's Priority field: Urgent, High, Medium, Low |
| Which version | the milestone, titled as the release's tag (`v0.20.0`); any other title ("v0.x later") is no version and never current |
| What it is part of | the parent issue |
| What it waits on | GitHub's "blocked by" links |
| How far it is | derived, as in D-313, and written to the board's Status; nobody moves a card |
| What it is about | one to three labels of one word, from the set in `scripts/issue-labels.ts` |

The `> **Epic**` line, the `**Blocked by** #n` line and the `bug` label are read by nothing any more. The board is
https://github.com/orgs/purlay/projects/1.

**`bun run issues:check`** lists the open issues that lack a type, a milestone or one to three labels of the set. The board
workflow runs it when an issue changes and once a day, and says what is missing in one comment on the issue. The comment is for a
maintainer and says that whoever opened the issue has nothing to do: an outsider cannot set a milestone or a label. It is
rewritten as things change, which notifies nobody, and only the workflow's own comment is ever written over. A blank issue stays impossible, because only a form gives an outsider's issue its type.

**A number counts only with its repository.** The organization's repositories share the board, and a "blocked by" link or a pull
request can name an issue of any of them. Only this repository's cards are written. An open blocker elsewhere keeps an issue
waiting and is named in full (`purlay/purlay-apple#5`). An issue made an epic loses the stage its card showed.

**A released version's milestone is closed** by the board workflow's daily run (`bun run release:milestone`). `deploy` succeeds on
every push and publishes on few, so following it would be some ninety runs a day for nothing. A milestone with an open issue stays
open and the run warns: which version the work moves to is a person's decision, and the release is out either way.
`bun run release` gives its own issue a type and the version's milestone, and makes the milestone when nobody planned the
version, as with a patch.

**Labels tools read.** `exclusive` (D-313) goes, with its rule in `claim`: the label was never made on GitHub, so no issue ever
carried it. A claim still names the work under way in the same area, and still refuses a second `database` issue. `large-change`
goes: nothing has read it since the line budget was removed (D-74). `ci` is cross-cutting,
as `infra`, `testing` and `security` are.

**The workflow's token reads, and a secret of one permission writes the board** (`docs/runbooks/board-token.md`). Measured on a
runner with `issues: write`: `GITHUB_TOKEN` reads an issue's type, Priority and blockers, and does not see the project. That a
fine-grained token with the organization's "Projects: Read and write" is enough is GitHub's documentation, not our measurement.

**Rejected.** GitHub's own issue status in place of the board's (public preview since 2026-11-23): the workflow's token can set it,
so no secret would be needed. But it has no Ready, its values and names may still change, and GitHub moves it by itself: taking #2294 made it
Todo while the board said In progress, and writing the board did not change it. A GitHub App for the board: it does not expire with a person's token, for a private key to keep and one more action holding it. Making the
check a red run: the missing milestone is not the fault of whoever's event started it. Reading labels out of a form's answer: a
choice in a form is a hint, and the maintainer who reads the issue knows better.

**What would remove the secret.** GitHub's own issue status, once it has left preview, has a value for Ready (or Todo can stand for
it), is no longer moved by GitHub against ours when somebody takes an issue, and is what the board shows. The stages would then be
written with the workflow's token and `BOARD_TOKEN` deleted.

**Cost.** GitHub starts no workflow when a "blocked by" link changes, so the board learns of it at the next event or the daily run.
`bun run claim` reads the links themselves, so it is never late. The issue's page also shows GitHub's own status, which nothing here
writes.

**Cost of reversing.** The fields stay on the issues; the scripts would have to parse text again. No schema, no runtime code, no
product behaviour.
