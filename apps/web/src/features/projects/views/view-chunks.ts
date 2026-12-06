/**
 * A view's code, in a chunk of its own (D-369): loaded the first time the view is drawn, or ahead of it — a screen asks when it
 * is idle, and the views bar when a tab is pointed at or focused — so building the view never waits on the network.
 */
import { preloadable, type Preloadable } from '../parts/preloadable';
import type { ItemView, ItemViewProps } from './item-views';

/** What a view's chunk is loaded from. */
type Loads<Props extends object> = Pick<ItemView<Props>, 'load'>;

// One component per view, made once: a new one on each draw would load and mount the view again.
const loaded = new Map<object, unknown>();
const preloadableOf = <Props extends object>(view: Loads<Props>): Preloadable<Props> => {
  const known = loaded.get(view);
  if (known !== undefined) return known as Preloadable<Props>;
  const made = preloadable(view.load);
  loaded.set(view, made);
  return made;
};

/** The view's component, loaded the first time it is drawn, or drawn at once if `preloadView` fetched it. */
export const componentOf = <Props extends object = ItemViewProps>(
  view: Loads<Props>,
): React.ComponentType<Props> => preloadableOf(view).Component;

/** Fetches a view's chunk before it is chosen. */
export const preloadView = <Props extends object>(view: Loads<Props>): Promise<unknown> =>
  preloadableOf(view).preload();
