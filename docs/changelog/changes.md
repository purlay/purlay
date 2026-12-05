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

### Added

- **Sign-in** — a forgotten password is reset by a link mailed to the account's address: it works once for thirty minutes, ends every session of the account, leaves two-step verification on, and opens no session; the server's `admin:reset-password` stays the way back where no mail can be sent (D-363)

- **Workspaces** — an owner or admin sets the workspace's time zone in Settings → General: the day a project's change is recorded on and a finish is counted late by, the same in the log, on screen and in exports; a new workspace starts with its creator's zone; one made before with none set reads its days in UTC, and its owners and admins are told once on the Projects Overview (D-375)

- **Projects** — a project's views can be saved: a view type with its filters, grouping, sort and hidden fields under a name, personal by default and shared with the project by choice, in the lead's order, with a default of a person's own and of the project's; the API comes first, the view bar next (D-377)

- **Projects** — items can block each other or be related, across projects: an item cannot be finished while what blocks it is open, unless the lead of the project it is in gives a reason (moving it to another project first, or taking the link away, does not change whose say it is: only the leads of both projects, an owner or an admin remove a link that holds open work back), and a link that would make items wait on each other in a circle is refused with the circle named; the API comes first, the screens next (D-378)

### Changed

- **Operations** — `projects/0024` adds one table for links between items, with no rewrite and no backfill; take a backup before upgrading, as for any release with a migration, since its way back drops the links (D-378)
- **Operations** — `projects/0023` adds two tables and two empty columns on `projects` for saved views, with no rewrite and no backfill; take a backup before upgrading, as for any release with a migration, since its way back drops the saved views (D-377)
- **Operations** — upgrading from a release that ran issues needs a backup first, and every old node stopped before the new one migrates: the issues table becomes projects' in place, and only the backup goes back; `scripts/deploy.sh` stops the old scheduler itself, and Dockhand's per-container schedule must be off for that update (D-364)
- **Projects** — the recorded week names a deleted item by its key alone ("IZM-8 (deleted)") and never keeps its title, so a renamed then deleted item cannot bring its old words back; a line lives as long as its project. Breaking: the workspace export's `project_events` rows no longer carry `subject_title` (D-375)
- **Sign-in** — Turkish says *oturum aç* and *oturumu kapat* wherever it signs in and out, as the Apple apps do, and English says *Delete my account* in place of *Erase my account*; one glossary lists every product term (D-359)

### Deprecated

- **Operations** — the module id `issues` is read as `projects` in `MODULES`, an edition file and `quota:set` (`issues:rows` as `projects:items`) with a warning naming D-364, and is refused from 0.11.0: write `projects` (D-364)

---
