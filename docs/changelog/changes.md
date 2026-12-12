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

- **Projects** — A Board column can have a work-in-progress limit from its menu, metered in its head: one that warns, or one the server holds, refusing a card more from any screen; and a status can be teal or pink (D-396)
- **Projects** — A Board card comes in three densities kept with a saved view (compact, comfortable, spacious), with its due day as a badge late or today, its sub-items done as a bar, quick actions on hover, its title changed in place with F2 or a double click, its due day and assignee from its own pickers, each with Undo, and an item added at a column's top or foot (D-394)
- **Projects** — An item's panel lists where it is mentioned: the messages and the Projects comments, descriptions and finishing reasons that refer to it, each with its line and a jump to it, only the places the reader can open and no count of the others (D-395)
- **Projects** — An item can be made with a start day as well as a due day, and a dependency on an item of another project carries that item's start, for the Timeline view that draws them, and the Calendar view that comes later (D-397)
- **Projects** — A Timeline view draws a project's plan: the List's rows on the left, each item a bar, a milestone or a bar whose start is assumed from its estimate, in its status's tone, stages spanning their work, weekends shaded and today's line, zoomed by day, week, month or quarter or with Ctrl and the wheel, and a No dates tray; read only for now (D-398)

---
