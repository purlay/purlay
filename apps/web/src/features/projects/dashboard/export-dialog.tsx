/**
 * The Overview's export (approved design v1.6, spec §1 row 9, §3 "Export dialog"): one dialog that names the filter, picks the
 * format, the separator, the columns and what is included, and shows what the file will hold before it is made. A blocked
 * clipboard or download says so and points to the other ways. `useExport` is the dialog's data, and the Weekly review's Copy
 * summary and Print, which need no dialog.
 */
import { useId, useState } from 'react';
import { useContentPorts } from '../../content/content-ports';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { Checkbox, TileRadio } from '../../../ui/checkbox';
import { parseDuration } from '../../../ui/motion';
import { prefersReducedMotion } from '../../../ui/reduced-motion';
import { reasonWords, shortDay } from '../health-words';
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { WorkGlyph } from '../parts/work-glyph';
import { useWorkToast } from '../parts/work-toast';
import { useWorkspaceDays } from '../workspace-days';
import {
  EXPORT_COLUMNS,
  asText,
  cellOf,
  daysLeft,
  defaultSeparator,
  exportCsv,
  exportFileName,
  exportMarkdown,
  filterLabel,
  healthWord,
  included,
  plainPhrase,
  summaryCounts,
  summaryLine,
  summaryText,
  toggleColumn,
  typeName,
  type ExportColumn,
  type ExportFormat,
  type ExportRow,
  type ExportWords,
  type Include,
  startingColumns,
  type Separator,
  type Sheet,
} from './export';
import { dueEvents, groupOf, narrowed, type DashRow } from './model';
import { dd, useDashboard } from './parts';
import { deliveredOf } from './changes';
import { weekdayDay } from './days';
import { recordedWords } from './recorded-week';

/** What a spreadsheet or a Markdown file is made with: the dialog's choices, or the defaults without it. */
export interface ExportChoice {
  readonly separator: Separator;
  readonly columns: readonly ExportColumn[];
  readonly include: Include;
}

const EVERYTHING: Include = { done: true, empty: true };

const COLUMN_WORD: Readonly<Record<ExportColumn, PlainKey>> = {
  project: 'projects.dashboard.xd.col.project',
  health: 'projects.dashboard.xd.col.health',
  why: 'projects.dashboard.xd.col.why',
  lead: 'projects.dashboard.xd.col.lead',
  stage: 'projects.dashboard.xd.col.stage',
  stage_due: 'projects.dashboard.xd.col.stage_due',
  days: 'projects.dashboard.xd.col.days',
  done: 'projects.dashboard.xd.col.done',
  total: 'projects.dashboard.xd.col.total',
  pct: 'projects.dashboard.xd.col.pct',
  open: 'projects.dashboard.xd.col.open',
  overdue: 'projects.dashboard.xd.col.overdue',
  start: 'projects.dashboard.xd.col.start',
  due: 'projects.dashboard.xd.col.due',
  note: 'projects.dashboard.xd.col.note',
  discussed: 'projects.dashboard.xd.col.discussed',
};

/** The projects of an order of ids, in it: what the Table lists. */
const listedFor = (rows: readonly DashRow[], order: readonly string[]): readonly DashRow[] => {
  const byId = new Map(rows.map((each) => [each.row.projectId, each]));
  return order.flatMap((projectId) => {
    const found = byId.get(projectId);
    return found === undefined ? [] : [found];
  });
};

/** How long a download link is kept after its click: long enough for the browser to start the download. */
const REVOKE_AFTER_MS = 2000;

/** The rows and words of an export, the dialog's previews, and the four ways out. */
export const useExport = (): {
  /** The projects a file holds by default: every one on screen. */
  readonly count: number;
  /** The filters on, named; empty with none. */
  readonly filter: string;
  readonly defaults: ExportChoice;
  readonly rowsOf: (include: Include) => readonly ExportRow[];
  readonly sheetOf: (choice: ExportChoice) => Sheet;
  readonly markdownOf: (include: Include) => string;
  readonly summary: () => string;
  /** Why no file can be made now, in words: the week could not be read or is still being read; `null` when it can. */
  readonly unread: string | null;
  readonly run: (kind: ExportFormat, choice?: ExportChoice) => void;
} => {
  const { t, locale } = useI18n();
  const { copy } = useContentPorts();
  const toast = useWorkToast();
  const { rows, filters, today, since, nameOf, notes, discussed, range, review, week, table } =
    useDashboard();
  const { dayOf } = useWorkspaceDays();
  // A file of an unread week would say nothing changed and nothing was delivered: a wrong record, so none is made (r5 F2).
  const unread = week.failed
    ? t('projects.dashboard.ev.failed')
    : week.loading
      ? t('projects.dashboard.xd.weekLoading')
      : null;
  // From the Table, the rows it lists in its order (its health tab and With overdue items included); else the filters'.
  const list = table === null ? narrowed(rows, filters) : listedFor(rows, table.order);
  const exportRows: readonly ExportRow[] = list.map(({ row, counts }) => {
    const group = groupOf(row);
    const needsMeeting = group === 'late' || group === 'at_risk';
    return {
      group,
      health: healthWord(t, group),
      project: row.name,
      why: reasonWords(t, locale, row, dayOf),
      lead: row.leadId === null ? t('projects.overview.lead.none') : nameOf(row.leadId),
      stage: row.stage ?? '',
      stageDue: row.stageDueOn ?? '',
      days: daysLeft(row, today),
      done: row.doneItems,
      total: row.totalItems,
      open: row.openItems,
      overdue: row.overdueItems,
      // Where to start is for what needs the meeting; on track has nothing to start.
      start: needsMeeting && counts.next !== null ? `${counts.next.key} ${counts.next.title}` : '',
      due: row.dueOn ?? '',
      note: (notes[row.projectId] ?? '').trim(),
      discussed: discussed.has(row.projectId),
    };
  });
  const filter = filterLabel(
    filters,
    {
      lead: (userId) => nameOf(userId),
      type: (type) => typeName(t, type),
      health: (health) => healthWord(t, health),
    },
    t,
    table?.overdue === true,
  );
  const filterLine = filter === '' ? '' : t('projects.dashboard.xd.filterLine', { filter });
  const rowOf = (projectId: string): DashRow['row'] | undefined =>
    list.find(({ row }) => row.projectId === projectId)?.row;
  const nameOfProject = (projectId: string): string => rowOf(projectId)?.name ?? '';
  const words: ExportWords = {
    locale,
    // Only the Weekly review's own export is titled so; the Overview's is the overview's.
    title: t(review ? 'projects.dashboard.xd.reviewTitle' : 'projects.dashboard.xd.overviewTitle', {
      from: shortDay(locale, since),
      to: shortDay(locale, today),
    }),
    filter: filterLine,
    summary: summaryLine(summaryCounts(rows, filters, today, since, dayOf), t),
    // A week recorded in part says so in every file, as the card's amber note does.
    recorded:
      week.from === null
        ? ''
        : t('projects.dashboard.ev.partial', { day: weekdayDay(locale, week.from) }),
    lead: t('projects.dashboard.xd.md.lead'),
    due: t('projects.dashboard.xd.md.due'),
    stage: t('projects.dashboard.xd.md.stage'),
    why: t('projects.dashboard.xd.md.why'),
    start: t('projects.dashboard.xd.md.start'),
    note: t('projects.dashboard.xd.md.note'),
    discussed: t('projects.dashboard.xd.md.discussed'),
    none: t('projects.dashboard.xd.md.none'),
    changedTitle: t('projects.dashboard.xd.md.changed'),
    changes: week.changes.map((change) => ({
      project: change.project.name,
      what: recordedWords(t, locale, change, nameOf),
    })),
    deliveredTitle: t('projects.dashboard.xd.md.delivered'),
    // Delivered by the one rule the hero, This week and Done this month count by: a project reopened since is not.
    delivered: deliveredOf(week.changes, rows, filters.health).map((project) => ({
      project: project.name,
      what: `${
        project.lateDays === null
          ? t('projects.dashboard.ev.onTime')
          : t('projects.dashboard.xd.md.daysLate', { count: project.lateDays })
      }, ${project.day}`,
    })),
    dueTitle: t('projects.dashboard.xd.md.dueTitle', { count: range }),
    dues: dueEvents(list, today, range)
      .filter((event) => !event.overdue)
      .map((event) => ({
        day: event.day,
        project: nameOfProject(event.projectId),
        what:
          event.kind === 'stage'
            ? t('projects.dashboard.xd.md.dueStage', { stage: event.label })
            : t('projects.dashboard.xd.md.dueProject'),
      })),
  };
  const names = Object.fromEntries(
    EXPORT_COLUMNS.map((column) => [column, t(COLUMN_WORD[column])]),
  ) as Record<ExportColumn, string>;
  // A meeting to tell (the review, or a note or a tick on this device) starts the sheet with its columns on (M5).
  const meeting = review || exportRows.some((row) => row.note !== '' || row.discussed);
  const defaults: ExportChoice = {
    separator: defaultSeparator(locale),
    columns: startingColumns(meeting),
    include: EVERYTHING,
  };
  const rowsOf = (include: Include): readonly ExportRow[] =>
    included(exportRows, include, table === null ? 'meeting' : 'as-listed');
  const sheetOf = (choice: ExportChoice): Sheet => ({
    separator: choice.separator,
    columns: choice.columns,
    meta: [
      review ? words.title : t('projects.dashboard.xd.csvTitle'),
      today,
      filterLine === '' ? t('projects.dashboard.xd.noFilter') : filterLine,
    ],
    recorded: words.recorded,
    names,
    yes: t('projects.dashboard.xd.yes'),
    no: t('projects.dashboard.xd.no'),
    sections: [
      {
        title: words.deliveredTitle,
        rows: words.delivered.map((one) => [one.project, one.what]),
      },
      {
        title: words.changedTitle,
        rows: words.changes.map((change) => [change.project, plainPhrase(change.what)]),
      },
    ],
  });
  const markdownOf = (include: Include): string => exportMarkdown(rowsOf(include), words);
  const summary = (): string => summaryText(rowsOf(EVERYTHING), words);
  const file = exportFileName(
    t(review ? 'projects.dashboard.xd.reviewFile' : 'projects.dashboard.xd.file'),
    today,
    filter === '' ? null : t('projects.dashboard.xd.fileFiltered'),
  );
  const download = (name: string, text: string, type: string, count: number): void => {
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
      }, REVOKE_AFTER_MS);
      toast.show({
        message: t('projects.dashboard.xd.downloaded', { name }),
        detail: t('projects.dashboard.xd.downloadedDetail', { count }),
        glyph: 'check',
      });
    } catch {
      toast.show({
        message: t('projects.dashboard.xd.downloadFailed'),
        detail: t('projects.dashboard.xd.downloadFailedDetail'),
        tone: 'error',
      });
    }
  };
  return {
    count: rowsOf(EVERYTHING).length,
    filter,
    defaults,
    rowsOf,
    sheetOf,
    markdownOf,
    summary,
    unread,
    run: (kind, choice = defaults): void => {
      // Print draws the page, which says the week is unread where it would show it; a file or a copy would not.
      if (kind !== 'print' && unread !== null) {
        toast.show({ message: unread, tone: week.failed ? 'error' : 'info' });
        return;
      }
      if (kind === 'copy') {
        const deciding = exportRows.filter(
          (row) => row.group === 'late' || row.group === 'at_risk',
        ).length;
        copy(summary()).then(
          () => {
            toast.show({
              message: t('projects.dashboard.xd.copied'),
              detail: t('projects.dashboard.xd.copiedDetail', { count: deciding }),
              glyph: 'check',
            });
          },
          () => {
            toast.show({
              message: t('projects.dashboard.xd.copyFailed'),
              detail: t('projects.dashboard.xd.copyFailedDetail'),
              tone: 'error',
            });
          },
        );
        return;
      }
      if (kind === 'print') {
        window.print();
        return;
      }
      const chosen = rowsOf(choice.include);
      if (kind === 'md')
        download(
          `${file}.md`,
          exportMarkdown(chosen, words),
          'text/markdown;charset=utf-8',
          chosen.length,
        );
      else
        download(
          `${file}.csv`,
          exportCsv(chosen, sheetOf(choice)),
          'text/csv;charset=utf-8',
          chosen.length,
        );
    },
  };
};

const FORMATS: readonly {
  readonly kind: ExportFormat;
  readonly title: PlainKey;
  readonly line: PlainKey;
  readonly extension?: string;
}[] = [
  {
    kind: 'csv',
    title: 'projects.dashboard.xd.format.csv',
    line: 'projects.dashboard.xd.format.csvLine',
    extension: '.csv',
  },
  {
    kind: 'md',
    title: 'projects.dashboard.xd.format.md',
    line: 'projects.dashboard.xd.format.mdLine',
    extension: '.md',
  },
  {
    kind: 'copy',
    title: 'projects.dashboard.xd.format.copy',
    line: 'projects.dashboard.xd.format.copyLine',
  },
  {
    kind: 'print',
    title: 'projects.dashboard.xd.format.print',
    line: 'projects.dashboard.xd.format.printLine',
  },
];

const SEPARATORS: readonly {
  readonly value: Separator;
  readonly title: PlainKey;
  readonly line: PlainKey;
}[] = [
  {
    value: ';',
    title: 'projects.dashboard.xd.sep.semicolon',
    line: 'projects.dashboard.xd.sep.semicolonLine',
  },
  {
    value: ',',
    title: 'projects.dashboard.xd.sep.comma',
    line: 'projects.dashboard.xd.sep.commaLine',
  },
  {
    value: 'tab',
    title: 'projects.dashboard.xd.sep.tab',
    line: 'projects.dashboard.xd.sep.tabLine',
  },
];

const ACTION_WORD: Readonly<Record<ExportFormat, PlainKey>> = {
  csv: 'projects.dashboard.xd.action.csv',
  md: 'projects.dashboard.xd.action.md',
  copy: 'projects.dashboard.xd.action.copy',
  print: 'projects.dashboard.xd.action.print',
};

/** The rows and lines the preview shows: enough to see the shape, not the whole file. */
const PREVIEW_ROWS = 3;
const PREVIEW_MARKDOWN_LINES = 12;
const PREVIEW_SUMMARY_LINES = 10;
/** A frame past the dialog's leaving, so its last frame is painted away before the page prints. */
const FRAME_MS = 16;
/**
 * Print waits for the dialog to leave (its scrim's fade-out over `--duration-exit`, 0ms under reduced motion) and a frame,
 * so the page prints without it.
 */
const printDelay = (): number =>
  parseDuration(getComputedStyle(document.documentElement).getPropertyValue('--duration-exit')) +
  FRAME_MS;

const firstLines = (text: string, count: number): string =>
  `${text.split('\n').slice(0, count).join('\n')}\n…`;

/** A radio drawn as a tile: its title, and a line under it. Only the checked one is a Tab stop, as in a native group. */
const OptionTile = ({
  name,
  value,
  checked,
  onPick,
  title,
  extension,
  line,
}: {
  readonly name: string;
  readonly value: string;
  readonly checked: boolean;
  readonly onPick: () => void;
  readonly title: string;
  readonly extension?: string;
  readonly line: string;
}): React.JSX.Element => (
  <label data-d="opt">
    <TileRadio
      name={name}
      value={value}
      checked={checked}
      // The dialog's first focus goes to the first Tab stop: the chosen format, not the first tile.
      tabIndex={checked ? 0 : -1}
      onChange={onPick}
    />
    <span data-d="opt-t">
      {title}
      {extension === undefined ? null : <span data-d="opt-ext">{extension}</span>}
    </span>
    <span data-d="opt-d">{line}</span>
  </label>
);

const Check = ({
  checked,
  onToggle,
  children,
}: {
  readonly checked: boolean;
  readonly onToggle: (checked: boolean) => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <label data-d="chk">
    <Checkbox
      checked={checked}
      onChange={(event) => {
        onToggle(event.currentTarget.checked);
      }}
    />
    {children}
  </label>
);

export const ExportDialog = ({
  format,
  onClose,
}: {
  readonly format: ExportFormat;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const exporter = useExport();
  const formatName = useId();
  const separatorName = useId();
  const [kind, setKind] = useState<ExportFormat>(format);
  const [separator, setSeparator] = useState<Separator>(() => defaultSeparator(locale));
  const [columns, setColumns] = useState<readonly ExportColumn[]>(exporter.defaults.columns);
  const [include, setInclude] = useState<Include>(EVERYTHING);
  const choice: ExportChoice = { separator, columns, include };
  const rows = exporter.rowsOf(include);
  const sheet = exporter.sheetOf(choice);
  const go = (): void => {
    onClose();
    if (kind === 'print') {
      // Started here, not in an effect: the dialog unmounts on close, and the print must still come.
      setTimeout(
        () => {
          exporter.run('print');
        },
        prefersReducedMotion() ? 0 : printDelay(),
      );
      return;
    }
    exporter.run(kind, choice);
  };
  const separatorShown = separator === 'tab' ? '⇥' : separator;
  return (
    <WorkDialog
      onClose={onClose}
      title={t('projects.dashboard.xd.title')}
      description={
        exporter.filter === ''
          ? t('projects.dashboard.xd.scope.all', { count: rows.length })
          : t('projects.dashboard.xd.scope.filtered', {
              filter: exporter.filter,
              count: rows.length,
            })
      }
      closeLabel={t('common.close')}
      note={
        exporter.unread !== null && kind !== 'print' ? (
          <span className="work-dash-export" data-d="guard" role="status">
            {exporter.unread}
          </span>
        ) : kind === 'csv' ? (
          <span className="work-dash-export" data-d="guard">
            {t('projects.dashboard.xd.guardNote')}
          </span>
        ) : null
      }
      footer={
        <>
          <WorkButton height="primary" onClick={onClose}>
            {t('common.cancel')}
          </WorkButton>
          <WorkButton tier="primary" height="primary" onClick={go}>
            {t(ACTION_WORD[kind])}
          </WorkButton>
        </>
      }
    >
      <div className="work-dash-export" data-d="body">
        <fieldset>
          <legend>{t('projects.dashboard.xd.format')}</legend>
          <div data-d="formats">
            {FORMATS.map((each) => (
              <OptionTile
                key={each.kind}
                name={formatName}
                value={each.kind}
                checked={kind === each.kind}
                onPick={() => {
                  setKind(each.kind);
                }}
                title={t(each.title)}
                {...(each.extension === undefined ? {} : { extension: each.extension })}
                line={t(each.line)}
              />
            ))}
          </div>
        </fieldset>
        {kind === 'csv' ? (
          <>
            <fieldset>
              <legend>{t('projects.dashboard.xd.separator')}</legend>
              <div data-d="row">
                {SEPARATORS.map((each) => (
                  <OptionTile
                    key={each.value}
                    name={separatorName}
                    value={each.value}
                    checked={separator === each.value}
                    onPick={() => {
                      setSeparator(each.value);
                    }}
                    title={t(each.title)}
                    line={t(each.line)}
                  />
                ))}
              </div>
              <p data-d="hint">
                <WorkGlyph name="calendar" size="xs" />
                <span>{t('projects.dashboard.xd.isoHint')}</span>
              </p>
            </fieldset>
            <fieldset>
              <legend>{t('projects.dashboard.xd.columns')}</legend>
              <div data-d="cols">
                {EXPORT_COLUMNS.map((column) => (
                  <Check
                    key={column}
                    checked={columns.includes(column)}
                    onToggle={(on) => {
                      setColumns(toggleColumn(columns, column, on));
                    }}
                  >
                    {t(COLUMN_WORD[column])}
                  </Check>
                ))}
              </div>
            </fieldset>
          </>
        ) : null}
        {kind === 'csv' || kind === 'md' ? (
          <fieldset>
            <legend>{t('projects.dashboard.xd.include')}</legend>
            <div data-d={dd('row', 'inc')}>
              <Check
                checked={include.done}
                onToggle={(done) => {
                  setInclude({ ...include, done });
                }}
              >
                {t('projects.dashboard.xd.include.done')}
              </Check>
              <Check
                checked={include.empty}
                onToggle={(empty) => {
                  setInclude({ ...include, empty });
                }}
              >
                {t('projects.dashboard.xd.include.empty')}
              </Check>
            </div>
          </fieldset>
        ) : null}
        <fieldset>
          <legend>{t('projects.dashboard.xd.preview')}</legend>
          {/* Focusable, so a keyboard can scroll a preview wider than the dialog. */}
          <div
            data-d="prev"
            role="region"
            aria-label={t('projects.dashboard.xd.preview')}
            tabIndex={0}
          >
            {kind === 'csv' ? (
              <table>
                <thead>
                  <tr data-d="meta">
                    <td colSpan={columns.length}>{sheet.meta.join(` ${separatorShown} `)}</td>
                  </tr>
                  <tr>
                    {columns.map((column) => (
                      <th key={column} scope="col">
                        {sheet.names[column]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, PREVIEW_ROWS).map((row, index) => (
                    <tr key={index}>
                      {columns.map((column) => (
                        <td key={column}>{asText(cellOf(row, column, sheet))}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : kind === 'md' ? (
              <pre>{firstLines(exporter.markdownOf(include), PREVIEW_MARKDOWN_LINES)}</pre>
            ) : kind === 'copy' ? (
              <pre>{firstLines(exporter.summary(), PREVIEW_SUMMARY_LINES)}</pre>
            ) : (
              <p>{t('projects.dashboard.xd.preview.print')}</p>
            )}
          </div>
        </fieldset>
      </div>
    </WorkDialog>
  );
};
