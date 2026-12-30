/**
 * My work's context menu (D-417): what can be done to a row's item from the row itself, at the pointer on a right click, under
 * the row on Shift+F10 or the menu key at a desk (on a phone those keys open the row's sheet, as its ⋯ does). The same item actions
 * as a project's menus (`item-actions.ts`), over an item of any project: Open, Mark done, the copies, Remind me and Move to… (the
 * row's own menu of sections, as M opens it). A row among several chosen opens what can be done to them all: Mark done, Copy IDs
 * and Copy links; the bar keeps Due date and Move to.
 */
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { NO_PROJECT_ID } from '../../../router/project-addresses';
import {
  everyRight,
  itemActions,
  type ItemAction,
  type ItemActionRuns,
  type ItemRights,
} from '../item-actions';
import {
  ContextAnchor,
  contextTrigger,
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
import type { MyWorkBulk } from './my-work-bulk';
import type { RowProject } from './my-work-data';
import type { RowActions } from './my-work-row';

/** What My work's menu is open for: a row, and the rows chosen with it where it is one of several chosen. */
export interface MineSubject {
  readonly itemId: string;
  readonly chosen: readonly string[];
}

export const mineSubject = (itemId: string, chosen: ReadonlySet<string>): MineSubject => ({
  itemId,
  chosen: chosen.size > 1 && chosen.has(itemId) ? [...chosen] : [],
});

/** Placing an item in one's sections is anyone's; changing the item is a member's, on an item whose project they can see. */
const rightsOf = (canEdit: boolean, readable: boolean, open: boolean): ItemRights => ({
  edit: canEdit && readable && open,
  addUnder: false,
  move: false,
  step: false,
  delete: false,
  duplicate: false,
  repeat: false,
  // A reminder is the person's own, so a guest has it too (D-522), of work still to do.
  remind: readable && open,
  template: false,
});

export interface Entries {
  readonly items: readonly WorkItem[];
  readonly canEdit: boolean;
  readonly projectOf: (item: WorkItem) => RowProject | undefined;
  /** The item's key, or null where it has none (an item in no project). */
  readonly keyOf: (item: WorkItem) => string | null;
  readonly actions: RowActions;
  readonly bulk: MyWorkBulk;
  /** Opens the row's Move to menu, as M does; none in a list without the person's sections (D-532). */
  readonly askMove?: (item: WorkItem) => void;
  /** Lets the rows a change reached go from the choice, the rest staying chosen for Retry (as the bar does). */
  readonly letGo: (itemIds: readonly string[]) => void;
}

/** An item whose project the person cannot see (it was moved to one they are not in) is read, never changed, from here. */
const readable = (item: WorkItem, projectOf: Entries['projectOf']): boolean =>
  item.projectId === null || projectOf(item) !== undefined;

/** What can be done to My work's rows, as their menu and the palette offer it (D-417, D-420), worked out when asked. */
export const useMineActions = (): ((input: Entries) => readonly ItemAction[]) => {
  const { t } = useI18n();
  const copyIds = useCopyItemIds();
  const copyLinks = useCopyItemAddresses();
  const copyBranch = useCopyBranchName();
  const copyMarkdown = useCopyItemMarkdown();
  return ({ items, canEdit, projectOf, keyOf, actions, bulk, askMove, letGo }) => {
    const [only] = items;
    const keys = items.flatMap((item) => keyOf(item) ?? []);
    const [onlyKey] = keys;
    const runs: ItemActionRuns = {
      ...(only === undefined || items.length > 1
        ? {}
        : {
            open: (): void => {
              actions.open(only);
            },
            remind: (): void => {
              actions.remind(only);
            },
            ...(askMove === undefined
              ? {}
              : {
                  'move-to-section': (): void => {
                    askMove(only);
                  },
                }),
            ...(onlyKey === undefined
              ? {}
              : {
                  'copy-branch': (): void => {
                    copyBranch(onlyKey, only.title);
                  },
                }),
            'copy-markdown': (): void => {
              copyMarkdown(only.id, projectOf(only)?.detail.key ?? '');
            },
          }),
      'mark-done': (): void => {
        if (only !== undefined && items.length === 1) {
          actions.markDone(only);
          return;
        }
        void bulk.markDone(items).then(({ ids }) => {
          letGo(items.map((item) => item.id).filter((itemId) => !ids.includes(itemId)));
        });
      },
      // Copy ID is offered where every item has a key: an item in no project has none.
      ...(keys.length === items.length
        ? {
            'copy-id': (): void => {
              copyIds(keys);
            },
          }
        : {}),
      'copy-link': (): void => {
        copyLinks(
          items.map((item) => ({ itemId: item.id, projectId: item.projectId ?? NO_PROJECT_ID })),
        );
      },
    };
    return itemActions(
      {
        count: items.length,
        rights: everyRight(
          items.map((item) => rightsOf(canEdit, readable(item, projectOf), item.state === 'open')),
        ),
        mine: true,
      },
      runs,
      t,
    );
  };
};

const MineEntries = (input: Entries): React.JSX.Element => {
  const { t } = useI18n();
  const actionsOf = useMineActions();
  return (
    <>
      {input.items.length > 1 ? (
        <WorkMenuLabel>{t('projects.list.selected', { count: input.items.length })}</WorkMenuLabel>
      ) : null}
      <ItemActionEntries actions={actionsOf(input)} />
    </>
  );
};

interface MyWorkContextMenuProps extends Omit<Entries, 'items'> {
  readonly menu: ItemContextMenu<MineSubject>;
  readonly target: ContextTarget<MineSubject>;
  readonly itemOf: (itemId: string) => WorkItem | undefined;
  /** How a toast and a menu name the item: its key, or its title quoted. */
  readonly nameOf: (item: WorkItem) => string;
}

export const MyWorkContextMenu = ({
  menu,
  target,
  itemOf,
  nameOf,
  ...entries
}: MyWorkContextMenuProps): React.JSX.Element | null => {
  const { t } = useI18n();
  const { itemId, chosen } = target.subject;
  const item = itemOf(itemId);
  // A row gone while its menu was asked (done elsewhere, given to someone else) has nothing left to act on.
  if (item === undefined) return null;
  const items = chosen.length === 0 ? [item] : chosen.flatMap((each) => itemOf(each) ?? []);
  const label =
    items.length > 1
      ? t('projects.menu.forChosen', { count: items.length })
      : t('projects.mine.moreFor', { key: nameOf(item) });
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
            entries.actions.focusRow(itemId);
          });
        }}
      >
        <MineEntries items={items} {...entries} />
      </ItemActionMenu>
    </ContextAnchor>
  );
};
