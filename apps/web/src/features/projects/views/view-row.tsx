/**
 * The view's own controls, under the views' bar (views spec §2, `view-bar.tsx`): the search first, then the filter, then what
 * the view on screen has of its own (`group-menu.tsx`, `list-tools.tsx`, `board-tools.tsx`), New item at the row's end. The
 * Timeline and the Calendar have no group or sort of their own: their controls are drawn by the view (D-398, D-406).
 */
import { memo } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { SplitActionButton, type SplitActionButtonProps } from '../parts/split-action-button';
import { WorkButton } from '../parts/work-button';
import { toolbarSearchClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import type { Arrangement } from './arrangement';
import { BoardTools } from './board-tools';
import { FilterButton, type ToolbarFilter } from './filter-menu';
import { GroupMenu } from './group-menu';
import { ListTools } from './list-tools';
import { PhoneOptions } from './phone-options';
import type { ShippedViewKind } from './shipped-views';

export interface ToolbarSearch {
  readonly query: string;
  readonly setQuery: (query: string) => void;
}

/**
 * New item: the kinds the person may add, the one it makes by default, and what making and choosing one do. With two kinds or
 * more (a task, a bug, an epic) it is a split whose menu makes any of them and remembers the last one (buttons v1 §7).
 */
export type NewItemChoice = Pick<
  SplitActionButtonProps,
  'options' | 'defaultId' | 'onRun' | 'onChoose' | 'templates' | 'onTemplate'
>;

/** Narrower than a desk the search gives up its width first, down to 120 px, so New item keeps the line at 1180 (spec §3.4). */
const Search = ({ query, setQuery }: ToolbarSearch): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <label className="relative flex items-center max-desk:min-w-30 max-desk:max-w-search max-desk:flex-1 max-phone:max-w-none max-phone:min-w-0">
      <VisuallyHidden>{t('projects.toolbar.search')}</VisuallyHidden>
      <WorkGlyph name="search" className="pointer-events-none absolute left-3 text-ink-tertiary" />
      <input
        type="search"
        value={query}
        autoComplete="off"
        placeholder={t('projects.toolbar.search')}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        className={cn(toolbarSearchClasses, 'max-desk:w-full')}
      />
    </label>
  );
};

const NewItemButton = ({ choice }: { readonly choice: NewItemChoice }): React.JSX.Element => {
  const { t } = useI18n();
  if (choice.options.length > 1 || choice.templates.length > 0)
    return (
      <SplitActionButton
        {...choice}
        label={t('projects.toolbar.newItem')}
        moreLabel={t('projects.toolbar.otherKinds')}
        describeDefault={(option) => t('projects.toolbar.makesKind', { kind: option.label })}
        className="ml-auto"
      />
    );
  return (
    // A toolbar's primary is the toolbar's height (32); only a page's head keeps the 36 (polish v5.2).
    <WorkButton
      tier="primary"
      glyph="plus"
      height="control"
      press="grown"
      onClick={() => {
        choice.onRun(choice.defaultId);
      }}
      className="ml-auto"
    >
      {t('projects.toolbar.newItem')}
    </WorkButton>
  );
};

/**
 * Memoised: drawn again when what it shows changes, never for a change of an item that leaves its toolbar as it was, as a
 * status change does (D-369: its three menus and its tips were drawn again for every status change).
 */
export const ViewRow = memo(function ViewRow({
  kind,
  empty,
  search,
  filter,
  arrangement,
  newItem,
}: {
  /** The type of the view on screen. */
  readonly kind: ShippedViewKind;
  /**
   * Whether the project has no items at all: then there is nothing to filter, group, sort or space out, and its empty state
   * holds the one New item, so the bar offers the search alone (polish v5.2: one primary per region).
   */
  readonly empty: boolean;
  readonly search: ToolbarSearch;
  readonly filter: ToolbarFilter;
  readonly arrangement: Arrangement;
  /** None where an item cannot be added (an archived project, a guest). */
  readonly newItem: NewItemChoice | null;
}): React.JSX.Element {
  return (
    <div className="mt-3-25 flex flex-wrap items-center gap-2">
      <Search {...search} />
      {empty ? null : (
        <>
          <FilterButton filter={filter} />
          {kind === 'list' || kind === 'board' ? (
            <GroupMenu board={kind === 'board'} arrangement={arrangement} />
          ) : null}
          {kind === 'list' ? <ListTools arrangement={arrangement} /> : null}
          {kind === 'board' ? <BoardTools arrangement={arrangement} /> : null}
          <PhoneOptions kind={kind} filter={filter} arrangement={arrangement} />
          {newItem === null ? null : <NewItemButton choice={newItem} />}
        </>
      )}
    </div>
  );
});
