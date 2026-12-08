/**
 * The words a formatted editor (`rich-editor.tsx`) and the plain one beside it share: where the caret is, and the kinds of
 * Markdown a button or a key puts in. Chat's composer and an item's description in Projects both write with them.
 */

/** What the caret covers: a point when `start` and `end` are equal. */
export interface Selection {
  readonly start: number;
  readonly end: number;
}

/**
 * What a button or a key inserts (D-110, D-181). Each is markdown the renderer draws and nothing else —
 * there is no editor here, only text put where the caret is. `code` is a fenced block; `inlineCode` a span.
 */
export type MarkdownKind =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'inlineCode'
  | 'link'
  | 'bullets'
  | 'numbers'
  | 'tasks'
  | 'quote'
  | 'code'
  | 'table'
  | 'mention';
