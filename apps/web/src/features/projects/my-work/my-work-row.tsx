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
 * - **An item made or followed** (D-532) is in none of the person's sections and may be anybody's: its row has no Move to, and
 *   says who has it between the project and the status.
 * - **On a phone** the row is the title, then the project and the due badge, then a 44px ⋯ that opens the row's sheet.
 */
import { memo } from 'react';
import { itemKeyOf, type WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { PRESS_AREA_SQUARE } from '../../../ui/press-area';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { daysFrom, shortDay } from '../health-words';
import { BlockedChip, blockedSentence } from '../parts/blocked-chip';
import { DayPicker } from '../parts/day-picker';
import { HealthGlyph, PriorityMark, pillLook, type HealthShape } from '../parts/pill';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { KEY_TEXT } from './key-probe';
import type { RowProject } from './my-work-data';
import { dueMarkOf, type SectionKey } from './model';
import {
  ChooseBox,
  PhonePerson,
  RowMove,
  RowPerson,
  RowStatus,
  type RowAssignee,
} from './my-work-row-parts';

/** The columns (spec §2): the List's widths, the project as wide as the Overview's health column. */
export const MINE_COL = {
  check: 'w-10 shrink-0',
  project: 'w-col-health shrink-0 max-desk:w-list-who',
  assignee: 'w-list-who-narrow shrink-0',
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
  /** `null` where the rows stand in no section. */
  readonly move: ((item: WorkItem, to: SectionKey) => void) | null;
  readonly sheet: (item: WorkItem) => void;
  readonly focusRow: (itemId: string) => void;
}

interface MyWorkRowProps {
  readonly item: WorkItem;
  readonly project: RowProject | undefined;
  readonly health: HealthShape | undefined;
  /** The person's own section it is in; none in a list that has no sections. */
  readonly section: SectionKey | null;
  /** Who has it, in a list of items that may be anybody's. */
  readonly assignee?: RowAssignee;
  /** Whether the rows are chosen for the bar here. */
  readonly choosable?: boolean;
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

/** What a row says of an item's due date, to each of its places. */
interface DueSaid {
  readonly mark: 'overdue' | 'today' | null;
  readonly words: string | null;
  readonly badge: React.ReactNode;
}

const dueSaid = (item: WorkItem, today: string, locale: Locale, t: Translate): DueSaid => {
  const mark = dueMarkOf(item, today);
  return {
    mark,
    words: item.dueOn === null ? null : shortDay(locale, item.dueOn),
    badge:
      mark === null ? null : (
        <DueBadge
          mark={mark}
          label={t(
            mark === 'overdue' ? 'projects.mine.badge.overdue' : 'projects.mine.badge.today',
          )}
        />
      ),
  };
};

const stop = (event: React.SyntheticEvent): void => {
  event.stopPropagation();
};

/** The grip shows where the row is taken from: under the pointer, in the box's column's gutter. */
const Grip = (): React.JSX.Element => (
  <span
    aria-hidden="true"
    className="pointer-events-none absolute top-1/2 left-0 grid w-3 -translate-y-1/2 place-items-center text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 max-phone:hidden"
  >
    <WorkGlyph name="grip" size="sm" />
  </span>
);

/** The key and title with the Blocked chip, and on a phone the second line under them. */
const RowWords = ({
  item,
  itemKey,
  keyWidth,
  blockedCount,
  firstBlocker,
  assignee,
  projectName,
  due,
}: Pick<MyWorkRowProps, 'item' | 'keyWidth' | 'blockedCount' | 'firstBlocker'> & {
  readonly assignee: RowAssignee | undefined;
  readonly itemKey: string;
  readonly projectName: string;
  readonly due: DueSaid;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0-5">
      <span className="flex min-w-0 items-center gap-2">
        <WorkGlyph name="task" className="text-ink-tertiary max-phone:hidden" />
        <RowKey value={itemKey} width={keyWidth} />
        <span
          className={cn(
            'min-w-0 truncate max-phone:line-clamp-2 max-phone:whitespace-normal',
            item.state === 'done' ? 'text-ink-tertiary line-through' : 'text-ink',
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
        {assignee === undefined ? null : <PhonePerson who={assignee} />}
        <span className="min-w-0 truncate">{projectName}</span>
        {due.badge}
        {due.words === null ? null : (
          <span
            className={cn('shrink-0', due.mark === 'overdue' && 'font-medium text-pill-red-ink')}
          >
            {due.words}
          </span>
        )}
      </span>
    </span>
  );
};

/** The quick actions float over the row's end, as the design draws them (spec §2). */
const QuickActions = ({
  item,
  project,
  name,
  unread,
  section,
  counts,
  today,
  canEdit,
  moveAsked,
  actions,
}: Pick<
  MyWorkRowProps,
  'item' | 'project' | 'section' | 'counts' | 'today' | 'canEdit' | 'moveAsked' | 'actions'
> & {
  readonly name: string;
  readonly unread: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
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
          note={
            project === undefined
              ? t('projects.mine.dueNoteNoProject')
              : t('projects.mine.dueNote', { project: project.detail.name })
          }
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
      {section === null ? null : (
        <RowMove
          item={item}
          name={name}
          section={section}
          counts={counts}
          moveAsked={moveAsked}
          onMove={actions.move}
          focusRow={actions.focusRow}
        />
      )}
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
  );
};

const ProjectCell = ({
  health,
  projectName,
}: {
  readonly health: HealthShape | undefined;
  readonly projectName: string;
}): React.JSX.Element => (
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
);

const DueCell = ({
  item,
  today,
  due,
}: {
  readonly item: WorkItem;
  readonly today: string;
  readonly due: DueSaid;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      role="gridcell"
      className={cn(
        MINE_COL.due,
        cellClasses,
        'gap-2 text-control font-normal tabular-nums whitespace-nowrap',
      )}
    >
      {due.badge}
      {due.words === null ? (
        <span className="text-ink-tertiary">—</span>
      ) : (
        <span
          className={
            due.mark === 'overdue' ? 'font-medium text-pill-red-ink' : 'text-ink-secondary'
          }
        >
          {due.words}
          {due.mark === 'overdue' && item.dueOn !== null ? (
            <VisuallyHidden>{`, ${t('projects.list.daysOverdue', { count: daysFrom(item.dueOn, today) })}`}</VisuallyHidden>
          ) : null}
        </span>
      )}
    </div>
  );
};

export const MyWorkRow = memo(function MyWorkRow({
  item,
  project,
  health,
  section,
  assignee,
  choosable = true,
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
  // An item of a project whose shape is not read yet (made in it a moment ago): no key, status or finish is guessed for it.
  const unread = item.projectId !== null && project === undefined;
  const key = rowKeyOf(item, project);
  const name = key === '' ? t('projects.mine.quoted', { title: item.title }) : key;
  const due = dueSaid(item, today, locale, t);
  const projectName = project?.detail.name ?? (unread ? '' : t('projects.none.title'));

  return (
    <div className="relative flex h-full items-center border-b-hairline border-table-divider text-row max-phone:items-start max-phone:py-2">
      {section === null ? null : <Grip />}
      <div
        role="gridcell"
        className={cn(MINE_COL.check, 'flex h-full items-center pl-3', 'max-phone:hidden')}
      >
        {/* A guest's too: a guest chooses rows to place them, which changes no item (D-386). */}
        {choosable ? (
          <ChooseBox item={item} chosen={chosen} reduced={reduced} choose={actions.choose} />
        ) : null}
      </div>
      <div
        role="gridcell"
        className="flex h-full min-w-0 flex-1 items-center gap-2 pr-2 pl-1 max-phone:pl-4"
      >
        <RowWords
          item={item}
          itemKey={key}
          keyWidth={keyWidth}
          blockedCount={blockedCount}
          firstBlocker={firstBlocker}
          assignee={assignee}
          projectName={projectName}
          due={due}
        />
        <QuickActions
          item={item}
          project={project}
          name={name}
          unread={unread}
          section={section}
          counts={counts}
          today={today}
          canEdit={canEdit}
          moveAsked={moveAsked}
          actions={actions}
        />
        {/* A phone's way to the row's actions, and a wide touch screen's (#2663), which has no pointer to show the quick
            actions: the sheet. Hidden under a mouse at a desk, where they are. */}
        <span className="hidden self-center max-phone:-mr-2 max-phone:inline-flex touch-only:inline-flex not-max-phone:touch-only:-mr-2 not-max-phone:touch-only:w-4 not-max-phone:touch-only:justify-center">
          <WorkIconButton
            glyph="more"
            tabIndex={-1}
            // A wide screen gives it its glyph's room alone: its 44 start in the gap before it, never over the title.
            className={cn(
              PRESS_AREA_SQUARE,
              'not-max-phone:coarse:after:left-0 not-max-phone:coarse:after:translate-x-0',
            )}
            label={t('projects.mine.moreFor', { key: name })}
            onClick={(event) => {
              stop(event);
              actions.sheet(item);
            }}
          />
        </span>
      </div>
      <ProjectCell health={health} projectName={projectName} />
      {assignee === undefined ? null : (
        <div
          role="gridcell"
          className={cn(MINE_COL.assignee, cellClasses, 'text-control font-normal')}
        >
          <RowPerson who={assignee} />
        </div>
      )}
      <div role="gridcell" className={cn(MINE_COL.status, cellClasses)}>
        {unread ? null : <RowStatus item={item} project={project} />}
      </div>
      <DueCell item={item} today={today} due={due} />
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
