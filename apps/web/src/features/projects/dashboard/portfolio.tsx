/**
 * The portfolio's lists (approved design v1.6): Needs attention, worst first with one statement per fact — the number is always
 * days, the reason one sentence, where to start one line; what changed this week, each move with its date and the reason a date
 * gives; and stage progress, late and at-risk projects first.
 */
import { useState } from 'react';
import type { OverviewRow } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { HEALTH_WORD } from '../health';
import { reasonWords, shortDay, type DayOfInstant } from '../health-words';
import { Face } from '../parts/face';
import { HEALTH_HUE } from '../parts/health-pill';
import { Pill } from '../parts/pill';
import { WorkButton } from '../parts/work-button';
import {
  attentionFigure,
  currentStageOf,
  daysFinishedLate,
  groupOf,
  healthMoves,
  narrowed,
  scoped,
  stageSegments,
  type AttentionFigure,
  type DashRow,
  type HealthMove,
  type StageSegment,
  isFiltered,
} from './model';
import {
  CountUp,
  Glyph,
  Icon,
  LocalError,
  Widget,
  WidgetHead,
  shapeOf,
  useDashboard,
  dd,
} from './parts';
import { healthWord, moveWord } from './export';

/** The word under a figure: the figure is drawn beside it, so the word carries no number of its own. */
const figureUnit = (t: Translate, figure: AttentionFigure): string => {
  const one = figure.n === 1;
  switch (figure.unit) {
    case 'late':
      return one ? t('projects.dashboard.fig.lateOne') : t('projects.dashboard.fig.late');
    case 'left':
      return one ? t('projects.dashboard.fig.leftOne') : t('projects.dashboard.fig.left');
    case 'overdue':
      return one ? t('projects.dashboard.fig.overdueOne') : t('projects.dashboard.fig.overdue');
    case 'today':
      return t('projects.dashboard.fig.todayUnit');
  }
};

/** Needs attention's number: days, or "Today" for a date due today, never a bare 0 (spec v1.6 §1.4). */
/** From this many days a figure is drawn a size smaller (`index.css`). */
const LONG_FIGURE = 1000;

export const Figure = ({
  row,
  count = true,
}: {
  readonly row: OverviewRow;
  /** Counts up with the load moment. */
  readonly count?: boolean;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { today } = useDashboard();
  const figure = attentionFigure(row, today);
  return (
    <div data-d={dd('fig', row.health === 'late' ? 'late' : 'risk')}>
      {figure === null ? null : figure.unit === 'today' ? (
        <>
          <span data-d="n word">{t('projects.dashboard.fig.today')}</span>
          <span data-d="u">{figureUnit(t, figure)}</span>
        </>
      ) : (
        <>
          {/* Four digits and more ("2,523" days) are drawn a size smaller, so they keep to the figure's column. */}
          <span data-d={dd('n', figure.n >= LONG_FIGURE && 'long')}>
            {count ? <CountUp value={figure.n} /> : format.number(figure.n)}
          </span>
          <span data-d="u">{figureUnit(t, figure)}</span>
        </>
      )}
    </div>
  );
};

/** "Start with" a project's first open task: its key and title, who has it, and its date (no day counts: the figure has them). */
export const StartWith = ({ item }: { readonly item: DashRow }): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const { today, nameOf, openItem } = useDashboard();
  const next = item.counts.next;
  if (next === null) return null;
  const note =
    next.dueOn === null
      ? t('projects.dashboard.att.noDate')
      : next.dueOn < today
        ? t('projects.dashboard.att.overdueSince', { date: shortDay(locale, next.dueOn) })
        : t('projects.dashboard.att.due', { date: shortDay(locale, next.dueOn) });
  const tail = [
    ...(next.assigneeId === null ? [] : [nameOf(next.assigneeId).split(' ')[0] ?? '']),
    note,
  ];
  return (
    <div data-d="att-next">
      <Icon name="arrow-right" />
      <span>
        {t('projects.dashboard.att.startWith')}{' '}
        <button
          type="button"
          data-d="nx"
          onClick={() => {
            openItem(item.row.projectId, next.id);
          }}
        >
          <span data-d="key">{next.key}</span> <b>{next.title}</b>
          {/* The comma after the title stays on its line: outside the button it could wrap alone. */}
          <span aria-hidden="true">,</span>
        </button>{' '}
        {tail.join(', ')}
      </span>
    </div>
  );
};

const AttentionRow = ({ item }: { readonly item: DashRow }): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { personOf, openProject, failed } = useDashboard();
  const { row } = item;
  const current = failed ? null : currentStageOf(item);
  const share = row.totalItems === 0 ? 0 : Math.round((row.doneItems / row.totalItems) * 100);
  const lead = row.leadId === null ? undefined : personOf(row.leadId);
  const doneOf = t('projects.dashboard.att.doneOf', {
    done: format.number(row.doneItems),
    count: row.totalItems,
  });
  return (
    <li>
      <div data-d="att-row">
        <Figure row={row} />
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
          </div>
          <div data-d="att-why">{reasonWords(t, locale, row, format.isoDay)}</div>
          {failed ? null : <StartWith item={item} />}
        </div>
        <div data-d="att-stage">
          <span data-d="st-name">
            {row.stage ??
              (!failed && item.counts.stages.length === 0
                ? t('projects.dashboard.att.noStages')
                : t('projects.dashboard.att.noStage'))}
          </span>
          {failed || item.counts.stages.length === 0 ? null : (
            <span data-d="st-sub">
              {current === null
                ? t('projects.dashboard.att.noStages')
                : t('projects.dashboard.stage.place', { at: current.index + 1, of: current.of })}
            </span>
          )}
          <span data-d="bar" role="img" aria-label={doneOf}>
            <i data-d="grow" style={{ width: `${String(share)}%` }} />
          </span>
          <span data-d="pct">{doneOf}</span>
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

/** The worst rows shown before "Show N more": five, three on a phone (spec v1.6 §1.4). */
const ATTENTION_ROWS = 5;
const ATTENTION_ROWS_PHONE = 3;

export const NeedsAttention = ({
  full = false,
}: {
  readonly full?: boolean;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, openTable, startReview, phone, today, printing } = useDashboard();
  const [all, setAll] = useState(false);
  const list = narrowed(rows, filters).filter(
    ({ row }) => row.health === 'late' || row.health === 'at_risk',
  );
  const limit = phone ? ATTENTION_ROWS_PHONE : ATTENTION_ROWS;
  const visible = all || printing ? list : list.slice(0, limit);
  const groups = (['late', 'at_risk'] as const)
    .map((health) => ({
      health,
      count: list.filter(({ row }) => row.health === health).length,
      list: visible.filter(({ row }) => row.health === health),
    }))
    .filter((group) => group.list.length > 0);
  const counts = { on_track: 0, empty: 0, done: 0 };
  for (const { row } of scoped(rows, filters)) {
    const group = groupOf(row);
    if (group === 'on_track' || group === 'empty' || group === 'done') counts[group] += 1;
  }
  // Late only hides the at-risk projects too, and At risk only the late ones: the line names them with the rest.
  const otherNeed: 'late' | 'at_risk' | null =
    filters.health === 'late' ? 'at_risk' : filters.health === 'at_risk' ? 'late' : null;
  const hiddenByFilter =
    otherNeed === null
      ? null
      : {
          health: otherNeed,
          count: scoped(rows, filters).filter(({ row }) => row.health === otherNeed).length,
        };
  // What the list leaves out, each kind named only when there is one: never "0 done are not listed".
  const left = [
    ...(hiddenByFilter === null
      ? []
      : [
          {
            count: hiddenByFilter.count,
            words: t('projects.dashboard.att.leftHealth', {
              count: hiddenByFilter.count,
              health: healthWord(t, hiddenByFilter.health).toLocaleLowerCase(locale),
            }),
          },
        ]),
    {
      count: counts.on_track,
      words: t('projects.dashboard.att.leftOnTrack', { count: counts.on_track }),
    },
    { count: counts.empty, words: t('projects.dashboard.att.leftNoWork', { count: counts.empty }) },
    { count: counts.done, words: t('projects.dashboard.att.leftDone', { count: counts.done }) },
  ].filter((each) => each.count > 0);
  const calmFilter =
    filters.health === 'on_track' || filters.health === 'done' || filters.health === 'empty'
      ? filters.health
      : null;
  const nextDate = narrowed(rows, filters)
    .flatMap(({ row }) =>
      row.health !== 'done' && row.dueOn !== null && row.dueOn >= today ? [row] : [],
    )
    .toSorted((a, b) => ((a.dueOn ?? '') < (b.dueOn ?? '') ? -1 : 1))[0];
  const more = list.length - visible.length;
  // Late only with at-risk projects hidden (or the other way round): only that is true, and the footnote names the rest.
  const hiddenNeed = hiddenByFilter !== null && hiddenByFilter.count > 0 ? hiddenByFilter : null;
  const calmTitle =
    calmFilter !== null
      ? t('projects.dashboard.att.inTable', { health: healthWord(t, calmFilter) })
      : hiddenNeed === null
        ? t('projects.dashboard.att.calmTitle')
        : t(
            filters.health === 'late'
              ? 'projects.overview.filter.empty.late'
              : 'projects.overview.filter.empty.atRisk',
          );
  // Each sentence only when it holds: never "every project is on track" over none, or "done" over none done.
  const calmBody =
    calmFilter !== null
      ? t('projects.dashboard.att.calmFilteredBody')
      : hiddenNeed !== null
        ? null
        : nextDate?.dueOn != null
          ? t('projects.dashboard.att.nextDate', {
              label: nextDate.name,
              date: shortDay(locale, nextDate.dueOn),
            })
          : counts.empty > 0
            ? t('projects.dashboard.att.calmNoWork')
            : counts.on_track > 0
              ? t('projects.dashboard.att.calmBody')
              : counts.done > 0
                ? t('projects.dashboard.att.calmAllDone')
                : null;
  return (
    <Widget id="att" span={full ? undefined : 's8'} part="att-w">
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
            <h3>{calmTitle}</h3>
            {calmBody === null ? null : <p>{calmBody}</p>}
            {calmFilter === null ? null : (
              <WorkButton
                glyph="list"
                onClick={() => {
                  openTable();
                }}
              >
                {t('projects.dashboard.att.openTable')}
              </WorkButton>
            )}
          </div>
        </div>
      ) : (
        groups.map((group) => (
          <div key={group.health} data-d="att-g">
            <div data-d="att-group">
              <Pill hue={HEALTH_HUE[group.health]}>
                <Glyph health={group.health} />
                {t(HEALTH_WORD[group.health])}{' '}
                <span data-d="cnt">{format.number(group.count)}</span>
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
      {list.length > limit ? (
        <div data-d="att-show">
          <WorkButton
            height="small"
            aria-expanded={all}
            onClick={() => {
              setAll((open) => !open);
            }}
          >
            {all
              ? t('projects.dashboard.att.worst', { count: limit })
              : t('projects.dashboard.att.more', { count: more })}
          </WorkButton>
        </div>
      ) : null}
      <div data-d="att-more">
        {left.length === 0 ? null : (
          <>
            <Icon name="info" />
            <span>
              {t('projects.dashboard.att.notListed', {
                list: format.list(left.map((each) => each.words)),
              })}
            </span>
          </>
        )}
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

/** The reason a date gives for a move, in one sentence (spec v1.6 §1.5): a missed date, a window entered, all done. */
const moveWords = (
  t: Translate,
  locale: Locale,
  row: OverviewRow,
  move: HealthMove,
  dayOf: DayOfInstant,
): string => {
  const reason = row.reason;
  if (move.kind === 'done') {
    // A finish after the due date says by how much, as the export's Why does.
    const late = daysFinishedLate(row, move);
    return late === null
      ? t('projects.dashboard.chg.allDone', { count: row.totalItems })
      : t('projects.dashboard.chg.doneLate', { count: late });
  }
  switch (reason?.code) {
    case 'stage_overdue':
      return t('projects.dashboard.chg.stagePassed', {
        stage: reason.stage,
        date: shortDay(locale, reason.date),
        count: reason.open,
      });
    case 'project_overdue':
      return t('projects.dashboard.chg.projectPassed', {
        date: shortDay(locale, reason.date),
        count: row.openItems,
      });
    case 'items_overdue':
      return reason.title === null
        ? t('projects.dashboard.chg.itemsMissed', {
            count: reason.count,
            date: shortDay(locale, reason.date),
          })
        : t('projects.dashboard.chg.itemMissed', {
            title: reason.title,
            date: shortDay(locale, reason.date),
          });
    case 'stage_due_soon':
      return t('projects.dashboard.chg.stageSoon', { stage: reason.stage, count: reason.open });
    case 'project_due_soon':
      return t('projects.dashboard.chg.projectSoon', { count: reason.open });
    case 'all_done':
    case undefined:
      return reasonWords(t, locale, row, dayOf);
  }
};

/** What changed, a row a move: the project, the date, and what happened with its reason on the line under it. */
export const ChangeRows = ({
  moves,
  list,
}: {
  readonly moves: readonly HealthMove[];
  readonly list: readonly DashRow[];
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { today, openProject } = useDashboard();
  return (
    <>
      {moves.map((move) => {
        const row = list.find((each) => each.row.projectId === move.projectId)?.row;
        if (row === undefined) return null;
        return (
          <button
            key={`${move.projectId}-${move.kind}`}
            type="button"
            data-d="wk-ch"
            onClick={() => {
              openProject(move.projectId);
            }}
          >
            <span aria-hidden="true">
              <Glyph health={move.kind} />
            </span>
            <span data-d="t1">{row.name}</span>
            <time dateTime={move.day}>
              {move.day === today ? t('projects.dashboard.today') : shortDay(locale, move.day)}
            </time>
            <span data-d="t2">
              <b>{moveWord(t, move.kind, daysFinishedLate(row, move) !== null)}.</b>{' '}
              {moveWords(t, locale, row, move, format.isoDay)}
            </span>
          </button>
        );
      })}
    </>
  );
};

/** The weekly review's "Changed in the last 7 days": every move, the same rows as This week's. */
export const Changes = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, today, since, failed } = useDashboard();
  const list = narrowed(rows, filters);
  const moves = healthMoves(list, today, since, (instant) => format.isoDay(instant));
  return (
    <Widget id="chg">
      <WidgetHead
        id="chg"
        title={t('projects.dashboard.chg.title')}
        sub={t('projects.dashboard.chg.since', { date: shortDay(locale, since) })}
      />
      {failed ? (
        <LocalError text={t('projects.dashboard.failed.local')} />
      ) : moves.length === 0 ? (
        <p data-d="w-foot flush">{t('projects.dashboard.chg.none')}</p>
      ) : (
        <div data-d="wk1 chg-list">
          <ChangeRows moves={moves} list={list} />
        </div>
      )}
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
    { stage: stage.title, date: shortDay(locale, stage.dueOn) },
  );
};

/**
 * Stage progress (spec v1.6): rows only for projects that have stages, late and at-risk first with "Show all"; the projects
 * with no stages are named in one line under it. With a health filter on, every project of that health is shown.
 */
export const StageProgress = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, today, openProject, failed, printing } = useDashboard();
  const [all, setAll] = useState(false);
  if (failed)
    return (
      <Widget id="stage" mini>
        <WidgetHead id="stage" title={t('projects.dashboard.stage.title')} />
        <LocalError text={t('projects.dashboard.failed.local')} />
      </Widget>
    );
  const list = narrowed(rows, filters).filter(({ row }) => row.health !== 'done');
  const withStages = list.filter(({ counts }) => counts.stages.length > 0);
  const without = list.filter(({ counts }) => counts.stages.length === 0);
  const focus = withStages.filter(({ row }) => row.health === 'late' || row.health === 'at_risk');
  const showEvery = all || printing || focus.length === 0 || filters.health !== null;
  const shown = showEvery ? withStages : focus;
  const hidden = withStages.length - shown.length;
  return (
    <Widget id="stage">
      <WidgetHead
        id="stage"
        title={t('projects.dashboard.stage.title')}
        sub={
          showEvery
            ? t('projects.dashboard.stage.where', { count: shown.length })
            : t('projects.dashboard.stage.focus')
        }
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
      {shown.length === 0 ? (
        <p data-d="w-foot flush">
          {t(
            isFiltered(filters)
              ? 'projects.dashboard.stage.noneMatch'
              : 'projects.dashboard.stage.noneAll',
          )}
        </p>
      ) : (
        <div data-d="sp">
          {shown.map((item, rowIndex) => {
            const { row, counts } = item;
            const segments = stageSegments(item);
            const current = currentStageOf(item);
            const late = row.stageDueOn !== null && row.stageDueOn < today;
            const health =
              row.health === 'at_risk' ? 'risk' : row.health === 'late' ? 'late' : 'on';
            const dueOn = current?.stage.dueOn ?? null;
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
                  {current === null ? (
                    <span data-d="a">{t('projects.dashboard.stage.allClosed')}</span>
                  ) : (
                    <>
                      <span data-d="a">{current.stage.title}</span>
                      <span data-d="b">
                        {t('projects.dashboard.stage.place', {
                          at: current.index + 1,
                          of: current.of,
                        })}
                      </span>
                      {dueOn === null ? null : (
                        <span data-d={dd('c', late && 'late')}>
                          {late
                            ? t('projects.dashboard.stage.wasDue', {
                                date: shortDay(locale, dueOn),
                              })
                            : t('projects.dashboard.stage.dueOn', {
                                date: shortDay(locale, dueOn),
                              })}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {hidden > 0 || (all && focus.length > 0 && filters.health === null) ? (
        <div data-d="att-show sp-show">
          <WorkButton
            height="small"
            aria-expanded={all}
            onClick={() => {
              setAll((open) => !open);
            }}
          >
            {all
              ? t('projects.dashboard.stage.showFocus')
              : t('projects.dashboard.stage.showAll', {
                  count: withStages.length,
                  on: format.number(hidden),
                })}
          </WorkButton>
        </div>
      ) : null}
      {without.length === 0 ? null : (
        <div data-d="sp-none">
          <Icon name="info" />
          <span>
            {t('projects.dashboard.stage.withoutStages', { count: without.length })}{' '}
            {without.map(({ row }, index) => (
              <span key={row.projectId}>
                {index === 0 ? null : ', '}
                <button
                  type="button"
                  data-d="link"
                  onClick={() => {
                    openProject(row.projectId);
                  }}
                >
                  {row.name}
                </button>
              </span>
            ))}
          </span>
        </div>
      )}
    </Widget>
  );
};
