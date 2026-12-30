/**
 * Where a description was pressed (D-384). The press lands on the words as they read; the field that takes their place is put
 * under it, and its caret goes where a press in the field itself would have put it.
 */
export interface Press {
  readonly x: number;
  readonly y: number;
  /** The letters before the press, where the words are drawn as they are written; `null` where they are not. */
  readonly letters: number | null;
}

/** What a page is asked where it has no `caretPositionFromPoint`: Safari before 18.4, and Chrome before 128. */
interface OlderPage {
  readonly caretRangeFromPoint?: (x: number, y: number) => Range | null;
}

/** The place in the page's text under a point. */
const placeAt = (x: number, y: number): { readonly node: Node; readonly offset: number } | null => {
  if (typeof document.caretPositionFromPoint === 'function') {
    const place = document.caretPositionFromPoint(x, y);
    return place === null ? null : { node: place.offsetNode, offset: place.offset };
  }
  const older: OlderPage = document;
  const range = older.caretRangeFromPoint?.(x, y) ?? null;
  return range === null ? null : { node: range.startContainer, offset: range.startOffset };
};

/** A press on `drawn`, which shows the text `written`. */
export const pressOn = (drawn: HTMLElement, written: string, x: number, y: number): Press => {
  const place = placeAt(x, y);
  if (place === null || !drawn.contains(place.node) || drawn.textContent !== written)
    return { x, y, letters: null };
  const before = document.createRange();
  before.setStart(drawn, 0);
  before.setEnd(place.node, place.offset);
  return { x, y, letters: before.toString().length };
};

/** Puts the caret of an editor, which has the focus, where the press was; it reads it from the page as after its own press. */
export const caretUnder = ({ x, y }: Press, editor: HTMLElement): void => {
  const place = placeAt(x, y);
  if (place === null || !editor.contains(place.node)) return;
  document.getSelection()?.collapse(place.node, place.offset);
};
