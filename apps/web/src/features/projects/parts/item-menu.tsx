/**
 * An item's one menu (design §6.34, G1.2): the List's row, the Board's card and the panel open the same entries in the same
 * order, each with its key where it has one — Open ↵, Assign to me I, Change due date D, Copy link; Add sub-item, Move to
 * stage…; Delete — so an entry reads, looks and acts the same wherever it is, and a later entry is added here once.
 *
 * - **What the person may not do is absent**, never shown to be refused: a guest or an archived project has Open and Copy link
 *   only; a stage is moved and deleted by its lead or an admin alone (`rights.containers`); a done item or one at the third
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
import { createContext, use, useMemo, useRef, useState } from 'react';
import { currentPlatformIsMac, formatShortcut } from '../../../ui/keys';
import { WORK_ITEM_DEPTH_MAX, type SnapshotItem } from '@purlay/types';
import { projectItemHref } from '../../../router/project-addresses';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { useAssignMe } from '../assign-me';
import { useCanDelete } from '../item-change';
import {
  allowedParents,
  isContainer,
  noContainerWords,
  placesInPlanOrder,
  stageType,
  type Place,
} from '../project-work';
import { stepItem, stepRefusal, stepTarget, type ListDrag, type Step } from '../views/manual-order';
import type { ProjectWork, WorkActions } from '../views/project-views';
import { PlacePicker } from './place-picker';
import { WorkMenu, WorkMenuItem, WorkMenuNote, WorkMenuSeparator } from './work-menu';
import { useWorkCopier } from './work-toast';

/** Copies an item's address, as Projects opens it, and says so in the Projects toast. */
export const useCopyItemLink = (projectId: string): ((itemId: string) => void) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const copy = useWorkCopier();
  return (itemId) => {
    copy(
      new URL(projectItemHref(workspace.slug, projectId, itemId), window.location.origin).href,
      t('projects.head.linkCopied'),
    );
  };
};

const NO_PLACES: readonly Place[] = [];

/** The attribute that marks the button of an item's menu on its row or card (`openItemMenu` finds it). */
export const ITEM_MENU_TRIGGER = { 'data-item-menu': '' } as const;

/** The key that opens a context menu from the keyboard: the menu key, or Shift+F10. */
export const isMenuKey = (event: Pick<KeyboardEvent, 'key' | 'shiftKey'>): boolean =>
  event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);

/**
 * Opens the menu of the row or card the focus is on, as its button does on Enter: the button is out of the Tab order (the row
 * or the card is the stop), so the keyboard asks the menu from the row. False where it has no menu (a reader's).
 */
export const openItemMenu = (holder: HTMLElement): boolean => {
  const trigger = holder.querySelector<HTMLElement>('[data-item-menu]');
  if (trigger === null) return false;
  trigger.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
  return true;
};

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

/**
 * Move up and Move down (design §6.28: no action is drag-only), worked out only while the menu is open, from the whole project:
 * off at the first and the last place among the item's siblings, and off with the reason beside them while the view is sorted,
 * grouped or narrowed, where a step would change an order nobody sees (`stepRefusal`, G9.6 W2).
 */
const StepEntries = ({
  item,
  items,
  actions,
  order,
}: {
  readonly item: SnapshotItem;
  readonly items: () => readonly SnapshotItem[];
  readonly actions: WorkActions;
  readonly order: ListDrag;
}): React.JSX.Element => {
  const { t } = useI18n();
  const refusal = stepRefusal(order);
  const all = items();
  const entry = (step: Step): React.JSX.Element => (
    <WorkMenuItem
      glyph={step === 'up' ? 'arrow-up' : 'arrow-down'}
      shortcut={formatShortcut(
        step === 'up' ? 'Alt+ArrowUp' : 'Alt+ArrowDown',
        currentPlatformIsMac(),
      ).join(currentPlatformIsMac() ? '' : '+')}
      disabled={refusal !== null || stepTarget(all, item, step) === null}
      onSelect={() => {
        stepItem(actions.change, items(), item, step);
      }}
    >
      {t(step === 'up' ? 'projects.menu.moveUp' : 'projects.menu.moveDown')}
    </WorkMenuItem>
  );
  return (
    <>
      {entry('up')}
      {entry('down')}
      {refusal === null ? null : <WorkMenuNote>{t(refusal)}</WorkMenuNote>}
    </>
  );
};

/** Where the menu is: what decides whether Open is offered. */
type ItemMenuPlace = 'row' | 'card' | 'panel';

interface ItemMenuProps {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly item: SnapshotItem;
  readonly place: ItemMenuPlace;
  /** The viewer: Assign to me is off where the item is theirs already. */
  readonly me: string;
  /** The menu's name, and its button's. */
  readonly label: string;
  /** The button that opens it. */
  readonly trigger: React.ReactElement;
  readonly align?: 'start' | 'end';
  /** Copies the item's link (`useCopyItemLink`), as the place that holds the menu already does for its own Copy link. */
  readonly onCopyLink: () => void;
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
  onCopyLink,
  onMove,
  onDelete,
  itemsNow,
  order,
  children,
}: ItemMenuProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const [placing, setPlacing] = useState(false);
  // What an entry opens once the menu has gone (`ItemMenuOpener`): Move to stage…'s picker, a place's own.
  const opensNext = useRef<(() => void) | null>(null);
  const later = useMemo(
    () =>
      (open: () => void): void => {
        opensNext.current = open;
      },
    [],
  );
  const edit = work.rights.edit;
  const canDelete = useCanDelete();
  const assignMe = useAssignMe(work, actions, me);
  const container = isContainer(work.project, item);
  // A stage is the lead's or an admin's to move and to delete (the gate of design §6.11); its other fields are anyone's.
  const governs = !container || work.rights.containers;
  const canAddUnder =
    edit &&
    work.noProject === undefined &&
    item.depth < WORK_ITEM_DEPTH_MAX &&
    item.state === 'open';
  const containerType = stageType(work.project);
  const staged = containerType !== undefined;
  // Nothing sits under another item in no project, and a container is only ever at the top.
  const canMove = edit && governs && !container && work.noProject === undefined;
  // Its place among its siblings: anyone's for an item, the lead's or an admin's for a stage; no manual order in no project.
  const canStep = edit && governs && work.noProject === undefined;
  // Worked out only while the picker is open, from the whole project: a filter hides no place.
  const places = useMemo((): readonly Place[] => {
    if (!placing) return NO_PLACES;
    const all = itemsNow?.() ?? work.allItems ?? work.items;
    const allowed = allowedParents(work.project, all, item);
    const each = placesInPlanOrder(work.project, all, allowed);
    return staged ? each.filter((one) => one.stage) : each;
  }, [placing, itemsNow, work.allItems, work.items, work.project, item, staged]);
  const moveLabel =
    !staged || containerType.glyph === 'stage'
      ? t(staged ? 'projects.menu.moveToStage' : 'projects.panel.moveUnder')
      : t('projects.menu.moveToContainer', {
          type: locale.startsWith('en')
            ? containerType.name.toLocaleLowerCase('en')
            : containerType.name,
        });
  return (
    <PlacePicker
      label={moveLabel}
      projectKey={work.project.key}
      places={places}
      outLabel={
        staged ? noContainerWords(t, locale, containerType) : t('projects.panel.parent.none')
      }
      value={item.parentId}
      open={placing}
      onOpenChange={setPlacing}
      onChange={(parentId) => {
        if (parentId === item.parentId) return;
        const parent =
          parentId === null ? null : places.find((each) => each.item.id === parentId)?.item;
        if (parent !== undefined) onMove(parent);
      }}
      trigger={
        <WorkMenu
          align={align}
          label={label}
          trigger={trigger}
          onCloseAutoFocus={(event) => {
            const open = opensNext.current;
            if (open === null) return;
            opensNext.current = null;
            event.preventDefault();
            open();
          }}
        >
          <AfterClose value={later}>
            {place === 'panel' ? null : (
              <WorkMenuItem
                glyph="arrow-right"
                shortcut="↵"
                onSelect={() => {
                  actions.open(item.id);
                }}
              >
                {t('projects.list.open')}
              </WorkMenuItem>
            )}
            {!edit ? null : (
              <WorkMenuItem
                glyph="user"
                shortcut="I"
                disabled={item.assigneeId === me}
                {...(item.assigneeId === me
                  ? { description: t('projects.list.assignedToYou') }
                  : {})}
                onSelect={() => {
                  assignMe(item);
                }}
              >
                {t('projects.list.assignMe')}
              </WorkMenuItem>
            )}
            {!edit ? null : (
              <ItemMenuOpener
                glyph="calendar"
                shortcut="D"
                onOpen={() => {
                  actions.open(item.id, 'due');
                }}
              >
                {t('projects.menu.changeDue')}
              </ItemMenuOpener>
            )}
            <WorkMenuItem glyph="link" onSelect={onCopyLink}>
              {t('projects.list.copyLink')}
            </WorkMenuItem>
            {canAddUnder || canMove || canStep ? <WorkMenuSeparator /> : null}
            {!canAddUnder ? null : (
              <ItemMenuOpener
                glyph="sub"
                onOpen={() => {
                  actions.open(item.id, 'sub-item');
                }}
              >
                {t('projects.panel.addChild')}
              </ItemMenuOpener>
            )}
            {!canMove ? null : (
              <ItemMenuOpener
                glyph="move"
                onOpen={() => {
                  setPlacing(true);
                }}
              >
                {moveLabel}
              </ItemMenuOpener>
            )}
            {!canStep ? null : (
              <StepEntries
                item={item}
                items={() => itemsNow?.() ?? work.allItems ?? work.items}
                actions={actions}
                order={order}
              />
            )}
            {children}
            {/* Last wherever the menu is, the one entry that cannot be taken back (r3 S5); not offered where the server would
                refuse it: another's item to a member (`useCanDelete`). */}
            {onDelete === undefined || !edit || !governs || !canDelete(item) ? null : (
              <>
                <WorkMenuSeparator />
                <WorkMenuItem glyph="trash" danger onSelect={onDelete}>
                  {t('projects.list.delete')}
                </WorkMenuItem>
              </>
            )}
          </AfterClose>
        </WorkMenu>
      }
    />
  );
};
