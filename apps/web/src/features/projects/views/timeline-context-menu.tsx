/**
 * The Timeline's context menu (D-417): an item's one menu, opened from its row or its bar (`item-context-menu.tsx`), one for the
 * whole chart. The Timeline has no ⋯ on its rows, so this is its menu; it has no Delete either, which asks in the List and on
 * the Board, where an item is deleted.
 */
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useAssignMe } from '../assign-me';
import { screenParentChange, useMoveUnder } from '../item-moves';
import { ContextAnchor, contextTrigger, type ItemContextMenu } from '../parts/item-context-menu';
import { ItemMenu, useCopyItemLink } from '../parts/item-menu';
import { listDrag } from './manual-order';
import type { ProjectWork, WorkActions, WorkView } from './project-views';
import { useProjectViewActions } from '../palette-places';

const NOTHING_CHOSEN: ReadonlySet<string> = new Set();

export const TimelineContextMenu = ({
  menu,
  work,
  view,
  actions,
  me,
}: {
  readonly menu: ItemContextMenu<string>;
  readonly work: ProjectWork;
  readonly view: WorkView;
  readonly actions: WorkActions;
  readonly me: string;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const moveUnder = useMoveUnder(work, actions, screenParentChange(actions));
  const copyLink = useCopyItemLink(work.project.id);
  // Held here, not in the menu drawn anew at each opening, so an Undo pressed later reads the project as it is then.
  const assignMe = useAssignMe(work, actions, me);
  // The chart's rows are the List's tree, in its manual order unless the view is sorted or narrowed.
  const order = listDrag({
    sort: view.sort,
    grouping: null,
    narrowed: work.allItems !== undefined && work.items !== work.allItems,
    edit: work.rights.edit && work.noProject === undefined,
  });
  // The palette offers what this menu does, for the row or bar in focus or a row named by its key (D-420); the chart chooses none.
  useProjectViewActions({
    place: 'row',
    work,
    actions,
    me,
    order,
    all: () => work.allItems ?? work.items,
    chosen: NOTHING_CHOSEN,
    moveUnder,
  });
  const { target } = menu;
  const all = work.allItems ?? work.items;
  const item: SnapshotItem | undefined =
    target === null ? undefined : all.find((each) => each.id === target.subject);
  // Closed, or its item gone meanwhile (removed by someone else): nothing left to act on.
  if (target === null || item === undefined) return null;
  const label = t('projects.list.moreFor', { key: itemKeyOf(work.project.key, item.number) });
  return (
    <ContextAnchor box={target.box}>
      <ItemMenu
        key={target.n}
        work={work}
        actions={actions}
        item={item}
        place="row"
        me={me}
        onAssignMe={assignMe}
        label={label}
        trigger={contextTrigger(label)}
        align="start"
        open={target.open}
        onOpenChange={(open) => {
          if (!open) menu.close(target.n);
        }}
        onClosed={() => {
          menu.closed(target.n, () => {
            actions.focusItem.current?.(item.id);
          });
        }}
        order={order}
        onCopyLink={() => {
          copyLink(item.id);
        }}
        onMove={(parent) => {
          moveUnder(item, parent);
        }}
      />
    </ContextAnchor>
  );
};
