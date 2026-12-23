/**
 * The List's context menu (D-417): one for the whole List, opened for the row asked (`item-context-menu.tsx`). A row alone opens
 * its item's one menu, as its ⋯ does; a row among several chosen opens the menu for them all (`chosen-menu.tsx`).
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { useAssignMe } from '../assign-me';
import {
  ContextAnchor,
  contextTrigger,
  type ContextTarget,
  type ItemContextMenu,
} from '../parts/item-context-menu';
import { ItemMenu } from '../parts/item-menu';
import { useBulkChange } from './bulk-changes';
import { ChosenMenu, type ChosenSubject } from './chosen-menu';
import type { ProjectWork } from './project-views';
import type { RowContext } from './row-context';

interface ListContextMenuProps {
  readonly menu: ItemContextMenu<ChosenSubject>;
  readonly target: ContextTarget<ChosenSubject>;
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
  // Held here, not in the menu drawn anew at each opening, so an Undo pressed later reads the project as it is then.
  const assignMe = useAssignMe(work, ctx.actions, ctx.me);
  const bulk = useBulkChange(work, ctx.actions);
  const all = ctx.itemsNow();
  const { itemId, chosen } = target.subject;
  const item = all.find((each) => each.id === itemId);
  // A row gone while its menu was asked (removed by someone else) has nothing left to act on.
  if (item === undefined) return null;
  const onOpenChange = (open: boolean): void => {
    if (!open) menu.close(target.n);
  };
  const onClosed = (): void => {
    menu.closed(target.n, () => {
      ctx.actions.focusItem.current?.(itemId);
    });
  };
  if (chosen.length > 0) {
    const wanted = new Set(chosen);
    return (
      <ChosenMenu
        target={target}
        work={work}
        items={all.filter((each) => wanted.has(each.id))}
        me={ctx.me}
        keyOf={ctx.keyOf}
        bulk={bulk}
        onDelete={onDeleteChosen}
        onOpenChange={onOpenChange}
        onClosed={onClosed}
      />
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
        onAssignMe={assignMe}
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
