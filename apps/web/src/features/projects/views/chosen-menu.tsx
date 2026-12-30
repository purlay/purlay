/**
 * An item's context menu asked among several chosen (D-417), on the List and on the Board alike: a row or a card that is one of
 * two or more chosen opens what can be done to them all, as the bar does it — Assign to me, Copy IDs, Copy links and Delete — the
 * rest (status, priority, due date, a place) staying the bar's. One asked outside the choice, or chosen alone, opens its own item's
 * menu and leaves the choice as it is.
 */
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import {
  everyRight,
  itemActions,
  projectItemRights,
  type FieldActionId,
  type ItemAction,
  type ItemActionRuns,
} from '../item-actions';
import { useCanDelete } from '../item-change';
import { isContainer } from '../project-work';
import { ContextAnchor, contextTrigger, type ContextTarget } from '../parts/item-context-menu';
import {
  ItemActionEntries,
  ItemActionMenu,
  useCopyItemAddresses,
  useCopyItemIds,
} from '../parts/item-menu';
import { WorkMenuLabel } from '../parts/work-menu';
import type { ChangeChosen } from './bulk-changes';
import { assigneeStep } from './bulk-steps';
import type { ProjectWork } from './project-views';

/** What a view's context menu is open for: an item, and whether it stood among other chosen items when it was asked. */
export interface ChosenSubject {
  readonly itemId: string;
  /** The items chosen when it opened, the asked one among them; empty where it acts on that item alone. */
  readonly chosen: readonly string[];
}

/** The subject of an item asked: the items chosen with it where it is one of several chosen, else the item alone. */
export const chosenSubject = (itemId: string, chosen: ReadonlySet<string>): ChosenSubject => ({
  itemId,
  chosen: chosen.size > 1 && chosen.has(itemId) ? [...chosen] : [],
});

interface ChosenMenuProps {
  readonly target: ContextTarget<ChosenSubject>;
  readonly work: ProjectWork;
  /** The items chosen, as the view holds them now. */
  readonly items: readonly SnapshotItem[];
  readonly me: string;
  readonly keyOf: (item: SnapshotItem) => string;
  /** The view's paced change, held where it outlives the menu: its Undo reads the project as it is when pressed. */
  readonly bulk: ChangeChosen;
  /** Asks whether to delete the items chosen (the view's question, as its bar asks it). */
  readonly onDelete: () => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly onClosed: () => void;
}

/** The menu for the items chosen, drawn at the asked item. */
export const ChosenMenu = ({
  target,
  work,
  items,
  me,
  keyOf,
  bulk,
  onDelete,
  onOpenChange,
  onClosed,
}: ChosenMenuProps): React.JSX.Element => {
  const { t } = useI18n();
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
          items={items}
          me={me}
          keyOf={keyOf}
          bulk={bulk}
          onDelete={onDelete}
        />
      </ItemActionMenu>
    </ContextAnchor>
  );
};

type ChosenEntriesProps = Pick<
  ChosenMenuProps,
  'work' | 'items' | 'me' | 'keyOf' | 'bulk' | 'onDelete'
> & {
  /** What changes their fields, which ⌘K alone offers (D-531). */
  readonly fields?: Pick<ItemActionRuns, FieldActionId>;
};

/** What can be done to the items chosen, as their menu and the palette offer it (D-417, D-420), worked out when asked. */
export const useChosenActions = (): ((input: ChosenEntriesProps) => readonly ItemAction[]) => {
  const { t } = useI18n();
  const canDelete = useCanDelete();
  const copyIds = useCopyItemIds();
  const copyLinks = useCopyItemAddresses();
  return ({ work, items, me, keyOf, bulk, onDelete, fields }) => {
    const rights = everyRight(
      items.map((item) =>
        projectItemRights({
          edit: work.rights.edit,
          containers: work.rights.containers,
          archived: work.project.archivedAt !== null,
          inProject: !work.noProject,
          container: isContainer(work.project, item),
          depth: item.depth,
          open: item.state === 'open',
          deletable: canDelete(item),
        }),
      ),
    );
    return itemActions(
      {
        count: items.length,
        rights,
        mine: items.every((item) => item.assigneeId === me),
        noLabels: work.labels.length === 0,
      },
      {
        'assign-me': (): void => {
          void bulk(items, assigneeStep(me), (count) =>
            t('projects.bulk.assignedToYou', { count }),
          );
        },
        ...fields,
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
  };
};

/** The entries for the items chosen, worked out only while the menu is open. */
const ChosenEntries = (props: ChosenEntriesProps): React.JSX.Element => {
  const { t } = useI18n();
  const actionsOf = useChosenActions();
  return (
    <>
      <WorkMenuLabel>{t('projects.list.selected', { count: props.items.length })}</WorkMenuLabel>
      <ItemActionEntries actions={actionsOf(props)} />
    </>
  );
};
