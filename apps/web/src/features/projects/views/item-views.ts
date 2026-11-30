/**
 * The ways a set of work items can be seen (the owner's call: views are a pluggable set). A view is one file of its own,
 * loaded the first time it is chosen, that draws the items it is given; the screen around it keeps what every view shares —
 * the heading, the new item field, the filter, the loading, empty and failed states, and the next page. Adding a view is
 * writing its file and naming it in `ITEM_VIEWS`; no screen, switcher or address changes.
 *
 * The view chosen is in the address (`?view=`), the first of the list when it names none, so a link opens the same view.
 */
import type { WorkItem, WorkspaceMember } from '@purlay/types';
import type { GlyphName } from '../../../components/icon';
import type { ArrivalProps } from '../../../ui/arrival';
import type { PlainKey } from '../../../i18n/types';

/** What a view is given: the items in the list's order and what it needs to show and change them. */
export interface ItemViewProps {
  readonly items: readonly WorkItem[];
  readonly members: readonly WorkspaceMember[];
  /** Whether the person may delete this item, the rule the server holds. */
  readonly canDelete: (item: WorkItem) => boolean;
  /** How an item just added rises into the list, once. */
  readonly arrival: (id: string) => ArrivalProps;
  /** What the items are, for a screen reader: the list's name. */
  readonly label: string;
  /** Changes when the list shown is another (a filter): what was open in the view closes. */
  readonly scope: string;
  /** The screen's heading: where focus goes when the last item leaves the view. */
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
}

export interface ItemView<Props extends object = ItemViewProps> {
  /** In the address: `?view=<id>`. */
  readonly id: string;
  readonly label: PlainKey;
  readonly glyph: GlyphName;
  readonly load: () => Promise<{ readonly default: React.ComponentType<Props> }>;
}

export const ITEM_VIEWS: readonly [ItemView, ...ItemView[]] = [
  {
    id: 'list',
    label: 'projects.view.list',
    glyph: 'bullet-list',
    load: () => import('./list-view'),
  },
];

/** The address's name for the view. */
export const VIEW_PARAM = 'view';

/** The view an address names among these; the first for anything else. */
export const viewIn = <Props extends object = ItemViewProps>(
  search: string,
  views: readonly [ItemView<Props>, ...ItemView<Props>[]] = ITEM_VIEWS as never,
): ItemView<Props> => {
  const named = new URLSearchParams(search).get(VIEW_PARAM);
  return views.find((view) => view.id === named) ?? views[0];
};
