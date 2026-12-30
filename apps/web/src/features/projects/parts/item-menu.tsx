/**
 * An item's one menu (design §6.34, G1.2): the List's row, the Board's card and the panel open the same entries in the same
 * order, each with its key where it has one — Open ↵, Assign to me I, Change due date D, the copies; Add sub-item, Move
 * to stage…; Delete — so an entry reads, looks and acts the same wherever it is. The entries are the item actions
 * (`item-actions.ts`, D-417), which the item's context menu (`item-context-menu.tsx`) and the palette draw from too; an entry is
 * added there once.
 *
 * - **What the person may not do is absent**, never shown to be refused: a guest or an archived project has Open and
 *   the copies only; a stage is moved and deleted by its lead or an admin alone (`rights.containers`); a done item or one at the third
 *   level takes no sub-item; a member deletes only what they made (the server's rules, design §6.11).
 * - **Open** is absent in the panel, where the item is open already.
 * - **Change due date** and **Add sub-item** open the item in the panel with its date field, or its add line, open: the one date
 *   picker and the one add line there are (`item-fields.tsx`, `item-sub-items.tsx`).
 * - **Move to stage…** opens the place picker (`place-picker.tsx`) beside the menu's button, over the stages the move rules
 *   allow, in the plan's order with No stage first; in a project without stages it is Move under…, over every place allowed.
 *   The places are worked out only while the picker is open: a List of 5 000 rows pays nothing for it.
 * - What a place adds of its own goes after the shared entries (`children`): the card's statuses, how touch moves a card; the
 *   panel's Move under… and Move to project…. Delete comes after them, last in every menu.
 */
import { Fragment, createContext, use, useContext, useMemo, useRef, useState } from 'react';
import { cn } from '../../../ui/cn';
import { currentPlatformIsMac, formatShortcut } from '../../../ui/keys';
import { ScrollCues, WORK_GROUND } from '../../../ui/scroll-cues';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { projectItemHref } from '../../../router/project-addresses';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { useAssignMe } from '../assign-me';
import { itemActions, projectItemRights, type ItemAction } from '../item-actions';
import { useCanDelete } from '../item-change';
import { useCopyBranchName, useCopyItemMarkdown } from '../use-copy-item-words';
import {
  allowedParents,
  branchOf,
  isContainer,
  noContainerWords,
  placesInPlanOrder,
  stageType,
  type Place,
} from '../project-work';
import { stepRefusal, stepTarget, type ListDrag, type Step } from '../views/manual-order';
import { useStepItem } from '../views/reorder';
import type { ProjectWork, WorkActions } from '../views/project-views';
import { PlacePicker } from './place-picker';
import { WorkMenu, WorkMenuItem, WorkMenuNote, WorkMenuSeparator, WorkMenuSub } from './work-menu';
import { useWorkCopier } from './work-toast';
import { useSingleKeys } from '../../shortcuts/single-keys-context';

/** An item's place in an address: its id, and its project's (No project's own for an item in none). */
export interface ItemAddress {
  readonly itemId: string;
  readonly projectId: string;
}

/** Copies items' addresses, as Projects opens them, one a line, and says so in the Projects toast. */
export const useCopyItemAddresses = (): ((items: readonly ItemAddress[]) => void) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const copy = useWorkCopier();
  return (items) => {
    if (items.length === 0) return;
    copy(
      items
        .map(
          ({ itemId, projectId }) =>
            new URL(projectItemHref(workspace.slug, projectId, itemId), window.location.origin)
              .href,
        )
        .join('\n'),
      items.length === 1
        ? t('projects.head.linkCopied')
        : t('projects.menu.linksCopied', { count: items.length }),
    );
  };
};

/** Copies an item's address, as Projects opens it, and says so in the Projects toast. */
export const useCopyItemLink = (projectId: string): ((itemId: string) => void) => {
  const copy = useCopyItemAddresses();
  return (itemId) => {
    copy([{ itemId, projectId }]);
  };
};

const NO_PLACES: readonly Place[] = [];

/** The attribute that marks the button of an item's menu on its row or card. */
export const ITEM_MENU_TRIGGER = { 'data-item-menu': '' } as const;

/** Runs what an entry opens once the menu has gone (`ItemMenu`); outside an item menu, at once. */
const AfterClose = createContext<(open: () => void) => void>((open) => {
  open();
});

/**
 * An entry of a place's own (`children`) that opens something with a field (a picker), opened once the menu has gone, in place
 * of the menu's return of focus to its button: opened sooner, that return, at the end of the menu's exit motion, took the focus
 * from the field and closed what it opened (r3 M1).
 */
export const ItemMenuOpener = ({
  onOpen,
  ...entry
}: Omit<React.ComponentProps<typeof WorkMenuItem>, 'onSelect'> & {
  readonly onOpen: () => void;
}): React.JSX.Element => {
  const later = use(AfterClose);
  return (
    <WorkMenuItem
      {...entry}
      onSelect={() => {
        later(onOpen);
      }}
    />
  );
};

/** Copies items' keys (OT-1), one a line, and says so in the Projects toast. */
export const useCopyItemIds = (): ((keys: readonly string[]) => void) => {
  const { t } = useI18n();
  const copy = useWorkCopier();
  return (keys) => {
    const [only] = keys;
    if (only === undefined) return;
    copy(
      keys.join('\n'),
      keys.length === 1
        ? t('projects.menu.idCopied', { key: only })
        : t('projects.menu.idsCopied', { count: keys.length }),
    );
  };
};

/** As many copies as a menu lists one by one: more are held under one entry (D-529). */
const COPIES_LISTED_MAX = 2;

/**
 * The entries of a list of item actions (`item-actions.ts`), as every item menu draws them: a line between the groups, what a
 * place adds of its own (`children`) before the last group, an action that opens something run once the menu has gone. An
 * action off for a reason says it under its words; two or more off for the same reason say it once, in a note under them. An
 * item's four copies stand under one entry, Copy, except on a phone, where a menu inside a menu has no room beside it (D-529).
 */
export const ItemActionEntries = ({
  actions,
  children,
}: {
  readonly actions: readonly ItemAction[];
  readonly children?: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { shown } = useSingleKeys();
  const phone = usePhone(useContext(NarrowPortContext));
  const copies = actions.filter((action) => action.copy);
  const holdsCopies = !phone && copies.length > COPIES_LISTED_MAX;
  const reasonOf = (action: ItemAction | undefined): string | null =>
    action === undefined || action.state.on ? null : action.state.reason;
  const out: React.ReactNode[] = [];
  // What the place adds goes before the last group, or last where there is none.
  const ownAt = actions.findIndex((action) => action.group === 'end');
  actions.forEach((action, at) => {
    const before = actions[at - 1];
    if (at === ownAt) out.push(<Fragment key="own">{children}</Fragment>);
    if (before !== undefined && before.group !== action.group)
      out.push(<WorkMenuSeparator key={`line-${action.id}`} />);
    if (holdsCopies && action.copy) {
      if (action !== copies[0]) return;
      out.push(
        <WorkMenuSub key="copies" glyph="copy" label={t('common.copy')}>
          {copies.map(({ id, glyph, label, run }) => (
            <WorkMenuItem key={id} glyph={glyph} onSelect={run}>
              {label}
            </WorkMenuItem>
          ))}
        </WorkMenuSub>,
      );
      return;
    }
    const reason = reasonOf(action);
    const shared =
      reason !== null && (reasonOf(before) === reason || reasonOf(actions[at + 1]) === reason);
    // The row's own key, as a cap: not drawn for a single key while they are off (D-453).
    const shortcut = action.shortcut === null ? undefined : shown(action.shortcut);
    const entry = {
      glyph: action.glyph,
      danger: action.danger,
      disabled: !action.state.on,
      ...(shortcut === undefined ? {} : { shortcut }),
      ...(reason === null || shared ? {} : { description: reason }),
    };
    out.push(
      action.afterClose ? (
        <ItemMenuOpener key={action.id} {...entry} onOpen={action.run}>
          {action.label}
        </ItemMenuOpener>
      ) : (
        <WorkMenuItem key={action.id} {...entry} onSelect={action.run}>
          {action.label}
        </WorkMenuItem>
      ),
    );
    if (shared && reasonOf(actions[at + 1]) !== reason)
      out.push(<WorkMenuNote key={`note-${action.id}`}>{reason}</WorkMenuNote>);
  });
  if (ownAt === -1) out.push(<Fragment key="own">{children}</Fragment>);
  return <>{out}</>;
};

interface ItemActionMenuProps {
  /** The menu's name, and its button's. */
  readonly label: string;
  /** The button that opens it, or a context menu's `contextTrigger`. */
  readonly trigger: React.ReactElement;
  readonly align?: 'start' | 'end';
  readonly side?: 'top' | 'bottom';
  readonly className?: string;
  /** Held open from outside: a context menu's, or a button's whose owner closes it on a key. */
  readonly open?: boolean;
  /**
   * Whether the page waits while it is open. A context menu, held open, leaves it as it is: a right click on another item closes
   * it and opens that item's, as a desk's does.
   */
  readonly modal?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /**
   * Where the focus goes once it has closed with nothing opened, where it has no button to give it back to: a context menu's
   * item. Absent, its button takes it.
   */
  readonly onClosed?: () => void;
  /** Its entries: drawn only while it is open, so what they are worked out from costs nothing until then. */
  readonly children: React.ReactNode;
}

/** Whether the focus has gone to something outside any menu, as a press elsewhere puts it: not the page itself, not a menu. */
const focusedElsewhere = (): boolean => {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    active !== document.body &&
    active.closest('[role="menu"]') === null
  );
};

/**
 * An item menu: the Projects menu, whose entries that open something (`ItemMenuOpener`) open once it has gone. It is seen whole
 * wherever the window has the height for it; where it has not (a card's with many columns, a phone), each edge with more past it
 * says so, and an entry the keys reach is scrolled clear of that sign (`scroll-py-9`, its height).
 */
export const ItemActionMenu = ({
  label,
  trigger,
  align = 'end',
  side = 'bottom',
  open,
  modal = open === undefined,
  onOpenChange,
  onClosed,
  className,
  children,
}: ItemActionMenuProps): React.JSX.Element => {
  // What an entry opens once the menu has gone (`ItemMenuOpener`): Move to stage…'s picker, a place's own.
  const opensNext = useRef<(() => void) | null>(null);
  const later = useMemo(
    () =>
      (next: () => void): void => {
        opensNext.current = next;
      },
    [],
  );
  return (
    <WorkMenu
      align={align}
      side={side}
      className={cn('scroll-py-9', className)}
      label={label}
      trigger={trigger}
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
      modal={modal}
      besideWhereLong
      onCloseAutoFocus={(event) => {
        const next = opensNext.current;
        if (next !== null) {
          opensNext.current = null;
          event.preventDefault();
          next();
          return;
        }
        if (onClosed === undefined) return;
        event.preventDefault();
        // Closed by a press elsewhere (a field, another row), the focus is where the person put it: the item does not take it back.
        if (focusedElsewhere()) return;
        onClosed();
      }}
    >
      <AfterClose value={later}>
        <ScrollCues ground={WORK_GROUND}>{children}</ScrollCues>
      </AfterClose>
    </WorkMenu>
  );
};

/** Where the menu is: what decides whether Open is offered. */
type ItemMenuPlace = 'row' | 'card' | 'panel';

/** What an item's actions need of the project and the place it is in, besides the item. */
export interface ProjectItemActionsInput {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly item: SnapshotItem;
  readonly place: ItemMenuPlace;
  readonly me: string;
  readonly order: ListDrag;
  readonly items: () => readonly SnapshotItem[];
  readonly moveLabel: string;
  readonly onAssignMe: (item: SnapshotItem) => void;
  readonly onCopyLink: () => void;
  /** Move to stage…: the menu opens its picker beside it; the palette goes on to the stages (D-420). */
  readonly onPlace: () => void;
  readonly onDelete?: (() => void) | undefined;
}

/**
 * One project item's actions, as its menu and the palette offer them (D-417, D-420): Move up and Move down (design §6.28: no
 * action is drag-only) are off at the first and the last place among the item's siblings, and off with the reason under them
 * while the view is sorted, grouped or narrowed, where a step would change an order nobody sees (`stepRefusal`). Worked out when
 * asked, from the whole project: a List of 5 000 rows pays nothing until a menu opens or the palette asks.
 */
export const useProjectItemActions = (): ((
  input: ProjectItemActionsInput,
) => readonly ItemAction[]) => {
  const { t } = useI18n();
  const canDelete = useCanDelete();
  const copyIds = useCopyItemIds();
  const copyBranch = useCopyBranchName();
  const copyMarkdown = useCopyItemMarkdown();
  const stepItem = useStepItem();
  return ({
    work,
    actions,
    item,
    place,
    me,
    order,
    items,
    moveLabel,
    onAssignMe,
    onCopyLink,
    onPlace,
    onDelete,
  }) => {
    const rights = projectItemRights({
      edit: work.rights.edit,
      containers: work.rights.containers,
      archived: work.project.archivedAt !== null,
      inProject: !work.noProject,
      container: isContainer(work.project, item),
      depth: item.depth,
      open: item.state === 'open',
      deletable: canDelete(item),
    });
    const all = rights.step || rights.duplicate ? items() : [];
    const refusal = stepRefusal(order);
    const mac = currentPlatformIsMac();
    const key = itemKeyOf(work.project.key, item.number);
    const keys = (step: Step): string =>
      formatShortcut(step === 'up' ? 'Alt+ArrowUp' : 'Alt+ArrowDown', mac).join(mac ? '' : '+');
    return itemActions(
      {
        count: 1,
        rights,
        mine: item.assigneeId === me,
        under: rights.duplicate ? branchOf(all, item.id).size - 1 : 0,
        step: {
          up: stepTarget(all, item, 'up') !== null,
          down: stepTarget(all, item, 'down') !== null,
          refusal: refusal === null ? null : t(refusal),
        },
        moveLabel,
        stepKeys: { up: keys('up'), down: keys('down') },
      },
      {
        ...(place === 'panel'
          ? {}
          : {
              open: (): void => {
                actions.open(item.id);
              },
            }),
        'assign-me': (): void => {
          onAssignMe(item);
        },
        'change-due': (): void => {
          actions.open(item.id, 'due');
        },
        'copy-link': onCopyLink,
        // An item in no project has no key: nothing to copy, nor to name a branch by.
        ...(key === ''
          ? {}
          : {
              'copy-id': (): void => {
                copyIds([key]);
              },
              'copy-branch': (): void => {
                copyBranch(key, item.title);
              },
            }),
        'copy-markdown': (): void => {
          copyMarkdown(item.id, work.project.key);
        },
        ...(actions.duplicate === undefined
          ? {}
          : {
              duplicate: (): void => {
                actions.duplicate?.(item, false);
              },
              'duplicate-with-sub-items': (): void => {
                actions.duplicate?.(item, true);
              },
            }),
        ...(actions.repeat === undefined
          ? {}
          : {
              repeat: (): void => {
                actions.repeat?.(item.id);
              },
            }),
        ...(actions.remind === undefined
          ? {}
          : {
              remind: (): void => {
                actions.remind?.(item.id);
              },
            }),
        ...(actions.saveAsTemplate === undefined
          ? {}
          : {
              'save-as-template': (): void => {
                actions.saveAsTemplate?.(item.id);
              },
            }),
        'add-sub-item': (): void => {
          actions.open(item.id, 'sub-item');
        },
        'move-to-place': onPlace,
        'move-up': (): void => {
          stepItem(work, actions, item, 'up', items());
        },
        'move-down': (): void => {
          stepItem(work, actions, item, 'down', items());
        },
        ...(onDelete === undefined ? {} : { delete: onDelete }),
      },
      t,
    );
  };
};

/** One project item's entries, worked out only while its menu is open. */
const ProjectItemEntries = ({
  children,
  ...input
}: ProjectItemActionsInput & { readonly children?: React.ReactNode }): React.JSX.Element => {
  const actionsOf = useProjectItemActions();
  return <ItemActionEntries actions={actionsOf(input)}>{children}</ItemActionEntries>;
};

/** What Move to… says in a project: Move to stage… (or its own stage type's words), or Move under… where it has no stages. */
export const moveLabelOf = (work: ProjectWork, t: Translate, locale: string): string => {
  const containerType = stageType(work.project);
  if (containerType === undefined) return t('projects.panel.moveUnder');
  if (containerType.glyph === 'stage') return t('projects.menu.moveToStage');
  return t('projects.menu.moveToContainer', {
    type: locale.startsWith('en') ? containerType.name.toLocaleLowerCase('en') : containerType.name,
  });
};

/** The choice that takes an item out of every place: No stage (its stage type's words), or the top of a project without stages. */
export const outLabelOf = (work: ProjectWork, t: Translate, locale: string): string => {
  const containerType = stageType(work.project);
  return containerType === undefined
    ? t('projects.panel.parent.none')
    : noContainerWords(t, locale, containerType);
};

/** Where Move to… may take an item, in the plan's order, from the whole project: the stages alone where it has stages. */
export const placesFor = (
  work: ProjectWork,
  all: readonly SnapshotItem[],
  item: SnapshotItem,
): readonly Place[] => {
  const each = placesInPlanOrder(work.project, all, allowedParents(work.project, all, item));
  return stageType(work.project) === undefined ? each : each.filter((one) => one.stage);
};

interface ItemMenuProps {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly item: SnapshotItem;
  readonly place: ItemMenuPlace;
  /** The viewer: Assign to me is off where the item is theirs already. */
  readonly me: string;
  /** The menu's name, and its button's. */
  readonly label: string;
  /** The button that opens it, or a context menu's `contextTrigger`. */
  readonly trigger: React.ReactElement;
  readonly align?: 'start' | 'end';
  /** Held open from outside: a context menu's (`item-context-menu.tsx`). */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Where the focus goes once the menu, or the picker it opened, has closed, where there is no button: the item. */
  readonly onClosed?: () => void;
  /** Copies the item's link (`useCopyItemLink`), as the place that holds the menu already does for its own Copy link. */
  readonly onCopyLink: () => void;
  /**
   * Assign to me, from where the menu is held (`useAssignMe`): its Undo reads the project as it is when pressed, so the hook must
   * outlive a menu drawn anew at each opening. Absent, the menu's own, for a menu that lives as long as its row.
   */
  readonly onAssignMe?: (item: SnapshotItem) => void;
  /** Moves the item under a place (`null`, out of every stage), said as the place says a move (`item-moves.ts`). */
  readonly onMove: (parent: SnapshotItem | null) => void;
  /** Asks whether to delete it; absent where the place offers no Delete. */
  readonly onDelete?: () => void;
  /**
   * The project's items as they are now, where `work` may hold older ones (a List row's work changes only with what every row
   * draws alike): what the places are worked out from.
   */
  readonly itemsNow?: () => readonly SnapshotItem[];
  /** Whether the view shows the manual order Move up and Move down change (`listDrag`): only `ready` lets them step. */
  readonly order: ListDrag;
  /** What only this place adds, after the shared entries. */
  readonly children?: React.ReactNode;
}

export const ItemMenu = ({
  work,
  actions,
  item,
  place,
  me,
  label,
  trigger,
  align = 'end',
  open,
  onOpenChange,
  onClosed,
  onCopyLink,
  onAssignMe,
  onMove,
  onDelete,
  itemsNow,
  order,
  children,
}: ItemMenuProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const ownAssignMe = useAssignMe(work, actions, me);
  const [placing, setPlacing] = useState(false);
  const items = (): readonly SnapshotItem[] => itemsNow?.() ?? work.allItems ?? work.items;
  // Worked out only while the picker is open, from the whole project: a filter hides no place.
  const places = useMemo(
    (): readonly Place[] =>
      placing ? placesFor(work, itemsNow?.() ?? work.allItems ?? work.items, item) : NO_PLACES,
    [placing, itemsNow, work, item],
  );
  const moveLabel = moveLabelOf(work, t, locale);
  return (
    <PlacePicker
      label={moveLabel}
      projectKey={work.project.key}
      places={places}
      outLabel={outLabelOf(work, t, locale)}
      value={item.parentId}
      open={placing}
      onOpenChange={setPlacing}
      {...(onClosed === undefined ? {} : { onClosed })}
      onChange={(parentId) => {
        if (parentId === item.parentId) return;
        const parent =
          parentId === null ? null : places.find((each) => each.item.id === parentId)?.item;
        if (parent !== undefined) onMove(parent);
      }}
      trigger={
        <ItemActionMenu
          align={align}
          label={label}
          trigger={trigger}
          {...(open === undefined ? {} : { open })}
          {...(onOpenChange === undefined ? {} : { onOpenChange })}
          {...(onClosed === undefined ? {} : { onClosed })}
        >
          <ProjectItemEntries
            work={work}
            actions={actions}
            item={item}
            place={place}
            me={me}
            order={order}
            items={items}
            moveLabel={moveLabel}
            onAssignMe={onAssignMe ?? ownAssignMe}
            onCopyLink={onCopyLink}
            onPlace={() => {
              setPlacing(true);
            }}
            onDelete={onDelete}
          >
            {children}
          </ProjectItemEntries>
        </ItemActionMenu>
      }
    />
  );
};
