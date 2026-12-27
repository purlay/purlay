/**
 * What a view finds, from the toolbar (design §6.34): Mine or Overdue, Blocked only, the finished hidden, and More filters…, a
 * panel that opens once the menu has gone. A desk's Filter button and a phone's one options button (`phone-options.tsx`) hold
 * the same choices.
 */
import * as Popover from '@radix-ui/react-popover';
import { useRef, useState } from 'react';
import { filterClauses, type ItemFilter } from '@purlay/types';
import type { Formatters } from '../../../i18n/format';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuSeparator,
} from '../parts/work-menu';
import type { Only } from '../project-work';
import type { ChangeView } from './arrangement';
import { MoreFiltersPanel, type FilterChoices } from './more-filters-panel';

export interface ToolbarFilter {
  readonly only: Only | null;
  /** More filters' clauses, the finished hidden and Blocked only, as the address holds them (addendum A2). */
  readonly filter: ItemFilter;
  readonly change: ChangeView;
  readonly overdueCount: number;
  /** How many items are blocked: the chips' count. */
  readonly blockedCount: number;
  /** What More filters offers. */
  readonly choices: FilterChoices;
  /** How many items the filters leave, of all of them: More filters' live count. */
  readonly shownCount: number;
  readonly totalCount: number;
}

type Filtering = Pick<ToolbarFilter, 'only' | 'filter'>;

/** Nothing filtered: `only`, the finished hidden and More filters' clauses all taken away. */
export const NO_FILTER: Filtering = { only: null, filter: {} };

/** How many filters hold, `only` and the finished hidden among them: what the Filter button counts (design §6.34). */
export const filterCountOf = ({ only, filter }: Filtering): number =>
  (only === null ? 0 : 1) + filterClauses(filter);

/** The filter with Blocked only chosen, or without it: left out rather than `false`, so a plain view's state stays plain. */
const withBlocked = (filter: ItemFilter, blocked: boolean): ItemFilter =>
  Object.fromEntries(
    Object.entries({ ...filter, blocked: blocked || undefined }).filter(
      ([, value]) => value !== undefined,
    ),
  );

/**
 * What the Filter button says beside its name: the one filter that holds, in its words, or how many hold when there are more
 * (design §6.34: counted on the Filter button).
 */
const filterWord = (filtering: Filtering, t: Translate, format: Formatters): string => {
  const { only, filter } = filtering;
  const count = filterCountOf(filtering);
  const onlyWord =
    only === null
      ? null
      : t(only === 'mine' ? 'projects.toolbar.mine' : 'projects.toolbar.overdue');
  // Blocked alone, or with Mine or Overdue: said in words ("Overdue, Blocked"), as the design's toolbar reads.
  if (filter.blocked === true && count === 1) return t('projects.chip.blocked');
  if (filter.blocked === true && count === 2 && onlyWord !== null)
    return `${onlyWord}, ${t('projects.chip.blocked')}`;
  if (count > 1) return format.number(count);
  if (onlyWord !== null) return onlyWord;
  return filter.hideFinished === true ? t('projects.toolbar.hideFinished') : format.number(count);
};

const FilterItems = ({
  filter: { only, filter, change, overdueCount, blockedCount },
  onMore,
}: {
  readonly filter: ToolbarFilter;
  /** More filters… chosen. */
  readonly onMore: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const toggleOnly = (chosen: Only): void => {
    change({ only: only === chosen ? null : chosen });
  };
  return (
    <WorkMenuGroup label={t('projects.toolbar.filterLabel')}>
      <WorkMenuChoice
        checked={only === 'mine'}
        mark={<WorkGlyph name="user" className="text-ink-tertiary" />}
        onSelect={() => {
          toggleOnly('mine');
        }}
      >
        {t('projects.toolbar.mine')}
      </WorkMenuChoice>
      <WorkMenuChoice
        checked={only === 'overdue'}
        mark={<WorkGlyph name="calendar" className="text-ink-tertiary" />}
        shortcut={format.number(overdueCount)}
        onSelect={() => {
          toggleOnly('overdue');
        }}
      >
        {t('projects.toolbar.overdue')}
      </WorkMenuChoice>
      {/* A check under the radios, so it combines with Mine or Overdue (G2 design §3.3). */}
      <WorkMenuChoice
        toggle
        checked={filter.blocked === true}
        mark={<WorkGlyph name="lock" className="text-ink-tertiary" />}
        shortcut={format.number(blockedCount)}
        onSelect={() => {
          change({ filter: withBlocked(filter, filter.blocked !== true) });
        }}
      >
        {t('projects.filter.blockedOnly')}
      </WorkMenuChoice>
      <WorkMenuSeparator />
      <WorkMenuChoice
        toggle
        checked={filter.hideFinished === true}
        mark={<WorkGlyph name="eye-off" className="text-ink-tertiary" />}
        onSelect={() => {
          change({ filter: { ...filter, hideFinished: filter.hideFinished !== true } });
        }}
      >
        {t('projects.toolbar.hideFinished')}
      </WorkMenuChoice>
      <WorkMenuSeparator />
      <WorkMenuItem glyph="filter" onSelect={onMore}>
        {t('projects.filter.moreEntry')}
      </WorkMenuItem>
      {filterCountOf({ only, filter }) === 0 ? null : (
        <>
          <WorkMenuSeparator />
          <WorkMenuItem
            glyph="close"
            onSelect={() => {
              change(NO_FILTER);
            }}
          >
            {t('projects.toolbar.clearFilter')}
          </WorkMenuItem>
        </>
      )}
    </WorkMenuGroup>
  );
};

/** A button whose menu begins with the filter's choices, and the More filters panel that menu opens over the same button. */
export const FilterMenu = ({
  filter,
  label,
  trigger,
  className,
  children,
}: {
  readonly filter: ToolbarFilter;
  readonly label: string;
  readonly trigger: React.JSX.Element;
  readonly className: string;
  /** What the menu holds after the filter's choices. */
  readonly children?: React.ReactNode;
}): React.JSX.Element => {
  const [moreOpen, setMoreOpen] = useState(false);
  // More filters… opens once the menu has gone.
  const moreNext = useRef(false);
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <Popover.Root
      open={moreOpen}
      onOpenChange={(open) => {
        if (!open) setMoreOpen(false);
      }}
    >
      <Popover.Anchor asChild>
        <span ref={anchor} className={cn('inline-flex', className)}>
          <WorkMenu
            align="end"
            label={label}
            trigger={trigger}
            onCloseAutoFocus={(event) => {
              if (!moreNext.current) return;
              moreNext.current = false;
              event.preventDefault();
              setMoreOpen(true);
            }}
          >
            <FilterItems
              filter={filter}
              onMore={() => {
                moreNext.current = true;
              }}
            />
            {children}
          </WorkMenu>
        </span>
      </Popover.Anchor>
      {moreOpen ? (
        <MoreFiltersPanel
          choices={filter.choices}
          filter={filter.filter}
          onFilter={(next) => {
            filter.change({ filter: next });
          }}
          shown={filter.shownCount}
          total={filter.totalCount}
          onCloseAutoFocus={(event) => {
            // Back to the button it was opened from: it has no trigger of its own to go back to.
            event.preventDefault();
            anchor.current?.querySelector('button')?.focus();
          }}
        />
      ) : null}
    </Popover.Root>
  );
};

/** A desk's Filter button, pressed while a filter keeps items out. */
export const FilterButton = ({ filter }: { readonly filter: ToolbarFilter }): React.JSX.Element => {
  const { t, format } = useI18n();
  const filtered = filterCountOf(filter) > 0;
  return (
    <FilterMenu
      filter={filter}
      label={t('projects.toolbar.filterLabel')}
      className="max-phone:hidden"
      trigger={
        <WorkButton glyph="filter" data-filter-button="" aria-pressed={filtered}>
          {t('projects.toolbar.filter')}
          {filtered ? (
            <span className="font-normal text-ink-tertiary">{filterWord(filter, t, format)}</span>
          ) : null}
        </WorkButton>
      }
    />
  );
};
