# D-454. GitHub issues from work items, Projects' own and only after a Yap decision — amends D-246

*Amended by D-461: the GitHub App's connection (a workspace's installation, a person's authorization, the trips to GitHub and their routes) is the core's, in `modules/github/`, so Projects reaches it as any module does; chat keeps the App's webhook.*

**Decided (the owner, 2026-12-20, with Fikirler, D-450).** D-246 lets a thread open a GitHub issue, and its tables and code are
chat's: a link and an operation are keyed to a chat root message (`root_id NOT NULL`). Fikirler hands an idea on as work, and
the work is Projects'. Putting a second kind of subject into chat's tables would couple Projects to chat's schema, and calling
`features/chat` from Projects would be a module importing another.

**What changed.**

1. **Projects opens issues for its work items.** After an idea is decided Yap and converted, a deciding person may open a GitHub
   issue for the work (an epic opens one parent issue whose body lists its sub-items), or link an existing issue or pull request.
   Choosing the repository, the person as whom the issue is written, and the review before Create are D-246's.
2. **Nothing reaches GitHub without a Yap decision.** The rule holds for Fikirler's work only; D-246's thread issue is unchanged
   and stays on the thread panel. The idea's menu entries and the thread's carry different names.
3. **The issue-creation core moves from chat to the platform**: the operation record's rules, the content digest, the marker line,
   the recovery by search and the refusal reasons, in one place that chat's behaviour is the same as before. It is a move, not a
   change: chat keeps its tables and its tests unchanged. *(Done: `apps/api/src/modules/github/issue-operations.ts`, with the
   App's connection in the core per D-461; each module keeps the record in its own tables through a store it implements, and
   the core names neither module's table.)*
4. **New tables owned by Projects**, one for a work item's issue (the link, its state as GitHub last said it, by GitHub's own
   instant, origin created or linked) and one for the attempts to open one (keyed by workspace, actor and the client's request
   id, so a click twice, a retry and a lost answer are one issue). Neither is chat's table generalised.
5. **The repository** offered first is the one last used for ideas' work in that project, derived from those links; none, and
   the picker asks. Projects gain no repository field. Where no GitHub App is connected, the step does not exist.
6. **The first release is one way**: Projects opens or links; an issue closed on GitHub is not read back (the webhook handles
   thread links only). Two-way state, `not planned` as Durdu and sub-issues are the next wave, each with its own decision.

**Rejected.**

- **Generalising chat's `github_operations` and `github_links`:** they are chat-owned and `root_id` is required; loosening them
  puts Projects' failure modes into chat's schema.
- **Projects calling `features/chat`:** a module-to-module import the module platform forbids.
- **Folding Fikirler's rule into D-246** so that thread issues also wait for a decision: a thread's issue is about a conversation,
  and nobody asked to change it.
- **A repository field on a project:** one more field to keep right, for what the last issue opened already says.

**Cost of reversing.** Drop Projects' two tables (the issues on GitHub stay and the work items forget which issue they have)
and the routes; chat is untouched because the shared core has the same behaviour. A day, plus the loss of the links.
