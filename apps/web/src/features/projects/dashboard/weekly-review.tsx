/**
 * Weekly review (plan G0b.4, spec v1.2, v1.5 + v1.6): a summary of the week first — the health counts, items finished, newly
 * late, items overdue — then the late and at-risk projects in meeting order, each with its Why, where to start, a meeting note
 * and Discussed; the progress of the meeting; what changed and what is due; and the export.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { reasonWords } from '../health-words';
import { CauseLine } from './portfolio';
import { Face } from '../parts/face';
import { HealthPill } from '../parts/health-pill';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { useExport } from './export-dialog';
import { changeCounts, deliveredOf } from './changes';
import { finishedSince, healthRing, isFiltered, kpis, narrowed, scoped } from './model';
import { Changes, Figure, StartWith } from './portfolio';
import { DueTimeline } from './charts';
import { Glyph, Icon, useDashboard, dd } from './parts';
import { healthWord } from './export';
import type { DueRange } from './model';
import { useWorkspaceDays } from '../workspace-days';

/** The week in one block (spec v1.6 §1.10): the health counts, then what the items did. Copy summary starts with the same line. */
const Summary = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const { rows, filters, today, since, failed, week } = useDashboard();
  const inScope = scoped(rows, filters);
  const ring = healthRing(inScope);
  const doneThisMonth = kpis(inScope, today, dayOf).doneThisMonth;
  const list = narrowed(rows, filters);
  const finished = finishedSince(list, since);
  // The week as recorded (D-375), the same lines as What changed: never rebuilt from today's dates.
  const became = (health: 'late' | 'at_risk'): number =>
    week.changes.filter(
      (change) =>
        change.group === 'worse' &&
        change.event.kind === 'health_changed' &&
        change.event.toHealth === health,
    ).length;
  const counts = changeCounts(week.changes);
  // Projects delivered by the rule the hero, This week and the exports count by (`deliveredOf`): one reopened since its finish
  // is not, and one finished twice in the week is one.
  const delivered = deliveredOf(week.changes, rows, filters.health);
  const finishedLate = delivered.filter((project) => project.lateDays !== null).length;
  const overdue = list.reduce((total, { row }) => total + row.overdueItems, 0);
  return (
    <section data-d="wr-sum" aria-labelledby="wr-sum-title">
      <h2 id="wr-sum-title">{t('projects.dashboard.review.summary')}</h2>
      <div data-d="hl">
        {ring.parts.map((part) => (
          <span key={part.health}>
            <Glyph health={part.health} />
            <b>{format.number(part.count)}</b>
            {healthWord(t, part.health).toLocaleLowerCase(locale)}
          </span>
        ))}
        <span>
          <Glyph health="done" />
          <b>{format.number(doneThisMonth)}</b>
          {t('projects.dashboard.review.doneMonth')}
        </span>
      </div>
      <div data-d="wf">
        {failed ? (
          <span>{t('projects.dashboard.review.itemsFailed')}</span>
        ) : (
          <>
            <span>
              <b>{format.number(finished)}</b>
              {t('projects.dashboard.week.finished')}
            </span>
            {week.failed ? null : (
              <>
                <span>
                  <b>{format.number(became('late'))}</b>
                  {t('projects.dashboard.review.becameLate')}
                </span>
                <span>
                  <b>{format.number(became('at_risk'))}</b>
                  {t('projects.dashboard.review.becameRisk')}
                </span>
                <span>
                  <b>{format.number(counts.better)}</b>
                  {t('projects.dashboard.ev.sum.better')}
                </span>
                <span>
                  <b>{format.number(delivered.length)}</b>
                  {t('projects.dashboard.review.projectsFin')}
                  {finishedLate === 0
                    ? null
                    : `, ${t('projects.dashboard.review.finLate', { count: finishedLate })}`}
                </span>
                <span>
                  <b>{format.number(counts.date)}</b>
                  {t(
                    counts.date === 1
                      ? 'projects.dashboard.ev.sum.dateOne'
                      : 'projects.dashboard.ev.sum.dates',
                  )}
                </span>
              </>
            )}
            <span data-d={dd(overdue > 0 && 'od')}>
              <b>{format.number(overdue)}</b>
              {t('projects.dashboard.review.itemsOverdue')}
            </span>
          </>
        )}
      </div>
    </section>
  );
};

export const WeeklyReview = ({ range }: { readonly range: DueRange }): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const {
    rows,
    filters,
    notes,
    discussed,
    setNote,
    toggleDiscussed,
    personOf,
    openProject,
    openExport,
    failed,
  } = useDashboard();
  const { run } = useExport();
  const list = narrowed(rows, filters).filter(
    ({ row }) => row.health === 'late' || row.health === 'at_risk',
  );
  const done = list.filter(({ row }) => discussed.has(row.projectId)).length;
  const share = list.length === 0 ? 0 : Math.round((done / list.length) * 100);
  return (
    <>
      <Summary />
      <div data-d="wr-bar" role="status">
        <span data-d="prog">
          <span
            data-d="bar"
            role="img"
            aria-label={t('projects.dashboard.review.progress', { done, count: list.length })}
          >
            <i style={{ width: `${String(share)}%` }} />
          </span>
          {t('projects.dashboard.review.progress', {
            done: format.number(done),
            count: list.length,
          })}
        </span>
        <span>{t('projects.dashboard.review.order')}</span>
        <span data-d="spacer" />
        {/* Without the counts the summary and the files would carry zeros as facts: not offered until they load. */}
        {failed ? null : (
          <>
            <WorkButton
              glyph="copy"
              onClick={() => {
                run('copy');
              }}
            >
              {t('projects.dashboard.export.copy')}
            </WorkButton>
            <WorkButton
              glyph="copy"
              onClick={() => {
                openExport('csv');
              }}
            >
              {t('projects.dashboard.export.button')}
            </WorkButton>
          </>
        )}
      </div>
      {list.length === 0 ? (
        <div data-d="w top">
          <div data-d="calm">
            <span data-d="art">
              <Icon name="check" />
            </span>
            <div>
              <h2>{t('projects.dashboard.review.emptyTitle')}</h2>
              <p>
                {t(
                  isFiltered(filters)
                    ? 'projects.dashboard.review.emptyBody'
                    : 'projects.dashboard.review.emptyBodyAll',
                )}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <ol data-d="wr-list">
          {list.map((item) => {
            const { row } = item;
            const lead = personOf(row.leadId);
            const checked = discussed.has(row.projectId);
            return (
              <li key={row.projectId} data-d={dd('wr', checked && 'discussed')}>
                <Figure row={row} count={false} />
                <div data-d="min0">
                  <div data-d="att-name">
                    <button
                      type="button"
                      data-d="nm"
                      onClick={() => {
                        openProject(row.projectId);
                      }}
                    >
                      {row.name}
                    </button>
                    <HealthPill row={row} small />
                    {lead === undefined ? null : (
                      <span data-d="person">
                        <Face name={lead.displayName} username={lead.username} size="sm" />
                        <span>{lead.displayName}</span>
                      </span>
                    )}
                  </div>
                  <div data-d="att-why">{reasonWords(t, locale, row, dayOf)}</div>
                  <CauseLine row={row} />
                  <StartWith item={item} />
                  <div data-d="wr-since">
                    <Icon name="clock" />
                    <span>{t('projects.dashboard.review.since')}</span>
                  </div>
                </div>
                <div data-d="wr-side">
                  <label htmlFor={`note-${row.projectId}`}>
                    {t('projects.dashboard.review.note')}
                  </label>
                  <textarea
                    id={`note-${row.projectId}`}
                    aria-describedby={`note-where-${row.projectId}`}
                    placeholder={t('projects.dashboard.review.placeholder')}
                    value={notes[row.projectId] ?? ''}
                    onChange={(event) => {
                      setNote(row.projectId, event.target.value);
                    }}
                  />
                  {/* Paper cannot scroll a field: the note is printed whole from this copy, which only print shows; the
                      field above is what a screen reader reads (r5 PM 4). */}
                  {(notes[row.projectId] ?? '').trim() === '' ? null : (
                    <p data-d="wr-note-print" aria-hidden="true">
                      {notes[row.projectId]}
                    </p>
                  )}
                  {/* Notes are kept in this browser until they have a place on the server: said, so nobody expects to
                      find them on another device or see a colleague's. */}
                  <p data-d="wr-where" id={`note-where-${row.projectId}`}>
                    <Icon name="info" />
                    {t('projects.dashboard.review.deviceOnly')}
                  </p>
                  <button
                    type="button"
                    data-d="wr-chk"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => {
                      toggleDiscussed(row.projectId);
                    }}
                  >
                    <span data-d="cb">
                      <WorkGlyph name="check" size="xs" />
                    </span>
                    {t('projects.dashboard.review.discussed')}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <h2 data-d="wr-h2">{t('projects.dashboard.chg.title')}</h2>
      <div data-d="wr-block">
        <Changes />
      </div>
      <h2 data-d="wr-h2">{t('projects.dashboard.due.title', { count: range })}</h2>
      <div data-d="wr-block">
        <DueTimeline range={range} />
      </div>
    </>
  );
};
