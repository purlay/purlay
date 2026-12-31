/**
 * How tall a card's row is in a windowed Board column (`WindowedRows`), by the view's density and by whether it holds the line of
 * fields; and how tall a card left to its own height is taken to be until it is drawn (`use-band-window.ts`).
 */
import { useCallback, useMemo } from 'react';
import { lengthPx } from '@purlay/tokens';
import type { SavedViewDensity, SnapshotItem } from '@purlay/types';
import { DEFAULT_HIDDEN_SET } from '../parts/view-fields';
import { textLinePixels, useRowHeight } from './row-parts';

/** A windowed column's row per density: the card and the gap under it (`size-card-row*`, D-394). */
const CARD_ROW: Readonly<Record<SavedViewDensity, string>> = {
  compact: '--size-card-row-compact',
  comfortable: '--size-card-row',
  spacious: '--size-card-row-spacious',
};

/**
 * What the line of a card's fields adds to a windowed row (F7): its height and the density's gap over it (`AIR` in
 * `board-card.tsx`), from the tokens. A card that holds none of the fields shown has no such line, and no room for it (#2203).
 */
const VALUES_LINE_PX: Readonly<Record<SavedViewDensity, number>> = {
  compact: lengthPx['size-pill-sm'] + lengthPx['space-1'],
  comfortable: lengthPx['size-pill-sm'] + lengthPx['space-2'],
  spacious: lengthPx['size-pill-sm'] + lengthPx['space-3'],
};

export const useCardHeights = (
  density: SavedViewDensity,
  /** Whether a card draws the line of the project's fields (F7). */
  holdsValues: (card: SnapshotItem) => boolean,
): { readonly rowHeight: number; readonly heightOf: (card: SnapshotItem) => number } => {
  const rowHeight = useRowHeight(CARD_ROW[density], CARD_ROW[density]);
  const heightOf = useCallback(
    (card: SnapshotItem): number => rowHeight + (holdsValues(card) ? VALUES_LINE_PX[density] : 0),
    [rowHeight, holdsValues, density],
  );
  return { rowHeight, heightOf };
};

/** The gap under a card: 4 compact, 8 otherwise (Board design v1), which its windowed row holds. */
export const CARD_GAP_PX: Readonly<Record<SavedViewDensity, number>> = {
  compact: lengthPx['space-1'],
  comfortable: lengthPx['space-2'],
  spacious: lengthPx['space-2'],
};

/** What the line of a card's badges takes, with the density's gap over it; a compact card has none. */
const BADGES_PX: Readonly<Record<SavedViewDensity, number>> = {
  compact: 0,
  comfortable: lengthPx['size-pill-sm'] + lengthPx['space-2'],
  spacious: lengthPx['size-pill-sm'] + lengthPx['space-3'],
};

/** About how many letters of a title fit a card's line at its usual width. */
const TITLE_LINE_LETTERS = 32;

/**
 * How tall a card not drawn yet will stand, guessed from what it holds: the fullest card's height, without the badges it has not
 * and the second line its title does not reach. Put right as it is drawn.
 */
export const useCardGuess = (
  density: SavedViewDensity,
  holdsValues: (card: SnapshotItem) => boolean,
  hidden: ReadonlySet<string> = DEFAULT_HIDDEN_SET,
): ((card: SnapshotItem) => number) => {
  const { heightOf } = useCardHeights(density, holdsValues);
  const titleLine = useMemo(() => textLinePixels('row'), []);
  return useCallback(
    (card: SnapshotItem): number => {
      const badged = card.priority !== 'none' && !hidden.has('priority');
      const oneLine = density !== 'compact' && card.title.length <= TITLE_LINE_LETTERS;
      return (
        heightOf(card) -
        CARD_GAP_PX[density] -
        (badged ? 0 : BADGES_PX[density]) -
        (oneLine ? titleLine : 0)
      );
    },
    [heightOf, titleLine, density, hidden],
  );
};
