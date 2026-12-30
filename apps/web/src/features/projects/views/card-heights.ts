/** How tall a card's row is in a windowed Board column (`WindowedRows`), by the view's density and by whether it holds the line of fields. */
import { useCallback } from 'react';
import { lengthPx } from '@purlay/tokens';
import type { SavedViewDensity, SnapshotItem } from '@purlay/types';
import { useRowHeight } from './row-parts';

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
