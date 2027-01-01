/**
 * A row of the list over every project (#2386, the approved picture): the key and title, the project with its health, the
 * status, who has it, the due day, the priority and the estimate. It is chosen by its box and opened by the rest of it; the
 * item is changed in its panel, or with others from the bar. On a phone, as My work there: up to two lines of the title, then
 * the project, the day and who has it; its box is drawn only while rows are chosen (D-415).
 */
import { memo } from 'react';
import type { User, WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import type { RowAttributes } from '../../../ui/windowed-rows';
import { timeWords } from '../estimate';
import { shortDay } from '../health-words';
import { dueMarkOf } from '../my-work/model';
import type { RowProject } from '../my-work/my-work-data';
import { MINE_COL, RowKey, rowKeyOf } from '../my-work/my-work-row';
import { ChooseBox, RowStatus } from '../my-work/my-work-row-parts';
import { Face } from '../parts/face';
import { HealthGlyph, PriorityWord, type HealthShape } from '../parts/pill';
import { letGoFromBox } from '../parts/row-choice';
import { rowKeyTaken } from '../parts/row-keys';
import { WorkGlyph } from '../parts/work-glyph';
import { phoneChooseCellClasses } from '../views/row-look';
import type { ItemRowActs } from './row-acts';

export const ALL_COL = {
  check: MINE_COL.check,
  project: 'w-col-health shrink-0 max-desk:w-col-lead',
  status: MINE_COL.status,
  assignee: 'w-list-who shrink-0 max-desk:w-list-who-narrow max-laptop:hidden',
  due: 'w-list-due shrink-0 max-desk:w-list-due-narrow',
  prio: MINE_COL.prio,
  estimate: 'w-list-due shrink-0 text-right max-desk:hidden',
} as const;

export const CELL = 'flex h-full min-w-0 items-center px-2 max-phone:hidden';

const DueDay = ({
  item,
  today,
}: {
  readonly item: WorkItem;
  readonly today: string;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  if (item.dueOn === null) return null;
  const overdue = dueMarkOf(item, today) === 'overdue';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap tabular-nums',
        overdue && 'font-medium text-pill-red-ink',
      )}
    >
      {overdue ? <WorkGlyph name="clock" size="sm" label={t('projects.toolbar.overdue')} /> : null}
      {shortDay(locale, item.dueOn)}
    </span>
  );
};

interface ItemCellsProps {
  readonly item: WorkItem;
  readonly project: RowProject | undefined;
  readonly health: HealthShape | undefined;
  readonly assignee: User | undefined;
  readonly today: string;
}

interface ItemRowProps extends ItemCellsProps {
  /** Its panel is open over the list. */
  readonly open: boolean;
  readonly chosen: boolean;
  readonly reduced: boolean;
  readonly attributes: RowAttributes;
  readonly runs: ItemRowActs;
}

const ProjectName = ({
  project,
  health,
}: Pick<ItemCellsProps, 'project' | 'health'>): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-2">
      {health === undefined ? null : <HealthGlyph health={health} size="sm" />}
      <span className="min-w-0 truncate">
        {project?.detail.name ?? t('projects.allItems.noProject')}
      </span>
    </span>
  );
};

/** What the row says, drawn again only for its item: choosing one row leaves the others' words as they are. */
const ItemCells = memo(function ItemCells({
  item,
  project,
  health,
  assignee,
  today,
}: ItemCellsProps): React.JSX.Element {
  const { t } = useI18n();
  const known = item.projectId === null || project !== undefined;
  return (
    <>
      <div
        role="gridcell"
        className="flex min-w-0 flex-1 flex-col justify-center gap-0-5 self-stretch pr-2 pl-1 max-phone:py-2 max-phone:pl-4 max-phone:[[data-choosing]_&]:pl-1 phone:border-r-hairline phone:border-table-divider"
      >
        <span className="flex min-w-0 items-center gap-2">
          <RowKey value={rowKeyOf(item, project)} width={null} />
          <span
            className="min-w-0 truncate font-medium max-phone:line-clamp-2 max-phone:whitespace-normal"
            title={item.title}
          >
            {item.title}
          </span>
        </span>
        <span className="hidden min-w-0 items-center gap-2 text-fine-loose text-ink-secondary max-phone:flex">
          {known ? <ProjectName project={project} health={health} /> : null}
          <DueDay item={item} today={today} />
          {assignee === undefined ? null : (
            <Face name={assignee.displayName} username={assignee.username} size="xs" />
          )}
          {assignee === undefined ? null : (
            <span className="min-w-0 truncate">{assignee.displayName}</span>
          )}
        </span>
      </div>
      <div role="gridcell" className={cn(CELL, ALL_COL.project, 'text-ink-secondary')}>
        {known ? <ProjectName project={project} health={health} /> : null}
      </div>
      <div role="gridcell" className={cn(CELL, ALL_COL.status)}>
        {known ? <RowStatus item={item} project={project} /> : null}
      </div>
      <div role="gridcell" className={cn(CELL, ALL_COL.assignee, 'gap-2 text-ink-secondary')}>
        {assignee === undefined ? null : (
          <>
            <Face name={assignee.displayName} username={assignee.username} size="xs" />
            <span className="min-w-0 truncate">{assignee.displayName}</span>
          </>
        )}
      </div>
      <div role="gridcell" className={cn(CELL, ALL_COL.due, 'text-ink-secondary')}>
        <DueDay item={item} today={today} />
      </div>
      <div role="gridcell" className={cn(CELL, ALL_COL.prio)}>
        {item.priority === 'none' ? null : (
          <PriorityWord priority={item.priority} label={t(`projects.priority.${item.priority}`)} />
        )}
      </div>
      <div
        role="gridcell"
        className={cn(CELL, ALL_COL.estimate, 'justify-end pr-4 text-ink-secondary tabular-nums')}
      >
        {item.estimateMinutes === null ? null : timeWords(t, item.estimateMinutes)}
      </div>
    </>
  );
});

export const ItemRow = ({
  open,
  chosen,
  reduced,
  attributes,
  runs,
  ...cells
}: ItemRowProps): React.JSX.Element => {
  const { item } = cells;
  const { choose } = runs;
  return (
    <div
      {...attributes}
      role="row"
      data-item-row=""
      data-item={item.id}
      aria-current={open ? 'true' : undefined}
      aria-selected={choose === null ? undefined : chosen}
      onFocus={(event) => {
        attributes.onFocus(event);
        if (event.target === event.currentTarget) runs.focused(item.id);
      }}
      onContextMenu={(event) => {
        runs.contextMenu(event, item);
      }}
      onPointerDown={(event) => {
        runs.pointerDown(event, item.id);
      }}
      onPointerMove={runs.hold.pointerMove}
      onPointerUp={runs.hold.letGo}
      onPointerCancel={runs.hold.letGo}
      onClick={() => {
        runs.press(item);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || letGoFromBox(event, runs.letAllGo)) return;
        if (event.target !== event.currentTarget) return;
        if (event.key === 'F2') runs.open(item);
        else if (!rowKeyTaken(event, item, runs)) {
          runs.fieldKey(event, item);
          return;
        }
        event.preventDefault();
      }}
      className={cn(
        attributes.className,
        // A held finger chooses the row on a phone: it selects no words on the way.
        'flex w-full cursor-pointer items-center border-b-hairline border-table-divider text-control text-ink focus-visible:-outline-offset-focus max-phone:select-none',
        open || chosen ? 'bg-table-selected hover:bg-table-selected-hover' : 'hover:bg-table-hover',
      )}
    >
      <div
        role="gridcell"
        aria-hidden={choose === null ? true : undefined}
        className={cn(ALL_COL.check, 'flex h-full items-center pl-3', phoneChooseCellClasses)}
      >
        {choose === null ? null : (
          <ChooseBox item={item} chosen={chosen} reduced={reduced} choose={choose} />
        )}
      </div>
      <ItemCells {...cells} />
    </div>
  );
};
