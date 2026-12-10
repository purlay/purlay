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

- **Projects** — The Overview says why a project is at risk: waiting on a late item of another project, named, or short of time against its estimates; and what a blocked item waits on (D-382).

### Added

- **My work** — Your open work in To plan, Do today, Do next week and Do later, placed by a drag, M or Alt+arrow and seen only by you; Overdue and Today read by the workspace’s day, with Mark done and the due date at hand; choose rows to mark them done, date them or move them at once, with one Undo and Retry for what could not be changed (D-386)
- **Board** — Fields choose which lines a card shows, kept with the view like the List's columns; Card options colour a card's edge by priority and set the density; a column's heading also says how many of its cards are late and their estimated time (D-366)

### Changed

- **Board** — A dragged card travels straight and flat, no longer tilted, and a card's edge stays soft under the pointer (D-366)

### Fixed

- **Messages** — Web addresses typed or pasted into formatted chat messages open as links, including channel addresses in earlier messages (D-101).

---
