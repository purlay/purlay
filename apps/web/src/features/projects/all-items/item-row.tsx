/**
 * A row of the list over every project (#2386, the approved picture): the key and title, the project with its health, the
 * status, who has it, the due day, the priority and the estimate. It reads and opens; the item is changed in its panel. On a
 * phone, as My work there: up to two lines of the title, then the project, the day and who has it.
 *
 * The first column is kept empty, as wide as the box that will choose a row (its own change), so nothing moves when it comes.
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
import { RowStatus } from '../my-work/my-work-row-parts';
import { Face } from '../parts/face';
import { HealthGlyph, PriorityWord, type HealthShape } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';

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

export interface ItemRowProps {
  readonly item: WorkItem;
  readonly project: RowProject | undefined;
  readonly health: HealthShape | undefined;
  readonly assignee: User | undefined;
  readonly today: string;
  readonly open: boolean;
  readonly attributes: RowAttributes;
  readonly onOpen: (itemId: string) => void;
}

const ProjectName = ({
  project,
  health,
}: Pick<ItemRowProps, 'project' | 'health'>): React.JSX.Element => {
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

export const ItemRow = memo(function ItemRow({
  item,
  project,
  health,
  assignee,
  today,
  open,
  attributes,
  onOpen,
}: ItemRowProps): React.JSX.Element {
  const { t } = useI18n();
  const known = item.projectId === null || project !== undefined;
  return (
    <div
      {...attributes}
      role="row"
      data-item-row=""
      data-item={item.id}
      aria-selected={open}
      onClick={() => {
        onOpen(item.id);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'F2') return;
        event.preventDefault();
        onOpen(item.id);
      }}
      className={cn(
        attributes.className,
        'flex w-full cursor-pointer items-center border-b-hairline border-table-divider text-control text-ink focus-visible:-outline-offset-focus',
        open ? 'bg-table-selected hover:bg-table-selected-hover' : 'hover:bg-table-hover',
      )}
    >
      <div role="gridcell" aria-hidden="true" className={cn(ALL_COL.check, 'max-phone:w-3')} />
      <div
        role="gridcell"
        className="flex min-w-0 flex-1 flex-col justify-center gap-0-5 self-stretch pr-2 pl-1 max-phone:py-2 phone:border-r-hairline phone:border-table-divider"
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
    </div>
  );
});
