# D-384. An item's description is written formatted, and each says whether it is plain or Markdown

**Decided (the owner, 2026-12-08: option 1 of the independent audit, a format on each row, and its migration approved).**
The owner said an item's description "has no editor, just plain text". Purlay Chat already writes formatted text: a
ProseMirror surface whose draft and transport is Markdown (`rich-editor.tsx`), read back by one renderer that draws no markup
from the text and links only to http, https or mailto (`render-content.tsx`, D-101). An item's description was one text
(`work_items.body`, at most 10,000 characters) with nothing saying how it was written. Read as Markdown, old plain text
drew differently (`__init__` lost its underscores, a `# ` line became a heading), and the first edit rewrote the stored text
in the editor's Markdown: the audit of 2026-12-08 measured both, against the rule that old plain text renders as it did.

**What changed.**

1. **Each description says how it is written** (`work_items.body_format`, `projects/0025`): `plain`, the words as typed, or
   `markdown`, the formatted editor's. The column is added with a constant default `plain` and no rewrite, so every
   description stored before is plain; its check holds it to the two. The field travels in `WorkItem`, and, optional, in
   the create and update requests: a create without it is plain; a body without it keeps the row's format; a format without
   a body is refused. Exports carry it. The text and its limit are unchanged.
2. **A plain description reads exactly as before**: drawn as typed, every mark a character, every line break kept
   (`whitespace-pre-wrap`).
3. **A plain description opens in the editor as its literal words.** It is converted by the editor's own writer from a
   document of its paragraphs and lines, so every character that Markdown would read is escaped as the editor escapes it
   (`content/editing/plain-text.ts`). The conversion is used only where it is exact, which a test holds over a corpus: read
   back, it shows the text character for character and line for line, and writing it again changes nothing. A text Markdown
   cannot say as written (a line beginning with a space or a tab, a run of blank lines, a text beginning or ending with a
   line break), or whose conversion would be over the limit, opens in the plain field and stays plain. Opened and left
   untouched, nothing is saved; the first save writes the converted Markdown and sets `markdown`, so the words read the same
   after it as before.
4. **A Markdown description** (any made in the editor or in the New item dialog, `markdown` from the start) is drawn by
   `renderContent`. It opens in the editor only where the editor writes it back character for character
   (`editorWritesAsIs`: the text alone decides, however long, with no time limit); any other (written elsewhere, `###### `,
   `1)`, `~x~`, `__x__`, or past the reader's limit on marks) opens in a field for its Markdown itself, still `markdown`, so a
   keystroke adds a character and never rewrites the text.
5. **One editor, moved into the core.** A module imports no other (D-277), so the editor and the Markdown it reads and writes
   moved from Chat's composer into `features/content/editing/` beside the renderer. Chat imports it from there and passes
   its own height bounds and type; nothing Chat draws or does changes. Projects writes a description with it
   (`description-editor.tsx`): a toolbar on the heading's row while the text is being written (bold, italic, strikethrough,
   code, bulleted and numbered lists, a checklist, a quote, a link), Chat's keys for each, paste as plain words, a link
   checked by `SafeHref` in a Projects dialog. The editor's typing shortcuts work as in Chat: `# ` makes a heading, `- ` a
   list, `> ` a quote, and a typed face such as `:)` becomes its emoji (Backspace right after puts the face back).
6. **Saving keeps every word.** Saved by its button and when the person leaves it (closing the panel, another item, a click
   outside), against the item as it was read, with somebody else's change shown and Use mine. A save asked for while one is
   out is held and sent, the latest text, once the first has its answer, unless the field is put back to what is on its way:
   then nothing waits any more (#2607). The field stays the person's until the item read
   back holds what they wrote. A description over the limit is never dropped on leaving: a toast says it was not saved and
   offers to copy it, and it is there at the next opening. So is one refused as stale each time it is sent, the description
   itself untouched (#2490). A text is kept, for the page's life, from the moment it is sent until it lands, is put back to
   what is stored, is written further, or gives way to somebody else's. Use mine then holds it, in a toast that names its item,
   has a Close, and that a later toast neither pushes out nor waits for (D-494). What is written belongs to the item, not to
   the panel: closed and opened again while a save is out, the panel goes on with the same text and the same save, so one
   conflict is offered once; and a text whose save landed is what the panel shows until the item is read back, so nothing is
   written on from the item of before. Each text not known to be on the server is an entry of its own in one record per item,
   in the field or offered; none is written over by another, and each offer and each Copy names its own. Use mine and the
   field's text change places: the chosen one is in the field and is saved, and what they had written in the field, or had just
   saved from it, is the offer; a text that was chosen is not written over by one that was not. Each Use mine puts one text in
   the field and at most one in an offer, so choosing adds no offers. It goes over the description the field last
   showed, however many changes ago its text gave way; one that came in under a text in the field was not shown, and refuses it (#3126). What the
   person had saved before that description is offered then; had they saved both it and, in another tab, the one shown, the choice is asked about once more, so that both stay offered. An offer shows the first words of its text; where two of one
   item begin with the same words, each shows its words from the word where they part, marked as cut at its start, and a text the
   other only goes on from shows its last word (amended, #2590). Refused because the person may no longer change the item, or it is gone, a text is offered to be
   copied. A text is kept for the person who wrote it, in that workspace. Signing out, or another person signing in on the page,
   forgets it. A session that ends by itself does not: while nobody is signed in nothing on the page shows or offers it, and
   the same person signing in again on that page finds it, in the field or in its toast.

   **A save whose answer was lost** (#2589) may have landed or not. The record remembers its text until the item, read later than
   the one it was sent against, tells. If the item holds it, it is the person's own save: what they write or choose next goes
   after it, nobody is asked, and Use mine offers it as any text of theirs that was saved. If the item holds something else, it
   is not there, and stays in the field or in its offer.

   **Whose a description is, the server does not say**: an item names who changed it last. When that is somebody else, the offer
   names them. When it is the person themselves, the description is one they saved in another tab, or somebody else's from
   before their change of another field; so nobody is named, and Use mine leaves it offered, under Use this one: the person's own is in the field by then.

   **When a kept text goes** (#2554). Leaving the field or closing its panel saves the field's text and takes nothing away.

   | Kept text | Save pressed, once it lands | Use mine on another | Use mine on it | Close | The server has its words |
   |---|---|---|---|---|---|
   | In the field, not saved yet | is the one saved | set aside | no offer | no offer | stays, as saved |
   | Saved, not read back yet | stays | goes: its words are what is offered | no offer | no offer | goes once the item is read back |
   | Offered: gave way to somebody else's change | goes | stays; set aside if the server held its words from the person's own save | into the field | goes | goes |
   | Set aside by Use mine, even after Save was pressed over it | stays | stays | into the field | goes | goes, once no other text is still to be saved over it |
   | Refused for good (403, 404) | stays | stays | Copy only | goes | goes; the same words refused again are one notice |
7. **Made when it is needed.** The editor is made when the person reaches the field (its module fetched once the page is
   idle), so opening the panel or the New item dialog costs what it did. The words keep the focus until the editor made
   under them takes it, in one commit. Reached before the code has come, the text is written at once in a field for it, in its
   own format; when the code comes, the editor opens with those words, the caret and the focus, once no composition is under
   way (#3026). What Markdown would read otherwise is put in as it was typed. Until then the field shows Markdown's own marks. If
   the code cannot be fetched, that field stays, and says the formatting tools did not load. A press puts the caret where it was;
   Tab puts it at the end.
8. **The no-project list's edit form** edits the stored text and sends it back with its format, so a Markdown description
   stays Markdown.

**Rejected.**

- **Every description read as Markdown, no format** (this decision's first proposal): old text drew differently and the
  first edit rewrote it; the audit refused it against the rule that old plain text renders as it did.
- **No migration, plain where the editor's round trip differs, a "Format" action to switch**: cheaper, but nothing records
  the choice, and a literal `**x**` stays ambiguous forever.
- **A second, Projects-only editor**: two editors to keep, and a description would not read as a comment or a message does.
- **Mentions in the description**: a mention means a notification, and a description has no resolved-mention list or
  notice path. A comment mentions; the description does not, until that path exists.

**Not changed, and said.** Search (`search.ts`) keeps the raw text, so a Markdown description's excerpt can show `**`
marks.
Paste is plain words: formatting copied from a web page is not kept (drop keeps it, through the editor's schema);
converting pasted HTML needs Chat's paste code, which is Chat's. The owner accepted this limit on 2026-12-09.

**Cost of reversing.** `ALTER TABLE work_items DROP COLUMN body_format` (the migration's header) and the plain field back in
`item-description.tsx`. Descriptions written `markdown` meanwhile keep their Markdown characters, which then show as typed.
The editor's move into the core can stay.
