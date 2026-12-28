/**
 * One deletion in the trash (D-508): its item's key, its title and how many went with it, who deleted it and when, how long
 * it still waits, and what the person may do with it. An act they may not do is not drawn. Where the table is narrow, a phone's among them, the
 * title is whole and the facts and the acts stand under it.
 */
import type { TrashEntry, User } from '@purlay/types';
import { memo } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { Face } from '../parts/face';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import type { TrashAct } from './trash-model';

/** The columns' widths at a desk, shared by the head and the rows so they line up. */
export const TRASH_COL = {
  key: 'w-20 shrink-0',
  by: 'w-col-lead shrink-0',
  at: 'w-24 shrink-0',
  left: 'w-20 shrink-0',
  acts: 'w-30 shrink-0',
} as const;

interface TrashRowProps {
  readonly entry: TrashEntry;
  /** Its key; empty while its project is not known yet, `null` for an item in no project, which has none. */
  readonly itemKey: string | null;
  /** Who deleted it: `null` for a former member, `undefined` while the people are not known yet. */
  readonly by: User | null | undefined;
  readonly daysLeft: number;
  readonly onAct: (act: TrashAct, entry: TrashEntry) => void;
}

export const TrashRow = memo(function TrashRow({
  entry,
  itemKey: key,
  by,
  daysLeft,
  onAct,
}: TrashRowProps): React.JSX.Element {
  const { t, format } = useI18n();
  const name = by === undefined ? '' : (by?.displayName ?? t('user.erased'));
  const act = (which: TrashAct) => (): void => {
    onAct(which, entry);
  };
  const leftSaid =
    daysLeft === 0
      ? t('projects.trash.leftTodaySaid')
      : t('projects.trash.leftSaid', { count: daysLeft });
  return (
    <li
      data-deletion={entry.deletionId}
      className="flex min-h-12 items-center gap-3 px-4 py-2 text-row text-ink not-first:border-t-hairline border-table-divider trash-stacked:flex-wrap trash-stacked:gap-x-2 trash-stacked:gap-y-1 trash-stacked:py-3"
    >
      {/* How many went with it goes under a title that has no room for both; a long title takes a second line, not a cut. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 trash-stacked:basis-full">
        <span
          title={entry.title}
          className="min-w-0 font-medium wrap-anywhere trash-wide:line-clamp-2"
        >
          {entry.title}
        </span>
        {entry.subItems === 0 ? null : (
          <span className="shrink-0 text-meta text-ink-tertiary">
            {t('projects.trash.under', { count: entry.subItems })}
          </span>
        )}
      </span>
      {/* In a wide table each fact is a column of the row; in a narrow one they run on beside the acts. */}
      <span className="trash-wide:contents flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0-5">
        {key === null ? null : (
          <span
            className={cn(
              TRASH_COL.key,
              'text-meta text-ink-tertiary tabular-nums trash-wide:-order-1 trash-stacked:w-auto',
            )}
          >
            {key}
          </span>
        )}
        <span
          className={cn(
            TRASH_COL.by,
            'inline-flex items-center gap-2 text-meta text-ink-secondary trash-stacked:w-auto',
          )}
        >
          {by == null ? null : <Face name={by.displayName} username={by.username} size="sm" />}
          <span className="truncate">{name}</span>
        </span>
        <time
          dateTime={entry.deletedAt}
          title={format.absolute(entry.deletedAt)}
          className={cn(
            TRASH_COL.at,
            'text-meta text-ink-tertiary tabular-nums trash-stacked:w-auto',
          )}
        >
          {format.time(entry.deletedAt, systemClock.now())}
        </time>
        <span
          className={cn(
            TRASH_COL.left,
            'text-meta text-ink-secondary tabular-nums trash-stacked:w-auto',
          )}
        >
          <span aria-hidden="true" className="trash-stacked:hidden">
            {daysLeft === 0
              ? t('projects.trash.leftToday')
              : t('projects.trash.left', { count: daysLeft })}
          </span>
          <span aria-hidden="true" className="trash-wide:hidden">
            {leftSaid}
          </span>
          <VisuallyHidden>{leftSaid}</VisuallyHidden>
        </span>
      </span>
      <span
        className={cn(
          TRASH_COL.acts,
          'flex items-center justify-end gap-1 trash-stacked:w-auto',
          !entry.mayRestore && !entry.mayPurge && 'trash-stacked:hidden',
        )}
      >
        {entry.mayRestore ? (
          <WorkButton
            data-act="restore"
            height="small"
            phone="touch"
            press="grown"
            aria-label={t('projects.trash.restoreItem', { title: entry.title })}
            onClick={act('restore')}
          >
            {t('projects.trash.restore')}
          </WorkButton>
        ) : null}
        {entry.mayPurge ? (
          <WorkIconButton
            data-act="purge"
            glyph="trash"
            size="sm"
            press="centred"
            label={t('projects.trash.purgeItem', { title: entry.title })}
            onClick={act('purge')}
          />
        ) : null}
      </span>
    </li>
  );
});
