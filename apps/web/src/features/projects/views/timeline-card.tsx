/**
 * The card a Timeline bar shows under the pointer (design 2026-12-12, D-398), as a reference chip's card does (D-391): the
 * item's key and title, its status, its days in words with how many of them are working days, who has it, its sub-items done,
 * and how late it is. What it says is in the row's name and its dates' cell too, but for the count of working days.
 */
import { workingDays, type SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { StatusGlyph, type StatusShape } from '../../../ui/status-glyph';
import { Face } from '../parts/face';
import { WorkGlyph } from '../parts/work-glyph';
import { dayName, dayNumber, type Rollup, type Span } from './timeline-model';
import { spanWords, type TimelineWords } from './timeline-words';
import { BAR_LOOK, type BarHue } from './timeline-look';
import type { ItemMarks } from './timeline-plan';

export interface CardPerson {
  readonly name: string;
  readonly username: string;
}

export interface TimelineCardProps {
  readonly item: SnapshotItem;
  readonly itemKey: string;
  readonly span: Span | null;
  readonly status: { readonly hue: BarHue; readonly shape: StatusShape; readonly name: string };
  readonly assignee: CardPerson | null;
  readonly rollup: Rollup | undefined;
  /** What its links say: what blocks it, what it blocks, whether it starts before a blocker ends, its slack. */
  readonly marks?: ItemMarks | undefined;
  readonly late: number;
  readonly words: TimelineWords;
  /** Where the card stands, in px from the grid's box. */
  readonly left: number;
  readonly top: number;
  /** The pointer on the card keeps it, so its words can be read and selected (WCAG 1.4.13). */
  readonly onPointerEnter?: () => void;
  readonly onPointerLeave?: () => void;
}

const whenOnCard = (words: TimelineWords, span: Span): string => {
  const { t } = words;
  if (span.kind === 'milestone') return words.dayLong(span.end);
  if (span.kind === 'open') return t('projects.timeline.starts', { date: words.day(span.start) });
  const days = t('projects.timeline.days', { count: span.end - span.start + 1 });
  const working = t('projects.timeline.workingDays', {
    count: workingDays(dayName(span.start), dayName(span.end)),
  });
  return `${spanWords(words, span.start, span.end)} · ${days}, ${working}`;
};

/** One line of the card: its term in a column of its own, what it says beside it. */
const CardLine = ({
  term,
  children,
}: {
  readonly term: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className="flex gap-3">
    <dt className="w-22 shrink-0 text-ink-tertiary">{term}</dt>
    <dd className="min-w-0 flex-1">{children}</dd>
  </div>
);

export const TimelineCard = ({
  item,
  itemKey,
  span,
  status,
  assignee,
  rollup,
  marks,
  late,
  words,
  left,
  top,
  onPointerEnter,
  onPointerLeave,
}: TimelineCardProps): React.JSX.Element => {
  const { t } = words;
  const share = rollup === undefined || rollup.total === 0 ? 0 : rollup.done / rollup.total;
  return (
    <div
      role="tooltip"
      data-timeline-card=""
      style={{ left, top }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className="absolute z-popover grid w-hovercard gap-2 rounded-popover border-hairline border-edge-container bg-table-surface px-4 py-3 text-row text-ink shadow-float-edge animate-pop-in"
    >
      <div>
        <div className="text-fine-loose text-ink-tertiary tabular-nums">{itemKey}</div>
        <div className="font-semibold">{item.title}</div>
      </div>
      <dl className="grid gap-1">
        <CardLine term={t('projects.timeline.card.status')}>
          <span className="flex items-center gap-1">
            <StatusGlyph shape={status.shape} className={BAR_LOOK[status.hue].glyph} />
            {status.name}
          </span>
        </CardLine>
        <CardLine term={t('projects.timeline.card.dates')}>
          <span className="tabular-nums">
            {span === null ? t('projects.work.dates.none') : whenOnCard(words, span)}
          </span>
          {span?.kind === 'assumed' ? (
            <span className="block text-ink-tertiary">{t('projects.timeline.assumedShort')}</span>
          ) : null}
        </CardLine>
        {marks === undefined || marks.blockedBy.length === 0 ? null : (
          <CardLine term={t('projects.timeline.card.blockedBy')}>
            {marks.blockedBy.join(', ')}
          </CardLine>
        )}
        {marks === undefined || marks.blocks.length === 0 ? null : (
          <CardLine term={t('projects.timeline.card.blocks')}>{marks.blocks.join(', ')}</CardLine>
        )}
        {marks?.slack == null ? null : (
          <CardLine term={t('projects.timeline.card.slack')}>
            {t('projects.timeline.slack', { count: marks.slack.days })}
          </CardLine>
        )}
        {assignee === null ? null : (
          <CardLine term={t('projects.timeline.card.assignee')}>
            <span className="flex items-center gap-2">
              <Face name={assignee.name} username={assignee.username} size="sm" />
              {assignee.name}
            </span>
          </CardLine>
        )}
        {rollup === undefined || rollup.total === 0 ? null : (
          <CardLine term={t('projects.timeline.card.subItems')}>
            {t('projects.timeline.stageDone', { done: rollup.done, total: rollup.total })}
            <span className="mt-1 block h-1 overflow-clip rounded-pill bg-progress-track">
              <span
                className={cn('block h-full origin-left', BAR_LOOK[status.hue].fill)}
                style={{ transform: `scaleX(${String(share)})` }}
              />
            </span>
          </CardLine>
        )}
      </dl>
      {marks === undefined || marks.conflictsWith.length === 0 ? null : (
        <div className="flex items-start gap-1 text-timeline-conflict">
          <WorkGlyph name="alert" size="sm" className="mt-1 shrink-0" />
          {t('projects.timeline.card.conflict', { names: marks.conflictsWith.join(', ') })}
        </div>
      )}
      {late > 0 && item.dueOn !== null ? (
        <div className="flex items-center gap-1 text-danger-text">
          <WorkGlyph name="alert" size="sm" />
          {t('projects.timeline.card.lateFor', {
            count: late,
            date: words.day(dayNumber(item.dueOn)),
          })}
        </div>
      ) : null}
    </div>
  );
};
