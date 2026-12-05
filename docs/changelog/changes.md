# Purlay — Changelog

What changed, in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) shape (D-185). **Unreleased** is
what has merged since the last release; `bun run release -- <patch|minor|major>` moves it into
`docs/changelog/v{x.y.z}.md` and a merge of that pull request is the release. What came before the first
release is kept as it was written in [`pre-0.1.0.md`](pre-0.1.0.md).

**How to write an entry**, in the pull request that makes the change:

- Put it under one category, in this order: **Featured**, **Added**, **Changed**, **Deprecated**, **Removed**,
  **Fixed**, **Security**. A category with nothing in it is left out. **Featured** is only for what a release is
  *about* — the one to three things a person would tell a colleague — and is drawn as cards above the rest; a
  fourth is refused. A big feature is told once in **Featured**, and its details may follow under **Added**.
- One bullet, one line (two at most): `- **Area** — what a person can now do, or what the system now does (D-123)`.
  The area is a product word (Messages, Channels, Sign-in, Operations), the sentence is plain language, and
  the decision that explains it is named in parentheses.
- Write what is different, not what was typed: no issue numbers, no refactors, nothing only a test or a build
  would notice. A feature reworked in the same release is one bullet in its final state.
- Hardening of who may do what, what is limited, and what is kept secret is **Security**, not Changed.
- Start each bullet with its area in bold and a dash: it is shown as a label above the sentence. In **Featured**
  the area is the card's title, so make it a name a person would say (`**Editor** — …`).

A test holds the shape (`scripts/changelog.test.ts`), and `bun run release` refuses an Unreleased that does not
have it.

---

## Unreleased

### Featured

- **Upgrading** — back up before upgrading and stop every old node first, with its scheduler: this release turns the issues table into projects' in place, and only the backup goes back; `docs/DEPLOY.md` has the steps (D-364)
- **Projects** — Purlay Projects joins chat as a second product, in place of Issues: projects made from a template, items in a tree on a List and a Board with a panel for the details, comments and following, saved views, items that block each other, and an Overview of every project's health with a weekly review and an export (D-364)

### Added

- **Sign-in** — a forgotten password is reset by a link mailed to the account's address: it works once for thirty minutes, ends every session of the account, leaves two-step verification on, and opens no session; the server's `admin:reset-password` stays the way back where no mail can be sent (D-363)
- **Workspaces** — an owner or admin sets the workspace's time zone in Settings → General: the day a project's change is recorded on and a finish is counted late by, the same in the log, on screen and in exports; a new workspace starts with its creator's zone; one made before with none set reads its days in UTC, and its owners and admins are told once on the Projects Overview (D-375)
- **Projects** — a project's views can be saved: a List or Board with its filters, grouping, sort and hidden fields under a name, personal by default and shared with the project by choice, in the lead's order, with a default of a person's own and of the project's, on a bar of tabs above the tasks (D-377)
- **Projects** — items can block each other or be related, across projects: an item cannot be finished while what blocks it is open, unless the lead of the project it is in gives a reason (only the leads of both projects, an owner or an admin remove a link that holds open work back or move such an item away), and a link that would make items wait on each other in a circle is refused with the circle named; an item shows what blocks it, and the Overview counts the blocked ones (D-378)
- **Projects** — the Overview records what changed in each project as it happened (health, finishes, moved dates) and tells the week from that record, with a weekly review for the meeting and an export as a spreadsheet, Markdown, plain text or print (D-375)

### Changed

- **Interface** — the rail's doors are Chat and Projects, each where the server runs it, and Projects has its own sidebar (the Overview, No project, the projects in use) in place of Issues; its buttons show a wait, a short success and a retry (D-376, D-379, D-380)
- **Operations** — projects' migrations (`projects/0001` to `0024`) and the core's `0138` and `0139` run in one go on the first start of the new release: the first renames the issues table in place, losing no row, and the rest add tables, columns and indexes and fill them in; take the backup first, since the way back is restoring it (D-364)
- **Operations** — upgrading from a release that ran issues needs a backup first, and every old node stopped before the new one migrates: `scripts/deploy.sh` stops the old scheduler itself, and Dockhand's per-container schedule must be off for that update (D-364)
- **Sign-in** — Turkish says *oturum aç* and *oturumu kapat* wherever it signs in and out, as the Apple apps do, and English says *Delete my account* in place of *Erase my account*; one glossary lists every product term (D-359)

### Deprecated

- **Operations** — the module id `issues` is read as `projects` in `MODULES`, an edition file and `quota:set` (`issues:rows` as `projects:items`) with a warning naming D-364, and is refused from 0.11.0: write `projects` (D-364)

### Removed

- **Issues** — the Issues screen and module are gone: `/w/:slug/issues` redirects to Projects' No project, where every issue of an earlier release now is an item, with its assignee, its open or done state and its history kept (D-364)

---
