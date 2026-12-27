/**
 * The toolbar of a project's screen (`views/view-row.tsx`) over the screen's own state. What the toolbar is given is the same
 * object while it says the same, so a status change at 5 000 items, which changes the items and nothing the toolbar shows, does
 * not draw it again (D-369).
 */
import { useMemo } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { containerLabel, stageType } from './project-work';
import { useToolbarFilter } from './use-narrowing';
import type { NewItems } from './use-new-items';
import type { ScreenWork } from './use-screen-work';
import type { Arrangement } from './views/arrangement';
import type { WorkActions } from './views/project-views';
import { useHiddenLanes } from './views/use-shown-view';
import { ViewRow } from './views/view-row';

export const ScreenToolbar = ({
  screen: { held, rights, people, views, narrowing, tallies, shown, order, work },
  actions,
  newItem,
}: {
  readonly screen: Pick<
    ScreenWork,
    'held' | 'rights' | 'people' | 'views' | 'narrowing' | 'tallies' | 'shown' | 'order' | 'work'
  >;
  readonly actions: WorkActions;
  readonly newItem: NewItems['choice'];
}): React.JSX.Element => {
  const { t } = useI18n();
  const { project, items, fields } = held;
  const { kind, state, change } = views;
  const editable = rights.edit;
  const container =
    project === undefined || stageType(project) === undefined ? null : containerLabel(t, project);
  const hiddenLanes = useHiddenLanes(kind, state.lanes, shown.grouping, work);
  const filter = useToolbarFilter({ held, people, views, narrowing, tallies });
  const arrangement = useMemo(
    (): Arrangement => ({
      shown,
      fields,
      container,
      drag: order,
      editable,
      hiddenLanes,
      change,
      actions,
    }),
    [shown, fields, container, order, editable, hiddenLanes, change, actions],
  );
  return (
    <ViewRow
      kind={kind}
      empty={items?.length === 0}
      search={narrowing.search}
      filter={filter}
      arrangement={arrangement}
      newItem={newItem}
    />
  );
};
