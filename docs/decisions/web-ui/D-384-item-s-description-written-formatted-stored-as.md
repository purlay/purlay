# D-384. An item's description is written formatted, and stored as the Markdown it was

**Decided (proposed 2026-12-08, the owner to approve before merge).** The owner said an item's description "has no editor,
just plain text". Purlay Chat already writes formatted text: a ProseMirror surface whose draft and transport is Markdown
(`rich-editor.tsx`), read back by one renderer that draws no markup from the text and links only to http, https or mailto
(`render-content.tsx`, D-101). An item's description is one text (`work_items.body`, at most 10,000 characters), with no
column that says how it is written, and migrations are not on the table for this.

**What changed.**

1. **One editor, moved into the core.** A module imports no other (D-277), so the editor and the Markdown it reads and writes
   moved from Chat's composer into `features/content/editing/` beside the renderer. Chat imports it from there and passes
   its own height bounds and type; nothing Chat draws or does changes. Projects writes a description with it
   (`description-editor.tsx`): a toolbar on the heading's row while the text is being written (bold, italic, strikethrough,
   code, bulleted and numbered lists, a checklist, a quote, a link), Chat's keys for each, paste as plain words, a link
   checked by `SafeHref` in a Projects dialog.
2. **Nothing new is stored.** The description stays the one text with the same limit, saved as before: by its button, and
   when the person leaves it (closing the panel, another item, a click outside), against the item as it was read, with
   somebody else's change shown and Use mine.
3. **Read by the one renderer.** A description nobody may change (a guest, an archived project) is drawn by
   `renderContent`, as a message is.
4. **The editor never rewrites a text unasked, but an edit writes the whole text in its own Markdown.** Opening and leaving
   a description untouched saves nothing, and a text it cannot hold exactly as written opens in the plain field instead
   (`originalRichSource` returns nothing). Once the person changes anything, what is saved is the editor's writing of the
   whole document, as Chat's composer sends it (measured 2026-12-08, `writeRichDocument(readRichDocument(x))`):

   | Written before | Saved after any edit |
   | --- | --- |
   | `* a`, `+ a` | `- a` |
   | `*x*` | `_x_` |
   | `__init__` | `**init**` |
   | `5 * 3`, `#hashtag`, `<b>` | `5 \* 3`, `\#hashtag`, `\<b\>` (escaped, drawn the same) |
   | a bare `https://…` address | written as a link to itself (angle-bracket form) |
   | three blank lines, a leading space, four-space indent, a final line break | one blank line, no leading space, no indent, none |
   | a table's `|---|` rule | `| --- |` |

   Plain sentences, single line breaks, `-` lists, numbered lists, quotes and headings are saved as written. The editor's
   typing shortcuts work in a description as in Chat: `# ` makes a heading, `- ` a list, `> ` a quote, and a typed face such
   as `:)` becomes its emoji (Backspace right after puts the face back).

**What reads differently.** Every existing description is now read as Markdown. Measured on the renderer (2026-12-08) —
ordinary text that draws the same: plain sentences, single line breaks, `#hashtag`, `@name`, `5 * 3 * 2`, `<b>tags</b>`
(shown as typed). Text that draws differently:

| Written | Was shown | Now shown |
| --- | --- | --- |
| `- a` / `* a` lines | as typed | a bulleted list |
| `1. a`, also `2026. was a year` | as typed | a numbered list (the number is the list's) |
| `# Heading` | as typed | a heading-weight line |
| `> quoted` | as typed | a quote |
| `*x*`, `_x_`, `**x**`, `__x__` (so `__init__`) | as typed | italic or bold, the marks hidden |
| `` `code` `` | as typed | inline code |
| `~~x~~` | as typed | struck through |
| `\*` | as typed | `*` (the backslash hidden) |
| a blank line between paragraphs | an empty line | paragraph spacing |
| two spaces before a line break | as typed | a line break |
| a link written to a `javascript:` address | as typed | its words only, no link |
| `---` on its own line | as typed | a rule |

The stored text is never changed by reading it. Search (`search.ts`) and exports keep the raw text, so a search excerpt can
show `**` marks; the no-project list's one-line preview (`views/list-view.tsx`, another package's) shows the raw text too
and should read `plainText` instead.

**Rejected.**

- **A second, Projects-only editor**: two editors to keep, and a description would not read as a comment or a message does.
- **A format column (`plain` / `markdown`) so old text reads exactly as before**: a migration, and two ways to draw one field
  forever; the differences above are few and mostly what the writer meant.
- **Mentions in the description**: a mention means a notification, and a description has no resolved-mention list or
  notice path. A comment mentions; the description does not, until that path exists.

**Cost of reversing.** Put the plain field back in `item-description.tsx` and draw the text with `whitespace-pre-wrap`.
Descriptions written meanwhile keep their Markdown characters, which then show as typed. The editor's move into the core
can stay.
