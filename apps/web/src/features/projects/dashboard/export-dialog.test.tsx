/**
 * The Overview's export dialog (approved design v1.6, spec §3), through what a person sees: it opens on the format asked for
 * with the focus there, the CSV choices go away for Markdown, a sheet never loses its last column, the preview names the filter,
 * a Turkish reader's file is split by semicolons, and Escape closes it and gives the focus back.
 */
import { afterEach, describe, expect, jest, spyOn, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { useState } from 'react';
import type { OverviewRow, ProjectEvent, ProjectEventPage } from '@purlay/types';
import { ContentPortsContext, type ContentPorts } from '../../content/content-ports';
import { browserHighlighter } from '../../content/highlight';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { ExportDialog } from './export-dialog';
import type { ExportFormat } from './export';
import { changesOf } from './changes';
import type { DashboardFilters, DashRow } from './model';
import type { RecordedWeek } from './recorded-week';
import { DashboardProvider, type DashboardContextValue, type TableScope } from './parts';
import { WorkToaster } from '../parts/work-toast';

installDom();

const TODAY = '2026-12-01';

const overviewRow = (given: Partial<OverviewRow>): OverviewRow => ({
  projectId: '0199155c-7301-7b7f-8c11-2a4d3f9e1b70',
  name: 'Yeni şube açılışı',
  leadId: IDS.alice,
  health: 'late',
  reason: { code: 'project_overdue', date: '2026-11-21' },
  stage: null,
  stageDueOn: null,
  dueOn: '2026-11-21',
  date: '2026-11-21',
  daysOver: 10,
  openItems: 5,
  overdueItems: 3,
  totalItems: 9,
  doneItems: 4,
  containerItems: 0,
  finishedAt: null,
  ...given,
});

const counts = (projectId: string): DashRow['counts'] => ({
  projectId,
  templateName: null,
  templateId: null,
  finished: [],
  created: [],
  due: [],
  noDue: 0,
  status: { todo: 0, doing: 0, review: 0 },
  overdue: [],
  stages: [],
  next: null,
  lateForStage: { count: 0, first: null },
});

const dashRow = (row: OverviewRow, given: Partial<DashRow['counts']> = {}): DashRow => ({
  row,
  counts: { ...counts(row.projectId), ...given },
});

/**
 * Five projects, one of each group: late ten days (a staged delivery), late since today with a stage due ahead, on track, no
 * work yet, and done today.
 */
const ROWS: readonly DashRow[] = [
  dashRow(overviewRow({}), { templateId: 'staged-delivery' }),
  dashRow(
    overviewRow({
      projectId: '0199155c-7303-7b7f-8c11-2a4d3f9e1b70',
      name: 'Depo taşıma',
      leadId: IDS.bob,
      reason: { code: 'project_overdue', date: '2026-11-30' },
      dueOn: '2026-11-30',
      date: '2026-11-30',
      daysOver: 1,
      overdueItems: 2,
    }),
    {
      stages: [
        {
          id: '0199155c-7311-7b7f-8c11-2a4d3f9e1b70',
          number: 1,
          title: 'Kurulum',
          dueOn: '2026-12-05',
          closedOn: null,
          tasks: 3,
          doneTasks: 1,
          openTasks: 2,
        },
      ],
    },
  ),
  dashRow(
    overviewRow({
      projectId: '0199155c-7302-7b7f-8c11-2a4d3f9e1b70',
      name: 'Website redesign',
      leadId: IDS.bob,
      health: 'on_track',
      reason: null,
      dueOn: null,
      date: null,
      daysOver: null,
      overdueItems: 0,
    }),
  ),
  dashRow(
    overviewRow({
      projectId: '0199155c-7304-7b7f-8c11-2a4d3f9e1b70',
      name: 'Yeni proje',
      leadId: IDS.bob,
      health: 'on_track',
      reason: null,
      dueOn: null,
      date: null,
      daysOver: null,
      openItems: 0,
      overdueItems: 0,
      totalItems: 0,
      doneItems: 0,
    }),
  ),
  dashRow(
    overviewRow({
      projectId: '0199155c-7305-7b7f-8c11-2a4d3f9e1b70',
      name: 'Eski site',
      leadId: IDS.bob,
      health: 'done',
      reason: { code: 'all_done' },
      dueOn: null,
      date: null,
      daysOver: null,
      openItems: 0,
      overdueItems: 0,
      totalItems: 5,
      doneItems: 5,
      finishedAt: '2026-12-01T08:00:00.000Z',
    }),
  ),
];

const NO_FILTER: DashboardFilters = { lead: null, type: null, health: null };

const nothing = (): void => undefined;

const NO_CHANGES: RecordedWeek = {
  changes: [],
  from: null,
  failed: false,
  loading: false,
  people: [],
};

/** A week recorded as `events` say, the projects named as the rows name them. */
const recorded = (
  rows: readonly DashRow[],
  events: readonly Partial<ProjectEvent>[],
): RecordedWeek => {
  const page: ProjectEventPage = {
    recordedSince: '2026-01-01T00:00:00.000Z',
    events: events.map((given, index) => ({
      id: `0199155c-e${String(index).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
      projectId: rows[0]?.row.projectId ?? '',
      occurredAt: '2026-12-01T09:00:00.000Z',
      kind: 'health_changed',
      fromHealth: 'on_track',
      toHealth: 'late',
      cause: 'project_overdue',
      subject: null,
      fromDate: null,
      toDate: null,
      actorId: null,
      ...given,
    })),
    projects: rows.map(({ row }) => ({
      id: row.projectId,
      name: row.name,
      key: 'KEY',
      leadId: row.leadId,
      templateName: null,
      archived: false,
    })),
    people: [],
    nextCursor: null,
  };
  return {
    changes: changesOf(
      page,
      { lead: null, type: null },
      () => null,
      (instant) => instant.slice(0, 10),
    ),
    from: null,
    failed: false,
    loading: false,
    people: [],
  };
};

/** The meeting's own words: a note and a tick, as the Weekly review keeps them on this device. */
interface Meeting {
  readonly review?: boolean;
  /** The week's recorded changes (D-375). */
  readonly week?: RecordedWeek;
  readonly notes?: Readonly<Record<string, string>>;
  readonly discussed?: ReadonlySet<string>;
  /** The Table's scope, when the export is the Table's (spec v1.7 §3). */
  readonly table?: TableScope;
  /** How the people are named, when a test needs a name of its own. */
  readonly nameOf?: (userId: string | null) => string;
}

const dashboard = (
  filters: DashboardFilters,
  rows: readonly DashRow[] = ROWS,
  {
    review = false,
    notes = {},
    discussed = new Set(),
    week = NO_CHANGES,
    table,
    nameOf = (userId: string | null): string => (userId === IDS.alice ? 'Ayşe Kaya' : 'Bob'),
  }: Meeting = {},
): DashboardContextValue => ({
  today: TODAY,
  since: '2026-11-24',
  filters,
  setHealth: nothing,
  anim: false,
  rows,
  nameOf,
  personOf: () => undefined,
  openProject: nothing,
  openItem: nothing,
  openDrill: nothing,
  spotlight: nothing,
  openTable: nothing,
  startReview: nothing,
  hide: nothing,
  copyLink: nothing,
  notes,
  discussed,
  setNote: nothing,
  toggleDiscussed: nothing,
  range: 14,
  spot: null,
  phone: false,
  printing: false,
  failed: false,
  retry: nothing,
  openExport: nothing,
  review,
  week,
  openChanges: () => undefined,
  table: table ?? null,
});

/** An opener and the dialog it opens, as the Overview's head has them. */
const Opener = ({ format }: { readonly format: ExportFormat }): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Export
      </button>
      {open ? (
        <ExportDialog
          format={format}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** The clipboard, recording what was put on it. */
const copied: string[] = [];
const PORTS: ContentPorts = {
  highlight: browserHighlighter,
  copy: (text) => {
    copied.push(text);
    return Promise.resolve();
  },
};

const open = async (
  format: ExportFormat,
  {
    filters = NO_FILTER,
    locale,
    ports = PORTS,
    rows = ROWS,
    meeting = {},
  }: {
    filters?: DashboardFilters;
    locale?: 'tr';
    ports?: ContentPorts;
    rows?: readonly DashRow[];
    meeting?: Meeting;
  } = {},
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(
    <ContentPortsContext.Provider value={ports}>
      <DashboardProvider value={dashboard(filters, rows, meeting)}>
        <Opener format={format} />
      </DashboardProvider>
      <WorkToaster />
    </ContentPortsContext.Provider>,
    locale === undefined ? {} : { locale },
  );
  const opener = view.getByRole('button', { name: 'Export' });
  opener.focus();
  fireEvent.click(opener);
  await settle();
  return view;
};

const dialogOf = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement =>
  view.getByRole('dialog', { name: /Export the overview|Genel bakışı dışa aktar/ });

describe('the export dialog', () => {
  test('opens on the format asked for, with the focus on it; Escape closes it and gives the focus back', async () => {
    const view = await open('md');
    const dialog = dialogOf(view);
    const markdown = within(dialog).getByRole('radio', { name: /Markdown/ });
    expect(markdown).toHaveProperty('checked', true);
    expectFocusOn(markdown);
    expect(within(dialog).getByRole('button', { name: 'Download .md' })).toBeTruthy();

    fireEvent.keyDown(markdown, { key: 'Escape' });
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'Export' }));
  });

  test('with its Close named by its tip, one Escape still closes it; the tip opens over the dialog', async () => {
    const view = await open('md');
    const close = within(dialogOf(view)).getByRole('button', { name: 'Close' });
    act(() => {
      close.focus();
    });
    await settle();
    const tip = document.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toBe('Close');
    // Its slip opens in the toast's layer, over the dialog's scrim, never under it.
    expect(tip?.closest('[class*="z-toast"]')).not.toBeNull();
    fireEvent.keyDown(close, { key: 'Escape' });
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
  });

  test('reads correctly to assistive technology, in every format', async () => {
    const view = await open('csv');
    await expectNoAxeViolations(dialogOf(view));
    fireEvent.click(within(dialogOf(view)).getByRole('radio', { name: /Markdown/ }));
    await settle();
    await expectNoAxeViolations(dialogOf(view));
  });

  test('the separator and the columns are for the spreadsheet: Markdown hides them, keeps Include', async () => {
    const view = await open('csv');
    const dialog = dialogOf(view);
    expect(within(dialog).getByRole('group', { name: 'Separator' })).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: 'Columns' })).toBeTruthy();
    expect(
      within(dialog).getByText('Cells that start with = + − @ are written as text.'),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('radio', { name: /Markdown/ }));
    await settle();
    expect(within(dialog).queryByRole('group', { name: 'Separator' })).toBeNull();
    expect(within(dialog).queryByRole('group', { name: 'Columns' })).toBeNull();
    expect(within(dialog).getByRole('group', { name: 'Include' })).toBeTruthy();
    expect(
      within(dialog).queryByText('Cells that start with = + − @ are written as text.'),
    ).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Download .md' })).toBeTruthy();
  });

  test('unchecking every column leaves Project checked', async () => {
    const view = await open('csv');
    const columns = within(within(dialogOf(view)).getByRole('group', { name: 'Columns' }));
    for (const box of columns.getAllByRole('checkbox')) {
      if ((box as HTMLInputElement).checked) fireEvent.click(box);
    }
    await settle();
    const checked = columns
      .getAllByRole('checkbox')
      .filter((box) => (box as HTMLInputElement).checked);
    expect(checked).toHaveLength(1);
    expect(columns.getByRole('checkbox', { name: 'Project' })).toHaveProperty('checked', true);
  });

  test('the subtitle and the preview’s first line name the filter', async () => {
    const view = await open('csv', { filters: { lead: IDS.alice, type: null, health: null } });
    const dialog = dialogOf(view);
    expect(dialog.textContent).toContain(
      'Filtered: Lead = Ayşe Kaya, 1 project. The file says so in its first line.',
    );
    const preview = within(dialog).getByRole('region', { name: 'Preview' });
    expect(
      within(preview).getByText('Purlay overview , 2026-12-01 , Filter: Lead = Ayşe Kaya'),
    ).toBeTruthy();
    // Numbers stay numbers in the preview too: the late project is ten days late.
    expect(
      within(preview)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toContain('-10');
  });

  test('no filter: every project, said so', async () => {
    const view = await open('csv');
    const preview = within(dialogOf(view)).getByRole('region', { name: 'Preview' });
    expect(
      within(preview).getByText('Purlay overview , 2026-12-01 , No filter: every project'),
    ).toBeTruthy();
  });

  test('a Type and a Health filter are named in the reader’s words', async () => {
    const view = await open('md', {
      filters: { lead: null, type: 'staged-delivery', health: 'late' },
    });
    expect(dialogOf(view).textContent).toContain(
      'Filtered: Type = Staged delivery, Health = Late, 1 project. The file says so in its first line.',
    );
  });

  test('from the Table the rows follow its order and its With overdue items, and the filter says so', async () => {
    const view = await open('csv', {
      meeting: {
        table: {
          order: ['0199155c-7303-7b7f-8c11-2a4d3f9e1b70', '0199155c-7301-7b7f-8c11-2a4d3f9e1b70'],
          overdue: true,
        },
      },
    });
    const dialog = dialogOf(view);
    expect(dialog.textContent).toContain(
      'Filtered: With overdue items, 2 projects. The file says so in its first line.',
    );
    const preview = within(dialog).getByRole('region', { name: 'Preview' });
    const firstCells = within(preview)
      .getAllByRole('row')
      // The file's first line, then the column names: the projects follow.
      .slice(2)
      .map((line) => line.querySelector('td')?.textContent);
    expect(firstCells).toEqual(['Depo taşıma', 'Yeni şube açılışı']);
  });

  test('a Turkish reader’s file is split by semicolons, and Proje sorumlusu is the lead’s column', async () => {
    const view = await open('csv', { locale: 'tr' });
    const dialog = dialogOf(view);
    expect(within(dialog).getByRole('radio', { name: /Noktalı virgül/ })).toHaveProperty(
      'checked',
      true,
    );
    const preview = within(dialog).getByRole('region', { name: 'Önizleme' });
    expect(
      within(preview).getByText('Purlay genel bakış ; 2026-12-01 ; Filtre yok: tüm projeler'),
    ).toBeTruthy();
    expect(within(preview).getByRole('columnheader', { name: 'Proje sorumlusu' })).toBeTruthy();
  });

  test('English defaults to the comma; the tab is shown as a tab mark', async () => {
    const view = await open('csv');
    const dialog = dialogOf(view);
    expect(within(dialog).getByRole('radio', { name: /Comma/ })).toHaveProperty('checked', true);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Tab/ }));
    await settle();
    expect(
      within(dialog).getByText('Purlay overview ⇥ 2026-12-01 ⇥ No filter: every project'),
    ).toBeTruthy();
  });

  describe('the action', () => {
    const created: Blob[] = [];
    const named: string[] = [];
    const restore: (() => void)[] = [];
    afterEach(() => {
      for (const undo of restore.splice(0)) undo();
      created.length = 0;
      named.length = 0;
      copied.length = 0;
    });
    // Caught once the DOM is there: it is registered before the first test, not when the file loads.
    const catchDownloads = (): void => {
      const objectUrl = spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
        if (blob instanceof Blob) created.push(blob);
        return 'blob:purlay.test/export';
      });
      const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        named.push(this.download);
      });
      restore.push(() => {
        objectUrl.mockRestore();
        click.mockRestore();
      });
    };
    /** Counts the prints; a test DOM may have no `print` of its own, so it is put back as it was. */
    const catchPrints = (): { readonly count: () => number } => {
      let printed = 0;
      const before = Object.getOwnPropertyDescriptor(window, 'print');
      Object.defineProperty(window, 'print', {
        configurable: true,
        writable: true,
        value: (): void => {
          printed += 1;
        },
      });
      restore.push(() => {
        if (before === undefined) Reflect.deleteProperty(window, 'print');
        else Object.defineProperty(window, 'print', before);
      });
      return { count: () => printed };
    };

    test('Download .csv makes the file the preview showed, named for today and the filter, and closes', async () => {
      catchDownloads();
      const view = await open('csv', {
        filters: { lead: IDS.alice, type: null, health: null },
        locale: 'tr',
      });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: '.csv indir' }));
      await settle();
      expect(view.queryByRole('dialog')).toBeNull();
      expect(named).toEqual(['purlay-genel-bakis-2026-12-01-filtreli.csv']);
      const text = await (created[0] ?? new Blob()).text();
      const lines = text.replace(/^\uFEFF/, '').split('\r\n');
      expect(text.startsWith('\uFEFF')).toBe(true);
      expect(lines[0]).toBe('Purlay genel bakış;2026-12-01;Filtre: Proje sorumlusu = Ayşe Kaya');
      expect(lines[1]).toBe('');
      expect(lines[2]?.split(';')[0]).toBe('Proje');
      expect(lines[3]).toContain(';-10;');
    });

    test('a week that could not be read, or is still being read, makes no file and no copy: the dialog and a toast say why (r5 F2)', async () => {
      catchDownloads();
      for (const [state, words] of [
        [{ failed: true, loading: false }, 'The week’s changes could not be read.'],
        [
          { failed: false, loading: true },
          'The week’s changes are still being read. Try again in a moment.',
        ],
      ] as const) {
        for (const [format, action] of [
          ['md', 'Download .md'],
          ['csv', 'Download .csv'],
          ['copy', 'Copy summary'],
        ] as const) {
          const view = await open(format, { meeting: { week: { ...NO_CHANGES, ...state } } });
          expect(within(dialogOf(view)).getByText(words)).toBeTruthy();
          fireEvent.click(within(dialogOf(view)).getByRole('button', { name: action }));
          await settle();
          expect(named).toEqual([]);
          expect(copied).toEqual([]);
          expect(view.getAllByText(words).length).toBeGreaterThan(0);
          view.unmount();
        }
      }
    });

    test('Download .md holds every project, what changed and what is due, and says so in a toast', async () => {
      catchDownloads();
      const week = recorded(ROWS, [
        { projectId: '0199155c-7303-7b7f-8c11-2a4d3f9e1b70' },
        {
          projectId: '0199155c-7305-7b7f-8c11-2a4d3f9e1b70',
          kind: 'finished',
          fromHealth: 'on_track',
          toHealth: 'done',
          cause: 'items_done',
        },
      ]);
      const view = await open('md', { meeting: { week } });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Download .md' }));
      await settle();
      expect(named).toEqual(['purlay-overview-2026-12-01.md']);
      const text = await (created[0] ?? new Blob()).text();
      expect(text).toContain('## Late: Yeni şube açılışı');
      expect(text).toContain('## On track: Website redesign');
      expect(text).toContain('## No work yet: Yeni proje');
      expect(text).toContain('## Done: Eski site');
      // Words the app wrote are written as they read: no escape shows in the file.
      expect(text).toContain('## Delivered in the last 7 days\n\n- Eski site: On time, 2026-12-01');
      expect(text).toContain('- Depo taşıma: became late (2026-12-01)');
      expect(text).toContain('- Eski site: finished (2026-12-01)');
      expect(text).toContain(
        '## Due in the next 14 days\n\n- 2026-12-05: Depo taşıma, stage Kurulum',
      );
      expect(view.getByText('Downloaded purlay-overview-2026-12-01.md')).toBeTruthy();
      expect(view.getByText('5 projects, late first.')).toBeTruthy();
    });

    test('a project finished and reopened in the week is not delivered in the file or the summary, as on screen', async () => {
      catchDownloads();
      const eski = '0199155c-7305-7b7f-8c11-2a4d3f9e1b70';
      const rows = ROWS.map((each) =>
        each.row.projectId === eski
          ? { ...each, row: { ...each.row, health: 'on_track' as const, finishedAt: null } }
          : each,
      );
      const week = recorded(rows, [
        {
          projectId: eski,
          occurredAt: '2026-12-01T10:00:00.000Z',
          kind: 'reopened',
          fromHealth: 'done',
          toHealth: 'on_track',
          cause: 'item_reopened',
        },
        {
          projectId: eski,
          kind: 'finished',
          fromHealth: 'on_track',
          toHealth: 'done',
          cause: 'items_done',
        },
      ]);
      const view = await open('md', { rows, meeting: { week } });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Download .md' }));
      await settle();
      const text = await (created[0] ?? new Blob()).text();
      expect(text).toContain('## Delivered in the last 7 days\n\nNone\n');
      expect(text).toContain('- Eski site: reopened (2026-12-01)');
    });

    test('a date moved names the item, who moved it and from and to when the line says; a name or a title is escaped', async () => {
      catchDownloads();
      const depo = '0199155c-7303-7b7f-8c11-2a4d3f9e1b70';
      const week = recorded(ROWS, [
        {
          projectId: depo,
          fromHealth: 'late',
          toHealth: 'on_track',
          cause: 'due_moved',
          subject: {
            id: depo,
            deleted: false,
            number: 3,
            key: 'KEY-3',
            title: 'Tadilat [a](javascript:1)',
          },
          fromDate: '2026-11-28',
          toDate: '2026-12-20',
          actorId: IDS.alice,
        },
        {
          projectId: depo,
          kind: 'due_moved',
          fromHealth: null,
          toHealth: null,
          cause: null,
          fromDate: '2026-12-14',
          toDate: '2026-12-21',
          actorId: IDS.alice,
        },
      ]);
      const view = await open('md', {
        meeting: { week, nameOf: (userId) => (userId === null ? '' : '![x](https://e.x)') },
      });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Download .md' }));
      await settle();
      const text = await (created[0] ?? new Blob()).text();
      expect(text).not.toContain('](https://e.x)');
      expect(text).not.toContain('](javascript');
      expect(text).toContain(
        '- Depo taşıma: back on track (2026-12-01). Due date of KEY-3 Tadilat \\[a\\]\\(javascript:1\\) moved 2026-11-28 → 2026-12-20, by \\!\\[x\\]\\(https\\://e.x\\)',
      );
      expect(text).toContain(
        '- Depo taşıma: due date moved 2026-12-14 → 2026-12-21 (\\!\\[x\\]\\(https\\://e.x\\)), 2026-12-01',
      );
    });

    test('a deleted item’s moved date is that item’s, named by its key alone, never the project’s, in the .md and the .csv (r4 F3, r5 F4)', async () => {
      const depo = '0199155c-7303-7b7f-8c11-2a4d3f9e1b70';
      const lines: readonly Partial<ProjectEvent>[] = [
        {
          projectId: depo,
          fromHealth: 'at_risk',
          toHealth: 'on_track',
          cause: 'due_moved',
          subject: { id: depo, deleted: true, number: 1, key: 'KEY-1', title: null },
          fromDate: '2026-12-01',
          toDate: '2026-12-20',
          actorId: IDS.alice,
        },
        {
          projectId: depo,
          fromHealth: 'at_risk',
          toHealth: 'on_track',
          cause: 'due_moved',
          subject: { id: depo, deleted: true, number: null, key: null, title: null },
          fromDate: '2026-12-02',
          toDate: '2026-12-21',
          actorId: IDS.alice,
        },
        {
          projectId: depo,
          kind: 'stage_due_moved',
          fromHealth: null,
          toHealth: null,
          cause: null,
          subject: { id: depo, deleted: true, number: 2, key: 'KEY-2', title: null },
          fromDate: '2026-12-14',
          toDate: '2026-12-21',
          actorId: IDS.alice,
        },
      ];
      const nameOf = (userId: string | null): string => (userId === null ? '' : 'Ayşe');
      catchDownloads();
      const md = await open('md', { meeting: { week: recorded(ROWS, lines), nameOf } });
      fireEvent.click(within(dialogOf(md)).getByRole('button', { name: 'Download .md' }));
      await settle();
      const text = await (created[0] ?? new Blob()).text();
      expect(text).not.toContain('Its due date moved');
      expect(text).toContain(
        '- Depo taşıma: back on track (2026-12-01). Due date of KEY-1 (deleted) moved 2026-12-01 → 2026-12-20, by Ayşe',
      );
      expect(text).toContain(
        '- Depo taşıma: back on track (2026-12-01). Due date of a deleted item moved 2026-12-02 → 2026-12-21, by Ayşe',
      );
      expect(text).toContain(
        '- Depo taşıma: stage date moved, KEY-2 (deleted): 2026-12-14 → 2026-12-21 (Ayşe), 2026-12-01',
      );
      md.unmount();
      created.length = 0;
      const csv = await open('csv', { meeting: { week: recorded(ROWS, lines), nameOf } });
      fireEvent.click(within(dialogOf(csv)).getByRole('button', { name: 'Download .csv' }));
      await settle();
      const rows = (await (created[0] ?? new Blob()).text()).split('\r\n');
      expect(rows.join('\n')).not.toContain('Its due date moved');
      expect(rows).toContain(
        'Depo taşıma,"back on track (2026-12-01). Due date of KEY-1 (deleted) moved 2026-12-01 → 2026-12-20, by Ayşe"',
      );
    });

    test('a task’s moved date that changed no health is its own line in the .md, the .csv and the copy: who, which item, from and to (G1c)', async () => {
      const depo = '0199155c-7303-7b7f-8c11-2a4d3f9e1b70';
      const lines: readonly Partial<ProjectEvent>[] = [
        {
          projectId: depo,
          kind: 'item_due_moved',
          fromHealth: null,
          toHealth: null,
          cause: null,
          subject: { id: depo, deleted: false, number: 4, key: 'KEY-4', title: 'Boya' },
          fromDate: '2026-12-03',
          toDate: '2026-12-10',
          actorId: IDS.alice,
        },
        {
          projectId: depo,
          kind: 'item_due_moved',
          fromHealth: null,
          toHealth: null,
          cause: null,
          subject: { id: depo, deleted: true, number: null, key: null, title: null },
          fromDate: null,
          toDate: '2026-12-12',
          actorId: IDS.alice,
        },
      ];
      const nameOf = (userId: string | null): string => (userId === null ? '' : 'Ayşe');
      const named =
        'Depo taşıma: item date moved, KEY-4 Boya: 2026-12-03 → 2026-12-10 (Ayşe), 2026-12-01';
      const unnamed =
        'Depo taşıma: item date moved, a deleted item: none → 2026-12-12 (Ayşe), 2026-12-01';
      catchDownloads();
      const md = await open('md', { meeting: { week: recorded(ROWS, lines), nameOf } });
      fireEvent.click(within(dialogOf(md)).getByRole('button', { name: 'Download .md' }));
      await settle();
      const text = await (created[0] ?? new Blob()).text();
      expect(text).toContain(`- ${named}`);
      expect(text).toContain(`- ${unnamed}`);
      md.unmount();
      created.length = 0;
      const csv = await open('csv', { meeting: { week: recorded(ROWS, lines), nameOf } });
      fireEvent.click(within(dialogOf(csv)).getByRole('button', { name: 'Download .csv' }));
      await settle();
      const rows = (await (created[0] ?? new Blob()).text()).split('\r\n');
      expect(rows).toContain(
        'Depo taşıma,"item date moved, KEY-4 Boya: 2026-12-03 → 2026-12-10 (Ayşe), 2026-12-01"',
      );
      csv.unmount();
      copied.length = 0;
      const copy = await open('copy', { meeting: { week: recorded(ROWS, lines), nameOf } });
      fireEvent.click(within(dialogOf(copy)).getByRole('button', { name: 'Copy summary' }));
      await settle();
      expect(copied[0]).toContain(named);
      copy.unmount();
    });

    test('the spreadsheet says a week recorded in part under its first line, then what was delivered and what changed', async () => {
      catchDownloads();
      const week = {
        ...recorded(ROWS, [
          { projectId: '0199155c-7303-7b7f-8c11-2a4d3f9e1b70' },
          {
            projectId: '0199155c-7305-7b7f-8c11-2a4d3f9e1b70',
            kind: 'finished',
            fromHealth: 'on_track',
            toHealth: 'done',
            cause: 'items_done',
          },
        ]),
        from: '2026-11-30',
      } satisfies RecordedWeek;
      const view = await open('csv', { meeting: { week } });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Download .csv' }));
      await settle();
      const lines = (await (created[0] ?? new Blob()).text()).split('\r\n');
      expect(lines[1]).toBe(
        '"Recorded since Mon, Nov 30. Changes before that weren’t recorded, so this week is incomplete."',
      );
      const delivered = lines.indexOf('Delivered in the last 7 days');
      expect(delivered).toBeGreaterThan(3);
      expect(lines[delivered + 1]).toBe('Eski site,"On time, 2026-12-01"');
      const changed = lines.indexOf('"What changed, as recorded"');
      expect(changed).toBeGreaterThan(delivered);
      expect(lines.slice(changed + 1)).toContain(
        'Depo taşıma,became late (2026-12-01). Its due date passed',
      );
    });

    test('a project that became at risk is written so in What changed, never as finished', async () => {
      catchDownloads();
      const atRisk = dashRow(
        overviewRow({
          projectId: '0199155c-7306-7b7f-8c11-2a4d3f9e1b70',
          name: 'Kargo anlaşması',
          health: 'at_risk',
          reason: { code: 'items_overdue', count: 2, date: '2026-11-28', title: null },
          dueOn: null,
          date: null,
          daysOver: null,
        }),
      );
      const view = await open('md', {
        rows: [...ROWS, atRisk],
        meeting: {
          week: recorded(
            [atRisk],
            [
              {
                toHealth: 'at_risk',
                cause: 'item_overdue',
                occurredAt: '2026-11-29T00:05:00.000Z',
              },
            ],
          ),
        },
      });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Download .md' }));
      await settle();
      const text = await (created[0] ?? new Blob()).text();
      expect(text).toContain('- Kargo anlaşması: became at risk (2026-11-29)');
      expect(text).not.toContain('Kargo anlaşması: finished');
    });

    test('from the Weekly review the title is the review’s, in the file and in the summary', async () => {
      catchDownloads();
      const view = await open('md', { meeting: { review: true } });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Download .md' }));
      await settle();
      const text = await (created[0] ?? new Blob()).text();
      expect(text.split('\n')[0]).toBe('# Weekly review, Nov 24 to Dec 1');
      // Its file is named for what it holds too, in the reader's language.
      expect(named).toEqual(['purlay-weekly-review-2026-12-01.md']);
    });

    test('from the Weekly review a Turkish file is named for the review', async () => {
      catchDownloads();
      const view = await open('md', { locale: 'tr', meeting: { review: true } });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: '.md indir' }));
      await settle();
      expect(named).toEqual(['purlay-haftalik-degerlendirme-2026-12-01.md']);
    });

    test('from the Weekly review the spreadsheet keeps the meeting note and Discussed, in Turkish too', async () => {
      catchDownloads();
      const depo = '0199155c-7303-7b7f-8c11-2a4d3f9e1b70';
      const view = await open('csv', {
        locale: 'tr',
        meeting: {
          review: true,
          notes: { [depo]: 'Karar: kurulum 12 Ara’ya kayar; Çağla üstleniyor' },
          discussed: new Set([depo]),
        },
      });
      const columns = within(within(dialogOf(view)).getByRole('group', { name: 'Sütunlar' }));
      expect(columns.getByRole('checkbox', { name: 'Toplantı notu' })).toHaveProperty(
        'checked',
        true,
      );
      expect(columns.getByRole('checkbox', { name: 'Konuşuldu' })).toHaveProperty('checked', true);
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: '.csv indir' }));
      await settle();
      const lines = (await (created[0] ?? new Blob()).text()).split('\r\n');
      expect(lines[2]?.split(';').slice(-2)).toEqual(['Toplantı notu', 'Konuşuldu']);
      const depoLine = lines.find((each) => each.startsWith('Depo taşıma;')) ?? '';
      expect(depoLine).toContain('"Karar: kurulum 12 Ara’ya kayar; Çağla üstleniyor";evet');
    });

    test('from the Overview a note or a tick turns those columns on; with neither they start off', async () => {
      const depo = '0199155c-7303-7b7f-8c11-2a4d3f9e1b70';
      const noted = await open('csv', { meeting: { discussed: new Set([depo]) } });
      const boxes = within(within(dialogOf(noted)).getByRole('group', { name: 'Columns' }));
      expect(boxes.getByRole('checkbox', { name: 'Meeting note' })).toHaveProperty('checked', true);
      expect(boxes.getByRole('checkbox', { name: 'Discussed' })).toHaveProperty('checked', true);
      noted.unmount();
      const plain = await open('csv');
      const none = within(within(dialogOf(plain)).getByRole('group', { name: 'Columns' }));
      expect(none.getByRole('checkbox', { name: 'Meeting note' })).toHaveProperty('checked', false);
      expect(none.getByRole('checkbox', { name: 'Discussed' })).toHaveProperty('checked', false);
    });

    test('done projects and projects with no work yet can be left out: the count and the file follow', async () => {
      catchDownloads();
      const view = await open('md');
      const dialog = dialogOf(view);
      expect(dialog.textContent).toContain('Every project, 5 rows in meeting order: late first.');
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Done projects' }));
      await settle();
      expect(dialog.textContent).toContain('Every project, 4 rows in meeting order: late first.');
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Projects with no work yet' }));
      await settle();
      expect(dialog.textContent).toContain('Every project, 3 rows in meeting order: late first.');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Download .md' }));
      await settle();
      const text = await (created[0] ?? new Blob()).text();
      expect(text).not.toContain('## Done: Eski site');
      expect(text).not.toContain('## No work yet: Yeni proje');
      expect(text).toContain('## Late: Depo taşıma');
    });

    test('a download the browser refuses says so, and points to the other ways', async () => {
      const objectUrl = spyOn(URL, 'createObjectURL').mockImplementation(() => {
        throw new Error('blocked');
      });
      restore.push(() => {
        objectUrl.mockRestore();
      });
      const view = await open('csv');
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Download .csv' }));
      await settle();
      expect(view.getByText('Couldn’t download: the browser blocked it')).toBeTruthy();
      expect(view.getByText('Copy the summary or print instead.')).toBeTruthy();
    });

    test('Copy summary puts the title and the summary line first, then what needs a decision', async () => {
      const view = await open('copy');
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Copy summary' }));
      await settle();
      const [first, line] = (copied[0] ?? '').split('\n');
      // Made from the Overview, it is the overview's summary: only the Weekly review's is titled so.
      expect(first).toBe('Purlay overview, Nov 24 to Dec 1');
      expect(line).toBe(
        '2 late, 0 at risk, 1 on track, 1 with no work yet, 1 done this month. 0 items finished, 5 items overdue.',
      );
      expect(copied[0]).toContain('LATE  Yeni şube açılışı  (Ayşe Kaya)');
      expect(copied[0]).toContain('LATE  Depo taşıma  (Bob)');
      expect(copied[0]).not.toContain('Website redesign');
      expect(view.getByText('Copied the summary')).toBeTruthy();
      expect(view.getByText('Every count, then the 2 projects that need a decision.')).toBeTruthy();
    });

    test('a clipboard the browser refuses says so', async () => {
      const view = await open('copy', {
        ports: { highlight: browserHighlighter, copy: () => Promise.reject(new Error('denied')) },
      });
      fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Copy summary' }));
      await settle();
      expect(view.getByText('Couldn’t copy: the browser blocked the clipboard')).toBeTruthy();
      expect(view.getByText('Download it as Markdown instead.')).toBeTruthy();
    });

    /**
     * The print's wait on a clock of the test's own, from the press on (`open` waits on real time, so it comes first).
     * On the real clock a "not yet" was a race: a slow run let the 16 ms wait of an unset token pass inside `settle` (#1739).
     * Whatever was set on it runs before the real clock is back, failed or not: a timer left on it never runs, and the
     * focus scope a closing dialog clears on one (Radix, after 0 ms) would stay behind and hang the next test's dialog.
     */
    const onItsOwnClock = async (
      steps: (tick: (ms: number) => Promise<void>) => Promise<void>,
    ): Promise<void> => {
      jest.useFakeTimers();
      try {
        await steps(async (ms) => {
          await act(async () => {
            jest.advanceTimersByTime(ms);
            await Promise.resolve();
          });
        });
      } finally {
        act(() => {
          jest.runOnlyPendingTimers();
        });
        jest.useRealTimers();
      }
    };
    /** The exit token as the stylesheet would set it, taken away after the test. */
    const exitLasts = (duration: string): void => {
      const root = document.documentElement.style;
      root.setProperty('--duration-exit', duration);
      restore.push(() => {
        root.removeProperty('--duration-exit');
      });
    };

    test('Print closes the dialog first, then prints', async () => {
      exitLasts('200ms');
      const prints = catchPrints();
      const view = await open('print');
      const dialog = dialogOf(view);
      expect(within(dialog).queryByRole('group', { name: 'Include' })).toBeNull();
      await onItsOwnClock(async (tick) => {
        fireEvent.click(within(dialog).getByRole('button', { name: 'Print' }));
        expect(view.queryByRole('dialog')).toBeNull();
        expect(prints.count()).toBe(0);
        await tick(216);
        expect(prints.count()).toBe(1);
      });
    });

    test('Print waits as long as the dialog takes to leave, which is the exit token’s length, and a frame', async () => {
      exitLasts('400ms');
      const prints = catchPrints();
      const view = await open('print');
      await onItsOwnClock(async (tick) => {
        fireEvent.click(within(dialogOf(view)).getByRole('button', { name: 'Print' }));
        await tick(415);
        expect(prints.count()).toBe(0);
        await tick(1);
        expect(prints.count()).toBe(1);
      });
    });
  });
});
