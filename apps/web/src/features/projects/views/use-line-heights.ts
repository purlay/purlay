/**
 * How tall each of the List's lines is, for the window's arithmetic (`WindowedRows`): the tokens' heights by the view's density,
 * a phone's own, and the two that are measured as they are drawn — a note line's, and the reason under an open add line (D-458).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SavedViewDensity } from '@purlay/types';
import { barRoomPixels } from '../parts/selection-bar';
import { inTwoLevels } from './group-lines';
import type { ProjectWork } from './project-views';
import { textLinePixels, tokenPixels } from './row-parts';
import { goneNoteKeys, isNoteLineKey } from './note-lines';
import type { Line } from './tree-lines';

/** The heights are the tokens', in pixels as the window's arithmetic needs them (design §3, sizes row/stage/refusal). */
interface ListSizes {
  readonly row: number;
  readonly medium: number;
  readonly head: number;
  readonly compact: number;
  readonly phoneRow: number;
  readonly heading: number;
  readonly subheading: number;
  readonly stagePhone: number;
  readonly groupPhone: number;
  readonly bulkBar: number;
  readonly refusal: number;
  readonly deskNote: number;
  readonly phoneRefusalMore: number;
  readonly phoneBlockedMore: number;
}

const readSizes = (): ListSizes => ({
  row: tokenPixels('--size-row-comfortable'),
  medium: tokenPixels('--size-row-medium'),
  // The head row of column heads (`h-9`), sticky over the rows inside the scroller.
  head: tokenPixels('--space-9'),
  compact: tokenPixels('--size-row-compact'),
  // Two lines of title at most, then its date and face (G0c UX-H2): a longer title is cut, never drawn over the next row.
  phoneRow: tokenPixels('--size-row-phone'),
  // At a desk every heading is a white row 48 tall at every density, a step over the standard row (D-445, D-458).
  heading: tokenPixels('--size-row-comfortable'),
  // A sub-group's (D-542), a step under its group's, on a phone too.
  subheading: tokenPixels('--space-9'),
  // On a phone a heading's progress and date wrap under its pill (G0c UX-H2): a windowed List gives it that line.
  stagePhone: tokenPixels('--size-stage-head-phone'),
  groupPhone:
    tokenPixels('--size-stage-head') -
    tokenPixels('--size-control') +
    tokenPixels('--size-group-pill') -
    tokenPixels('--space-1'),
  // The chosen rows' bar over the List's foot.
  bulkBar: barRoomPixels(),
  refusal: tokenPixels('--size-refusal'),
  // A note line at a desk with one line of words (D-458, `cell-conflict.tsx`): its 28 buttons, the card's 8 above and
  // below them inside its two hairlines, the line's 8 under the card and its own hairline. As drawn, so its first
  // measure sets nothing and the List is drawn once.
  deskNote:
    3 * tokenPixels('--stroke-hairline') +
    3 * tokenPixels('--space-2') +
    tokenPixels('--size-small'),
  // One more line of the refusal's note (`text-note`): its second sentence wraps once at a phone's width.
  phoneRefusalMore: textLinePixels('note'),
  // A blocked finish's line on a phone: its words wrap three more times, and its actions take a 44 row of their own.
  phoneBlockedMore:
    3 * textLinePixels('note') + tokenPixels('--size-touch') + tokenPixels('--space-2'),
});

/** The heights measured as they are drawn, by their lines' keys, and what a line says its own with. */
const useSaidHeights = (
  noteGuess: number,
  notes: ProjectWork['notes'],
): {
  readonly said: ReadonlyMap<string, number>;
  readonly saidFor: (key: string) => (height: number) => void;
} => {
  // How tall the reason under each open add line is, by its key (G0a B2); a note line's height as drawn, by its key, too (D-458).
  const [said, setSaid] = useState<ReadonlyMap<string, number>>(new Map());
  const noteGuessNow = useRef(noteGuess);
  noteGuessNow.current = noteGuess;
  // One stable callback per line, so a line's reason is measured again only when it changes. A height the window already
  // places the line by (the one last said, else the guess) sets nothing: even an update that ends in the same state has React
  // draw the whole List again before the frame to find so, which a note line's first measure did (D-458).
  const saidCallbacks = useRef(new Map<string, (height: number) => void>());
  const saidHeights = useRef(new Map<string, number>());
  const saidFor = useCallback((key: string): ((height: number) => void) => {
    const known = saidCallbacks.current.get(key);
    if (known !== undefined) return known;
    const made = (height: number): void => {
      const placedBy =
        saidHeights.current.get(key) ?? (isNoteLineKey(key) ? noteGuessNow.current : 0);
      if (placedBy === height) return;
      if (height === 0) saidHeights.current.delete(key);
      else saidHeights.current.set(key, height);
      setSaid((was) => {
        const next = new Map(was);
        if (height === 0) next.delete(key);
        else next.set(key, height);
        return next;
      });
    };
    saidCallbacks.current.set(key, made);
    return made;
  }, []);
  // A note line reports no height as it goes (a row scrolled out of the window goes too, and keeps its height): its height and
  // its callback are let go with its note instead (D-458).
  useEffect(() => {
    const gone = goneNoteKeys(saidCallbacks.current.keys(), notes);
    if (gone.length === 0) return;
    for (const key of gone) {
      saidCallbacks.current.delete(key);
      saidHeights.current.delete(key);
    }
    setSaid((was) => {
      const next = new Map(was);
      for (const key of gone) next.delete(key);
      return next.size === was.size ? was : next;
    });
  }, [notes]);
  return { said, saidFor };
};

/** The List's heights: a row's, any line's, and those of the chrome the window keeps rows clear of. */
export interface LineHeights {
  readonly rowHeight: number;
  readonly heightOf: (line: Line) => number;
  /** The column heads', and the totals'. */
  readonly head: number;
  /** A heading's at a desk, and a sub-group's, as their held copies are drawn. */
  readonly heading: number;
  readonly subheading: number;
  /** The chosen rows' bar's. */
  readonly bulkBar: number;
  /** What a line says its measured height with, the same function for as long as the line stays. */
  readonly saidFor: (key: string) => (height: number) => void;
}

export const useLineHeights = ({
  phone,
  density,
  notes,
  addingTo,
}: {
  readonly phone: boolean;
  readonly density: SavedViewDensity;
  readonly notes: ProjectWork['notes'];
  /** The stages whose add line is open: the window lays its rows out again as one opens or closes. */
  readonly addingTo: ReadonlySet<string>;
}): LineHeights => {
  // Read once.
  const sizes = useMemo(readSizes, []);
  // A row's height is the view's density's: 32, 40 or 48 (spec §3.3); a phone's is its own at every density.
  const deskRow = { compact: sizes.compact, comfortable: sizes.medium, spacious: sizes.row }[
    density
  ];
  const rowHeight = phone ? sizes.phoneRow : deskRow;
  // A note line's height until it is measured; on a phone its words and buttons wrap, so a refusal's (D-458).
  const noteGuess = phone ? sizes.refusal : sizes.deskNote;
  const { said, saidFor } = useSaidHeights(noteGuess, notes);
  const heightOf = useCallback(
    (drawn: Line): number => {
      // A carried row's place is as tall as the row it stands for.
      const line = drawn.kind === 'place' ? drawn.line : drawn;
      if (line.kind === 'stage') return phone ? sizes.stagePhone : sizes.heading;
      if (line.kind === 'group') {
        if (line.level === 2) return sizes.subheading;
        return phone && !inTwoLevels(line) ? sizes.groupPhone : sizes.heading;
      }
      // A refusal is two lines; on a phone its second wraps once more.
      if (line.kind === 'refusal')
        return phone
          ? sizes.refusal +
              (line.blocked === undefined ? sizes.phoneRefusalMore : sizes.phoneBlockedMore)
          : sizes.refusal;
      // A note's words wrap as the window narrows: it is as tall as it was drawn, its guess until it is (D-458).
      if (line.kind === 'note') return said.get(line.key) ?? noteGuess;
      if (line.kind === 'add' || line.kind === 'add-stage')
        return deskRow + (line.kind === 'add' ? (said.get(line.key) ?? 0) : 0);
      return rowHeight;
    },
    [rowHeight, deskRow, phone, sizes, noteGuess, addingTo, said],
  );
  return {
    rowHeight,
    heightOf,
    head: sizes.head,
    heading: sizes.heading,
    subheading: sizes.subheading,
    bulkBar: sizes.bulkBar,
    saidFor,
  };
};
