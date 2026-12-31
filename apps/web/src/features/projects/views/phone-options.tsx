/**
 * A phone has no room for three labelled buttons beside the search: one 40px button opens the filter, the grouping and the sort
 * as one menu, pressed while a filter keeps items out (G0a, the approved design hides them at 720 and below).
 */
import { useId, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { WorkButton } from '../parts/work-button';
import { WorkMenuSeparator } from '../parts/work-menu';
import type { Arrangement } from './arrangement';
import { boardGroupingPhrase } from './board-grouping-words';
import { BoardColumnItems, NO_FIELDS } from './board-tools';
import { FilterMenu, filterCountOf, type ToolbarFilter } from './filter-menu';
import { groupingPhrase } from './grouping-choices';
import { ListGroupItems } from './list-tools';
import type { ShippedViewKind } from './shipped-views';
import { SortChainSection, SortGroup } from './sort-menu';
import { sortSentence } from './sort-words';

/**
 * The sort and grouping in force, in the words the desk’s buttons use: the one button here shows neither (#1872). None for a
 * view with neither.
 */
const arranged = (t: Translate, kind: ShippedViewKind, arrangement: Arrangement): string | null => {
  if (kind !== 'list' && kind !== 'board') return null;
  const { shown, fields } = arrangement;
  const group =
    kind === 'list' ? groupingPhrase(t, arrangement) : boardGroupingPhrase(t, arrangement);
  return [
    sortSentence(t, shown.sort, kind === 'list' ? fields : NO_FIELDS),
    `${t('projects.toolbar.group')} ${group}`,
  ].join('; ');
};

export const PhoneOptions = ({
  kind,
  filter,
  arrangement,
}: {
  readonly kind: ShippedViewKind;
  readonly filter: ToolbarFilter;
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { shown, fields, drag, actions } = arrangement;
  // Kept while the options are shut, so a key added (which closes them) leaves the chain open for the next.
  const [chainOpen, setChainOpen] = useState(false);
  const list = kind === 'list';
  const saidId = useId();
  const said = arranged(t, kind, arrangement);
  const sort = {
    chain: shown.sort,
    onSort: (next: typeof shown.sort): void => {
      actions.sortBy?.(next);
    },
    // The List's phone sorts by the project's own fields too (D-457, F6); the Board reads its own keys alone.
    fields: list ? fields : NO_FIELDS,
  };
  return (
    <>
      {said === null ? null : (
        <span id={saidId} hidden>
          {said}
        </span>
      )}
      <FilterMenu
        filter={filter}
        label={t('projects.toolbar.viewOptions')}
        className="phone:hidden"
        trigger={(cardOpen) => (
          <WorkButton
            glyph="filter"
            press="grown"
            aria-label={t('projects.toolbar.viewOptions')}
            {...(said === null ? {} : { 'aria-describedby': saidId })}
            data-filter-button=""
            aria-pressed={filterCountOf(filter) > 0}
            className="w-10 px-0 aria-pressed:border-accent aria-pressed:text-accent-text"
            {...cardOpen}
          >
            {null}
          </WorkButton>
        )}
      >
        {list || kind === 'board' ? (
          <>
            <WorkMenuSeparator />
            {list ? (
              <ListGroupItems arrangement={arrangement} />
            ) : (
              <BoardColumnItems arrangement={arrangement} />
            )}
            <WorkMenuSeparator />
            <SortGroup {...sort} drag={drag} />
            {/* The List's whole chain, which a phone, with no head to Shift+click, builds here alone (D-432). */}
            {list ? (
              <SortChainSection
                {...sort}
                open={chainOpen}
                onOpenChange={setChainOpen}
                desk={false}
              />
            ) : null}
          </>
        ) : null}
      </FilterMenu>
    </>
  );
};
