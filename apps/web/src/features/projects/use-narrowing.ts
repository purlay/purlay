/** What the search and the view's filter leave of a project's items, and the Filter button's own words and counts. */
import { useCallback, useMemo, useState } from 'react';
import { clauseGroups, filterClauses, itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useSession } from '../session/session';
import type { ProjectHeld } from './project-source';
import type { ProjectTallies } from './project-tallies';
import { isWork, itemsShown } from './project-work';
import type { ProjectPeople } from './use-project-people';
import type { ScreenViews } from './use-screen-views';
import type { ToolbarFilter } from './views/filter-menu';
import type { FilterChoices } from './views/filter-choices';
import type { ToolbarSearch } from './views/view-row';

export interface Narrowing {
  readonly search: ToolbarSearch;
  /** The items that match, with every container above them, so the tree still reads; none until the project is read. */
  readonly items: readonly SnapshotItem[] | undefined;
  /** Whether something is looked for, which opens folded branches; the finished hidden alone looks for nothing. */
  readonly finding: boolean;
  /** Whether rows are kept out: a dragged row would have hidden siblings (addendum A4). */
  readonly narrowed: boolean;
  /** The condition the filter card is asked to open on, from a column's head (#2273); the same `ask` at every drawing. */
  readonly asked: ToolbarFilter['asked'];
  readonly ask: ToolbarFilter['ask'];
}

export const useNarrowing = ({
  held: { project, items: allItems, labels, fields },
  state: { filter, only },
  blockedBy,
  today,
}: {
  readonly held: ProjectHeld;
  readonly state: ScreenViews['state'];
  readonly blockedBy: ProjectTallies['blocking']['blockedBy'];
  readonly today: string;
}): Narrowing => {
  const { user } = useSession();
  const [query, setQuery] = useState('');
  const [asked, ask] = useState<ToolbarFilter['asked']>(null);
  // What a clause is read against, the filter's own or a set's: asked again only where one is there.
  const groups = clauseGroups(filter);
  const readsLabels = groups.some((clauses) => clauses.labels !== undefined);
  const readsFields = groups.some((clauses) => clauses.fields !== undefined);
  const items = useMemo(
    () =>
      allItems === undefined || project === undefined
        ? allItems
        : itemsShown(allItems, {
            query,
            only,
            filter,
            me: user.id,
            today,
            keyOf: (item) => itemKeyOf(project.key, item.number),
            isWork: (item) => isWork(project, item),
            blocked: blockedBy,
            labels,
            fields,
          }),
    // The blocked set narrows only while Blocked only is chosen, the labels only while a labels clause is, and the fields only
    // while a clause on them is: a status change, a label or a field made does not filter again for them otherwise.
    [
      allItems,
      project,
      query,
      only,
      filter,
      user.id,
      today,
      filter.blocked === true ? blockedBy : null,
      readsLabels ? labels : null,
      readsFields ? fields : null,
    ],
  );
  const search = useMemo((): ToolbarSearch => ({ query, setQuery }), [query]);
  return {
    search,
    items,
    finding:
      query.trim() !== '' || only !== null || filterClauses({ ...filter, hideFinished: false }) > 0,
    narrowed: items !== allItems,
    asked,
    ask,
  };
};

/** Brings the finished items back, which the view's filter hides, from the summary's Show. */
export const useShowFinished = ({
  state: { filter },
  change,
}: Pick<ScreenViews, 'state' | 'change'>): (() => void) =>
  useCallback((): void => {
    change({ filter: { ...filter, hideFinished: false } });
    // Show leaves with what it said: the focus goes to the Filter button drawn here (a phone's options), never to the page.
    window.requestAnimationFrame(() => {
      [...document.querySelectorAll<HTMLElement>('[data-filter-button]')]
        .find((button) => button.offsetParent !== null)
        ?.focus();
    });
  }, [change, filter]);

/** What the Filter button and its menu show and change, the same object while they do. */
export const useToolbarFilter = ({
  held: { project, items: allItems, labels, fields },
  people: { known },
  views: {
    state: { only, filter },
    change,
  },
  narrowing: { items, narrowed, asked, ask },
  tallies: { overdueCount, blockedCount, progress },
}: {
  readonly held: ProjectHeld;
  readonly people: ProjectPeople;
  readonly views: Pick<ScreenViews, 'state' | 'change'>;
  readonly narrowing: Narrowing;
  readonly tallies: ProjectTallies;
}): ToolbarFilter => {
  // An account deleted for good is a maker to choose only where one made an item here (D-542).
  const orphans = useMemo(
    () => allItems?.some((item) => item.createdBy === null) === true,
    [allItems],
  );
  // What the filter card offers (D-542): the statuses, the types of work (a container is never what a filter finds) and the
  // people an item can be given to, the project's labels (D-439) and its own fields (D-457).
  const choices = useMemo(
    (): FilterChoices => ({
      statuses: project?.statuses ?? [],
      types: project?.types.filter((type) => !type.contains) ?? [],
      people: known ?? [],
      labels,
      fields,
      orphans,
    }),
    [project, known, labels, fields, orphans],
  );
  const totalCount = progress.total;
  // How many items the filters leave: counted only while something narrows the List.
  const shownCount = useMemo(
    () =>
      items === undefined || !narrowed || project === undefined
        ? totalCount
        : items.filter((each) => isWork(project, each)).length,
    [items, narrowed, project, totalCount],
  );
  return useMemo(
    () => ({
      only,
      filter,
      change,
      overdueCount,
      blockedCount,
      choices,
      shownCount,
      totalCount,
      asked,
      ask,
    }),
    [only, filter, change, overdueCount, blockedCount, choices, shownCount, totalCount, asked, ask],
  );
};
