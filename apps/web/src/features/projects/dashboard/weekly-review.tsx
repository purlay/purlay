/**
 * Weekly review (plan G0b.4, spec v1.2 + v1.5): the late and at-risk projects in meeting order, each with its Why, where to
 * start, a meeting note and Discussed; the progress of the meeting; what changed and what is due; and the export.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { reasonWords } from '../health-words';
import { Face } from '../parts/face';
import { HealthPill } from '../parts/health-pill';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { ExportMenu, useExport } from './export-menu';
import { narrowed } from './model';
import { Changes, figureUnit } from './portfolio';
import { DueTimeline } from './charts';
import { Icon, useDashboard, dd } from './parts';
import type { DueRange } from './model';

export const WeeklyReview = ({ range }: { readonly range: DueRange }): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const {
    rows,
    filters,
    notes,
    discussed,
    setNote,
    toggleDiscussed,
    personOf,
    openProject,
    openItem,
  } = useDashboard();
  const { run } = useExport();
  const list = narrowed(rows, filters).filter(
    ({ row }) => row.health === 'late' || row.health === 'at_risk',
  );
  const done = list.filter(({ row }) => discussed.has(row.projectId)).length;
  const share = list.length === 0 ? 0 : Math.round((done / list.length) * 100);
  return (
    <>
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
        <WorkButton
          glyph="copy"
          onClick={() => {
            run('copy');
          }}
        >
          {t('projects.dashboard.export.copy')}
        </WorkButton>
        <WorkButton
          glyph="print"
          onClick={() => {
            run('print');
          }}
        >
          {t('projects.dashboard.export.print')}
        </WorkButton>
        <ExportMenu height="control" />
      </div>
      {list.length === 0 ? (
        <div data-d="w top">
          <div data-d="calm">
            <span data-d="art">
              <Icon name="check" />
            </span>
            <div>
              <h4>{t('projects.dashboard.review.emptyTitle')}</h4>
              <p>{t('projects.dashboard.review.emptyBody')}</p>
            </div>
          </div>
        </div>
      ) : (
        <ol data-d="wr-list">
          {list.map(({ row, counts }) => {
            const lead = personOf(row.leadId);
            const checked = discussed.has(row.projectId);
            const next = counts.next;
            const figure =
              row.health === 'late' && row.daysOver !== null
                ? {
                    n: row.daysOver,
                    unit: figureUnit(t, 'late', row.daysOver),
                  }
                : row.reason?.code === 'items_overdue'
                  ? {
                      n: row.reason.count,
                      unit: figureUnit(t, 'overdue', row.reason.count),
                    }
                  : row.daysOver !== null && row.daysOver < 0
                    ? {
                        n: -row.daysOver,
                        unit: figureUnit(t, 'left', -row.daysOver),
                      }
                    : null;
            return (
              <li key={row.projectId} data-d={dd('wr', checked && 'discussed')}>
                <div data-d={dd('fig', row.health === 'late' ? 'late' : 'risk')}>
                  {figure === null ? null : (
                    <>
                      <span data-d="n">{format.number(figure.n)}</span>
                      <span data-d="u">{figure.unit}</span>
                    </>
                  )}
                </div>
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
                        </button>
                      </span>
                    </div>
                  )}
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
                    placeholder={t('projects.dashboard.review.placeholder')}
                    value={notes[row.projectId] ?? ''}
                    onChange={(event) => {
                      setNote(row.projectId, event.target.value);
                    }}
                  />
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
