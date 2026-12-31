/**
 * The list's filter bar (#2386, the approved picture): a chip for each of five facts, each opening the one filter card (D-542)
 * on its own condition, and a sixth while a condition no chip names holds. The views menu stands at its end. The card's foot
 * says no count here: the list is read a page at a time.
 */
import * as Popover from '@radix-ui/react-popover';
import { useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { useToday } from '../today';
import { FilterCard } from '../views/filter-card';
import type { FilterChoices, Saying } from '../views/filter-choices';
import type { ClauseKey } from '../views/filter-draft';
import type { ListFilter } from '../views/list-filter';
import { chipValue, otherConditions, type ChipFact } from './filter-words';
import type { ListOnly } from './view-model';

interface ChipProps {
  readonly glyph: WorkGlyphName;
  readonly name: string;
  readonly value: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: React.ReactNode;
}

const Chip = ({
  glyph,
  name,
  value,
  open,
  onOpenChange,
  children,
}: ChipProps): React.JSX.Element => (
  <Popover.Root open={open} onOpenChange={onOpenChange}>
    <Popover.Trigger asChild>
      <WorkButton glyph={glyph} press="grown">
        {name} <span className="font-normal text-ink-tertiary">{value}</span>
        <WorkGlyph name="chevron" className="text-ink-tertiary" />
      </WorkButton>
    </Popover.Trigger>
    {open ? children : null}
  </Popover.Root>
);

type ChipId = ChipFact | 'state' | 'other';

export const FilterBar = ({
  filter,
  only,
  choices,
  onFilter,
  onClearOnly,
  end,
}: {
  readonly filter: ListFilter;
  readonly only: ListOnly | null;
  readonly choices: FilterChoices;
  readonly onFilter: (filter: ListFilter) => void;
  readonly onClearOnly: () => void;
  readonly end: React.ReactNode;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const saying: Saying = { t, locale, today: useToday() };
  const [open, setOpen] = useState<ChipId | null>(null);
  const card = (on: ClauseKey | null, standing = false): React.JSX.Element => (
    <FilterCard
      on={on}
      standing={standing}
      choices={choices}
      filter={filter}
      onFilter={onFilter}
      onCloseAutoFocus={() => undefined}
    />
  );
  const shared = (id: ChipId): Pick<ChipProps, 'open' | 'onOpenChange'> => ({
    open: open === id,
    onOpenChange: (opens): void => {
      setOpen(opens ? id : null);
    },
  });
  const factChip = (
    fact: ChipFact,
    glyph: WorkGlyphName,
    name: string,
    all: string,
  ): React.JSX.Element => {
    const held = chipValue(filter, fact, choices, saying);
    const value =
      held.kind === 'all'
        ? all
        : held.kind === 'sets'
          ? t('projects.allItems.chip.inGroups')
          : held.more === 0
            ? held.words
            : `${held.words} +${format.number(held.more)}`;
    return (
      <Chip glyph={glyph} name={name} value={value} {...shared(fact)}>
        {/* A condition held by "or" sets alone is in the card's groups already: none is added for it. */}
        {card(held.kind === 'sets' ? null : fact)}
      </Chip>
    );
  };
  const others = otherConditions(filter);
  const onlyName =
    only === null
      ? null
      : t(only === 'mine' ? 'projects.toolbar.mine' : 'projects.toolbar.overdue');
  return (
    <div
      role="group"
      aria-label={t('projects.allItems.filters')}
      className="mt-4 flex flex-wrap items-center gap-2"
    >
      {factChip(
        'projects',
        'folder',
        t('projects.mine.column.project'),
        t('projects.allItems.chip.all'),
      )}
      {factChip(
        'assignees',
        'user',
        t('projects.allItems.chip.assignee'),
        t('projects.allItems.chip.anyone'),
      )}
      <Chip
        glyph="status"
        name={t('projects.list.column.status')}
        value={t(
          filter.hideFinished === true
            ? 'projects.allItems.chip.open'
            : 'projects.allItems.chip.all',
        )}
        {...shared('state')}
      >
        {card(null, true)}
      </Chip>
      {factChip(
        'priorities',
        'signal',
        t('projects.list.column.priority'),
        t('projects.allItems.chip.all'),
      )}
      {factChip('due', 'calendar', t('projects.list.column.due'), t('projects.allItems.chip.all'))}
      {others === 0 ? null : (
        <Chip
          glyph="filter"
          name={t('projects.allItems.chip.other')}
          value={format.number(others)}
          {...shared('other')}
        >
          {card(null)}
        </Chip>
      )}
      {onlyName === null ? null : (
        <WorkButton
          glyph="close"
          press="grown"
          aria-label={t('projects.allItems.chip.remove', { name: onlyName })}
          onClick={onClearOnly}
        >
          {onlyName}
        </WorkButton>
      )}
      <div className="ml-auto flex items-center border-l-hairline border-table-divider pl-2 max-phone:border-none max-phone:pl-0">
        {end}
      </div>
    </div>
  );
};
