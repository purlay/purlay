/**
 * The List's context menu (D-417): one for the whole List, opened for the row asked (`item-context-menu.tsx`). A row alone opens
 * its item's one menu, as its ⋯ does; a row among several chosen opens what can be done to them all, as the bar does it — Assign
 * to me, Copy IDs, Copy links and Delete — the rest (status, priority, due date, a place) staying the bar's.
 */
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { everyRight, itemActions, projectItemRights } from '../item-actions';
import { useCanDelete } from '../item-change';
import { isContainer } from '../project-work';
import {
  ContextAnchor,
  contextTrigger,
  type ContextTarget,
  type ItemContextMenu,
} from '../parts/item-context-menu';
import {
  ItemActionEntries,
  ItemActionMenu,
  ItemMenu,
  useCopyItemAddresses,
  useCopyItemIds,
} from '../parts/item-menu';
import { WorkMenuLabel } from '../parts/work-menu';
import { assigneeStep, useBulkChange } from './bulk-changes';
import type { ProjectWork, WorkActions } from './project-views';
import type { RowContext } from './tree-row';

/** What the List's menu is open for: a row, and whether it stood among other chosen rows when it was asked. */
export interface ListSubject {
  readonly itemId: string;
  /** The rows chosen when it opened, the asked one among them; empty where it acts on that row alone. */
  readonly chosen: readonly string[];
}

/** The subject of a row asked: the rows chosen with it where it is one of several chosen, else the row alone. */
export const listSubject = (itemId: string, chosen: ReadonlySet<string>): ListSubject => ({
  itemId,
  chosen: chosen.size > 1 && chosen.has(itemId) ? [...chosen] : [],
});

interface ChosenEntriesProps {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly items: readonly SnapshotItem[];
  readonly me: string;
  readonly keyOf: (item: SnapshotItem) => string;
  readonly onDelete: () => void;
}

/** The entries for the rows chosen, worked out only while the menu is open. */
const ChosenEntries = ({
  work,
  actions,
  items,
  me,
  keyOf,
  onDelete,
}: ChosenEntriesProps): React.JSX.Element => {
  const { t } = useI18n();
  const canDelete = useCanDelete();
  const bulk = useBulkChange(work, actions);
  const copyIds = useCopyItemIds();
  const copyLinks = useCopyItemAddresses();
  const rights = everyRight(
    items.map((item) =>
      projectItemRights({
        edit: work.rights.edit,
        containers: work.rights.containers,
        inProject: work.noProject === undefined,
        container: isContainer(work.project, item),
        depth: item.depth,
        open: item.state === 'open',
        deletable: canDelete(item),
      }),
    ),
  );
  const list = itemActions(
    { count: items.length, rights, mine: items.every((item) => item.assigneeId === me) },
    {
      'assign-me': (): void => {
        void bulk(items, assigneeStep(me), (count) => t('projects.bulk.assignedToYou', { count }));
      },
      'copy-id': (): void => {
        copyIds(items.map(keyOf));
      },
      'copy-link': (): void => {
        copyLinks(items.map((item) => ({ itemId: item.id, projectId: work.project.id })));
      },
      delete: onDelete,
    },
    t,
  );
  return (
    <>
      <WorkMenuLabel>{t('projects.list.selected', { count: items.length })}</WorkMenuLabel>
      <ItemActionEntries actions={list} />
    </>
  );
};

interface ListContextMenuProps {
  readonly menu: ItemContextMenu<ListSubject>;
  readonly target: ContextTarget<ListSubject>;
  readonly work: ProjectWork;
  readonly ctx: RowContext;
  /** Asks whether to delete the rows chosen (the List's question). */
  readonly onDeleteChosen: () => void;
}

export const ListContextMenu = ({
  menu,
  target,
  work,
  ctx,
  onDeleteChosen,
}: ListContextMenuProps): React.JSX.Element | null => {
  const { t } = useI18n();
  const all = ctx.itemsNow();
  const { itemId, chosen } = target.subject;
  const item = all.find((each) => each.id === itemId);
  // A row gone while its menu was asked (removed by someone else) has nothing left to act on.
  if (item === undefined) return null;
  const onOpenChange = (open: boolean): void => {
    if (!open) menu.close();
  };
  const onClosed = (): void => {
    ctx.actions.focusItem.current?.(itemId);
  };
  if (chosen.length > 0) {
    const wanted = new Set(chosen);
    const items = all.filter((each) => wanted.has(each.id));
    const label = t('projects.menu.forChosen', { count: items.length });
    return (
      <ContextAnchor box={target.box}>
        <ItemActionMenu
          key={target.n}
          align="start"
          label={label}
          trigger={contextTrigger(label)}
          open={target.open}
          onOpenChange={onOpenChange}
          onClosed={onClosed}
        >
          <ChosenEntries
            work={work}
            actions={ctx.actions}
            items={items}
            me={ctx.me}
            keyOf={ctx.keyOf}
            onDelete={onDeleteChosen}
          />
        </ItemActionMenu>
      </ContextAnchor>
    );
  }
  const label = t('projects.list.moreFor', { key: ctx.keyOf(item) });
  return (
    <ContextAnchor box={target.box}>
      <ItemMenu
        key={target.n}
        work={work}
        actions={ctx.actions}
        item={item}
        place="row"
        me={ctx.me}
        label={label}
        trigger={contextTrigger(label)}
        align="start"
        open={target.open}
        onOpenChange={onOpenChange}
        onClosed={onClosed}
        itemsNow={ctx.itemsNow}
        order={ctx.order}
        onCopyLink={() => {
          ctx.copyLink(item);
        }}
        onMove={(parent) => {
          ctx.moveUnder(item, parent);
        }}
        onDelete={() => {
          ctx.askDelete(item.id);
        }}
      />
    </ContextAnchor>
  );
};
