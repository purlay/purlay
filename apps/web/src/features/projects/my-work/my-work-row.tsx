/**
 * A row of My work (design spec v1 §2): the List's row in its look and parts (`views/list-cells.tsx`: the columns, the box that
 * chooses, the floating quick actions, the status pill, the priority mark) over an item of any project, which the List's row,
 * bound to one project's snapshot, cannot draw. Its cells: a grip under the pointer, the box (a member's), the glyph, key and
 * title, the project with its health, the status, the due date with Overdue or Today by the workspace's day, the priority.
 *
 * - **Quick actions** on hover and focus: Mark done, Due date (whose menu says first it changes the date for everyone on the
 *   project), Move to (whose menu says only the person sees it), Open. A guest has Move to and Open: placing changes no item.
 * - **Blocked** (G4.4, D-413): the List's chip beside the title (on a phone, first on the second line), its lock and word so it
 *   never rests on colour, the row's one sentence for a screen reader, and the list's one tooltip naming the first blocker.
 * - **On a phone** the row is the title, then the project and the due badge, then a 44px ⋯ that opens the row's sheet.
 */
import { memo, useState } from 'react';
import { itemKeyOf, type WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { movementClass } from '../../../ui/motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { daysFrom, shortDay } from '../health-words';
import { BlockedChip, blockedSentence } from '../parts/blocked-chip';
import { DayPicker } from '../parts/day-picker';
import { HealthGlyph, PriorityMark, hueOfTone, pillLook, type HealthShape } from '../parts/pill';
import { StatusGlyph } from '../../../ui/status-glyph';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { chooseBoxClasses } from '../views/row-look';
import { KEY_TEXT } from './key-probe';
import type { RowProject } from './my-work-data';
import { dueMarkOf, type SectionKey } from './model';
import { MoveMenu } from './move-menu';
import { useSingleKeys } from '../../shortcuts/single-keys-context';

/** The columns (spec §2): the List's widths, the project as wide as the Overview's health column. */
export const MINE_COL = {
  check: 'w-10 shrink-0',
  project: 'w-col-health shrink-0 max-desk:w-list-who',
  status: 'w-list-status shrink-0 max-desk:w-list-status-narrow',
  due: 'w-col-due-badge shrink-0 max-desk:w-list-due-narrow',
  prio: 'w-list-prio shrink-0 max-desk:w-list-prio-narrow max-laptop:hidden',
} as const;
const cellClasses = 'flex h-full min-w-0 items-center px-2 max-phone:hidden';

/**
 * The key's column in front of a row's title. Rows of many projects share this list, so the column is as wide as the widest key
 * the list draws (`key-probe.tsx`), at least the List's, and a row with no key (an item in no project) keeps it empty: the title
 * starts at one place down the whole list instead of moving from row to row (audit F10). `width` is `null` until it is measured.
 */
const KEY_COLUMN = 'min-w-key shrink-0 max-phone:hidden';

export const RowKey = ({
  value,
  width,
}: {
  readonly value: string;
  readonly width: number | null;
}): React.JSX.Element => {
  const style = width === null ? undefined : { width };
  return value === '' ? (
    <span aria-hidden="true" className={KEY_COLUMN} style={style} />
  ) : (
    <span className={cn(KEY_COLUMN, KEY_TEXT)} style={style}>
      {value}
    </span>
  );
};

/** The key a row draws: its project's key and its number, or `''` for an item in no project or of a project not read yet. */
export const rowKeyOf = (item: WorkItem, project: RowProject | undefined): string =>
  project !== undefined && item.number !== null ? itemKeyOf(project.detail.key, item.number) : '';

/** The item's key, or its title in quotes where it has none (an item in no project): how toasts and the live region name it. */
export const itemName = (
  item: WorkItem,
  project: RowProject | undefined,
  quoted: (title: string) => string,
): string =>
  project !== undefined && item.number !== null
    ? itemKeyOf(project.detail.key, item.number)
    : quoted(item.title);

export interface RowActions {
  readonly open: (item: WorkItem) => void;
  /** Remind me (D-522), on the person's own work and a guest's alike. */
  readonly remind: (item: WorkItem) => void;
  /** A box: the row, or with `range` (Shift) every row from the last one chosen. */
  readonly choose: (itemId: string, range?: boolean) => void;
  readonly markDone: (item: WorkItem) => void;
  readonly setDue: (item: WorkItem, day: string | null) => void;
  readonly move: (item: WorkItem, to: SectionKey) => void;
  readonly sheet: (item: WorkItem) => void;
  readonly focusRow: (itemId: string) => void;
}

interface MyWorkRowProps {
  readonly item: WorkItem;
  readonly project: RowProject | undefined;
  readonly health: HealthShape | undefined;
  readonly section: SectionKey;
  readonly counts: Readonly<Record<SectionKey, number>>;
  readonly today: string;
  /** How many open items block it (0: none), and the first in words: primitives, so the row's memo holds. */
  readonly blockedCount: number;
  readonly firstBlocker: string;
  readonly canEdit: boolean;
  readonly chosen: boolean;
  readonly reduced: boolean;
  /** M was pressed on the row: its Move to menu opens (a number that changes each press). */
  readonly moveAsked: number;
  /** The list's key column, the widest key's width (`key-probe.tsx`); `null` until measured. */
  readonly keyWidth: number | null;
  readonly actions: RowActions;
}

/** Overdue (red pill and the date in red) or Today (blue pill), as the due cell and a phone's second line draw it. */
const DueBadge = ({
  mark,
  label,
}: {
  readonly mark: 'overdue' | 'today';
  readonly label: string;
}): React.JSX.Element => (
  <span className={cn(pillLook(mark === 'overdue' ? 'red' : 'blue', 'sm'), 'shrink-0')}>
    {label}
  </span>
);

export const MyWorkRow = memo(function MyWorkRow({
  item,
  project,
  health,
  section,
  counts,
  today,
  blockedCount,
  firstBlocker,
  canEdit,
  chosen,
  reduced,
  moveAsked,
  keyWidth,
  actions,
}: MyWorkRowProps): React.JSX.Element {
  const { t, locale } = useI18n();
  const { shown } = useSingleKeys();
  const [moveOpen, setMoveOpen] = useState(false);
  // Opened from the keyboard (M, the menu key), the focus follows the item to where it went; opened by the pointer, the list
  // stays where the person is working.
  const [byKey, setByKey] = useState(false);
  const [askedSeen, setAskedSeen] = useState(moveAsked);
  if (askedSeen !== moveAsked) {
    setAskedSeen(moveAsked);
    if (moveAsked > 0) {
      setByKey(true);
      setMoveOpen(true);
    }
  }
  // An item of a project whose shape is not read yet (made in it a moment ago): no key, status or finish is guessed for it.
  const unread = item.projectId !== null && project === undefined;
  const key = rowKeyOf(item, project);
  const name = key === '' ? t('projects.mine.quoted', { title: item.title }) : key;
  const status = project?.detail.statuses.find((each) => each.id === item.statusId);
  const done = item.state === 'done';
  const mark = dueMarkOf(item, today);
  const projectName = project?.detail.name ?? (unread ? '' : t('projects.none.title'));
  const dueNote =
    project === undefined
      ? t('projects.mine.dueNoteNoProject')
      : t('projects.mine.dueNote', { project: project.detail.name });
  const dueWords = item.dueOn === null ? null : shortDay(locale, item.dueOn);
  const badge =
    mark === null ? null : (
      <DueBadge
        mark={mark}
        label={t(mark === 'overdue' ? 'projects.mine.badge.overdue' : 'projects.mine.badge.today')}
      />
    );
  const stop = (event: React.SyntheticEvent): void => {
    event.stopPropagation();
  };

  return (
    <div className="relative flex h-full items-center border-b-hairline border-table-divider text-row max-phone:items-start max-phone:py-2">
      {/* The grip shows where the row is taken from: under the pointer, in the box's column's gutter. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-0 grid w-3 -translate-y-1/2 place-items-center text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 max-phone:hidden"
      >
        <WorkGlyph name="grip" size="sm" />
      </span>
      <div
        role="gridcell"
        className={cn(MINE_COL.check, 'flex h-full items-center pl-3', 'max-phone:hidden')}
      >
        {/* A guest's too: a guest chooses rows to place them, which changes no item (D-386). */}
        <button
          type="button"
          role="checkbox"
          tabIndex={-1}
          aria-checked={chosen}
          aria-label={t('projects.list.select', { title: item.title })}
          onClick={(event) => {
            event.stopPropagation();
            actions.choose(item.id, event.shiftKey);
          }}
          className={chooseBoxClasses(chosen)}
        >
          {chosen ? (
            <WorkGlyph name="check" size="xs" className={movementClass('mark-settle', reduced)} />
          ) : null}
        </button>
      </div>
      <div
        role="gridcell"
        className="flex h-full min-w-0 flex-1 items-center gap-2 pr-2 pl-1 max-phone:pl-4"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0-5">
          <span className="flex min-w-0 items-center gap-2">
            <WorkGlyph name="task" className="text-ink-tertiary max-phone:hidden" />
            <RowKey value={key} width={keyWidth} />
            <span
              className={cn(
                'min-w-0 truncate max-phone:line-clamp-2 max-phone:whitespace-normal',
                done ? 'text-ink-tertiary line-through' : 'text-ink',
              )}
              title={item.title}
            >
              {item.title}
            </span>
            {blockedCount > 0 ? (
              <>
                <BlockedChip itemId={item.id} count={blockedCount} className="max-phone:hidden" />
                <VisuallyHidden>{blockedSentence(t, firstBlocker, blockedCount)}</VisuallyHidden>
              </>
            ) : null}
          </span>
          {/* A phone's second line: Blocked, the project, then the due badge and date. */}
          <span className="hidden min-w-0 items-center gap-2 text-fine text-ink-tertiary tabular-nums max-phone:flex">
            {blockedCount > 0 ? <BlockedChip itemId={item.id} count={blockedCount} /> : null}
            <span className="min-w-0 truncate">{projectName}</span>
            {badge}
            {dueWords === null ? null : (
              <span
                className={cn('shrink-0', mark === 'overdue' && 'font-medium text-pill-red-ink')}
              >
                {dueWords}
              </span>
            )}
          </span>
        </span>
        {/* The quick actions float over the row's end, as the design draws them (spec §2). */}
        <div
          role="group"
          aria-label={t('projects.list.quick')}
          // Only the buttons take a click: the space around them is the row's, which opens the item.
          className="pointer-events-none absolute top-1/2 right-3 z-sticky flex -translate-y-1/2 gap-0-5 rounded-row bg-table-surface p-0-5 opacity-0 shadow-raised-edge transition-opacity duration-hover ease-standard group-hover:opacity-100 group-hover:*:pointer-events-auto group-focus-visible:opacity-100 group-focus-visible:*:pointer-events-auto has-focus-visible:opacity-100 has-aria-expanded:opacity-100 max-phone:hidden"
        >
          {canEdit && !unread ? (
            <WorkIconButton
              glyph="check"
              tabIndex={-1}
              label={t('projects.mine.markDone')}
              onClick={(event) => {
                stop(event);
                actions.markDone(item);
              }}
            />
          ) : null}
          {canEdit ? (
            <DayPicker
              label={t('projects.mine.dueDate')}
              value={item.dueOn}
              today={today}
              note={dueNote}
              onChange={(day) => {
                actions.setDue(item, day);
              }}
              trigger={
                <WorkIconButton
                  glyph="calendar"
                  tabIndex={-1}
                  label={t('projects.mine.dueDate')}
                  onClick={stop}
                />
              }
            />
          ) : null}
          <MoveMenu
            current={section}
            counts={counts}
            open={moveOpen}
            onOpenChange={setMoveOpen}
            label={t('projects.mine.moveToFor', { key: name })}
            onMove={(to) => {
              actions.move(item, to);
            }}
            onClosed={() => {
              if (byKey) actions.focusRow(item.id);
              setByKey(false);
            }}
            trigger={
              <WorkIconButton
                glyph="move"
                tabIndex={-1}
                label={t('projects.mine.moveTo')}
                shortcut={shown('M')}
                onClick={stop}
                className="[&_svg]:transition-transform [&_svg]:duration-hover [&_svg]:ease-standard hover:[&_svg]:translate-x-0-5"
              />
            }
          />
          <WorkIconButton
            glyph="arrow-right"
            tabIndex={-1}
            label={t('projects.mine.openItem')}
            shortcut="Enter"
            onClick={(event) => {
              stop(event);
              actions.open(item);
            }}
          />
        </div>
        {/* A phone's way to the row's actions: the sheet. Hidden at a desk, where the quick actions are. */}
        <span className="hidden self-center max-phone:-mr-2 max-phone:inline-flex">
          <WorkIconButton
            glyph="more"
            tabIndex={-1}
            label={t('projects.mine.moreFor', { key: name })}
            onClick={(event) => {
              stop(event);
              actions.sheet(item);
            }}
          />
        </span>
      </div>
      <div
        role="gridcell"
        className={cn(MINE_COL.project, cellClasses, 'gap-2 text-control font-normal')}
      >
        {health === undefined ? (
          <span aria-hidden="true" className="size-glyph shrink-0" />
        ) : (
          <HealthGlyph health={health} />
        )}
        <span className="min-w-0 truncate text-ink-secondary" title={projectName}>
          {projectName}
        </span>
      </div>
      <div role="gridcell" className={cn(MINE_COL.status, cellClasses)}>
        {unread ? null : status === undefined ? (
          <span className={pillLook(done ? 'green' : 'neutral', 'md')}>
            <StatusGlyph shape={done ? 'check' : 'dashed'} />
            {t(done ? 'projects.none.status.done' : 'projects.none.status.open')}
          </span>
        ) : (
          <span className={pillLook(hueOfTone(status.tone), 'md')}>
            <StatusGlyph shape={status.glyph} />
            {status.name}
          </span>
        )}
      </div>
      <div
        role="gridcell"
        className={cn(
          MINE_COL.due,
          cellClasses,
          'gap-2 text-control font-normal tabular-nums whitespace-nowrap',
        )}
      >
        {badge}
        {dueWords === null ? (
          <span className="text-ink-tertiary">—</span>
        ) : (
          <span
            className={mark === 'overdue' ? 'font-medium text-pill-red-ink' : 'text-ink-secondary'}
          >
            {dueWords}
            {mark === 'overdue' && item.dueOn !== null ? (
              <VisuallyHidden>{`, ${t('projects.list.daysOverdue', { count: daysFrom(item.dueOn, today) })}`}</VisuallyHidden>
            ) : null}
          </span>
        )}
      </div>
      <div role="gridcell" className={cn(MINE_COL.prio, cellClasses)}>
        {/* The same narrowing column as the List's: the bars give way to the word below the desk width. */}
        <PriorityMark
          priority={item.priority}
          label={t(`projects.priority.${item.priority}`)}
          compact
        />
      </div>
    </div>
  );
});
