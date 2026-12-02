/**
 * The dashboard's top (approved design v1.5): the KPI strip, one ruled object whose health tiles are the filters, and This
 * week, the weekly review in brief — what changed, who has overdue items, what is due next — with the export beside it.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { Face } from '../parts/face';
import { shortDay } from '../health-words';
import { weekday, weekdayDay } from './days';
import {
  dueEvents,
  finishedSince,
  healthMoves,
  kpis,
  overdueByPerson,
  scoped,
  narrowed,
  type HealthFilter,
} from './model';
import { CountUp, Glyph, Icon, Widget, WidgetHead, useDashboard, dd } from './parts';
import { ExportMenu } from './export-menu';

interface TileProps {
  readonly k: string;
  readonly label: string;
  readonly glyph?: React.ReactNode;
  readonly value: number | null;
  readonly foot: string;
  readonly pressed?: boolean;
  readonly wide?: boolean;
  readonly aria: string;
  readonly onPress?: () => void;
  readonly notTracked?: boolean;
}

const Tile = ({
  k,
  label,
  glyph,
  value,
  foot,
  pressed,
  wide = false,
  aria,
  onPress,
  notTracked = false,
}: TileProps): React.JSX.Element => (
  <button
    type="button"
    data-d={dd('kpi', wide && 'wide', notTracked && 'nt-tile')}
    data-kpi={k}
    {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
    aria-label={aria}
    onClick={onPress}
  >
    <span data-d="k-label">
      {glyph}
      {label}
    </span>
    <span data-d="k-mid">
      <span data-d="k-val">{value === null ? '—' : <CountUp value={value} />}</span>
    </span>
    <span data-d="k-foot">
      <span data-d="delta">{foot}</span>
    </span>
  </button>
);

export const KpiStrip = ({ onOverdue }: { readonly onOverdue: () => void }): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { rows, filters, setHealth, today } = useDashboard();
  const list = scoped(rows, filters);
  const numbers = kpis(list, today, (instant) => format.isoDay(instant));
  // The health tiles choose the health, so they count every health; overdue work is counted in what the filter shows, as
  // every widget under the strip counts it, so the screen never holds two overdue totals.
  const overdue = kpis(narrowed(rows, filters), today, (instant) => format.isoDay(instant)).overdue;
  const health =
    (key: HealthFilter): (() => void) =>
    () => {
      setHealth(filters.health === key ? null : key);
    };
  const noHistory = t('projects.dashboard.noHistory');
  return (
    <div data-d="kpis" role="group" aria-label={t('projects.dashboard.kpi.label')}>
      <Tile
        k="all"
        wide
        label={t('projects.dashboard.kpi.active')}
        value={numbers.active}
        pressed={filters.health === null}
        foot={
          numbers.health.empty === 0
            ? noHistory
            : t('projects.dashboard.kpi.activeEmpty', { count: numbers.health.empty })
        }
        aria={t('projects.dashboard.kpi.activeAria', { count: numbers.active })}
        onPress={() => {
          setHealth(null);
        }}
      />
      <Tile
        k="late"
        glyph={<Glyph health="late" />}
        label={t('projects.health.late')}
        value={numbers.health.late}
        pressed={filters.health === 'late'}
        foot={noHistory}
        aria={t('projects.dashboard.kpi.filterAria', {
          health: t('projects.health.late'),
          count: numbers.health.late,
        })}
        onPress={health('late')}
      />
      <Tile
        k="risk"
        glyph={<Glyph health="at_risk" />}
        label={t('projects.health.atRisk')}
        value={numbers.health.at_risk}
        pressed={filters.health === 'at_risk'}
        foot={noHistory}
        aria={t('projects.dashboard.kpi.filterAria', {
          health: t('projects.health.atRisk'),
          count: numbers.health.at_risk,
        })}
        onPress={health('at_risk')}
      />
      <Tile
        k="on"
        glyph={<Glyph health="on_track" />}
        label={t('projects.health.onTrack')}
        value={numbers.health.on_track}
        pressed={filters.health === 'on_track'}
        foot={noHistory}
        aria={t('projects.dashboard.kpi.filterAria', {
          health: t('projects.health.onTrack'),
          count: numbers.health.on_track,
        })}
        onPress={health('on_track')}
      />
      <Tile
        k="done"
        glyph={<Glyph health="done" />}
        label={t('projects.dashboard.kpi.doneMonth')}
        value={numbers.doneThisMonth}
        pressed={filters.health === 'done'}
        foot={
          numbers.lastDone === null
            ? t('projects.dashboard.kpi.noneYet')
            : `${numbers.lastDone.name}, ${
                numbers.lastDone.day === today
                  ? t('projects.dashboard.today')
                  : shortDay(locale, numbers.lastDone.day)
              }`
        }
        aria={t('projects.dashboard.kpi.doneAria', { count: numbers.doneThisMonth })}
        onPress={health('done')}
      />
      <Tile
        k="overdue"
        label={t('projects.dashboard.kpi.overdue')}
        value={overdue}
        foot={filters.health === null ? noHistory : t('projects.dashboard.kpi.overdueIn')}
        aria={t('projects.dashboard.kpi.overdueAria', { count: overdue })}
        onPress={onOverdue}
      />
      <Tile
        k="blocked"
        notTracked
        glyph={<Icon name="lock" />}
        label={t('projects.dashboard.kpi.blocked')}
        value={null}
        foot={t('projects.dashboard.notTracked')}
        aria={t('projects.dashboard.kpi.blockedAria')}
      />
    </div>
  );
};

export const ThisWeek = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const {
    rows,
    filters,
    today,
    since,
    nameOf,
    personOf,
    openDrill,
    openProject,
    spotlight,
    startReview,
  } = useDashboard();
  const list = narrowed(rows, filters);
  const dayOf = (instant: string): string => format.isoDay(instant);
  const moves = healthMoves(list, today, since, dayOf);
  const finished = finishedSince(list, since);
  const collator = new Intl.Collator(locale);
  const people = overdueByPerson(list, nameOf, collator);
  const overdueTotal = people.reduce((total, each) => total + each.count, 0);
  const most = Math.max(1, ...people.map((each) => each.count));
  const ahead = dueEvents(list, today, 14).filter((event) => !event.overdue);
  const inWeek = ahead.filter((event) => event.day <= addWeek(today)).length;
  const nameOfProject = (projectId: string): string =>
    list.find(({ row }) => row.projectId === projectId)?.row.name ?? '';
  const groups = (['late', 'done'] as const)
    .map((kind) => ({ kind, list: moves.filter((move) => move.kind === kind) }))
    .filter((group) => group.list.length > 0);
  return (
    <Widget id="week">
      <WidgetHead
        id="week"
        title={t('projects.dashboard.week.title')}
        sub={t('projects.dashboard.week.since', { date: weekdayDay(locale, since) })}
        actions={
          <>
            <button type="button" data-d="link" onClick={startReview}>
              {t('projects.dashboard.week.startReview')}
            </button>
            <ExportMenu />
          </>
        }
      />
      <div data-d="wk">
        <div data-d="wk-col">
          <h3>
            {t('projects.dashboard.week.changed')}
            <span data-d="n">{format.number(moves.length)}</span>
          </h3>
          <div data-d="wk-big">
            <b>
              <CountUp value={finished} />
            </b>
            <span>
              {finished === 1
                ? t('projects.dashboard.week.finishedOne')
                : t('projects.dashboard.week.finished')}
            </span>
          </div>
          <div data-d="wk-moves">
            {groups.length === 0 ? (
              <span data-d="wk-none">{t('projects.dashboard.week.noMoves')}</span>
            ) : (
              groups.map((group) => {
                const names = group.list.map((move) => nameOfProject(move.projectId));
                const label =
                  group.kind === 'late'
                    ? t('projects.dashboard.move.late')
                    : t('projects.dashboard.move.done');
                return (
                  <button
                    key={group.kind}
                    type="button"
                    data-d="wk-move"
                    aria-label={`${label}: ${names.join(', ')}`}
                    onClick={() => {
                      spotlight('chg');
                    }}
                  >
                    <span data-d="tr" aria-hidden="true">
                      <Glyph health={group.kind} />
                    </span>
                    <span data-d="nm">
                      {label}: <b>{format.number(group.list.length)}</b>{' '}
                      <span data-d="quiet">
                        {names.map((name) => name.split(' — ')[0]).join(', ')}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <p data-d="feed-nt">
            <Icon name="clock" />
            <span>{t('projects.dashboard.week.movesNote')}</span>
          </p>
        </div>
        <div data-d="wk-col">
          <h3>
            {t('projects.dashboard.week.overdue')}
            <span data-d="n">{t('projects.dashboard.items', { count: overdueTotal })}</span>
          </h3>
          {people.length === 0 ? (
            <span data-d="wk-none">{t('projects.dashboard.week.noOverdue')}</span>
          ) : (
            people.map((each, index) => {
              const person = personOf(each.assigneeId);
              const name = nameOf(each.assigneeId);
              return (
                <button
                  key={each.assigneeId ?? 'nobody'}
                  type="button"
                  data-d="wk-person"
                  aria-label={t('projects.dashboard.week.personAria', { name, count: each.count })}
                  onClick={(event) => {
                    openDrill(
                      { kind: 'person', person: each.assigneeId },
                      each.count,
                      event.currentTarget,
                    );
                  }}
                >
                  {person === undefined ? (
                    <span data-d="nobody" aria-hidden="true">
                      <Icon name="user" />
                    </span>
                  ) : (
                    <Face name={person.displayName} username={person.username} size="sm" />
                  )}
                  <span data-d="nm">{name}</span>
                  <span data-d="pb" aria-hidden="true">
                    <i
                      data-d="grow"
                      style={{
                        width: `${String((each.count / most) * 100)}%`,
                        ['--i' as string]: index,
                      }}
                    />
                  </span>
                  <span data-d="c">{format.number(each.count)}</span>
                </button>
              );
            })
          )}
        </div>
        <div data-d="wk-col">
          <h3>
            {t('projects.dashboard.week.next')}
            <span data-d="n">{t('projects.dashboard.week.inWeek', { count: inWeek })}</span>
          </h3>
          {ahead.length === 0 ? (
            <span data-d="wk-none">{t('projects.dashboard.week.noNext')}</span>
          ) : (
            ahead.slice(0, 3).map((event) => {
              const project = nameOfProject(event.projectId);
              return (
                <button
                  key={`${event.projectId}-${event.kind}-${event.label}`}
                  type="button"
                  data-d="wk-next"
                  onClick={() => {
                    openProject(event.projectId);
                  }}
                >
                  <span data-d="d" aria-hidden="true">
                    <small>{weekday(locale, event.day)}</small>
                    <b>{format.number(Number(event.day.slice(8)))}</b>
                  </span>
                  <span data-d="a1">
                    <Glyph health={event.health} />
                    <span>{event.label}</span>
                  </span>
                  <span data-d="a2">
                    {event.kind === 'stage'
                      ? t('projects.dashboard.week.nextStage', {
                          project,
                          date: weekdayDay(locale, event.day),
                          count: event.open,
                        })
                      : t('projects.dashboard.week.nextProject', {
                          date: weekdayDay(locale, event.day),
                          count: event.open,
                        })}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </Widget>
  );
};

const addWeek = (day: string): string => {
  const at = new Date(`${day}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() + 6);
  return at.toISOString().slice(0, 10);
};
