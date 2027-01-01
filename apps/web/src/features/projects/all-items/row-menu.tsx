/**
 * A row's menu in the list over every project (#2386), a project List row's own (D-417): the same entries from the same list
 * (`item-actions.ts`), on the chosen rows where the row is one of several chosen, else on that row alone (`chosenSubject`).
 * Move, a copy of the item, its repeats, reminders and templates are the project's own screen's, and are left out.
 */
import type { SnapshotItem, WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { NO_PROJECT_ID } from '../../../router/project-addresses';
import { useSession } from '../../session/session';
import { everyRight, itemActions, type ItemAction, type ItemRights } from '../item-actions';
import {
  ContextAnchor,
  contextTrigger,
  useItemContextMenu,
  type ContextTarget,
  type ItemContextMenu,
} from '../parts/item-context-menu';
import {
  ItemActionEntries,
  ItemActionMenu,
  useCopyItemAddresses,
  useCopyItemIds,
} from '../parts/item-menu';
import { WorkMenuLabel } from '../parts/work-menu';
import { useCopyBranchName, useCopyItemMarkdown } from '../use-copy-item-words';
import { assignChosenToMe } from '../views/chosen-fields';
import { chosenSubject, type ChosenSubject } from '../views/chosen-menu';
import type { PanelAsk } from '../views/project-views';
import type { ItemActs } from './item-acts';

interface RowMenuInput {
  /** Whether the person changes items at all: a guest reads (D-556). */
  readonly choosable: boolean;
  readonly chosen: ReadonlySet<string>;
  readonly items: readonly WorkItem[];
  readonly acts: ItemActs;
  readonly onOpen: (itemId: string, what?: PanelAsk) => void;
  readonly focusRow: (itemId: string) => void;
}

/** What may be done to a row's item from its row. */
const rightsOf = (
  { choosable, acts: { ground } }: Pick<RowMenuInput, 'choosable' | 'acts'>,
  row: SnapshotItem,
): ItemRights => ({
  edit: choosable && ground.projectOf(row.id)?.archivedAt == null,
  delete: choosable && ground.deletes.refuses(row) === null,
  addUnder: false,
  move: false,
  step: false,
  duplicate: false,
  repeat: false,
  remind: false,
  template: false,
});

/** The entries for these rows, worked out only while the menu is open. */
const useRowActions = ({
  choosable,
  acts,
  onOpen,
}: Pick<RowMenuInput, 'choosable' | 'acts' | 'onOpen'>): ((
  on: readonly WorkItem[],
) => readonly ItemAction[]) => {
  const { t } = useI18n();
  const { user } = useSession();
  const copyIds = useCopyItemIds();
  const copyLinks = useCopyItemAddresses();
  const copyBranch = useCopyBranchName();
  const copyMarkdown = useCopyItemMarkdown();
  const { ground, members, changes, changeOne } = acts;
  return (on) => {
    const rows = on.map(acts.rowOf);
    const [only] = rows.length === 1 ? rows : [];
    // An item of no project has no key: nothing to copy, nor to name a branch by.
    const keyed = on.every((item) => item.number !== null);
    const keys = rows.map((row) => ground.ground.keyOf(row));
    return itemActions(
      {
        count: rows.length,
        rights: everyRight(rows.map((row) => rightsOf({ choosable, acts }, row))),
        mine: rows.every((row) => row.assigneeId === user.id),
      },
      {
        ...(only === undefined
          ? {}
          : {
              open: (): void => {
                onOpen(only.id);
              },
              'change-due': (): void => {
                onOpen(only.id, 'due');
              },
              'copy-markdown': (): void => {
                copyMarkdown(only.id, ground.projectOf(only.id)?.key ?? '');
              },
              ...(keyed
                ? {
                    'copy-branch': (): void => {
                      copyBranch(ground.ground.keyOf(only), only.title);
                    },
                  }
                : {}),
            }),
        'assign-me': (): void => {
          assignChosenToMe(
            t,
            only === undefined ? changes.change : changeOne,
            rows,
            user.id,
            members,
          );
        },
        ...(keyed
          ? {
              'copy-id': (): void => {
                copyIds(keys);
              },
            }
          : {}),
        'copy-link': (): void => {
          copyLinks(
            on.map((item) => ({ itemId: item.id, projectId: item.projectId ?? NO_PROJECT_ID })),
          );
        },
        delete: (): void => {
          if (only === undefined) changes.remove();
          else acts.removeOne(only.id);
        },
      },
      t,
    );
  };
};

/** The menu, drawn for the row asked. */
const OpenRowMenu = ({
  menu,
  target,
  items,
  actionsOf,
  nameOf,
  focusRow,
}: {
  readonly menu: ItemContextMenu<ChosenSubject>;
  readonly target: ContextTarget<ChosenSubject>;
  readonly items: readonly WorkItem[];
  readonly actionsOf: (on: readonly WorkItem[]) => readonly ItemAction[];
  readonly nameOf: (item: WorkItem) => string;
  readonly focusRow: (itemId: string) => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { itemId, chosen } = target.subject;
  const item = items.find((each) => each.id === itemId);
  // A row gone while its menu was asked has nothing left to act on.
  if (item === undefined) return null;
  const wanted = new Set(chosen);
  const on = chosen.length === 0 ? [item] : items.filter((each) => wanted.has(each.id));
  const label =
    on.length > 1
      ? t('projects.menu.forChosen', { count: on.length })
      : t('projects.list.moreFor', { key: nameOf(item) });
  return (
    <ContextAnchor box={target.box}>
      <ItemActionMenu
        key={target.n}
        align="start"
        label={label}
        trigger={contextTrigger(label)}
        open={target.open}
        onOpenChange={(open) => {
          if (!open) menu.close(target.n);
        }}
        onClosed={() => {
          menu.closed(target.n, () => {
            focusRow(itemId);
          });
        }}
      >
        {on.length > 1 ? (
          <WorkMenuLabel>{t('projects.list.selected', { count: on.length })}</WorkMenuLabel>
        ) : null}
        <ItemActionEntries actions={actionsOf(on)} />
      </ItemActionMenu>
    </ContextAnchor>
  );
};

export const useRowMenu = (
  input: RowMenuInput,
): {
  readonly openUnder: (element: Element, itemId: string) => void;
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>, itemId: string) => void;
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly drawn: React.ReactNode;
} => {
  const { chosen, items, acts, focusRow } = input;
  const menu = useItemContextMenu<ChosenSubject>();
  const actionsOf = useRowActions(input);
  const subjectOf = (itemId: string): ChosenSubject => chosenSubject(itemId, chosen);
  return {
    openUnder: (element, itemId): void => {
      menu.openUnder(element, subjectOf(itemId));
    },
    contextMenu: (event, itemId): void => {
      menu.contextMenu(event, subjectOf(itemId));
    },
    pointerDown: menu.pointerDown,
    drawn:
      menu.target === null ? null : (
        <OpenRowMenu
          menu={menu}
          target={menu.target}
          items={items}
          actionsOf={actionsOf}
          nameOf={(item) => acts.ground.ground.keyOf(acts.rowOf(item))}
          focusRow={focusRow}
        />
      ),
  };
};
