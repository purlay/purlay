/** The line under My work's name: how much is open, overdue and due today, and which day it is in the workspace. */
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { weekdayDay } from '../dashboard/days';
import { zoneCity } from './model';
import { dueMarkOf } from './model';
import { useWorkspaceDays } from '../workspace-days';
import { WorkGlyph } from '../parts/work-glyph';
import { SkeletonBar } from '../parts/work-states';
/**
 * The lede's three figures while the list is read, each about as wide as its number and its words: between the Turkish and the
 * English lengths, so the workspace's day beside them moves a little either way rather than far one way.
 */
const WAITING_FIGURES = ['w-16', 'w-24', 'w-24'] as const;

/** The lede's figures: open, overdue and due today by the workspace's day, each a word after its number. */
export const Lede = ({
  items,
  waiting,
  today,
}: {
  readonly items: readonly WorkItem[] | undefined;
  /** While the list is read, the figures' places stand; once it failed, the line is the workspace's day alone. */
  readonly waiting: boolean;
  readonly today: string;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { zone } = useWorkspaceDays();
  const overdue = items?.filter((each) => dueMarkOf(each, today) === 'overdue').length ?? 0;
  const dueToday = items?.filter((each) => dueMarkOf(each, today) === 'today').length ?? 0;
  const figure = (count: number, words: string, className?: string): React.JSX.Element => (
    <span className={cn('tabular-nums', className)}>
      <b className={cn('font-semibold', className ?? 'text-ink')}>{format.number(count)}</b> {words}
    </span>
  );
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-control font-normal text-ink-secondary">
      {waiting ? (
        // The figures' places while the list is read, so the workspace's day beside them does not move when they land.
        WAITING_FIGURES.map((bar, at) => (
          <span key={String(at)} aria-hidden="true" className="flex items-center">
            <SkeletonBar className={bar} />
            {'\u00a0'}
          </span>
        ))
      ) : items === undefined || items.length === 0 ? null : (
        <>
          {figure(items.length, t('projects.mine.lede.open'))}
          {overdue === 0
            ? null
            : figure(overdue, t('projects.mine.lede.overdue'), 'text-pill-red-ink')}
          {dueToday === 0 ? null : figure(dueToday, t('projects.mine.lede.dueToday'))}
        </>
      )}
      <Tooltip look="slip" side="bottom" content={t('projects.mine.workspaceDayTip', { zone })}>
        <span tabIndex={0} className="inline-flex items-center gap-1 rounded-sm text-ink-tertiary">
          <WorkGlyph name="sun" size="sm" />
          {t('projects.mine.workspaceDay', {
            day: weekdayDay(locale, today),
            place: zoneCity(zone),
          })}
        </span>
      </Tooltip>
    </p>
  );
};
