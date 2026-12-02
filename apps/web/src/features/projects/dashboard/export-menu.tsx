/**
 * The export menu (spec v1.5 §3): Copy summary, Markdown, a spreadsheet, Print — of what is on screen, in meeting order, with
 * the meeting's notes. A blocked clipboard or download says so and points to the other ways (spec §4, Export refused).
 */
import { useContentPorts } from '../../content/content-ports';
import { useI18n } from '../../../i18n/i18n-provider';
import { HEALTH_WORD } from '../health';
import { reasonWords, shortDay } from '../health-words';
import { WorkButton } from '../parts/work-button';
import { WorkMenu, WorkMenuItem, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import { useWorkToast } from '../parts/work-toast';
import { exportCsv, exportMarkdown, summaryText, type ExportRow, type ExportWords } from './export';
import { dueEvents, finishedSince, groupOf, healthMoves, narrowed } from './model';
import { useDashboard } from './parts';
import { weekdayDay } from './days';

const MEETING_ORDER = { late: 0, at_risk: 1, on_track: 2, done: 3 } as const;

/** The rows and words of an export, and the four ways out. */
export const useExport = (): {
  readonly count: number;
  readonly run: (kind: 'copy' | 'md' | 'csv' | 'print') => void;
} => {
  const { t, locale, format } = useI18n();
  const { copy } = useContentPorts();
  const toast = useWorkToast();
  const { rows, filters, today, since, nameOf, notes, discussed, range } = useDashboard();
  const list = narrowed(rows, filters);
  const exportRows: ExportRow[] = list
    .filter(({ row }) => row.health !== 'done')
    .toSorted((a, b) => MEETING_ORDER[a.row.health] - MEETING_ORDER[b.row.health])
    .map(({ row, counts }) => ({
      // A project with no work yet is said as the table and the ring say it, never "On track".
      health:
        groupOf(row) === 'empty' ? t('projects.overview.group.noWork') : t(HEALTH_WORD[row.health]),
      project: row.name,
      lead: row.leadId === null ? t('projects.overview.lead.none') : nameOf(row.leadId),
      due: row.dueOn === null ? '' : shortDay(locale, row.dueOn),
      stage: row.stage ?? '',
      open: row.openItems,
      overdue: row.overdueItems,
      why: reasonWords(t, locale, row),
      start: counts.next === null ? '' : `${counts.next.key} ${counts.next.title}`,
      note: (notes[row.projectId] ?? '').trim(),
      discussed: discussed.has(row.projectId),
      needsMeeting: row.health === 'late' || row.health === 'at_risk',
    }));
  const dayOf = (instant: string): string => format.isoDay(instant);
  const nameOfProject = (projectId: string): string =>
    list.find(({ row }) => row.projectId === projectId)?.row.name ?? '';
  const late = list.filter(({ row }) => row.health === 'late').length;
  const words: ExportWords = {
    title: t('projects.dashboard.export.title', { date: weekdayDay(locale, today) }),
    lead: t('projects.overview.column.lead'),
    summary: t('projects.dashboard.export.summary', {
      since: weekdayDay(locale, since),
      late,
      risk: exportRows.filter((row) => row.needsMeeting).length - late,
      overdue: list.reduce((total, { row }) => total + row.overdueItems, 0),
      count: finishedSince(list, since),
    }),
    leadLine: (row) =>
      [
        `${t('projects.overview.column.lead')}: ${row.lead}`,
        ...(row.due === '' ? [] : [`${t('projects.overview.column.due')}: ${row.due}`]),
        ...(row.stage === '' ? [] : [`${t('projects.dashboard.export.stage')}: ${row.stage}`]),
      ].join(', '),
    why: t('projects.overview.column.why'),
    start: t('projects.dashboard.att.startWith'),
    note: t('projects.dashboard.review.note'),
    discussed: t('projects.dashboard.review.discussed'),
    changedTitle: t('projects.dashboard.export.changed', { date: shortDay(locale, since) }),
    changes: healthMoves(list, today, since, dayOf).map(
      (move) =>
        `${nameOfProject(move.projectId)}: ${(move.kind === 'late'
          ? t('projects.dashboard.move.late')
          : t('projects.dashboard.move.done')
        ).toLocaleLowerCase(locale)} (${shortDay(locale, move.day)})`,
    ),
    dueTitle: t('projects.dashboard.due.title', { count: range }),
    dues: dueEvents(list, today, range)
      .filter((event) => !event.overdue)
      .map(
        (event) =>
          `${weekdayDay(locale, event.day)}: ${nameOfProject(event.projectId)}, ${
            event.kind === 'stage'
              ? t('projects.dashboard.due.stage', { stage: event.label })
              : t('projects.dashboard.due.projectDue')
          }`,
      ),
    columns: [
      t('projects.overview.column.health'),
      t('projects.overview.column.project'),
      t('projects.overview.column.lead'),
      t('projects.overview.column.due'),
      t('projects.dashboard.export.stage'),
      t('projects.overview.column.open'),
      t('projects.dashboard.kpi.overdue'),
      t('projects.overview.column.why'),
      t('projects.dashboard.att.startWith'),
      t('projects.dashboard.review.note'),
      t('projects.dashboard.review.discussed'),
    ],
    yes: t('projects.dashboard.export.yes'),
  };
  const file = `${t('projects.dashboard.export.file')}-${today}`;
  const download = (name: string, text: string, type: string): void => {
    try {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 2000);
      toast.show({
        message: t('projects.dashboard.export.downloaded', { name }),
        detail: t('projects.dashboard.export.downloadedDetail', { count: exportRows.length }),
        glyph: 'check',
      });
    } catch {
      toast.show({
        message: t('projects.dashboard.export.downloadFailed'),
        detail: t('projects.dashboard.export.downloadFailedDetail'),
        tone: 'error',
      });
    }
  };
  return {
    count: exportRows.length,
    run: (kind): void => {
      if (kind === 'copy') {
        copy(summaryText(exportRows, words)).then(
          () => {
            toast.show({
              message: t('projects.dashboard.export.copied', {
                count: exportRows.filter((row) => row.needsMeeting).length,
              }),
              glyph: 'check',
            });
          },
          () => {
            toast.show({
              message: t('projects.dashboard.export.copyFailed'),
              detail: t('projects.dashboard.export.copyFailedDetail'),
              tone: 'error',
            });
          },
        );
      }
      if (kind === 'md')
        download(`${file}.md`, exportMarkdown(exportRows, words), 'text/markdown;charset=utf-8');
      if (kind === 'csv')
        download(`${file}.csv`, exportCsv(exportRows, words), 'text/csv;charset=utf-8');
      if (kind === 'print') window.print();
    },
  };
};

export const ExportMenu = ({
  height = 'small',
}: {
  readonly height?: 'small' | 'control';
}): React.JSX.Element => {
  const { t } = useI18n();
  const { run } = useExport();
  return (
    <WorkMenu
      align="end"
      label={t('projects.dashboard.export.menu')}
      trigger={
        <WorkButton height={height} glyph="copy">
          {t('projects.dashboard.export.button')}
        </WorkButton>
      }
    >
      <WorkMenuLabel>{t('projects.dashboard.export.menu')}</WorkMenuLabel>
      <WorkMenuItem
        glyph="copy"
        onSelect={() => {
          run('copy');
        }}
      >
        {t('projects.dashboard.export.copy')}
      </WorkMenuItem>
      <WorkMenuItem
        glyph="list"
        shortcut=".md"
        onSelect={() => {
          run('md');
        }}
      >
        {t('projects.dashboard.export.markdown')}
      </WorkMenuItem>
      <WorkMenuItem
        glyph="task"
        shortcut=".csv"
        onSelect={() => {
          run('csv');
        }}
      >
        {t('projects.dashboard.export.csv')}
      </WorkMenuItem>
      <WorkMenuSeparator />
      <WorkMenuItem
        glyph="print"
        onSelect={() => {
          setTimeout(() => {
            run('print');
          });
        }}
      >
        {t('projects.dashboard.export.print')}
      </WorkMenuItem>
    </WorkMenu>
  );
};
