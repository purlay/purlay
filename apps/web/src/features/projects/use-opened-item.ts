/** The item open in the panel beside a project's views, which the address names (`?item=`). */
import { useCallback, useRef, useState } from 'react';
import { useRoute } from '../../router/router-provider';
import { useGo } from './screen-address';
import type { PanelAsk } from './views/project-views';
import type { DrawnView } from './views/view-handle';

export const ITEM_PARAM = 'item';

export interface OpenedItem {
  readonly id: string | null;
  /**
   * Whether the screen arrived with it, until the person opens another or closes it: its panel stands from the start, waiting in
   * its shape, and does not slide in over itself when the item lands (D-441).
   */
  readonly arrived: boolean;
  /** What its panel was asked to open on (the item menu's Change due date, Add sub-item; D), and when. */
  readonly ask: { readonly what: PanelAsk; readonly at: number } | null;
  /** The same function while the screen shows the project. */
  readonly open: (itemId: string, what?: PanelAsk) => void;
  readonly close: () => void;
}

/** What the panel of `id` was asked to open on; that item's alone, so Back to another after it was moved away opens nothing. */
export const useAsked = (
  id: string | null,
): {
  readonly ask: OpenedItem['ask'];
  /** Asks for `what` on an item about to be opened; nothing asked forgets the last. */
  readonly askFor: (itemId: string, what: PanelAsk | undefined) => void;
  readonly forget: () => void;
} => {
  const [ask, setAsk] = useState<{
    readonly itemId: string;
    readonly what: PanelAsk;
    readonly at: number;
  } | null>(null);
  const asks = useRef(0);
  const askFor = useCallback((itemId: string, what: PanelAsk | undefined): void => {
    asks.current += 1;
    setAsk(what === undefined ? null : { itemId, what, at: asks.current });
  }, []);
  const forget = useCallback((): void => {
    setAsk(null);
  }, []);
  return { ask: ask?.itemId === id ? ask : null, askFor, forget };
};

export const useOpenedItem = (
  /** Where the focus goes once the panel closes: the item's row or card, in the view drawn. */
  view: DrawnView,
): OpenedItem => {
  const { search } = useRoute();
  const go = useGo();
  const id = new URLSearchParams(search).get(ITEM_PARAM);
  const [arrivedWith, setArrivedWith] = useState(id);
  if (arrivedWith !== null && id !== arrivedWith) setArrivedWith(null);
  const { ask, askFor, forget } = useAsked(id);
  const latestGo = useRef(go);
  latestGo.current = go;
  const open = useCallback(
    (itemId: string, what?: PanelAsk): void => {
      askFor(itemId, what);
      latestGo.current({ [ITEM_PARAM]: itemId });
    },
    [askFor],
  );
  const close = useCallback((): void => {
    // What the panel was asked to open on goes with it: Back to the item does not open its date field again.
    forget();
    go({ [ITEM_PARAM]: null });
    if (id !== null) view.current?.focusItem(id);
  }, [forget, go, id, view]);
  return {
    id,
    arrived: id !== null && id === arrivedWith,
    ask,
    open,
    close,
  };
};
