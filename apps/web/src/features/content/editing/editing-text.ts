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

/** The parts of a keyboard event a formatting key is read from: nothing the DOM adds. */
export interface KeyLike {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  /** On a keyboard event itself: whether AltGraph is down (the DOM's own question; AltGr is Ctrl+Alt on Windows). */
  readonly getModifierState?: (key: 'AltGraph') => boolean;
}

/**
 * What a key asks for in the box, or `null` when it is only typing (D-181). Either of Ctrl and Meta, as the
 * palette's key is read, so the behaviour never depends on the platform — only the tooltip's words do.
 * Ctrl+K is not here: it is the palette's. The digit keys are read by their *position* (`code`), since
 * Shift turns a digit into a different character on every layout, and so is the one letter that needs
 * Alt as well: Ctrl/Meta+Alt+Shift+C is a code block (Slack's chord; plain Ctrl+Shift+C is the browser's
 * inspector, which a page cannot have). AltGr is Ctrl+Alt on Windows, and on some layouts (Polish
 * programmer's, for one) AltGr+Shift+C types a letter, so a chord the browser says is AltGraph is typing.
 */
export const formatKey = (event: KeyLike): Exclude<MarkdownKind, 'mention'> | 'preview' | null => {
  if (!(event.ctrlKey || event.metaKey)) return null;
  if (event.altKey) {
    const chord = event.shiftKey && event.code === 'KeyC';
    return chord && event.getModifierState?.('AltGraph') !== true ? 'code' : null;
  }
  const letter = event.key.toLowerCase();
  if (!event.shiftKey) {
    if (letter === 'b') return 'bold';
    if (letter === 'i') return 'italic';
    if (letter === 'e') return 'inlineCode';
    return null;
  }
  if (letter === 'x') return 'strike';
  if (letter === 'u') return 'link';
  if (letter === 'p') return 'preview';
  if (event.code === 'Digit8') return 'bullets';
  if (event.code === 'Digit7') return 'numbers';
  if (event.code === 'Digit9') return 'quote';
  return null;
};
