# Purlay — Changelog

What changed, in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) shape (D-185). Each release's notes
are `docs/changelog/v{x.y.z}.md`. What has merged since the last release waits in `docs/changelog/unreleased/`,
one file per entry, and the directory is gone while nothing waits (D-424). `bun run release -- <patch|minor|major>`
gathers those files into the next release's notes and deletes them, and a merge of that pull request is the release.
`bun run release -- --dry-run` prints the notes the files would make. What came before the first release is kept
as it was written in [`pre-0.1.0.md`](pre-0.1.0.md).

**How to write an entry**, in the pull request that makes the change:

- Add a file `docs/changelog/unreleased/<branch>.md`, the branch's name in lower case with `/` written as `-`
  (`feat/search-by-author` writes `feat-search-by-author.md`). It holds one category heading and one bullet:

  ```markdown
  ### Added

  - **Search** — find a message by its author (D-123)
  ```

  Two pull requests add two files, so their entries never conflict. A pull request with two entries (a big feature
  in **Featured** and its details under **Added**, say) adds a second file, `<branch>-2.md`. A pull request with
  nothing a person would notice adds none. An entry reworked before the release is edited in its file, so the
  release tells it once, in its final state.
- The categories, in this order: **Featured**, **Added**, **Changed**, **Deprecated**, **Removed**, **Fixed**,
  **Security**. **Featured** is only for what a release is *about* — the one to three things a person would tell
  a colleague — and is drawn as cards above the rest; a fourth is refused. A big feature is told once in
  **Featured**, and its details may follow under **Added**.
- One bullet, one line (two at most): `- **Area** — what a person can now do, or what the system now does (D-123)`.
  The area is a product word (Messages, Channels, Sign-in, Operations), the sentence is plain language, and
  the decision that explains it is named in parentheses at the end. A fix with no decision of its own names the
  decision that governs its area (the one the broken behaviour was built under); when there is none, take one with
  `bun run decision:new`.
- Write what is different, not what was typed: no issue numbers, no refactors, nothing only a test or a build
  would notice.
- Hardening of who may do what, what is limited, and what is kept secret is **Security**, not Changed.
- Start each bullet with its area in bold and a dash: it is shown as a label above the sentence. In **Featured**
  the area is the card's title, so make it a name a person would say (`**Editor** — …`). A **Featured** entry also
  carries its Turkish text on a line under the bullet, which GitHub does not draw (D-459):

  ```markdown
  ### Featured

  - **Editor** — It reads what you paste: a table stays a table (D-123)
    <!-- tr: **Düzenleyici** — Yapıştırdığınızı okur: tablo tablo olarak kalır -->
  ```

A release lists its categories in the order above and, within one, the entries in the order of their files'
names; the release pull request is where that order is changed by hand. A test holds every file waiting in
`unreleased/` and every release's notes to this shape, and that each decision an entry names is in the record
(`scripts/changelog.test.ts`); `bun run release` refuses entries that do not have it. This file holds the rules
and no entry.
