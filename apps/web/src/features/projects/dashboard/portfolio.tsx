/**
 * The portfolio's widgets (approved design v1.5): Needs attention, the hero, worst first with its Why and where to start; the
 * health ring above v1.4's bars and legend, which stay the keyboard's controls; what changed in the last seven days, as far as
 * the dates can tell; stage progress; and what finished this week.
 */
import { useState } from 'react';
import type { OverviewRow } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { percentOf } from './days';
import { HEALTH_WORD } from '../health';
import { daysFrom, reasonWords, shortDay } from '../health-words';
import { Face } from '../parts/face';
import { HealthPill, HEALTH_HUE } from '../parts/health-pill';
import { Pill } from '../parts/pill';
import {
  currentStageOf,
  finishedSince,
  healthMoves,
  healthRing,
  narrowed,
  scoped,
  stageSegments,
  stagesClosedSince,
  type DashRow,
  type HealthFilter,
  type RingHealth,
  type StageSegment,
} from './model';
import {
  CountUp,
  Glyph,
  Icon,
  MARK,
  Widget,
  WidgetHead,
  rich,
  shapeOf,
  useDashboard,
  dd,
} from './parts';

/** The figure beside a project: its days late, its days left, or its overdue items. */
export const figureOf = (
  row: OverviewRow,
): { readonly n: number; readonly unit: 'late' | 'left' | 'overdue' } | null => {
  if (row.health === 'late' && row.daysOver !== null) return { n: row.daysOver, unit: 'late' };
  if (row.reason?.code === 'items_overdue') return { n: row.reason.count, unit: 'overdue' };
  if (row.reason?.code === 'stage_due_soon' || row.reason?.code === 'project_due_soon')
    return { n: row.reason.days, unit: 'left' };
  if (row.daysOver !== null && row.daysOver < 0) return { n: -row.daysOver, unit: 'left' };
  return null;
};

/** The word under a figure, one or many: the figure is drawn beside it, so the word carries no number of its own. */
export const figureUnit = (t: Translate, unit: 'late' | 'left' | 'overdue', n: number): string => {
  const one = n === 1;
  if (unit === 'late')
    return one ? t('projects.dashboard.fig.lateOne') : t('projects.dashboard.fig.late');
  if (unit === 'left')
    return one ? t('projects.dashboard.fig.leftOne') : t('projects.dashboard.fig.left');
  return one ? t('projects.dashboard.fig.overdueOne') : t('projects.dashboard.fig.overdue');
};

const AttentionRow = ({ item }: { readonly item: DashRow }): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { today, nameOf, personOf, openProject, openItem } = useDashboard();
  const { row, counts } = item;
  const figure = figureOf(row);
  const current = currentStageOf(item);
  const share = row.totalItems === 0 ? 0 : Math.round((row.doneItems / row.totalItems) * 100);
  const next = counts.next;
  const lead = row.leadId === null ? undefined : personOf(row.leadId);
  const stageLate = row.stageDueOn !== null && row.stageDueOn < today;
  const nextNote =
    next === null
      ? ''
      : next.dueOn === null
        ? t('projects.dashboard.att.noDate')
        : next.dueOn < today
          ? t('projects.dashboard.att.daysLate', { count: daysFrom(next.dueOn, today) })
          : t('projects.dashboard.att.due', { date: shortDay(locale, next.dueOn) });
  const tail = [
    ...(next === null || next.assigneeId === null
      ? []
      : [nameOf(next.assigneeId).split(' ')[0] ?? '']),
    ...(nextNote === '' ? [] : [nextNote]),
  ];
  return (
    <li>
      <div data-d="att-row">
        <div data-d={dd('fig', row.health === 'late' ? 'late' : 'risk')}>
          {figure === null ? null : (
            <>
              <span data-d="n">
                <CountUp value={figure.n} />
              </span>
              <span data-d="u">{figureUnit(t, figure.unit, figure.n)}</span>
            </>
          )}
        </div>
        <div data-d="min0">
          <div data-d="att-name">
            <button
              type="button"
              data-d="nm nm-btn"
              style={{ viewTransitionName: `vt-${row.projectId}` }}
              onClick={() => {
                openProject(row.projectId);
              }}
            >
              {row.name}
            </button>
            <HealthPill row={row} small />
          </div>
          <div data-d="att-why">{reasonWords(t, locale, row)}</div>
          {next === null ? null : (
            <div data-d="att-next">
              <Icon name="arrow-right" />
              <span>
                {t('projects.dashboard.att.startWith')}{' '}
                <button
                  type="button"
                  data-d="nx"
                  onClick={() => {
                    openItem(row.projectId, next.id);
                  }}
                >
                  <span data-d="key">{next.key}</span> <b>{next.title}</b>
                  {/* The comma after the title stays on its line: outside the button it could wrap alone. */}
                  {tail.length === 0 ? null : <span aria-hidden="true">,</span>}
                </button>
                {tail.length === 0 ? null : ` ${tail.join(', ')}`}
              </span>
            </div>
          )}
        </div>
        <div data-d="att-stage">
          <span data-d="st-name">{row.stage ?? t('projects.dashboard.att.noStage')}</span>
          <span data-d={dd('st-sub', stageLate && 'late')}>
            {current === null || row.stageDueOn === null
              ? current === null
                ? t('projects.dashboard.att.noStages')
                : t('projects.dashboard.att.stageOf', { at: current.index + 1, of: current.of })
              : t(
                  stageLate
                    ? 'projects.dashboard.att.stageWasDue'
                    : 'projects.dashboard.att.stageDue',
                  {
                    at: current.index + 1,
                    of: current.of,
                    date: shortDay(locale, row.stageDueOn),
                  },
                )}
          </span>
          <span
            data-d="bar"
            role="img"
            aria-label={t('projects.dashboard.att.doneOf', {
              done: row.doneItems,
              count: row.totalItems,
            })}
          >
            <i data-d="grow" style={{ width: `${String(share)}%` }} />
          </span>
          <span data-d="pct">
            {t('projects.dashboard.att.doneOf', {
              done: format.number(row.doneItems),
              count: row.totalItems,
            })}
          </span>
        </div>
        <div data-d="att-lead">
          {lead === undefined ? null : (
            <Face name={lead.displayName} username={lead.username} label={lead.displayName} />
          )}
        </div>
      </div>
    </li>
  );
};

export const NeedsAttention = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const { rows, filters, openTable, startReview } = useDashboard();
  const list = narrowed(rows, filters).filter(
    ({ row }) => row.health === 'late' || row.health === 'at_risk',
  );
  const others = scoped(rows, filters).filter(
    ({ row }) => row.health !== 'late' && row.health !== 'at_risk',
  ).length;
  const groups = (['late', 'at_risk'] as const)
    .map((health) => ({ health, list: list.filter(({ row }) => row.health === health) }))
    .filter((group) => group.list.length > 0);
  const calmFiltered =
    filters.health === 'on_track' || filters.health === 'done' || filters.health === 'empty';
  return (
    <Widget id="att" span="s8">
      <WidgetHead
        id="att"
        title={t('projects.dashboard.att.title')}
        sub={t('projects.dashboard.att.sub')}
        actions={
          <button type="button" data-d="link" onClick={startReview}>
            {t('projects.dashboard.att.review')}
          </button>
        }
      />
      {groups.length === 0 ? (
        <div data-d="calm">
          <span data-d="art">
            <Icon name="check" />
          </span>
          <div>
            <h3>
              {calmFiltered
                ? t('projects.dashboard.att.calmFilteredTitle')
                : t('projects.dashboard.att.calmTitle')}
            </h3>
            <p>
              {calmFiltered
                ? t('projects.dashboard.att.calmFilteredBody')
                : t('projects.dashboard.att.calmBody')}
            </p>
          </div>
        </div>
      ) : (
        groups.map((group) => (
          <div key={group.health}>
            <div data-d="att-group">
              <Pill hue={HEALTH_HUE[group.health]}>
                <Glyph health={group.health} />
                {t(HEALTH_WORD[group.health])}{' '}
                <span data-d="cnt">{format.number(group.list.length)}</span>
              </Pill>
            </div>
            <ul data-d="att-list" aria-label={t(HEALTH_WORD[group.health])}>
              {group.list.map((item) => (
                <AttentionRow key={item.row.projectId} item={item} />
              ))}
            </ul>
          </div>
        ))
      )}
      <div data-d="att-more">
        <Icon name="info" />
        {t('projects.dashboard.att.others', { count: others })}
        <button
          type="button"
          data-d="link"
          onClick={() => {
            openTable();
          }}
        >
          {t('projects.dashboard.att.seeAll')}
        </button>
      </div>
    </Widget>
  );
};

/** A health's word, no work yet among them, as the table's group says it. */
const wordOf = (t: Translate, health: HealthFilter): string =>
  health === 'empty' ? t('projects.overview.group.noWork') : t(HEALTH_WORD[health]);

const VIZ: Readonly<Record<RingHealth, string>> = {
  late: 'var(--dash-viz-late)',
  at_risk: 'var(--dash-viz-risk)',
  on_track: 'var(--dash-viz-on)',
  empty: 'var(--dash-viz-empty)',
};
const SEGMENT_TONE: Readonly<Record<RingHealth, string>> = {
  late: 'late',
  at_risk: 'risk',
  on_track: 'on',
  empty: 'empty',
};
const RING_CENTER = 56;
const RADIUS = 48;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const ARC_GAP = 2.5;

/**
 * The ring of the active projects (G0b fix): its parts are late, at risk, on track and no work yet, each a share of the
 * centre, so they add up to it and to the Active tile. Done is not active, and is said beside it.
 */
const HealthRing = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const { rows, filters, setHealth } = useDashboard();
  const ring = healthRing(scoped(rows, filters));
  const need = (ring.parts[0]?.count ?? 0) + (ring.parts[1]?.count ?? 0);
  const [hot, setHot] = useState<string | null>(null);
  let at = 0;
  const arcs = ring.parts
    .filter((part) => part.count > 0)
    .map((part, index) => {
      const length = part.share * CIRCUMFERENCE;
      const offset = at;
      at += length;
      return (
        <circle
          key={part.health}
          data-d={dd(
            'arc seg',
            filters.health !== null && filters.health !== part.health && 'dim',
            hot === part.health && 'hot',
          )}
          cx={RING_CENTER}
          cy={RING_CENTER}
          r={RADIUS}
          stroke={VIZ[part.health]}
          strokeDasharray={`${Math.max(0, length - ARC_GAP).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
          strokeDashoffset={(-offset).toFixed(2)}
          style={{ ['--i' as string]: index }}
          data-tip={`${wordOf(t, part.health)}: ${format.number(part.count)}`}
          data-tip-fast=""
          onPointerEnter={() => {
            setHot(part.health);
          }}
          onPointerLeave={() => {
            setHot(null);
          }}
          onClick={() => {
            setHealth(filters.health === part.health ? null : part.health);
          }}
        />
      );
    });
  const summary = ring.parts
    .map((part) => `${format.number(part.count)} ${wordOf(t, part.health)}`)
    .join(', ');
  return (
    <div data-d="ring-wrap">
      <div
        data-d="ring"
        role="img"
        aria-label={t('projects.dashboard.health.ringAria', { summary })}
      >
        <svg viewBox="0 0 112 112" aria-hidden="true">
          <circle data-d="arc track" cx={RING_CENTER} cy={RING_CENTER} r={RADIUS} />
          {arcs}
        </svg>
        <span data-d="mid" aria-hidden="true">
          <b>
            <CountUp value={ring.active} />
          </b>
          <span>{t('projects.dashboard.health.active')}</span>
        </span>
      </div>
      <div data-d="ring-side">
        <div data-d="big">
          <b>{t('projects.dashboard.health.need', { need, count: ring.active })}</b>
          {t('projects.dashboard.health.share', {
            share: percentOf(format, ring.active === 0 ? 0 : need / ring.active),
          })}
        </div>
        <span data-d="delta">{t('projects.dashboard.noHistory')}</span>
      </div>
    </div>
  );
};

export const PortfolioHealth = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const { rows, filters, setHealth } = useDashboard();
  const ring = healthRing(scoped(rows, filters));
  const pick = (health: HealthFilter): void => {
    setHealth(filters.health === health ? null : health);
  };
  const choice = (health: HealthFilter, swatch: string | null): React.JSX.Element => (
    <button
      type="button"
      aria-pressed={filters.health === health}
      onClick={() => {
        pick(health);
      }}
    >
      {swatch === null ? (
        <span data-d="sw none" />
      ) : (
        <span data-d="sw" style={{ background: swatch }} />
      )}
      <Glyph health={health} />
      {wordOf(t, health)}
    </button>
  );
  return (
    <Widget id="health">
      <WidgetHead id="health" title={t('projects.dashboard.health.title')} />
      <HealthRing />
      <div data-d="hrow">
        <span data-d="lbl">{t('projects.dashboard.health.now')}</span>
        <div
          data-d="hbar"
          role="group"
          aria-label={`${t('projects.dashboard.health.now')}: ${ring.parts.map((part) => `${String(part.count)} ${wordOf(t, part.health)}`).join(', ')}`}
        >
          {ring.parts
            .filter((part) => part.count > 0)
            .map((part, index) => (
              <button
                key={part.health}
                type="button"
                data-d={dd('hseg grow', SEGMENT_TONE[part.health])}
                style={{ flex: `${String(part.count)} 1 0`, ['--i' as string]: index }}
                data-tip={t('projects.dashboard.health.segmentTip', {
                  health: wordOf(t, part.health),
                  count: part.count,
                  active: ring.active,
                  share: percentOf(format, part.share),
                })}
                data-tip-fast=""
                aria-label={`${wordOf(t, part.health)} ${format.number(part.count)}`}
                onClick={() => {
                  pick(part.health);
                }}
              />
            ))}
        </div>
      </div>
      <div data-d="hrow">
        <span data-d="lbl">{t('projects.dashboard.health.lastWeek')}</span>
        <span data-d="nt-inline">{t('projects.dashboard.health.lastWeekNotTracked')}</span>
      </div>
      <table data-d="hleg">
        <thead>
          <tr>
            <th>{t('projects.dashboard.health.column.health')}</th>
            <th data-d="r">{t('projects.dashboard.health.column.now')}</th>
            <th data-d="r">{t('projects.dashboard.health.column.share')}</th>
            <th data-d="r">{t('projects.dashboard.health.column.lastWeek')}</th>
          </tr>
        </thead>
        <tbody>
          {ring.parts.map((part) => (
            <tr key={part.health} data-d={dd(filters.health === part.health && 'sel')}>
              <td>{choice(part.health, VIZ[part.health])}</td>
              <td data-d="r">{format.number(part.count)}</td>
              <td data-d="r pc">{percentOf(format, part.share)}</td>
              <td data-d="r pc">—</td>
            </tr>
          ))}
          <tr data-d={dd('done-row', filters.health === 'done' && 'sel')}>
            <td>{choice('done', null)}</td>
            <td data-d="r">{format.number(ring.done)}</td>
            <td data-d="r pc" colSpan={2}>
              {t('projects.dashboard.health.notActive')}
            </td>
          </tr>
        </tbody>
      </table>
    </Widget>
  );
};

const VISIBLE_CHANGES = 5;

export const Changes = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, today, since, openProject } = useDashboard();
  const list = narrowed(rows, filters);
  const moves = healthMoves(list, today, since, (instant) => format.isoDay(instant));
  const [all, setAll] = useState(false);
  const shown = all ? moves : moves.slice(0, VISIBLE_CHANGES);
  const rowOf = (projectId: string): OverviewRow | undefined =>
    list.find(({ row }) => row.projectId === projectId)?.row;
  return (
    <Widget id="chg">
      <WidgetHead
        id="chg"
        title={t('projects.dashboard.chg.title')}
        sub={t('projects.dashboard.chg.since', { date: shortDay(locale, since) })}
      />
      {moves.length === 0 ? (
        <p data-d="w-foot flush">{t('projects.dashboard.chg.none')}</p>
      ) : (
        <ul data-d="chg">
          {shown.map((move) => {
            const row = rowOf(move.projectId);
            if (row === undefined) return null;
            const text =
              move.kind === 'late'
                ? t('projects.dashboard.move.late')
                : t('projects.dashboard.move.done');
            const sub =
              move.kind === 'late'
                ? reasonWords(t, locale, row)
                : t('projects.dashboard.chg.allDone', { count: row.totalItems });
            return (
              <li key={`${move.projectId}-${move.kind}`}>
                <button
                  type="button"
                  onClick={() => {
                    openProject(move.projectId);
                  }}
                >
                  <span
                    data-d="tr"
                    role="img"
                    aria-label={t('projects.dashboard.chg.fromTo', {
                      to: t(HEALTH_WORD[move.kind]),
                    })}
                  >
                    <Glyph health={move.kind} />
                  </span>
                  <span data-d="min0">
                    <span data-d="t1" title={row.name}>
                      {row.name}
                    </span>
                    <span data-d="t2" title={`${text}: ${sub}`}>
                      {text}: {sub}
                    </span>
                  </span>
                  <time dateTime={move.day}>
                    {move.day === today
                      ? t('projects.dashboard.today')
                      : shortDay(locale, move.day)}
                  </time>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {moves.length > VISIBLE_CHANGES ? (
        <div data-d="w-foot">
          <button
            type="button"
            data-d="link"
            aria-expanded={all}
            onClick={() => {
              setAll((open) => !open);
            }}
          >
            {all
              ? t('projects.dashboard.chg.fewer')
              : t('projects.dashboard.chg.more', { count: moves.length - VISIBLE_CHANGES })}
          </button>
        </div>
      ) : null}
      <p data-d="feed-nt">
        <Icon name="clock" />
        <span>{t('projects.dashboard.chg.note')}</span>
      </p>
    </Widget>
  );
};

/** The stage legend's swatches, as the design draws them. */
const LEGEND: Readonly<Record<'closed' | 'current' | 'toCome', React.CSSProperties>> = {
  closed: { background: 'var(--ink-faint)', opacity: 'var(--dash-soft)' },
  current: { background: 'var(--dash-viz-on)' },
  toCome: {
    background: 'var(--dash-viz-track)',
    boxShadow: 'inset 0 0 0 var(--space-hair) var(--table-border)',
  },
};

/** Where a project is among its stages, on one line that ends in an ellipsis rather than cross the card's edge. */
const StagePlace = ({
  current,
  late,
}: {
  readonly current: NonNullable<ReturnType<typeof currentStageOf>>;
  readonly late: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const text =
    current.stage.dueOn === null
      ? t('projects.dashboard.att.stageOf', { at: current.index + 1, of: current.of })
      : t(late ? 'projects.dashboard.att.stageWasDue' : 'projects.dashboard.att.stageDue', {
          at: current.index + 1,
          of: current.of,
          date: shortDay(locale, current.stage.dueOn),
        });
  return (
    <span data-d={dd('b', late && 'late')} title={text}>
      {text}
    </span>
  );
};

/** What a stage's segment says on hover: its name and where it stands, as the design's tip does. */
const stageTip = (
  t: Translate,
  locale: Locale,
  stage: DashRow['counts']['stages'][number] | undefined,
  segment: StageSegment,
  late: boolean,
): string => {
  if (stage === undefined) return '';
  if (segment === 'closed') return t('projects.dashboard.stage.tipClosed', { stage: stage.title });
  if (segment === 'to_come') return t('projects.dashboard.stage.tipToCome', { stage: stage.title });
  if (stage.dueOn === null) return t('projects.dashboard.stage.tipCurrent', { stage: stage.title });
  return t(
    late ? 'projects.dashboard.stage.tipCurrentLate' : 'projects.dashboard.stage.tipCurrentDue',
    {
      stage: stage.title,
      date: shortDay(locale, stage.dueOn),
    },
  );
};

export const StageProgress = (): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { rows, filters, today, openProject } = useDashboard();
  const list = narrowed(rows, filters).filter(({ row }) => row.health !== 'done');
  return (
    <Widget id="stage">
      <WidgetHead
        id="stage"
        title={t('projects.dashboard.stage.title')}
        sub={t('projects.dashboard.stage.sub', { count: list.length })}
      />
      <div data-d="sp-legend">
        <span>
          <i style={LEGEND.closed} />
          {t('projects.dashboard.stage.closed')}
        </span>
        <span>
          <i style={LEGEND.current} />
          {t('projects.dashboard.stage.current')}
        </span>
        <span>
          <i style={LEGEND.toCome} />
          {t('projects.dashboard.stage.toCome')}
        </span>
      </div>
      {list.length === 0 ? (
        <p data-d="w-foot flush">{t('projects.dashboard.noneForFilters')}</p>
      ) : (
        <div data-d="sp">
          {list.map((item, rowIndex) => {
            const { row, counts } = item;
            const segments = stageSegments(item);
            const current = currentStageOf(item);
            const late = row.stageDueOn !== null && row.stageDueOn < today;
            const health =
              row.health === 'at_risk' ? 'risk' : row.health === 'late' ? 'late' : 'on';
            return (
              <div key={row.projectId} data-d="sp-row">
                <button
                  type="button"
                  data-d="sp-name"
                  onClick={() => {
                    openProject(row.projectId);
                  }}
                >
                  <Glyph health={shapeOf(row)} />
                  <span>{row.name}</span>
                </button>
                {counts.stages.length === 0 ? (
                  <>
                    <div data-d="sp-track">
                      <span data-d="quiet">{t('projects.dashboard.stage.none')}</span>
                    </div>
                    <div data-d="sp-cur">
                      <span data-d="b">—</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      data-d="sp-track"
                      role="img"
                      aria-label={
                        current === null
                          ? t('projects.dashboard.stage.allClosed')
                          : t('projects.dashboard.stage.aria', {
                              at: current.index + 1,
                              of: current.of,
                              stage: current.stage.title,
                            })
                      }
                    >
                      {segments.map((segment, index) => (
                        <span
                          key={counts.stages[index]?.id ?? index}
                          data-d={dd(
                            'sp-seg',
                            segment === 'closed' && 'done',
                            segment === 'current' && `cur ${health} grow`,
                          )}
                          style={{ ['--i' as string]: rowIndex }}
                          data-tip={stageTip(t, locale, counts.stages[index], segment, late)}
                          data-tip-fast=""
                        />
                      ))}
                    </div>
                    <div data-d="sp-cur">
                      <span data-d="a">
                        {current?.stage.title ?? t('projects.dashboard.stage.allClosed')}
                      </span>
                      {current === null ? null : <StagePlace current={current} late={late} />}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Widget>
  );
};

export const Activity = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, today, since, openProject } = useDashboard();
  const list = narrowed(rows, filters);
  const dayOf = (instant: string): string => format.isoDay(instant);
  const projects = healthMoves(list, today, since, dayOf).filter((move) => move.kind === 'done');
  const stages = stagesClosedSince(list, since);
  const items = finishedSince(list, since);
  const nameOf = (projectId: string): string =>
    list.find(({ row }) => row.projectId === projectId)?.row.name ?? '';
  const feed = [
    ...projects.map((move) => ({
      key: `p-${move.projectId}`,
      projectId: move.projectId,
      day: move.day,
      stage: null,
    })),
    ...stages.map((stage) => ({
      key: `s-${stage.projectId}-${stage.title}`,
      projectId: stage.projectId,
      day: stage.day,
      stage: stage.title,
    })),
  ].toSorted((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return (
    <Widget id="act" span="s5">
      <WidgetHead id="act" title={t('projects.dashboard.act.title')} />
      <div data-d="done-sum">
        <div>
          <b>
            <CountUp value={projects.length} />
          </b>
          <span>
            {projects.length === 1
              ? t('projects.dashboard.act.projectsOne')
              : t('projects.dashboard.act.projects')}
          </span>
        </div>
        <div>
          <b>
            <CountUp value={stages.length} />
          </b>
          <span>
            {stages.length === 1
              ? t('projects.dashboard.act.stagesOne')
              : t('projects.dashboard.act.stages')}
          </span>
        </div>
        <div>
          <b>
            <CountUp value={items} />
          </b>
          <span>
            {items === 1 ? t('projects.dashboard.act.itemsOne') : t('projects.dashboard.act.items')}
          </span>
        </div>
      </div>
      {feed.length === 0 ? (
        <p data-d="w-foot flush">{t('projects.dashboard.act.none')}</p>
      ) : (
        <ul data-d="feed">
          {feed.map((entry) => (
            <li key={entry.key}>
              <span data-d="sys">
                <Icon name="check" />
              </span>
              <span>
                {entry.stage === null
                  ? rich(t('projects.dashboard.act.finished', { project: MARK.project }), {
                      [MARK.project]: <b>{nameOf(entry.projectId)}</b>,
                    })
                  : rich(
                      t('projects.dashboard.act.stageClosed', {
                        stage: MARK.stage,
                        project: MARK.project,
                      }),
                      {
                        [MARK.stage]: <b>{entry.stage}</b>,
                        [MARK.project]: (
                          <button
                            type="button"
                            data-d="tgt"
                            onClick={() => {
                              openProject(entry.projectId);
                            }}
                          >
                            {nameOf(entry.projectId)}
                          </button>
                        ),
                      },
                    )}
              </span>
              <time dateTime={entry.day}>
                {entry.day === today ? t('projects.dashboard.today') : shortDay(locale, entry.day)}
              </time>
            </li>
          ))}
        </ul>
      )}
      <h3 data-d="feed-sec">{t('projects.dashboard.act.recent')}</h3>
      <p data-d="feed-nt">
        <Icon name="clock" />
        <span>{t('projects.dashboard.act.recentNote')}</span>
      </p>
    </Widget>
  );
};
