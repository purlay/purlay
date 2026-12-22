# D-459. A release's Featured bullets carry a Turkish text, shown in the Turkish interface; the rest stays English — amends D-248

**Decided (the owner, 2026-12-22).** The "What's new" window opened in English in the Turkish interface: D-248 keeps the
release notes as they are written, in English, and a person who reads the product in Turkish got the one screen about the
release in a language they had chosen not to read. Translating every bullet of every release is not a cost the
project carries (forty small lines a release, written by whoever opens a pull request). The big things are another matter:
Featured holds three bullets at most (D-261), the owner reads each, and they are what the window leads with.

**What changed.**

1. **A Featured bullet carries its Turkish text** on a line under it, indented two spaces, as an HTML comment so that
   GitHub's release page does not draw it: `  <!-- tr: **Alan** — Cümle -->`. It has the shape of the bullet's own words, an
   area in bold, a dash and a sentence; the citation of a decision stays on the English line (`citedDecisions` reads the
   bullet without it). No other category carries one.
2. **The judge holds it.** `problemsIn` refuses a Turkish text under any category but Featured, a second one under a
   bullet, one with no bullet above it, and one not in the shape; `fragmentProblems` refuses a Featured entry waiting for
   its release that has none, so no new release features something the Turkish interface reads in English. The notes of
   releases before this one are not judged for it (they have none).
3. **The window** (`release-notes-dialog.tsx`): in the Turkish interface a Featured bullet is shown in its Turkish text;
   a Featured bullet without one (an older release) in English. Every other category is English as written. Where the
   English begins, once, a line says "Sürüm notları İngilizcedir" (`releaseNotes.englishOnly`), shown only when some English
   remains. The English interface shows the English text and no line. `@purlay/types` reads the Turkish text
   (`TRANSLATION_LINE`, `ReleaseNotesItem.tr`); `scripts/changelog.test.ts` holds its pattern to the scripts' own.
4. D-248's "the notes are in English, as written" holds for everything the Turkish text does not cover.

**Rejected.**

- **Translating every bullet:** a cost of every pull request for lines nobody features; the window says plainly that the
  rest is English.
- **A second notes file per language (`v0.19.0.tr.md`):** two files to keep equal by hand, and one more thing the release
  command, the image and the GitHub release body must carry; the Turkish text beside its English line is edited with it.
- **A visible `tr:` line in the markdown:** it would be drawn into GitHub's release page as a stray second sentence; a
  comment is read by the window and by the judge and drawn by nobody else.
- **Machine translation at release time:** a sentence the owner has not read, on the screen that greets a release.

**Cost of reversing.** Stop reading the line (`readReleaseNotes`) and the window is as D-248 left it; the comments left in
published notes files are inert.
