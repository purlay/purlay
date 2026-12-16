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

- **Board** — choose many cards with ⌘ or Ctrl-click, Shift-click, Space or a held finger, change them from the bulk bar, and drag them to a column together (D-416)
- **Projects** — A right click (or Shift+F10) on a List row, Board card, Timeline bar or My work row opens the item's menu, with Copy ID for its key (D-417)
- **Projects** — ⌘K offers the actions of the item in focus or the items chosen, finds an item by its key (`KMY-7`), and moves it to a stage or section without leaving the palette (D-420)

### Changed

- **Board** — each column is a grey well with its status's coloured pill, name and count at the top, every well as tall as the fullest, so columns and white cards stand apart; cards show every priority and their estimate, an empty column is a dashed place for the first card, and a column folds from its menu (D-418)

### Fixed

- **Board** — a card shows its edge, the card open in the panel its blue ring and a card whose move was refused its red one, in light and dark (D-419)
- **Board** — in the dark themes a column sits a step darker than the page, so its cards stand clearly apart from it (D-421)
- **Projects** — at the workspace's midnight the Overview and My work keep their numbers and rows until the new day's arrive, so an open list stays open and Escape still returns to the number that opened it (D-421)
- **Projects** — at the workspace's midnight the Overview and My work keep their numbers and rows until the new day's arrive, so an open list stays open and Escape still returns to the number that opened it (D-422)

---
