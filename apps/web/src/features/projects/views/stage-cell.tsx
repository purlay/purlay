/** A stage's heading in the List (`list-heading-rows.tsx`). */
import { memo } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { timeWords } from '../estimate';
import { daysFrom, shortDay } from '../health-words';
import { pillLook, type Hue } from '../parts/pill';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { DoneBar, HEAD_BAND, HEAD_META_GAP } from './group-head';
import { SPANNING } from './row-look';
import type { Line } from './tree-lines';

/** What a stage's heading does, the same functions for every render, so the heading is drawn again only when it changes. */
export interface StageActions {
  readonly toggle: (line: Line & { kind: 'stage' }, to: boolean) => void;
  readonly reopen: (stage: SnapshotItem) => void;
  readonly close: (stage: SnapshotItem, open: number) => void;
  readonly add: (line: Line & { kind: 'stage' }) => void;
}

/**
 * A stage's heading (memoised): its chevron, its pill with the count, its progress, due date, lateness and estimate, and Close,
 * Reopen and Add on hover; at a desk a white row, as every heading of the List is (D-445, D-458). Given its own values and stable
 * functions, so a status change elsewhere does not draw it, its tips and its buttons again (D-369). `held` draws the copy held
 * under the column heads (`sticky-group.tsx`): no cell of the grid, no actions, the chevron for the pointer alone.
 */
export const StageCell = memo(function StageCell({
  line,
  total,
  done,
  share,
  estimateMinutes,
  today,
  edit,
  containers,
  canClose,
  canReopen,
  noun,
  stop,
  span,
  actions,
  inner,
  first = false,
  airy,
  band,
  held = false,
}: {
  readonly line: Line & { kind: 'stage' };
  /** The List's first line: 12 above it, not a heading's 28 or 32, under the table's head row. */
  readonly first?: boolean;
  /** 32 above a heading, 24 when the view's rows are compact (G1.density, spec v1.7 §8): the List's window reads the same heights. */
  readonly airy: boolean;
  /** At a desk, on the group band (spec §6); a phone keeps its headings on the page, as before (plan PR 10). */
  readonly band: boolean;
  readonly held?: boolean;
  readonly total: number;
  readonly done: number;
  readonly share: number;
  /** The estimate of every item below it, in minutes. */
  readonly estimateMinutes: number;
  readonly today: string;
  readonly edit: boolean;
  readonly containers: boolean;
  readonly canClose: boolean;
  readonly canReopen: boolean;
  /** The container's name for Close and Reopen, lower-cased where the language writes it so; null for a stage's own words. */
  readonly noun: string | null;
  readonly stop: 0 | -1;
  /** How many of the List's columns its one cell spans (`aria-colspan`); none on a phone, whose List has no columns. */
  readonly span?: number | undefined;
  readonly actions: StageActions;
  /** The List's inner boxes by item, for its FLIP: a heading moves with the rows when they part or settle. */
  readonly inner?: { readonly current: Map<string, HTMLElement> };
}): React.JSX.Element {
  const { t, locale, format } = useI18n();
  const { item } = line;
  const closed = item.state === 'done';
  const late = !closed && item.dueOn !== null && item.dueOn < today;
  const hue: Hue = closed ? 'green' : late ? 'red' : 'neutral';
  return (
    <div
      ref={(element) => {
        if (inner === undefined) return;
        if (element === null) inner.current.delete(item.id);
        else inner.current.set(item.id, element);
      }}
      role={held ? undefined : 'gridcell'}
      aria-colspan={held ? undefined : span}
      data-head-band={band && !held ? '' : undefined}
      style={span === undefined ? undefined : SPANNING}
      className={cn(
        'flex h-full items-center gap-3 pl-2',
        band
          ? HEAD_BAND
          : cn(
              'border-b-hairline border-table-divider pb-2 max-phone:flex-wrap max-phone:gap-y-1 max-phone:pt-5',
              first ? 'pt-3' : airy ? 'pt-8' : 'pt-7',
            ),
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-expanded={held ? undefined : line.expanded}
        // The held copy's chevron is the pointer's alone: a press there never takes the focus into what a screen reader is not
        // shown (D-445).
        onMouseDown={
          held
            ? (event): void => {
                event.preventDefault();
              }
            : undefined
        }
        onClick={() => {
          actions.toggle(line, !line.expanded);
        }}
        className="inline-flex items-center gap-2 rounded-pill max-phone:relative max-phone:after:absolute max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2"
      >
        <WorkGlyph
          name="chevron"
          size="sm"
          turned={!line.expanded}
          className="text-ink-tertiary transition-transform duration-opening ease-standard"
        />
        <span className={cn(pillLook(hue, 'group'), 'gap-1-75')}>
          <WorkGlyph name={closed ? 'check' : 'flag'} size="xs" />
          <span className="truncate">{item.title}</span>
          {/* The same count as the progress beside it: every task and sub-task in the stage (G0 minor 4). */}
          <span className="tabular-nums">{format.number(total)}</span>
        </span>
      </button>
      <span
        className={cn(
          'flex items-center text-fine-loose whitespace-nowrap text-ink-tertiary tabular-nums max-phone:basis-full',
          HEAD_META_GAP,
        )}
      >
        <DoneBar share={share} wide accent={!band} />
        <span>
          {t('projects.list.stageDone', {
            done: format.number(done),
            total: format.number(total),
          })}
        </span>
        {item.dueOn === null ? null : (
          <span>{t('projects.list.stageDue', { date: shortDay(locale, item.dueOn) })}</span>
        )}
        {late && item.dueOn !== null && (
          <span className="font-medium text-pill-red-ink">
            {t('projects.list.stageLate', {
              count: daysFrom(item.dueOn, today),
            })}
          </span>
        )}
        {estimateMinutes === 0 ? null : (
          <span className="max-phone:hidden">
            {t('projects.list.groupEstimate', { time: timeWords(t, estimateMinutes) })}
          </span>
        )}
      </span>
      {!edit || held ? null : (
        <span className="ml-auto flex gap-0-5 pr-2 pb-hair opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-within:opacity-100 max-phone:hidden">
          {!containers ? null : closed ? (
            !canReopen ? null : (
              <WorkButton
                tier="ghost"
                height="small"
                glyph="refresh"
                tabIndex={stop}
                onClick={() => {
                  actions.reopen(item);
                }}
              >
                {noun === null
                  ? t('projects.list.reopenStage')
                  : t('projects.list.reopenContainer', { type: noun })}
              </WorkButton>
            )
          ) : !canClose ? null : (
            <WorkButton
              tier="ghost"
              height="small"
              glyph="check"
              tabIndex={stop}
              onClick={() => {
                actions.close(item, total - done);
              }}
            >
              {noun === null
                ? t('projects.list.closeStage')
                : t('projects.list.closeContainer', { type: noun })}
            </WorkButton>
          )}
          {/* A closed stage takes nothing new until it is reopened (G0 M1). */}
          {closed ? null : (
            <WorkIconButton
              glyph="plus"
              tabIndex={stop}
              label={t('projects.list.addTip')}
              onClick={() => {
                actions.add(line);
              }}
            />
          )}
        </span>
      )}
    </div>
  );
});
