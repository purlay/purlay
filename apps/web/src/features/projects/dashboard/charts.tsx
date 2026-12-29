/**
 * The dashboard's charts (approved design v1.5), small hand-written SVG and grids: done against scope with its pace, open items
 * by status, the next fortnight's stage and project dates, the six-week due calendar beside the overdue and no-date tiles, and
 * the plan checks. Each has a pointer layer and a keyboard one, and says in words what its marks show.
 */
import { lengthPx } from '@purlay/tokens';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { OverviewRow } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { percentOf } from './days';
import { HEALTH_WORD } from '../health';
import { shortDay } from '../health-words';
import { StatusGlyph } from '../../../ui/status-glyph';
import {
  busiestDay,
  burnUp,
  dueEvents,
  finishedSince,
  heatBins,
  heatCells,
  narrowed,
  planChecks,
  statusTotals,
  undatedByProject,
  type BurnPoint,
  type DueRange,
  type TrendWeeks,
  PACE_WEEKS,
  TREND_WEEKS,
  isFiltered,
} from './model';
import { CountUp, Glyph, Icon, LocalError, Widget, WidgetHead, useDashboard, dd } from './parts';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { weekday, weekdayDay } from './days';

/** The burn-up's figure height, as drawn (spec v1.5 §3: 248, 232 at ≤600). */
const MARGIN = { left: 34, top: 10, bottom: 26 } as const;
const NARROW = 520;
const LABEL_GAP = lengthPx['space-14'];

/** A round step for the value axis giving four or five lines whatever the scale (1, 2, 2.5 or 5 of a power of ten). */
/** The future zone's corners and the end dot, in the chart's own pixels. */
const FUTURE_RADIUS = 4;
const DOT_RADIUS = 4;

/** A cell's place in the timeline's grid. */
const cellAt = (gridRow: number, gridColumn: number): React.CSSProperties => ({
  gridRow,
  gridColumn,
});
const OVERDUE_NUDGE = 'var(--space-0-5)';
const overdueMarkAt = (gridRow: number): React.CSSProperties => ({
  gridRow,
  gridColumn: 2,
  marginLeft: OVERDUE_NUDGE,
});

const stepOf = (top: number): number => {
  const rough = top / 4;
  const power = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
  const nice = [1, 2, 2.5, 5, 10].find((each) => each * power >= rough) ?? 10;
  return Math.max(1, nice * power);
};

interface Geometry {
  readonly x: (index: number) => number;
  readonly y: (value: number) => number;
  readonly width: number;
  readonly plotBottom: number;
}

const TrendControl = ({
  weeks,
  onChange,
}: {
  readonly weeks: TrendWeeks;
  readonly onChange: (weeks: TrendWeeks) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span data-d="rng" role="group" aria-label={t('projects.dashboard.trend.label')}>
      <span data-d="rng-l">
        <Icon name="timeline" />
        {t('projects.dashboard.trend.short')}
      </span>
      {TREND_WEEKS.map((each) => (
        <button
          key={each}
          type="button"
          aria-pressed={weeks === each}
          className="chosen-forced"
          aria-label={t('projects.dashboard.trend.weeks', { count: each })}
          onClick={() => {
            onChange(each);
          }}
        >
          {t('projects.dashboard.trend.wk', { count: each })}
        </button>
      ))}
    </span>
  );
};

/** How long a redraw of the burn-up runs, as the load moment does. */
const REDRAW_MS = 1400;

/** The burn-up, or its own error when the counts failed (spec v1.6 §1.13): a compact card with no number in it. */
export const BurnUpWidget = (props: {
  readonly weeks: TrendWeeks;
  readonly run: number;
  readonly onWeeks: (weeks: TrendWeeks) => void;
  readonly full?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { failed } = useDashboard();
  if (!failed) return <BurnUp {...props} />;
  return (
    <Widget id="burn" span={props.full === true ? undefined : 's8'} mini>
      <WidgetHead id="burn" title={t('projects.dashboard.burn.title')} />
      <LocalError text={t('projects.dashboard.failed.numbers')} />
    </Widget>
  );
};

const BurnUp = ({
  weeks,
  run,
  onWeeks,
  full = false,
}: {
  readonly weeks: TrendWeeks;
  /** Counts the changes of the trend range: each one redraws the burn-up from its start, however soon after the last. */
  readonly run: number;
  readonly onWeeks: (weeks: TrendWeeks) => void;
  readonly full?: boolean;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, today, anim } = useDashboard();
  const list = narrowed(rows, filters);
  const burn = burnUp(list, today, weeks);
  const figure = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<number | null>(null);
  const [spoken, setSpoken] = useState('');
  const tableId = useId();
  const [redraw, setRedraw] = useState(false);
  useEffect(() => {
    if (run === 0) return;
    setRedraw(true);
    const timer = setTimeout(() => {
      setRedraw(false);
    }, REDRAW_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [run]);
  useLayoutEffect(() => {
    const node = figure.current;
    if (node === null) return;
    const measure = (): void => {
      setSize({ width: node.clientWidth, height: node.clientHeight });
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return (): void => {
      observer.disconnect();
    };
  }, []);

  const points = burn.points;
  const last = points.at(-1);
  const first = points[0];
  const filtered = filters.lead !== null || filters.type !== null || filters.health !== null;
  const nothingFinished = (last?.done ?? 0) === 0;
  // The line needs two weeks with finished work to be a line at all (spec v1.6 "Not enough history yet").
  const noHistory = points.filter((point) => point.done > 0).length < 2;
  // A pace from a burst week is no pace: no projection, no label, no legend entry, and a sentence says why.
  const projected = nothingFinished ? null : burn.projected;
  const dayLabel = (point: BurnPoint, index: number): string =>
    index === points.length - 1 ? t('projects.dashboard.today') : shortDay(locale, point.day);

  let chart: React.ReactNode = null;
  let geometry: Geometry | null = null;
  const { width, height } = size;
  if (width > 0 && height > 0 && last !== undefined && first !== undefined) {
    const narrow = width < NARROW;
    // Room for the end labels: the longest, Turkish "31 Ara itibarıyla ~195", ends inside the card's padding.
    const right = narrow ? 64 : 140;
    const plotBottom = height - MARGIN.bottom;
    const daysAhead = Math.max(
      1,
      Math.round((Date.parse(burn.horizon) - Date.parse(today)) / 86_400_000),
    );
    const span = (points.length - 1) * 7 + daysAhead;
    const xAt = (days: number): number =>
      MARGIN.left + (days / span) * (width - MARGIN.left - right);
    const x = (index: number): number => xAt(index * 7);
    const highest = Math.max(1, ...points.map((point) => point.scope)) * 1.06;
    const step = stepOf(highest);
    const top = Math.ceil(highest / step) * step;
    const y = (value: number): number => plotBottom - (value / top) * (plotBottom - MARGIN.top);
    geometry = { x, y, width, plotBottom };
    const ticks = Array.from({ length: top / step + 1 }, (_, index) => index * step);
    const weekWidth = ((width - MARGIN.left - right) / span) * 7;
    const every = Math.max(1, Math.ceil(LABEL_GAP / weekWidth));
    let scopePath = `M${String(x(0))} ${String(y(first.scope))}`;
    points.forEach((point, index) => {
      if (index > 0) scopePath += `H${String(x(index))}V${String(y(point.scope))}`;
    });
    scopePath += `H${String(xAt(span))}`;
    const donePath = points
      .map(
        (point, index) =>
          `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(point.done).toFixed(1)}`,
      )
      .join('');
    const lastX = x(points.length - 1);
    const lastY = y(last.done);
    const areaPath = `${donePath}L${String(lastX)} ${String(plotBottom)}L${String(x(0))} ${String(plotBottom)}Z`;
    const draw = anim || redraw ? 'draw' : '';
    const hovered = hover === null ? null : (points[hover] ?? null);
    chart = (
      // Keyed by the range's changes, so each one starts its draw-in again rather than snapping to its end.
      // Its own box as its view box: the same on screen, and on paper, where the card is narrower and no resize is read, it
      // scales down whole instead of running past the card's edge (PM-2).
      <svg key={run} aria-hidden="true" viewBox={`0 0 ${String(width)} ${String(height)}`}>
        <g data-d="grid">
          {ticks.map((tick) => (
            <line
              key={tick}
              x1={MARGIN.left}
              x2={width - right + (narrow ? 0 : 8)}
              y1={y(tick)}
              y2={y(tick)}
            />
          ))}
        </g>
        {ticks.map((tick) => (
          <text key={tick} x={MARGIN.left - 8} y={y(tick) + 4} textAnchor="end">
            {format.number(tick)}
          </text>
        ))}
        <rect
          data-d="future"
          x={lastX}
          y={MARGIN.top}
          width={Math.max(0, xAt(span) - lastX)}
          height={plotBottom - MARGIN.top}
          rx={FUTURE_RADIUS}
        />
        {nothingFinished ? null : <path data-d="area" d={areaPath} />}
        <path data-d={dd('scope', draw)} d={scopePath} pathLength={1} />
        {nothingFinished ? null : <path data-d={dd('done', draw)} d={donePath} pathLength={1} />}
        {projected === null ? null : (
          <path
            data-d="proj"
            d={`M${String(lastX)} ${String(lastY)}L${String(xAt(span))} ${String(y(projected))}`}
          />
        )}
        <line data-d="base" x1={MARGIN.left} x2={xAt(span)} y1={plotBottom} y2={plotBottom} />
        {points.map((point, index) =>
          index % every === (points.length - 1) % every ? (
            <text key={point.day} x={x(index)} y={plotBottom + 16} textAnchor="middle">
              {dayLabel(point, index)}
            </text>
          ) : null,
        )}
        <text x={xAt(span)} y={plotBottom + 16} textAnchor="middle">
          {shortDay(locale, burn.horizon)}
        </text>
        {nothingFinished ? null : <circle data-d="dot" cx={lastX} cy={lastY} r={DOT_RADIUS} />}
        {narrow ? (
          <text data-d="lbl-strong end-lbl" x={lastX + 8} y={lastY + 4}>
            {format.number(last.done)}
          </text>
        ) : (
          <>
            <text data-d="lbl-strong end-lbl" x={xAt(span) + 8} y={y(last.scope) + 4}>
              {t('projects.dashboard.burn.scopeEnd', { count: last.scope })}
            </text>
            {projected === null ? null : (
              <text data-d="lbl-mid end-lbl" x={xAt(span) + 8} y={y(projected) + 4}>
                {t('projects.dashboard.burn.byHorizon', {
                  count: projected,
                  date: shortDay(locale, burn.horizon),
                })}
              </text>
            )}
            <text data-d="lbl-strong end-lbl" x={lastX + 8} y={lastY + 16}>
              {t('projects.dashboard.burn.doneEnd', { count: last.done })}
            </text>
          </>
        )}
        {hovered === null || hover === null ? null : (
          <>
            <line data-d="xh" x1={x(hover)} x2={x(hover)} y1={MARGIN.top} y2={plotBottom} />
            <circle data-d="xh-dot dot" r={DOT_RADIUS} cx={x(hover)} cy={y(hovered.done)} />
          </>
        )}
      </svg>
    );
  }

  const move = (index: number, fromKey: boolean): void => {
    const bounded = Math.max(0, Math.min(points.length - 1, index));
    setHover(bounded);
    const point = points[bounded];
    if (fromKey && point !== undefined)
      setSpoken(
        t('projects.dashboard.burn.spoken', {
          date: weekdayDay(locale, point.day),
          done: point.done,
          scope: point.scope,
          count: point.finished ?? 0,
        }),
      );
  };
  const hovered = hover === null ? null : (points[hover] ?? null);
  const previous = hover === null || hover === 0 ? null : (points[hover - 1] ?? null);
  const tipLeft = ((): number => {
    if (geometry === null || hover === null) return 0;
    const at = geometry.x(hover) + 12;
    return Math.max(0, at + 196 > geometry.width ? geometry.x(hover) - 196 - 12 : at);
  })();
  const tipTop =
    geometry === null || hovered === null ? 0 : Math.max(0, geometry.y(hovered.done) - 70);

  return (
    <Widget id="burn" span={full ? undefined : 's8'}>
      <WidgetHead
        id="burn"
        title={t('projects.dashboard.burn.title')}
        sub={t('projects.dashboard.burn.sub', { count: weeks, day: weekday(locale, today) })}
        actions={<TrendControl weeks={weeks} onChange={onWeeks} />}
      />
      {noHistory ? (
        <div data-d="nodata">
          <WorkGlyph name="timeline" size="md" />
          <span>{t('projects.dashboard.burn.noHistory')}</span>
        </div>
      ) : null}
      <div
        hidden={noHistory}
        ref={figure}
        data-d={dd('burn-fig', hovered !== null && 'hover', redraw && 'redraw')}
        tabIndex={0}
        role="group"
        aria-roledescription={t('projects.dashboard.burn.roleDescription')}
        aria-label={t('projects.dashboard.burn.aria', {
          count: weeks,
          from: first?.done ?? 0,
          to: last?.done ?? 0,
          scopeFrom: first?.scope ?? 0,
          scopeTo: last?.scope ?? 0,
        })}
        onPointerMove={(event) => {
          if (geometry === null) return;
          const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
          let best = 0;
          points.forEach((_, index) => {
            if (Math.abs(geometry.x(index) - at) < Math.abs(geometry.x(best) - at)) best = index;
          });
          move(best, false);
        }}
        onPointerLeave={() => {
          setHover(null);
        }}
        onBlur={() => {
          setHover(null);
        }}
        onKeyDown={(event) => {
          const current = hover ?? points.length - 1;
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? points.length - 1
                : event.key === 'ArrowLeft'
                  ? current - 1
                  : event.key === 'ArrowRight'
                    ? current + 1
                    : null;
          if (next === null) return;
          event.preventDefault();
          move(next, true);
        }}
      >
        {chart}
        <div data-d="burn-tip" aria-hidden="true" style={{ left: tipLeft, top: tipTop }}>
          {hovered === null || hover === null ? null : (
            <>
              <b>
                {hover === points.length - 1
                  ? t('projects.dashboard.burn.tipToday', { date: weekdayDay(locale, hovered.day) })
                  : t('projects.dashboard.burn.tipWeek', { date: weekdayDay(locale, hovered.day) })}
              </b>
              <div data-d="r">
                <span>{t('projects.dashboard.burn.done')}</span>
                <span>
                  {t('projects.dashboard.burn.doneOf', {
                    done: hovered.done,
                    scope: hovered.scope,
                    share: percentOf(
                      format,
                      hovered.scope === 0 ? 0 : hovered.done / hovered.scope,
                    ),
                  })}
                </span>
              </div>
              <div data-d="r">
                <span>{t('projects.dashboard.burn.finishedWeek')}</span>
                <span>{hovered.finished === null ? '—' : format.number(hovered.finished)}</span>
              </div>
              <div data-d="r">
                <span>{t('projects.dashboard.burn.scopeChange')}</span>
                <span>
                  {previous === null
                    ? '—'
                    : `${hovered.scope - previous.scope >= 0 ? '+' : '−'}${format.number(Math.abs(hovered.scope - previous.scope))}`}
                </span>
              </div>
            </>
          )}
        </div>
        <span data-d="burn-sr" aria-live="polite">
          {spoken}
        </span>
      </div>
      {noHistory ? null : (
        <>
          <div data-d="burn-legend">
            <span>
              <i />
              {t('projects.dashboard.burn.done')}
            </span>
            <span>
              <i data-d="scope" />
              {t('projects.dashboard.burn.scope')}
            </span>
            {projected === null ? null : (
              <span>
                <i data-d="proj" />
                {t('projects.dashboard.burn.paceAbout', { count: burn.pace })}
              </span>
            )}
            <span data-d="spacer" />
            {filtered ? (
              <span>
                <Icon name="info" />
                {t('projects.dashboard.burn.filtered')}
              </span>
            ) : null}
          </div>
          <p data-d="burn-note">
            <Icon name="info" />
            <span>
              {burn.burst !== null
                ? t('projects.dashboard.burn.burstWeek', {
                    date: shortDay(locale, burn.burst.week),
                    share: percentOf(format, burn.burst.share),
                    count: PACE_WEEKS,
                  })
                : nothingFinished
                  ? t('projects.dashboard.burn.nothing', { count: last?.scope ?? 0 })
                  : t('projects.dashboard.burn.paceNote', { count: PACE_WEEKS })}
            </span>
          </p>
          <details data-d="as-table">
            <summary aria-controls={tableId}>{t('projects.dashboard.burn.asTable')}</summary>
            <div data-d="scrollx" id={tableId}>
              <table>
                <thead>
                  <tr>
                    <th>{t('projects.dashboard.burn.weekOf')}</th>
                    <th>{t('projects.dashboard.burn.done')}</th>
                    <th>{t('projects.dashboard.burn.scopeShort')}</th>
                    <th>{t('projects.dashboard.health.column.share')}</th>
                    <th>{t('projects.dashboard.burn.finished')}</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((point) => (
                    <tr key={point.day}>
                      <td>{weekdayDay(locale, point.day)}</td>
                      <td>{format.number(point.done)}</td>
                      <td>{format.number(point.scope)}</td>
                      <td>{percentOf(format, point.scope === 0 ? 0 : point.done / point.scope)}</td>
                      <td>{point.finished === null ? '—' : format.number(point.finished)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </Widget>
  );
};

const STATUS_ROWS = [
  { kind: 'todo', key: 'projects.dashboard.status.todo', glyph: 'dashed' },
  { kind: 'doing', key: 'projects.dashboard.status.doing', glyph: 'half' },
  { kind: 'review', key: 'projects.dashboard.status.review', glyph: 'three_quarters' },
] as const;
const STATUS_CLASS = { todo: 'sb-todo', doing: 'sb-prog', review: 'sb-review' } as const;

export const StatusWidget = (): React.JSX.Element => {
  const { t } = useI18n();
  const { failed } = useDashboard();
  if (!failed) return <Status />;
  return (
    <Widget id="status" mini>
      <WidgetHead id="status" title={t('projects.dashboard.status.title')} />
      <LocalError text={t('projects.dashboard.failed.local')} />
    </Widget>
  );
};

const Status = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const { rows, filters, since, openDrill } = useDashboard();
  const list = narrowed(rows, filters);
  const totals = statusTotals(list);
  const total = totals.todo + totals.doing + totals.review;
  const finished = finishedSince(list, since);
  return (
    <Widget id="status">
      <WidgetHead
        id="status"
        title={t('projects.dashboard.status.title')}
        sub={t('projects.dashboard.status.sub', { count: total })}
      />
      <div
        data-d="stbar"
        role="group"
        aria-label={STATUS_ROWS.map((each) => `${t(each.key)} ${String(totals[each.kind])}`).join(
          ', ',
        )}
      >
        {STATUS_ROWS.filter((each) => totals[each.kind] > 0).map((each, index) => (
          <button
            key={each.kind}
            type="button"
            data-d={dd(STATUS_CLASS[each.kind], 'grow')}
            style={{ flex: `${String(totals[each.kind])} 1 0`, ['--i' as string]: index }}
            data-tip={t('projects.dashboard.status.tip', {
              status: t(each.key),
              count: totals[each.kind],
              total,
              share: percentOf(format, total === 0 ? 0 : totals[each.kind] / total),
            })}
            data-tip-fast=""
            aria-label={t('projects.dashboard.status.segmentAria', {
              status: t(each.key),
              count: totals[each.kind],
            })}
            onClick={(event) => {
              openDrill(
                { kind: 'status', status: each.kind },
                totals[each.kind],
                event.currentTarget,
              );
            }}
          />
        ))}
      </div>
      <div data-d="st-rows">
        {STATUS_ROWS.map((each) => (
          <button
            key={each.kind}
            type="button"
            data-d="st-row"
            onClick={(event) => {
              openDrill(
                { kind: 'status', status: each.kind },
                totals[each.kind],
                event.currentTarget,
              );
            }}
          >
            <span data-d={dd('st-sw', STATUS_CLASS[each.kind])} aria-hidden="true" />
            <span data-d="st-label">
              <StatusGlyph shape={each.glyph} />
              {t(each.key)}
            </span>
            <span data-d="n">{format.number(totals[each.kind])}</span>
            <span data-d="pc">
              {percentOf(format, total === 0 ? 0 : totals[each.kind] / total)}
            </span>
          </button>
        ))}
      </div>
      <div data-d="st-flow" role="group" aria-label={t('projects.dashboard.status.flowLabel')}>
        <div>
          <b>
            <CountUp value={finished} />
          </b>
          <span>{t('projects.dashboard.status.finished')}</span>
        </div>
      </div>
      <div data-d="st-note">{t('projects.dashboard.status.note')}</div>
    </Widget>
  );
};

/** One mark of the timeline: a diamond for a stage, a flag for a project's own date. */
const Mark = ({
  kind,
  health,
}: {
  readonly kind: 'stage' | 'project';
  readonly health: 'late' | 'at_risk' | 'on_track' | 'done';
}): React.JSX.Element => {
  const tone = health === 'at_risk' ? 'risk' : health === 'on_track' ? 'on' : health;
  if (kind === 'stage') return <span data-d={dd('mk mk-stage', tone)} aria-hidden="true" />;
  return (
    <svg data-d={dd('mk mk-proj', tone)} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M2 1h8l-2 3 2 3H3v4H2z" />
    </svg>
  );
};

/** The dates ahead, or their own error: without the counts the stages' dates are not known, and half a list would mislead. */
export const DueTimeline = ({ range }: { readonly range: DueRange }): React.JSX.Element => {
  const { t } = useI18n();
  const { failed } = useDashboard();
  if (!failed) return <Timeline range={range} />;
  return (
    <Widget id="due" mini>
      <WidgetHead id="due" title={t('projects.dashboard.due.title', { count: range })} />
      <LocalError text={t('projects.dashboard.failed.local')} />
    </Widget>
  );
};

/** The phone's agenda shows this many dates, then "Show all N dates" (spec v1.6 §1.11). */
const AGENDA_DAYS = 5;

const Timeline = ({ range }: { readonly range: DueRange }): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, today, openProject } = useDashboard();
  const [allDays, setAllDays] = useState(false);
  const list = narrowed(rows, filters);
  const events = dueEvents(list, today, range);
  const lanes = [...new Set(events.map((event) => event.projectId))];
  const days = Array.from({ length: range }, (_, index) => {
    const at = new Date(`${today}T00:00:00.000Z`);
    at.setUTCDate(at.getUTCDate() + index);
    const day = at.toISOString().slice(0, 10);
    const weekdayIndex = at.getUTCDay();
    return { day, weekend: weekdayIndex === 0 || weekdayIndex === 6 };
  });
  const lastColumn = 2 + days.length;
  const rowOf = (projectId: string): OverviewRow | undefined =>
    list.find(({ row }) => row.projectId === projectId)?.row;
  const describe = (event: (typeof events)[number]): string => {
    const days = Math.round((Date.parse(today) - Date.parse(event.day)) / 86_400_000);
    const what =
      event.kind === 'stage'
        ? t('projects.dashboard.due.stage', { stage: event.label })
        : t('projects.dashboard.due.project');
    const sub = event.overdue
      ? t('projects.dashboard.due.lateOpen', { count: days, open: event.open })
      : t('projects.dashboard.due.open', { count: event.open });
    return `${what}, ${weekdayDay(locale, event.day)}: ${sub}. ${t(HEALTH_WORD[event.health])}.`;
  };
  const byDay = new Map<string, typeof events>();
  for (const event of events) {
    const key = event.overdue ? 'overdue' : event.day;
    byDay.set(key, [...(byDay.get(key) ?? []), event]);
  }
  return (
    <Widget id="due">
      <WidgetHead
        id="due"
        title={t('projects.dashboard.due.title', { count: range })}
        sub={t('projects.dashboard.due.sub', {
          dates: t('projects.dashboard.due.dates', { count: events.length }),
          count: lanes.length,
        })}
      />
      {events.length === 0 ? (
        <p data-d="w-foot flush">
          {t(
            isFiltered(filters) ? 'projects.dashboard.due.none' : 'projects.dashboard.due.noneAll',
            {
              count: range,
            },
          )}
        </p>
      ) : (
        <>
          <div
            data-d="tl"
            role="group"
            aria-label={t('projects.dashboard.due.label')}
            style={{
              gridTemplateColumns: `var(--dash-tl-label) var(--dash-tl-od) repeat(${String(range)}, minmax(0, 1fr))`,
            }}
          >
            <div data-d="tl-h lane-h" style={cellAt(1, 1)}>
              {t('projects.dashboard.due.project')}
            </div>
            <div data-d="tl-h od" style={cellAt(1, 2)}>
              {t('projects.dashboard.due.overdue')}
            </div>
            {days.map((each, index) => (
              <div
                key={each.day}
                data-d={dd('tl-h', each.weekend && 'we', index === 0 && 'today')}
                style={cellAt(1, 3 + index)}
              >
                {index === 0 ? t('projects.dashboard.today') : weekday(locale, each.day)}
                <b>{format.number(Number(each.day.slice(8)))}</b>
              </div>
            ))}
            {lanes.map((projectId, laneIndex) => {
              const row = rowOf(projectId);
              if (row === undefined) return null;
              const gridRow = laneIndex + 2;
              return [
                <button
                  key={`${projectId}-lane`}
                  type="button"
                  data-d="tl-lane"
                  style={cellAt(gridRow, 1)}
                  title={row.name}
                  onClick={() => {
                    openProject(projectId);
                  }}
                >
                  <Glyph health={row.health} />
                  <span>{row.name}</span>
                </button>,
                <div key={`${projectId}-od`} data-d="tl-c od" style={cellAt(gridRow, 2)} />,
                ...days.map((each, index) => (
                  <div
                    key={`${projectId}-${each.day}`}
                    data-d={dd('tl-c', each.weekend && 'we')}
                    style={{ gridRow, gridColumn: 3 + index }}
                  />
                )),
                ...events
                  .filter((event) => event.projectId === projectId)
                  .map((event) => {
                    const tip = describe(event);
                    if (event.overdue)
                      return (
                        <button
                          key={`${projectId}-${event.kind}-${event.label}`}
                          type="button"
                          data-d="tl-ev"
                          style={overdueMarkAt(gridRow)}
                          data-tip={tip}
                          data-tip-fast=""
                          aria-label={tip}
                          onClick={() => {
                            openProject(projectId);
                          }}
                        >
                          <Mark kind={event.kind} health="late" />
                          <span data-d="t">{shortDay(locale, event.day)}</span>
                        </button>
                      );
                    const offset = Math.round(
                      (Date.parse(event.day) - Date.parse(today)) / 86_400_000,
                    );
                    const start = 3 + offset;
                    const room = Math.min(4, lastColumn - start + 1);
                    const flip = room < 3;
                    return (
                      <button
                        key={`${projectId}-${event.kind}-${event.label}`}
                        type="button"
                        data-d={dd('tl-ev lbl', flip && 'flip')}
                        style={{
                          gridRow,
                          gridColumn: flip
                            ? `${String(Math.max(3, start - 3))} / ${String(start + 1)}`
                            : `${String(start)} / span ${String(room)}`,
                        }}
                        data-tip={tip}
                        data-tip-fast=""
                        aria-label={tip}
                        onClick={() => {
                          openProject(projectId);
                        }}
                      >
                        <Mark kind={event.kind} health={event.health} />
                        <span data-d="t">
                          {event.kind === 'stage'
                            ? event.label
                            : t('projects.dashboard.due.projectDue')}
                        </span>
                      </button>
                    );
                  }),
              ];
            })}
            <span
              data-d="tl-today"
              aria-hidden="true"
              style={{
                left: `calc(var(--dash-tl-label) + var(--dash-tl-od) + (100% - var(--dash-tl-label) - var(--dash-tl-od)) / ${String(range * 2)})`,
              }}
            />
          </div>
          <ul data-d={dd('agenda', allDays && 'all')}>
            {[...byDay].map(([key, list]) => (
              <li key={key}>
                <div data-d={dd('day', key === 'overdue' && 'od')}>
                  {key === 'overdue'
                    ? t('projects.dashboard.due.overdue')
                    : key === today
                      ? `${t('projects.dashboard.today')}, ${weekdayDay(locale, key)}`
                      : weekdayDay(locale, key)}
                </div>
                {list.map((event) => {
                  const row = rowOf(event.projectId);
                  return (
                    <button
                      key={`${event.projectId}-${event.kind}-${event.label}`}
                      type="button"
                      onClick={() => {
                        openProject(event.projectId);
                      }}
                    >
                      <Mark kind={event.kind} health={event.overdue ? 'late' : event.health} />
                      <span data-d="a1">{row?.name}</span>
                      <span data-d="a2">{describe(event)}</span>
                    </button>
                  );
                })}
              </li>
            ))}
          </ul>
          {byDay.size > AGENDA_DAYS ? (
            <div data-d="due-all">
              <WorkButton
                height="small"
                press="grown"
                aria-expanded={allDays}
                onClick={() => {
                  setAllDays((open) => !open);
                }}
              >
                {allDays
                  ? t('projects.dashboard.due.fewer')
                  : t('projects.dashboard.due.showAll', { count: byDay.size })}
              </WorkButton>
            </div>
          ) : null}
          <div data-d="w-foot tl-legend">
            <span>
              <Mark kind="stage" health="on_track" />
              {t('projects.dashboard.due.legendStage')}
            </span>
            <span>
              <Mark kind="project" health="on_track" />
              {t('projects.dashboard.due.legendProject')}
            </span>
            <span>
              <Glyph health="late" />
              {t('projects.health.late')}
            </span>
            <span>
              <Glyph health="at_risk" />
              {t('projects.health.atRisk')}
            </span>
            <span>
              <Glyph health="on_track" />
              {t('projects.health.onTrack')}
            </span>
            <span>{t('projects.dashboard.due.weekends')}</span>
          </div>
        </>
      )}
    </Widget>
  );
};

const MONDAY_FIRST = [
  '2026-11-30',
  '2026-12-01',
  '2026-12-02',
  '2026-12-03',
  '2026-12-04',
  '2026-12-05',
  '2026-12-06',
];

/** The calendar's days that are buttons: today and after, in order; the arrow keys walk them. */
const HEAT_STEP: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowLeft: -1,
  ArrowDown: 7,
  ArrowUp: -7,
};

/** The due calendar, or its own error when the counts failed (spec v1.6 §1.13). */
export const DueHeat = ({
  selected,
  full = false,
}: {
  readonly selected: string | null;
  /** Nothing beside it: the whole row. */
  readonly full?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { failed } = useDashboard();
  if (!failed) return <Heat selected={selected} full={full} />;
  return (
    <Widget id="heat" span={full ? undefined : 's8'} mini>
      <WidgetHead id="heat" title={t('projects.dashboard.heat.title')} />
      <LocalError text={t('projects.dashboard.failed.numbers')} />
    </Widget>
  );
};

/**
 * Items due, next 6 weeks (spec v1.6 §1.6): five shades on a log scale of the window's own busiest day, the numbers in the key;
 * one tab stop, the arrow keys walk the days and weeks, Home and End go to the first and last day (spec v1.6 §1.14).
 */
const Heat = ({
  selected,
  full,
}: {
  readonly selected: string | null;
  readonly full: boolean;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, today, openDrill } = useDashboard();
  const list = narrowed(rows, filters);
  const cells = heatCells(list, today);
  const days = cells.filter((cell) => !cell.past);
  const busiest = busiestDay(cells);
  const bins = heatBins(days.map((cell) => cell.count));
  const max = Math.max(0, ...days.map((cell) => cell.count));
  const [focused, setFocused] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const label = (day: string, count: number): string =>
    `${weekdayDay(locale, day)}${day === today ? `, ${t('projects.dashboard.todayLower')}` : ''}: ${t('projects.dashboard.heat.due', { count })}`;
  const lastDay = cells.at(-1)?.day ?? today;
  const ranges = [
    [1, bins[0]],
    [bins[0] + 1, bins[1]],
    [bins[1] + 1, bins[2]],
    [bins[2] + 1, bins[3]],
    [bins[3] + 1, max],
  ] as const;
  const empty = max === 0;
  const move = (to: number): void => {
    const next = Math.max(0, Math.min(days.length - 1, to));
    setFocused(next);
    grid.current?.querySelector<HTMLElement>(`[data-hidx="${String(next)}"]`)?.focus();
  };
  return (
    <Widget id="heat" span={full ? undefined : 's8'}>
      <WidgetHead
        id="heat"
        title={t('projects.dashboard.heat.title')}
        {...(busiest === null
          ? {}
          : {
              sub: t('projects.dashboard.heat.busiest', {
                date: weekdayDay(locale, busiest.day),
                count: busiest.count,
              }),
            })}
      />
      {empty ? (
        <div data-d="nodata">
          <WorkGlyph name="calendar" size="md" />
          <span>
            {t(
              isFiltered(filters)
                ? 'projects.dashboard.heat.empty'
                : 'projects.dashboard.heat.emptyAll',
            )}
          </span>
        </div>
      ) : (
        <>
          <div
            ref={grid}
            data-d="heat"
            role="group"
            aria-label={`${t('projects.dashboard.heat.label', { date: shortDay(locale, lastDay) })}. ${t('projects.dashboard.heat.keys')}`}
          >
            <div data-d="hh" aria-hidden="true" />
            {MONDAY_FIRST.map((day, index) => (
              <div key={day} data-d={dd('hh', index > 4 && 'we')} aria-hidden="true">
                {weekday(locale, day)}
              </div>
            ))}
            {Array.from({ length: 6 }, (_, week) => {
              const weekCells = cells.slice(week * 7, week * 7 + 7);
              const monday = weekCells[0]?.day ?? today;
              return [
                <div key={`w-${monday}`} data-d="wl" aria-hidden="true">
                  {shortDay(locale, monday)}
                </div>,
                ...weekCells.map((cell, index) => {
                  const dayNumber = Number(cell.day.slice(8));
                  const dayText =
                    dayNumber === 1 ? shortDay(locale, cell.day) : format.number(dayNumber);
                  if (cell.past)
                    return (
                      <div key={cell.day} data-d="hc past" aria-hidden="true">
                        <span data-d="dn">{dayText}</span>
                      </div>
                    );
                  const at = days.indexOf(cell);
                  const text = label(cell.day, cell.count);
                  return (
                    <button
                      key={cell.day}
                      type="button"
                      data-hidx={at}
                      tabIndex={at === focused ? 0 : -1}
                      data-d={dd(
                        'hc',
                        `l${String(cell.level)}`,
                        cell.count === 0 && 'zero',
                        cell.weekend && 'we',
                        cell.today && 'today',
                        selected === cell.day && 'sel',
                      )}
                      style={{ ['--i' as string]: week * 7 + index }}
                      data-tip={text}
                      data-tip-fast=""
                      aria-label={text}
                      onFocus={() => {
                        setFocused(at);
                      }}
                      onKeyDown={(event) => {
                        const step = HEAT_STEP[event.key];
                        const to =
                          step !== undefined
                            ? at + step
                            : event.key === 'Home'
                              ? 0
                              : event.key === 'End'
                                ? days.length - 1
                                : null;
                        if (to === null) return;
                        event.preventDefault();
                        move(to);
                      }}
                      onClick={(event) => {
                        openDrill({ kind: 'due', due: cell.day }, cell.count, event.currentTarget);
                      }}
                    >
                      <span data-d="dn">{dayText}</span>
                      <span data-d="ct">{cell.count === 0 ? '' : format.number(cell.count)}</span>
                    </button>
                  );
                }),
              ];
            })}
          </div>
          <div data-d="heat-key" aria-hidden="true">
            {ranges.map(([from, to], index) =>
              from > to ? null : (
                <span key={index} data-d="kb">
                  <i style={{ background: `var(--dash-heat-${String(index + 1)})` }} />
                  {from === to
                    ? format.number(from)
                    : `${format.number(from)}–${format.number(to)}`}
                </span>
              ),
            )}
            <span data-d="push">{t('projects.dashboard.heat.scale')}</span>
          </div>
        </>
      )}
    </Widget>
  );
};

/**
 * Overdue now and No due date (spec v1.6 §1.6): the calendar's two tiles, at the top of the column beside it, above Plan checks.
 * Not drawn when the counts failed: the column's widgets say so.
 */
export const HeatTiles = (): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const { rows, filters, openDrill, failed } = useDashboard();
  if (failed) return null;
  const list = narrowed(rows, filters);
  const overdue = list.reduce((total, { row }) => total + row.overdueItems, 0);
  const undated = list.reduce((total, { counts }) => total + counts.noDue, 0);
  return (
    <section id="w-tiles" data-d="w heat-tiles" aria-label={t('projects.dashboard.heat.tiles')}>
      <button
        type="button"
        data-d={dd('heat-tile', overdue > 0 && 'od')}
        onClick={(event) => {
          openDrill({ kind: 'overdue' }, overdue, event.currentTarget);
        }}
      >
        <span data-d="l">
          <Glyph health="late" />
          {t('projects.dashboard.heat.overdue')}
        </span>
        <span data-d="v">{format.number(overdue)}</span>
        <span data-d="s">{t('projects.dashboard.heat.overdueNote')}</span>
      </button>
      <button
        type="button"
        data-d={dd('heat-tile', undated > 0 && 'nd')}
        onClick={(event) => {
          openDrill({ kind: 'no_due' }, undated, event.currentTarget);
        }}
      >
        <span data-d="l">
          <Icon name="calendar" />
          {t('projects.dashboard.heat.noDate')}
        </span>
        <span data-d="v">{format.number(undated)}</span>
        <span data-d="s">{t('projects.dashboard.heat.noDateNote')}</span>
      </button>
    </section>
  );
};

/** Plan checks, or its own error when the counts failed. */
export const PlanChecks = (): React.JSX.Element => {
  const { t } = useI18n();
  const { failed } = useDashboard();
  if (!failed) return <Plan />;
  return (
    <Widget id="plan" mini>
      <WidgetHead id="plan" title={t('projects.dashboard.plan.title')} />
      <LocalError text={t('projects.dashboard.failed.local')} />
    </Widget>
  );
};

const Plan = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, openDrill, openProject } = useDashboard();
  const list = narrowed(rows, filters);
  const undated = undatedByProject(list);
  const undatedTotal = undated.reduce((total, each) => total + each.count, 0);
  const checks = planChecks(list);
  const nameOf = (projectId: string): string =>
    list.find(({ row }) => row.projectId === projectId)?.row.name ?? '';
  const top = undated[0];
  return (
    <Widget id="plan">
      <WidgetHead
        id="plan"
        title={t('projects.dashboard.plan.title')}
        sub={t('projects.dashboard.plan.sub')}
      />
      <ul data-d="pc-list">
        {top === undefined ? null : (
          <li>
            <button
              type="button"
              data-d="pc-row"
              onClick={(event) => {
                openDrill({ kind: 'no_due' }, undatedTotal, event.currentTarget);
              }}
            >
              <span data-d="ic">
                <Icon name="calendar" />
              </span>
              <span data-d="t1">
                <b>{format.number(undatedTotal)}</b>{' '}
                {undatedTotal === 1
                  ? t('projects.dashboard.plan.undatedOne')
                  : t('projects.dashboard.plan.undated')}
              </span>
              <span data-d="t2">
                {t('projects.dashboard.plan.undatedWhere', {
                  count: undated.length,
                  project: top.name,
                  most: top.count,
                })}
              </span>
            </button>
          </li>
        )}
        {checks.map((check) => (
          <li key={`${check.projectId}-${check.kind}`}>
            <button
              type="button"
              data-d="pc-row"
              onClick={() => {
                openProject(check.projectId);
              }}
            >
              <span data-d="ic red">
                <Icon name="alert" />
              </span>
              <span data-d="t1">
                {check.kind === 'stage_after_project'
                  ? t('projects.dashboard.plan.stageAfter')
                  : t('projects.dashboard.plan.itemAfter')}
              </span>
              <span data-d="t2">
                {check.kind === 'stage_after_project'
                  ? t('projects.dashboard.plan.stageAfterDetail', {
                      project: nameOf(check.projectId),
                      stage: check.what,
                      date: shortDay(locale, check.whatDue),
                      due: shortDay(locale, check.limit),
                    })
                  : t('projects.dashboard.plan.itemAfterDetail', {
                      project: nameOf(check.projectId),
                      item: check.what,
                      date: shortDay(locale, check.whatDue),
                      stage: check.stage ?? '',
                      due: shortDay(locale, check.limit),
                    })}
                {check.more > 0
                  ? ` ${t('projects.dashboard.plan.more', { count: check.more })}`
                  : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {top === undefined && checks.length === 0 ? (
        <p data-d="w-foot flush">{t('projects.dashboard.plan.clear')}</p>
      ) : null}
      <div data-d="pc-foot">
        <Icon name="info" />
        <span>{t('projects.dashboard.plan.note')}</span>
      </div>
    </Widget>
  );
};
