/**
 * What a project's views draw alike (D-366): a type's glyph, the status pill whose menu moves an item between statuses, the
 * assignee's face, and a row's height read from its token, since a window's arithmetic needs it in pixels.
 */
import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { itemKeyOf, type ProjectStatus, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Face } from '../parts/face';
import { DOT_TEXT, PILL_HOVER, hueOfTone, pillLook, type Hue } from '../parts/pill';
import { StatusGlyph, type StatusShape } from '../../../ui/status-glyph';
import { MENU_GAP_PX, type MenuOffsets } from '../parts/menu-beside';
import { WorkMenu, WorkMenuChoice, WorkMenuGroup } from '../parts/work-menu';
import { useNarrow } from '../../shell/narrow';
import { statusOfKey } from '../project-work';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import type { Translate } from '../../../i18n/types';
import type { EditEnd } from './cell-edit';
import type { BlockedRefusal, Note, ProjectWork, WorkActions } from './project-views';

/** A pixel length from a token on the root (`--size-row`): the windows are arithmetic on it, so it is read, not written. */
export const tokenPixels = (name: string): number =>
  Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 32;

/**
 * A text style's line in pixels (`note` → 20): its size times its ratio, which is written to four places so that it lands on
 * a whole pixel (D-387). A window that stacks lines of words reads it here, so its rows follow the style.
 */
export const textLinePixels = (style: string): number => {
  const root = getComputedStyle(document.documentElement);
  const size = Number.parseFloat(root.getPropertyValue(`--text-${style}-size`));
  const ratio = Number.parseFloat(root.getPropertyValue(`--text-${style}-leading`));
  return Math.round(size * ratio) || tokenPixels(`--text-${style}-size`);
};

export const useRowHeight = (wide: string, narrowToken: string): number => {
  const narrow = useNarrow();
  return useMemo(() => tokenPixels(narrow ? narrowToken : wide), [narrow, wide, narrowToken]);
};

/** A status's look: its tone as a pill's hue, its glyph's shape. */
export const lookOf = (
  work: Pick<ProjectWork, 'project'>,
  statusId: string,
): { readonly hue: Hue; readonly shape: StatusShape; readonly name: string } => {
  const status = work.project.statuses.find((each) => each.id === statusId);
  return {
    hue: hueOfTone(status?.tone ?? 'neutral'),
    shape: status?.glyph ?? 'dashed',
    name: status?.name ?? '',
  };
};

/**
 * The status menu as a List cell's editor (D-448, spec §7): the List keeps whether the cell opened it (Enter, F2 or a click
 * beside the pill), and how it closed is told, the List putting the focus back on the cell. The pill's own press opens the
 * same menu by itself. Either way a move is guarded against the item as it was when the menu opened.
 */
export interface StatusCell {
  readonly open: boolean;
  readonly onEnd: (how: EditEnd) => void;
}

/**
 * Where a List cell's pill opens its menu (#2025): under the whole cell by the menus' gap, its edge on the cell's, as every other
 * cell editor opens, so it never covers the cell's ring. A row too low for it below flips it above, the same gap over the cell,
 * since the pill sits in the cell's middle.
 */
export const underCell = (
  pill: Pick<DOMRectReadOnly, 'bottom' | 'left'>,
  cell: Pick<DOMRectReadOnly, 'bottom' | 'left'>,
): MenuOffsets => ({ side: cell.bottom - pill.bottom + MENU_GAP_PX, align: cell.left - pill.left });

/**
 * A status pill's click is the pill's own, but for a phone's tap while rows are chosen, which is the row's (D-415): the menu
 * declines it (`ui/menu-trigger.tsx`). A click on a shut menu's pill is a tap's, a mouse's press having opened it by now.
 */
const keepOrLeaveClick = (event: React.MouseEvent<HTMLElement>, open: boolean): void => {
  if (!open && event.currentTarget.closest('[data-tap-chooses]') !== null) event.preventDefault();
  else event.stopPropagation();
};

/**
 * The status pill of a row or a card (approved design): its tone and shape with its name; its menu the keyboard's and the
 * pointer's way to move the item between statuses, each of the first nine its number key; a plain pill for one who may not
 * change it.
 */
export const StatusMenu = ({
  work,
  move,
  item,
  tabIndex,
  onBeforeChange,
  cell,
}: {
  readonly work: ProjectWork;
  /** Sets the item's status, said as every status change is (`status-moves.ts`); `seen` guards a cell's move (#1980). */
  readonly move: (item: SnapshotItem, to: ProjectStatus, seen?: SnapshotItem) => void;
  readonly item: SnapshotItem;
  readonly tabIndex: 0 | -1;
  /** Told before the change is shown, so a view can measure what will move. */
  readonly onBeforeChange?: () => void;
  /** Drawn in a List cell that edits in place: the List's editor (D-448). */
  readonly cell?: StatusCell;
}): React.JSX.Element => {
  const { t } = useI18n();
  // The pill's own trigger opens the menu here, as it always has; the List's cell (Enter, F2, a click beside the pill) opens it
  // as the cell's editor, which the List ends (D-448). The pill's own stays as cheap as it was: no edit of the List's begins.
  const [openHere, setOpenHere] = useState(false);
  const byCell = cell?.open === true;
  const open = openHere || byCell;
  // How a cell's menu ended, told as it closes: a press outside unless a key or a choice said otherwise.
  const ended = useRef<EditEnd>('away');
  // A cell's edit ends once: a number key ends it at once, and the menu then closes as the List gives the cell its focus back.
  // A second end would give the cell the focus again later, over whatever holds it by then, as a conflict's dialog (#2035).
  const cellEnded = useRef(false);
  // The item as it was when the menu opened, which its move is guarded against (#1980).
  const seen = useRef(item);
  // Who opened it, kept until it has closed: the cell lets it go before its focus goes back.
  const openedByCell = useRef(false);
  // The status the menu was left on, held while it closes: the row draws the chosen status at once, and the menu's choices,
  // which are leaving, are not drawn again with it (D-369's budget).
  const [leaving, setLeaving] = useState<string | null>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const inCell = cell !== undefined;
  // In a List cell the menu hangs under the cell, not the pill (#2025): measured by the menu's card as it opens, so a row whose
  // menu is closed keeps no state and runs no effect for it (the windowed List's budget).
  const placeUnderCell = (): MenuOffsets | null => {
    const box = pill.current?.closest('[role="gridcell"]');
    if (pill.current === null || box === null || box === undefined) return null;
    return underCell(pill.current.getBoundingClientRect(), box.getBoundingClientRect());
  };
  useEffect(() => {
    if (!open) return;
    seen.current = item;
    ended.current = 'away';
    cellEnded.current = false;
    openedByCell.current = byCell;
    // Every opening, the pill's or the cell's, ticks the status as it is now.
    setLeaving(null);
    // Only an opening takes the item as it is then.
  }, [open]);
  // The menu closes as a transition: the change it carries is drawn first, in the key's own task, and the menu's leaving (its
  // presence, its focus going back to the pill, its floating position let go) follows in the next, so at 5 000 rows the
  // status is in the document before the menu's work is done (D-369's budget, polish v5.2's performance pass).
  const close = (): void => {
    const how = ended.current;
    const byCellEnd = !openHere && cell !== undefined;
    if (byCellEnd && cellEnded.current) return;
    if (byCellEnd) cellEnded.current = true;
    startTransition(() => {
      if (openHere || cell === undefined) setOpenHere(false);
      else cell.onEnd(how);
    });
  };
  const look = lookOf(work, item.statusId);
  const choose = (statusId: string): void => {
    ended.current = 'enter';
    const chosen = work.project.statuses.find((each) => each.id === statusId);
    if (chosen === undefined || chosen.id === item.statusId) return;
    setLeaving(item.statusId);
    onBeforeChange?.();
    // The pill's own menu gives the focus back to the pill before the move is sent, not once its fade has run: an answer
    // that comes sooner (another's write of the status, asked under the cell, spec §7.4) finds the person on their cell.
    if (!openedByCell.current) pill.current?.focus({ preventScroll: true });
    move(item, chosen, seen.current);
  };
  const chooseNow = useRef(choose);
  chooseNow.current = choose;
  const checkedId = leaving ?? item.statusId;
  const statuses = work.project.statuses;
  const choices = useMemo(
    () => (
      <>
        <WorkMenuGroup label={t('projects.work.status')}>
          {statuses.map((each, at) => (
            <WorkMenuChoice
              key={each.id}
              checked={each.id === checkedId}
              // Past nine no digit: the keys are 1–9 (`statusOfKey`), as the panel's menu draws them.
              {...(at < 9 ? { shortcut: String(at + 1) } : {})}
              mark={
                <span className={DOT_TEXT[hueOfTone(each.tone)]}>
                  <StatusGlyph shape={each.glyph} size="sm" />
                </span>
              }
              onSelect={() => {
                chooseNow.current(each.id);
              }}
            >
              {each.name}
            </WorkMenuChoice>
          ))}
        </WorkMenuGroup>
      </>
    ),
    [checkedId, statuses, t],
  );
  // One who may change nothing here sees the status as a pill, not a menu.
  if (!work.rights.edit)
    return (
      <span className={cn(pillLook(look.hue, 'md'), 'max-w-full')}>
        <StatusGlyph shape={look.shape} />
        <span className="truncate">{look.name}</span>
      </span>
    );
  return (
    <WorkMenu
      align="start"
      open={open}
      onOpenChange={(next) => {
        if (next) setOpenHere(true);
        else close();
      }}
      // Not modal: a modal menu locks the page's scroll and pointer on the body, and lifting that as it closes restyles the
      // whole page in the same task as the change it carries (measured at 5 000 items, D-366's budget). The menu still
      // closes on Escape and on a press outside, and gives focus back to its pill (opened by the cell, the List to the cell).
      modal={false}
      // A List cell's menu is named by its column, opens on the status the item has and says its keys (D-458, #2025).
      label={t(inCell ? 'projects.list.column.status' : 'projects.work.status')}
      inCell={inCell}
      {...(inCell ? { placeOnOpen: placeUnderCell } : {})}
      cellEditor={byCell}
      // Read as it closes, when the cell has already let it go: the List puts the focus on the cell, not the pill.
      onCloseAutoFocus={(event: Event): void => {
        if (openedByCell.current) event.preventDefault();
      }}
      // Heard before the menu closes on it (the document's capture), so the List knows it was Escape.
      onEscapeKeyDown={(): void => {
        ended.current = 'escape';
      }}
      onKeyDown={(event) => {
        if (event.key === 'Tab') ended.current = event.shiftKey ? 'shift-tab' : 'tab';
        // A status's number chooses it, as the menu shows beside each.
        const status = statusOfKey(work.project.statuses, event.key);
        if (status === undefined) return;
        event.preventDefault();
        choose(status.id);
        close();
      }}
      trigger={
        <button
          ref={pill}
          type="button"
          tabIndex={tabIndex}
          data-status-pill={look.shape}
          aria-haspopup="menu"
          aria-label={t('projects.work.statusOf', { title: item.title, status: look.name })}
          onClick={(event) => {
            keepOrLeaveClick(event, open);
          }}
          // On a phone the 24px pill takes a finger's 44 (polish v5.2), over the row's own padding.
          className={cn(
            pillLook(look.hue, 'md'),
            PILL_HOVER,
            'max-w-full max-phone:relative max-phone:after:absolute max-phone:after:-inset-x-1 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2',
          )}
        >
          <StatusGlyph shape={look.shape} />
          <span className="truncate">{look.name}</span>
        </button>
      }
    >
      {choices}
    </WorkMenu>
  );
};

/** The assignee's face, and their name where the row has room (dropped below 1360px, as the design does). */
export const Assignee = ({
  work,
  item,
  named,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly named: boolean;
}): React.JSX.Element | null => <Person work={work} personId={item.assigneeId} named={named} />;

/**
 * A person of the work as a row draws them: their face, and their name beside it where `named`; somebody who left is said so,
 * and nobody is nothing. The assignee's cell, and Created by and Last edited by (notion-gap #2).
 */
export const Person = ({
  work,
  personId,
  named,
}: {
  readonly work: ProjectWork;
  readonly personId: string | null;
  readonly named: boolean;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (personId === null) return null;
  const person = work.members.find((member) => member.user.id === personId)?.user;
  if (person === undefined)
    return <span className="truncate text-ink-tertiary">{t('projects.work.former')}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2 text-control font-normal text-ink-secondary">
      <Face
        name={person.displayName}
        username={person.username}
        size="sm"
        label={person.displayName}
      />
      {named && (
        <span aria-hidden="true" className="truncate">
          {person.displayName}
        </span>
      )}
    </span>
  );
};

/**
 * What a refused finish over open blockers offers, in its line under the row or the card (G2 design §3.1, §3.4): open the
 * first blocker, and for the one who may, Finish anyway…, which a toast that timed out cannot take away.
 */
export const RefusalActions = ({
  itemId,
  refusal,
  actions,
  onDismiss,
}: {
  readonly itemId: string;
  readonly refusal: BlockedRefusal;
  readonly actions: Pick<WorkActions, 'openLinked' | 'finishAnyway'>;
  /** Where the line has no close of its own (the Board's card): closes it. */
  readonly onDismiss?: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const first = refusal.blockers[0];
  return (
    <span className="flex shrink-0 flex-wrap items-center gap-1 max-phone:order-last max-phone:basis-full max-phone:pl-6">
      {first === undefined ? null : (
        <WorkButton
          tier="ghost"
          height="small"
          className="max-phone:h-touch"
          onClick={(event) => {
            event.stopPropagation();
            actions.openLinked(first.id, first.projectId);
          }}
        >
          {t('projects.refusal.open', { key: first.key ?? first.title })}
        </WorkButton>
      )}
      {refusal.mayOverride ? (
        <WorkButton
          tier="secondary"
          height="small"
          className="max-phone:h-touch"
          onClick={(event) => {
            event.stopPropagation();
            actions.finishAnyway(itemId, refusal);
          }}
        >
          {t('projects.override.open')}
        </WorkButton>
      ) : null}
      {onDismiss === undefined ? null : (
        <WorkIconButton
          glyph="close"
          size="sm"
          label={t('common.close')}
          className="ml-auto text-pill-red-ink hover:bg-refusal-hover hover:text-pill-red-ink max-phone:h-touch max-phone:w-touch"
          onClick={(event) => {
            event.stopPropagation();
            onDismiss();
          }}
        />
      )}
    </span>
  );
};

/** A refusal's words away from its item (a toast's), led by the item's key where they do not name it themselves. */
export const refusalOfItem = (
  t: Translate,
  work: Pick<ProjectWork, 'project' | 'items' | 'allItems'>,
  itemId: string,
  words: string,
): string => {
  const about = (work.allItems ?? work.items).find((each) => each.id === itemId);
  if (about === undefined) return words;
  const key = itemKeyOf(work.project.key, about.number);
  return words.includes(key) ? words : t('projects.list.conflict.ofItem', { key, words });
};

/** A refused finish's toast action: Finish anyway… for the one who may, else open the first blocker; none for another refusal. */
export const openBlockerAction = (
  t: Translate,
  { blockers }: NonNullable<Note['blocked']>,
  openLinked: WorkActions['openLinked'],
): { readonly actionLabel?: string; readonly onAction?: () => void } => {
  const [first] = blockers;
  return first === undefined
    ? {}
    : {
        actionLabel: t('projects.refusal.open', { key: first.key ?? first.title }),
        onAction: (): void => {
          openLinked(first.id, first.projectId);
        },
      };
};

export const refusalToastAction = (
  t: Translate,
  note: Pick<Note, 'blocked'>,
  itemId: string,
  actions: Pick<WorkActions, 'openLinked' | 'finishAnyway'>,
): { readonly actionLabel?: string; readonly onAction?: () => void } => {
  const refusal = note.blocked;
  if (refusal === undefined) return {};
  if (refusal.mayOverride)
    return {
      actionLabel: t('projects.override.open'),
      onAction: (): void => {
        actions.finishAnyway(itemId, refusal);
      },
    };
  return openBlockerAction(t, refusal, actions.openLinked);
};
