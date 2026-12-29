/**
 * A same-field conflict of a List cell's save (spec §7.4, D-458): said on the note line under its row, which asks as a dialog
 * where the person is still on the cell.
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { isNowhere } from '../../../ui/focus-home';
import { CELL_ATTRIBUTE } from '../../../ui/grid-focus';
import { withShown, type ShownFields } from '../fields/field-values';
import { conflictWords, type ConflictEnd } from './cell-conflict';
import type { EditableColumn } from './cell-edit';
import { isOnCell } from './cell-editor';
import type { ConflictSaid, ProjectWork, SaidByView } from './project-views';
import type { FocusBack } from './use-focus-back';
import type { InnerBoxes } from './use-row-motion';

/** What the List says itself of a save of a cell; `shown` is what the save shows, the person's value. */
export type SaidHere = (
  itemId: string,
  column: EditableColumn,
  shown: ShownFields,
  more?: Pick<SaidByView, 'unsent' | 'reread'>,
) => SaidByView;

export interface CellConflict {
  /** The item whose note line asks as a dialog now, or none. */
  readonly asks: string | null;
  readonly saidHere: SaidHere;
  /** A conflict's note answered from its line: the focus goes back to its cell when it asked and was answered by a key. */
  readonly answer: (itemId: string, how: ConflictEnd, answer: () => void) => void;
}

export const useCellConflict = ({
  work,
  index,
  inner,
  listBox,
  focusBack,
}: {
  readonly work: ProjectWork;
  /** Where each item is drawn. */
  readonly index: ReadonlyMap<string, number>;
  readonly inner: InnerBoxes;
  /** The List's own box, whose tab stop a gone conflict hands the focus to. */
  readonly listBox: React.RefObject<HTMLElement | null>;
  readonly focusBack: FocusBack;
}): CellConflict => {
  const { t, locale } = useI18n();
  const latest = useRef({ work, t, locale });
  latest.current = { work, t, locale };
  // The conflict whose note line asks as a dialog: the person was on its cell when it came. One at a time, the latest in place
  // of an earlier one; its words and its Use mine are the item's note.
  const [asking, setAsking] = useState<{
    readonly itemId: string;
    readonly column: EditableColumn;
  } | null>(null);
  const askingNow = asking !== null && work.notes.get(asking.itemId)?.conflict !== undefined;
  // Its note answered (or the row changed again) or its row no longer drawn (deleted, filtered out): it asks no longer. With
  // the focus left on the page's body as its line went, the focus goes to the List's row with the tab stop.
  const askingGone = asking !== null && (!askingNow || !index.has(asking.itemId));
  useEffect(() => {
    if (!askingGone) return;
    setAsking(null);
    if (isNowhere()) listBox.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [askingGone]);
  return {
    asks: askingNow ? asking.itemId : null,
    saidHere: (itemId, column, shown, more = {}) => ({
      ...more,
      conflict: (asked): ConflictSaid => {
        const { work: now, t: words, locale: language } = latest.current;
        const said = conflictWords(
          words,
          language,
          now,
          column,
          asked.by,
          asked.current,
          withShown(asked.current, shown),
        );
        const cell = inner.current.get(itemId)?.querySelector(`[${CELL_ATTRIBUTE}="${column}"]`);
        // On the cell or its pill: one whose editor is open again is being typed in, and is not taken from.
        const onCell = cell !== undefined && cell !== null && isOnCell(cell, column);
        if (onCell) setAsking({ itemId, column });
        else setAsking((was) => (was?.itemId === itemId ? null : was));
        return { words: asked.by === 'oneself' ? { ...said, own: true } : said };
      },
    }),
    answer: (itemId, how, answer): void => {
      const asked = asking?.itemId === itemId ? asking : null;
      setAsking(null);
      if (asked !== null && how === 'key')
        focusBack({ itemId, column: asked.column, then: 'focus' });
      else if (asked === null) focusBack({ itemId, then: 'row' });
      answer();
    },
  };
};
