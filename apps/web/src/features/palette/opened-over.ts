/** What the page had as the palette opened over it: its field takes the focus, and the page's selection goes with that (D-213). */
import { useLayoutEffect, useState } from 'react';
import { readSelection, type Selected } from '../../lib/selection';

interface OpenedOver {
  /** What had the focus: the module sources find the item in focus from it (D-420). */
  readonly from: HTMLElement | null;
  readonly selected: Selected | null;
}

/** Read before Radix moves the focus in: its auto focus is a passive effect, after this one. */
export const useOpenedOver = (open: boolean): OpenedOver => {
  const [over, setOver] = useState<OpenedOver>({ from: null, selected: null });
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    setOver({
      from: active instanceof HTMLElement && active !== document.body ? active : null,
      selected: readSelection(),
    });
  }, [open]);
  return over;
};
