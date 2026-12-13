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

- **Projects** — The Timeline draws a project's dependencies as arrows from a blocker to what it blocks, says in words and with a dashed red arrow when an item starts before its blocker ends, and has a Critical path switch that rings the chain deciding the end date and hatches the slack after the other items; the Today flag now sits on the day line (D-403)
- **Projects** — A Calendar view shows a project's items on their days, a month or a week, each on its due day or across its start to due days with Show spans, "+n more" opening a day's list, an item dragged to another day or moved with Alt and the arrows (with Undo), one added on a day, items without dates dropped on a day from the No dates tray, and an agenda on a phone; the week starts as the language says (D-406)

### Changed

- **Interface** — Every page title is one size, a sidebar row reads the same in every module, a menu, a dialog and a row keep one set of corners, text lines up from the tabs to the panel's sub-items, and the Timeline's assumed bars are striped on the diagonal again (D-404)
- **Projects** — On a phone the Timeline's outline is wide enough to read an item's title and a stage's name, the Board's columns start where the page's text starts, and a column's name is cut only where its head has no more room (D-405)
- **Projects** — Buttons and fields wear soft edges instead of dark outlines, in chat and settings too, the work area is white again in the light theme, and a Board column's count is a solid badge in its status's colour (D-400)

---
