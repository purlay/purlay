/**
 * The New project dialog as the approved design draws it (2026-11-30): the templates as cards, the staged one chosen; a key
 * made from the name until the person writes their own; Create waiting for a valid name, key and dates; and what is made
 * sent whole.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import {
  PROJECT_NAME_MAX,
  projectKeyFrom,
  type CreateProjectRequest,
  type MeResponse,
  type OverviewRow,
  type ProjectDetail,
} from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { ApiError } from '../../data/errors';
import type { Api } from '../../data/api';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { typeDay } from '../../testing/date';
import { dayWithYear } from './health-words';
import { monthsAfter } from './new-project-form';
import { settleHold } from './testing/settle-hold';
import { person } from '../../testing/user';
import { holdDay } from '../../testing/hold-day';
import { personLeft } from '../../lib/page-person';

installDom();
// A project starts today, and days typed below must come after its start.
holdDay('2026-11-12');
// What a test typed and did not send waits for the page's life: the next one starts with nobody's.
afterEach(personLeft);

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** The project the server answers for what was asked. */
const aProjectDetail = (input: CreateProjectRequest): ProjectDetail => ({
  id: input.id ?? '',
  name: input.name,
  key: input.key ?? 'IS',
  description: '',
  leadId: input.leadId ?? null,
  startsOn: input.startsOn ?? null,
  dueOn: input.dueOn ?? null,
  archivedAt: null,
  templateName: null,
  createdBy: aSession().user.id,
  createdAt: '2026-12-29T08:00:00.000Z',
  updatedAt: '2026-12-29T08:00:00.000Z',
  types: [],
  statuses: [],
  itemCounts: { total: 0, open: 0, done: 0, finishedAt: null },
  people: [],
  formerPeople: [],
  fieldCount: 0,
});

const open = async (
  asked: CreateProjectRequest[] = [],
  refusal: Error | ProjectDetail | Promise<ProjectDetail> = new Error('stop here'),
  locale: 'en' | 'tr' = 'en',
  guest = false,
  takenKeys: readonly string[] = [],
  over: Partial<Api> = {},
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  // The route's screen and the dialog are chunks of their own: read before the render, so a cold run (CI's, every file a fresh
  // transpile) does not find the dialog still loading when the test looks for it (#1810, as #1707 for the project screen).
  await Promise.all([import('./no-project-screen'), import('./new-project-dialog')]);
  const session = aSession();
  const api: Api = aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({
        ...session,
        modules: ['chat', 'projects'],
        ...(guest
          ? {
              memberships: session.memberships.map((membership) => ({
                ...membership,
                role: 'member' as const,
                access: {
                  kind: 'guest' as const,
                  historySince: '2026-11-01T08:00:00.000Z',
                  expiresAt: null,
                },
              })),
            }
          : {}),
      }),
    projectOverview: () =>
      Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0, takenKeys: [...takenKeys] }),
    projects: () => Promise.resolve({ data: [], nextCursor: null }),
    createProject: (_workspace, input) => {
      asked.push(input);
      if (refusal instanceof Error) return Promise.reject(refusal);
      return Promise.resolve(refusal).then((answer) => ({
        answer: { ...aProjectDetail(input), ...answer },
        made: true,
      }));
    },
    ...over,
  });
  const view = await renderApp(<Outlet />, { path: '/w/acme/projects/new', api, locale });
  await settle();
  return view;
};

const dialogOf = (view: Awaited<ReturnType<typeof open>>): HTMLElement =>
  view.getByRole('dialog', { name: 'New project' });

describe('the New project dialog, left with something typed in it (#2483)', () => {
  const field = (view: Awaited<ReturnType<typeof open>>, name: string): HTMLInputElement =>
    within(dialogOf(view)).getByLabelText<HTMLInputElement>(name);
  const fill = async (view: Awaited<ReturnType<typeof open>>): Promise<void> => {
    await person().click(within(dialogOf(view)).getByRole('radio', { name: /Software team/ }));
    fireEvent.change(field(view, 'Name'), { target: { value: 'Iğdır şubesi' } });
    fireEvent.change(field(view, 'Key'), { target: { value: 'IGD' } });
  };

  test('opens again with it and says so; the lead, who is given a right, is chosen again', async () => {
    const first = await open();
    await fill(first);
    const lead = (view: typeof first): HTMLElement =>
      within(dialogOf(view)).getByRole('button', { name: /^Lead: / });
    await person().click(lead(first));
    await person().click(await first.findByRole('menuitemradio', { name: 'No lead' }));
    expect(lead(first).textContent).toContain('No lead');
    fireEvent.keyDown(field(first, 'Name'), { key: 'Escape' });
    await settle();
    expect(first.queryByRole('dialog')).toBeNull();
    first.unmount();

    const again = await open();
    expect([field(again, 'Name').value, field(again, 'Key').value]).toEqual([
      'Iğdır şubesi',
      'IGD',
    ]);
    const template = within(dialogOf(again)).getByRole('radio', { name: /Software team/ });
    expect(template.getAttribute('aria-checked')).toBe('true');
    expect(
      within(dialogOf(again)).getByText('The draft you closed is back. Choose again: Lead'),
    ).toBeDefined();
    expect(lead(again).textContent).not.toContain('No lead');
    await person().click(lead(again));
    await person().click(await again.findByRole('menuitemradio', { name: 'No lead' }));
    expect(within(dialogOf(again)).getByText('The draft you closed is back')).toBeDefined();
    await person().click(within(dialogOf(again)).getByRole('button', { name: 'Clear' }));
    expect(field(again, 'Name').value).toBe('');
    expectFocusOn(field(again, 'Name'));
    again.unmount();
  });

  test('the line that it is back stands before the templates, and Clear lets go what was said of the words too', async () => {
    const first = await open();
    await fill(first);
    first.unmount();

    const again = await open();
    const dialog = within(dialogOf(again));
    const line = dialog.getByText('The draft you closed is back');
    const templates = dialog.getByRole('radiogroup', { name: 'Template' });
    expectFocusOn(dialog.getByRole('radio', { name: /Staged delivery/ }));
    // On a phone what stands under the four templates is under the window's edge.
    expect(line.compareDocumentPosition(templates)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(dialog.getByText(/^The project was not made\./)).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Clear' }));
    expect(dialog.queryAllByText(/^The project was not made\./).length).toBe(0);
    expect(field(again, 'Name').getAttribute('aria-invalid')).toBeNull();
    again.unmount();
  });

  test('holds nothing after Cancel, nor once the project is made', async () => {
    const cancelled = await open();
    await fill(cancelled);
    await person().click(within(dialogOf(cancelled)).getByRole('button', { name: 'Cancel' }));
    cancelled.unmount();
    let answer: (project: ProjectDetail) => void = () => undefined;
    const made = await open(
      [],
      new Promise<ProjectDetail>((resolve) => {
        answer = resolve;
      }),
    );
    expect(field(made, 'Name').value).toBe('');
    await fill(made);
    await person().click(within(dialogOf(made)).getByRole('button', { name: 'Create project' }));
    answer({ id: '0197a2c0-0000-7000-8000-000000000901' } as ProjectDetail);
    await settle();
    // What was made is in sight until the dialog goes.
    expect(field(made, 'Name').value).toBe('Iğdır şubesi');
    made.unmount();
    const next = await open();
    expect(field(next, 'Name').value).toBe('');
    next.unmount();
  });
});

describe('a project sent whose answer has not come (#2830)', () => {
  const LOST = new ApiError(0, 'NETWORK', 'Lost.');
  type Dialog = Awaited<ReturnType<typeof open>>;

  /** A server that makes a project once for an id, and answers the one it made after; the first answers are lost. */
  const aServer = (
    lost: number,
  ): {
    readonly asked: CreateProjectRequest[];
    readonly made: ReadonlyMap<string, ProjectDetail>;
    readonly over: Partial<Api>;
  } => {
    const asked: CreateProjectRequest[] = [];
    const made = new Map<string, ProjectDetail>();
    const over: Partial<Api> = {
      createProject: (_workspace, input) => {
        asked.push(input);
        const id = input.id ?? '';
        const before = made.get(id);
        const project = before ?? aProjectDetail(input);
        made.set(id, project);
        return asked.length <= lost
          ? Promise.reject(LOST)
          : Promise.resolve({ answer: project, made: before === undefined });
      },
    };
    return { asked, made, over };
  };
  const opened = (over: Partial<Api>, takenKeys: readonly string[] = []): Promise<Dialog> =>
    open([], undefined, 'en', false, takenKeys, over);
  const field = (view: Dialog, name: string): HTMLInputElement =>
    within(dialogOf(view)).getByLabelText<HTMLInputElement>(name);
  const write = (view: Dialog, name: string, value: string): void => {
    fireEvent.change(field(view, name), { target: { value } });
  };
  const create = async (view: Dialog): Promise<void> => {
    await person().click(within(dialogOf(view)).getByRole('button', { name: 'Create project' }));
    await settle();
  };
  const leaveIt = async (view: Dialog): Promise<void> => {
    fireEvent.keyDown(field(view, 'Name'), { key: 'Escape' });
    await settle();
    view.unmount();
  };

  test('pressed again, in the form or in one opened again, it is asked for under the same id and is no draft once made', async () => {
    const { asked, made, over } = aServer(2);
    const first = await opened(over);
    write(first, 'Name', 'Iğdır şubesi');
    await create(first);
    await create(first);
    await leaveIt(first);
    const again = await opened(over);
    expect(field(again, 'Name').value).toBe('Iğdır şubesi');
    await create(again);
    expect(asked).toHaveLength(3);
    expect(new Set(asked.map(({ id }) => id)).size).toBe(1);
    expect(made.size).toBe(1);
    expect(again.getByText('“Iğdır şubesi” had been made already')).toBeDefined();
    expect(again.getByText('It is as you first asked.')).toBeDefined();
    again.unmount();
    const next = await opened(over);
    expect(field(next, 'Name').value).toBe('');
    write(next, 'Name', 'Kars şubesi');
    await create(next);
    expect(made.size).toBe(2);
    next.unmount();
  });

  test('left while it is on its way and pressed again, both go under one id', async () => {
    const asked: CreateProjectRequest[] = [];
    let answer: () => void = () => undefined;
    const over: Partial<Api> = {
      createProject: (_workspace, input) => {
        asked.push(input);
        return new Promise((resolve) => {
          const before = answer;
          answer = (): void => {
            before();
            resolve({ answer: aProjectDetail(input), made: asked.length === 1 });
          };
        });
      },
    };
    const first = await opened(over);
    write(first, 'Name', 'Iğdır şubesi');
    await create(first);
    await leaveIt(first);
    const again = await opened(over);
    await create(again);
    expect(asked.map(({ id }) => id)).toEqual([asked[0]?.id, asked[0]?.id]);
    answer();
    await settle();
    again.unmount();
    const next = await opened(over);
    expect(field(next, 'Name').value).toBe('');
    next.unmount();
  });

  test('named otherwise since, it says what was made, and the new name is the next one’s under an id of its own', async () => {
    const { asked, over } = aServer(1);
    const view = await opened(over);
    write(view, 'Name', 'Iğdır şubesi');
    await create(view);
    write(view, 'Name', 'Van şubesi');
    await create(view);
    expect(view.getByText('“Iğdır şubesi” had been made already')).toBeDefined();
    expect(view.getByText(/What you changed since is kept in New project/)).toBeDefined();
    view.unmount();
    const next = await opened(over);
    expect(field(next, 'Name').value).toBe('Van şubesi');
    await create(next);
    expect(asked[2]).toMatchObject({ name: 'Van şubesi' });
    expect(asked[2]?.id).not.toBe(asked[0]?.id);
    next.unmount();
  });

  test('made now, it is Created whatever the server made of the name, the days and the lead, and no draft is left', async () => {
    const view = await opened({
      createProject: (_workspace, input) =>
        Promise.resolve({
          answer: {
            ...aProjectDetail(input),
            name: input.name.normalize('NFC').replaceAll(/\s+/g, ' '),
            leadId: null,
            dueOn: '2027-05-01',
          },
          made: true,
        }),
    });
    write(view, 'Name', 'İstanbul  çöp'.normalize('NFD'));
    await create(view);
    expect(view.getByText('Created İstanbul çöp')).toBeDefined();
    expect(view.queryByText(/had been made already/)).toBeNull();
    view.unmount();
    const next = await opened({});
    expect(field(next, 'Name').value).toBe('');
    next.unmount();
  });

  test('led by another since, it says it is as first asked, and keeps no draft for a choice alone', async () => {
    const { over } = aServer(1);
    const view = await opened(over);
    write(view, 'Name', 'Iğdır şubesi');
    await create(view);
    await person().click(within(dialogOf(view)).getByRole('button', { name: /^Lead: / }));
    await person().click(await view.findByRole('menuitemradio', { name: 'No lead' }));
    await create(view);
    expect(view.getByText('“Iğdır şubesi” had been made already')).toBeDefined();
    expect(view.getByText('It is as you first asked.')).toBeDefined();
    view.unmount();
    const next = await opened(over);
    expect(field(next, 'Name').value).toBe('');
    next.unmount();
  });

  test('a key of its own that it holds itself does not hold Create back; one another project holds does', async () => {
    const { asked, over } = aServer(1);
    const first = await opened(over);
    write(first, 'Name', 'Iğdır şubesi');
    write(first, 'Key', 'IGD');
    await create(first);
    await leaveIt(first);
    const rowOf = (projectId: string): OverviewRow => ({
      projectId,
      name: 'Iğdır şubesi',
      leadId: null,
      health: 'on_track',
      reason: null,
      stage: null,
      stageDueOn: null,
      dueOn: null,
      date: null,
      daysOver: null,
      openItems: 0,
      overdueItems: 0,
      totalItems: 0,
      doneItems: 0,
      containerItems: 0,
      finishedAt: null,
    });
    const holding = (projectId: string): Partial<Api> => ({
      ...over,
      projectOverview: () =>
        Promise.resolve({
          rows: [rowOf(projectId)],
          noProjectCount: 0,
          myOpenCount: 0,
          takenKeys: ['IGD'],
        }),
    });
    const others = await opened(holding('0197a2c0-0000-7000-8000-000000000901'));
    await create(others);
    expect(asked).toHaveLength(1);
    await leaveIt(others);
    const its = await opened(holding(asked[0]?.id ?? ''));
    await create(its);
    expect(asked).toHaveLength(2);
    expect(its.getByText('“Iğdır şubesi” had been made already')).toBeDefined();
    its.unmount();
  });
});

describe('the New project dialog', () => {
  test('Create project shows it is working without dropping the focus, and a second press asks once (buttons v1)', async () => {
    const asked: CreateProjectRequest[] = [];
    const view = await open(asked, new Promise<ProjectDetail>(() => undefined));
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis taşıma');
    const create = dialog.getByRole('button', { name: 'Create project' });
    await person().click(create);
    await person().click(create);
    await settle();
    expect(asked).toHaveLength(1);
    expect(create.getAttribute('aria-busy')).toBe('true');
    expect(create.getAttribute('aria-disabled')).toBe('true');
    expect(create.hasAttribute('disabled')).toBe(false);
    expectFocusOn(create);
  });

  test('a refused Create project says Try again on itself and, politely, that nothing was made', async () => {
    const view = await open([], new Error('stop here'));
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis taşıma');
    const create = dialog.getByRole('button', { name: 'Create project' });
    await person().click(create);
    await settle();
    expect(create.dataset['phase']).toBe('failed');
    expect(dialog.getByText('Not created. Try again.')).toBeDefined();
  });

  test('a guest, who only reads projects, is offered no New project and told why at its address', async () => {
    const view = await open([], new Error('stop here'), 'en', true);
    const dialog = within(dialogOf(view));
    expect(
      dialog.getByText(
        'Guests can see projects but can’t create them. Ask a member of the workspace to create one.',
      ),
    ).toBeDefined();
    expect(dialog.queryByRole('button', { name: 'Create project' })).toBeNull();
    expect(dialog.queryByRole('textbox')).toBeNull();
    await person().click(dialog.getByRole('button', { name: 'Back to projects' }));
    await settle();
    expect(view.queryByRole('dialog', { name: 'New project' })).toBeNull();
    // The Overview it closes to offers no New project either.
    expect(view.queryByRole('link', { name: 'New project' })).toBeNull();
  });

  test('offers the templates as cards, the staged one chosen, and says what each makes', async () => {
    const view = await open();
    const dialog = within(dialogOf(view));
    const cards = dialog.getAllByRole('radio');
    expect(cards.map((card) => card.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ]);
    expect(dialog.getByText(/^Creates 5 stages:/)).toBeDefined();
    expect(dialog.getByText('Handover')).toBeDefined();
    await person().click(cards[1] ?? document.body);
    expect(dialog.getByText(/^Creates 6 statuses:/)).toBeDefined();
    await person().click(cards[2] ?? document.body);
    expect(dialog.getByText('Creates an empty list with To do and Done.')).toBeDefined();
    await person().click(cards[3] ?? document.body);
    expect(cards[3]?.textContent).toContain('Blank');
    expect(cards[3]?.textContent).toContain('Four statuses and nothing else.');
    expect(
      dialog.getByText('Creates an empty project with To do, In progress, In review and Done.'),
    ).toBeDefined();
    await expectNoAxeViolations(dialogOf(view));
  });

  test('four cards to a row, two by two on a narrower screen (design §6.33)', async () => {
    const view = await open();
    const group = within(dialogOf(view)).getByRole('radiogroup');
    expect(group.className).toContain('grid-cols-4');
    expect(group.className).toContain('max-laptop:grid-cols-2');
    for (const card of within(group).getAllByRole('radio'))
      expect(card.className).not.toContain('col-span');
  });

  test('Blank is sent as its key', async () => {
    const asked: CreateProjectRequest[] = [];
    const view = await open(asked);
    const dialog = within(dialogOf(view));
    await person().click(dialog.getByRole('radio', { name: /Blank/ }));
    await person().type(dialog.getByLabelText('Name'), 'Boş başlangıç');
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(asked[0]).toMatchObject({ templateId: 'blank', name: 'Boş başlangıç' });
  });

  test('makes the key from the name until one is written, and waits for a valid name, key and dates', async () => {
    const view = await open();
    const dialog = within(dialogOf(view));
    const create = dialog.getByRole('button', { name: 'Create project' });
    expect(create.hasAttribute('disabled')).toBe(true);
    await person().type(dialog.getByLabelText('Name'), 'Yeni şube açılışı');
    const key = dialog.getByLabelText<HTMLInputElement>('Key');
    expect(key.value).toBe(projectKeyFrom('Yeni şube açılışı'));
    expect(create.hasAttribute('disabled')).toBe(false);
    await person().clear(key);
    await person().type(key, 'iz');
    expect(key.value).toBe('IZ');
    await person().type(dialog.getByLabelText('Name'), ' İzmir');
    // Written by the person, the key no longer follows the name.
    expect(key.value).toBe('IZ');
    await person().type(key, '!');
    expect(
      dialog.getByText('A key is 2 to 10 capital letters or digits, a letter first.'),
    ).toBeDefined();
    expect(create.hasAttribute('disabled')).toBe(true);
    await person().clear(key);
    await person().type(key, 'IZM');
    expect(create.hasAttribute('disabled')).toBe(false);
  });

  test('a due date before the start is refused in its picker with the reason, typed day first; the dates stay as they were', async () => {
    const asked: CreateProjectRequest[] = [];
    const view = await open(asked);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Yeni şube açılışı');
    await typeDay(dialog, 'Start', '10.12.2026');
    expect(dialog.getByRole('button', { name: /^Start: / }).textContent).toBe('Dec 10, 2026');
    const picker = await typeDay(dialog, 'Due', '1.12.2026');
    expect(within(picker).getByRole('alert').textContent).toBe(
      'Read as Tuesday, December 1, 2026. The start can’t be after the due date.',
    );
    expect(within(picker).getByRole('textbox', { name: 'Due' }).getAttribute('aria-invalid')).toBe(
      'true',
    );
    await expectNoAxeViolations(picker);
    await person().keyboard('{Escape}');
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(asked[0]).toMatchObject({ startsOn: '2026-12-10' });
    expect(asked[0]?.dueOn).not.toBe('2026-12-01');
  });

  test('in Turkish a day is typed with its month named and shown as Turkish writes it, with its year', async () => {
    const asked: CreateProjectRequest[] = [];
    const view = await open(asked, new Error('stop here'), 'tr');
    const dialog = within(view.getByRole('dialog'));
    await typeDay(dialog, 'Başlangıç', '3 şubat 2027');
    expect(dialog.getByRole('button', { name: /^Başlangıç: / }).textContent).toBe('3 Şub 2027');
    await typeDay(dialog, 'Son tarih', '24.12.2027');
    expect(dialog.getByRole('button', { name: /^Son tarih: / }).textContent).toBe('24 Ara 2027');
  });

  test('says when Staged delivery’s stages would fall after the due date, and how many (G0c UX-H3)', async () => {
    const view = await open();
    const dialog = within(dialogOf(view));
    await typeDay(dialog, 'Start', '2.12.2026');
    await typeDay(dialog, 'Due', '15.2.2027');
    // Stages fall due 14, 42, 70, 84 and 98 days from the start: Feb 24 and Mar 10 pass Feb 15.
    expect(
      dialog.getByText(
        '2 stages would be due after the project’s due date, the last on Mar 10. Move the due date, or the stages’ dates once it is made.',
      ),
    ).toBeDefined();
    await typeDay(dialog, 'Due', '10.3.2027');
    expect(dialog.queryByText(/would be due after the project’s due date/)).toBeNull();
  });

  test('sends the template, the name and the lead; the key only when the person wrote it', async () => {
    const asked: CreateProjectRequest[] = [];
    const view = await open(asked);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis taşıma');
    // The key the dialog suggests is shown, not sent: the server makes one no other project holds.
    expect(dialog.getByLabelText<HTMLInputElement>('Key').value).toBe(
      projectKeyFrom('Ofis taşıma'),
    );
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ templateId: 'staged-delivery', name: 'Ofis taşıma' });
    expect(asked[0] !== undefined && 'key' in asked[0]).toBe(false);
    const key = dialog.getByLabelText('Key');
    await person().clear(key);
    await person().type(key, 'OFT');
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(asked[1]).toMatchObject({ name: 'Ofis taşıma', key: 'OFT' });
  });

  test('suggests a key no project holds, archived ones too, as the server would make it; a taken one typed is said at once', async () => {
    const base = projectKeyFrom('Ofis taşıma');
    const view = await open([], new Error('stop here'), 'en', false, [base, `${base}2`]);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis taşıma');
    expect(dialog.getByLabelText<HTMLInputElement>('Key').value).toBe(`${base}3`);
    const key = dialog.getByLabelText('Key');
    await person().clear(key);
    await person().type(key, base);
    expect(
      dialog.getByText('Another project of this workspace has this key: choose another.'),
    ).toBeDefined();
    expect(dialog.getByRole('button', { name: 'Create project' }).hasAttribute('disabled')).toBe(
      true,
    );
  });

  test('opens with today as the start and a due date four months on, both the person’s to change', async () => {
    const asked: CreateProjectRequest[] = [];
    const view = await open(asked);
    const dialog = within(dialogOf(view));
    const dueShown = dialog.getByRole('button', { name: /^Due: / }).textContent;
    await person().type(dialog.getByLabelText('Name'), 'Ofis taşıma');
    await typeDay(dialog, 'Due', '30.6.2027');
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    const start = asked[0]?.startsOn ?? '';
    expect(start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(asked[0]).toMatchObject({ dueOn: '2027-06-30' });
    // Each shown with its year, the due date first four months after the start.
    expect(dialog.getByRole('button', { name: /^Start: / }).textContent).toBe(
      dayWithYear('en', start),
    );
    expect(dueShown).toBe(dayWithYear('en', monthsAfter(start, 4)));
  });

  test('a key another project holds is said under the key, in the words of the screen’s language', async () => {
    const taken = new ApiError(400, 'VALIDATION_FAILED', 'Invalid request', {
      key: 'Another project of this workspace has this key: choose another.',
    });
    for (const [locale, words, create] of [
      ['en', 'Another project of this workspace has this key: choose another.', 'Create project'],
      [
        'tr',
        'Bu çalışma alanındaki başka bir projenin anahtarı bu: başka bir anahtar seçin.',
        'Projeyi oluştur',
      ],
    ] as const) {
      const view = await open([], taken, locale);
      const dialog = within(view.getByRole('dialog'));
      await person().type(dialog.getAllByRole('textbox')[0] ?? document.body, 'İzmir şubesi');
      const typed = dialog.getByDisplayValue(projectKeyFrom('İzmir şubesi'));
      await person().clear(typed);
      await person().type(typed, 'IZM');
      await person().click(dialog.getByRole('button', { name: create }));
      await settle();
      const said = dialog.getByText(words);
      const key = dialog.getByDisplayValue('IZM');
      expect(key.getAttribute('aria-invalid')).toBe('true');
      expect(key.getAttribute('aria-describedby')).toBe(said.id);
      view.unmount();
      // Refused, it waits to be put right: the next language starts with an empty form.
      personLeft();
    }
  });
});

describe('what the New project dialog is told and says', () => {
  test('a name too long, or holding what a name may not, is said as it is typed', async () => {
    const view = await open();
    const dialog = within(dialogOf(view));
    const name = dialog.getByLabelText('Name');
    await person().click(name);
    // The limit is reached by a paste, one event, and crossed by a key.
    await person().paste('a'.repeat(PROJECT_NAME_MAX));
    expect(dialog.queryByText(/^A name is at most/)).toBeNull();
    await person().keyboard('a');
    expect(
      dialog.getByText(
        `A name is at most ${String(PROJECT_NAME_MAX)} characters; this one has 121.`,
      ),
    ).toBeDefined();
    (name as HTMLInputElement).setSelectionRange(0, PROJECT_NAME_MAX + 1);
    await person().keyboard('{Backspace}');
    await person().type(name, 'Şube\u202eaçılışı');
    expect(dialog.getByRole('button', { name: 'Create project' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(name.getAttribute('aria-invalid')).toBe('true');
  });

  test('a key the server refuses for another reason is said as the rule a key follows', async () => {
    const refused = new ApiError(400, 'VALIDATION_FAILED', 'Invalid request', {
      key: 'must match pattern',
    });
    const view = await open([], refused);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis');
    const key = dialog.getByLabelText('Key');
    await person().clear(key);
    await person().type(key, 'OFX');
    // Enter in a field makes the project, as the footer's button does.
    await person().keyboard('{Enter}');
    await settle();
    expect(
      dialog.getByText('A key is 2 to 10 capital letters or digits, a letter first.'),
    ).toBeDefined();
  });

  test('a due date the server refuses is said under the due date', async () => {
    const refused = new ApiError(400, 'VALIDATION_FAILED', 'Invalid request', {
      dueOn: 'must be on or after the start',
    });
    const view = await open([], refused);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis');
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(dialog.getByLabelText('Due').getAttribute('aria-invalid')).toBe('true');
  });

  test('made with no lead, it opens the project', async () => {
    const asked: CreateProjectRequest[] = [];
    const made = { id: '0199155c-9700-7b7f-8c11-2a4d3f9e1b70' } as ProjectDetail;
    const view = await open(asked, made);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis');
    await person().click(dialog.getByRole('button', { name: /^Lead:/ }));
    await person().click(view.getByRole('menuitemradio', { name: 'No lead' }));
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    expect(asked[0]).toMatchObject({ name: 'Ofis', leadId: null });
    // Created shows for its hold before the dialog goes.
    await settleHold();
    expect(view.queryByRole('dialog', { name: 'New project' })).toBeNull();
  });
});

describe('a project made', () => {
  test('goes back to the Overview and says so: its name, its stages from the start to the due date, and Open', async () => {
    const asked: CreateProjectRequest[] = [];
    const made = { id: '0199155c-9700-7b7f-8c11-2a4d3f9e1b70', name: 'Ofis' } as ProjectDetail;
    const view = await open(asked, made);
    const dialog = within(dialogOf(view));
    await person().type(dialog.getByLabelText('Name'), 'Ofis');
    await typeDay(dialog, 'Start', '1.12.2026');
    await person().click(dialog.getByRole('button', { name: 'Create project' }));
    await settle();
    // Heard once: the toast says Created Ofis, and the button's polite line does not say Created besides.
    const heard = [...document.querySelectorAll('[role="status"], [aria-live]')].map((region) =>
      region.textContent.trim(),
    );
    expect(heard.some((said) => said.includes('Created Ofis'))).toBe(true);
    expect(heard.filter((said) => said === 'Created')).toEqual([]);
    await settleHold();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    // The Projects toasts outlive a screen: an earlier test's may still be there, and this one is the newest.
    const toast = (await view.findAllByText('Created Ofis')).at(-1)?.parentElement;
    expect(toast?.textContent).toContain('5 stages from Dec 1 to the due date');
    await person().click(view.getAllByRole('button', { name: 'Open' }).at(-1) ?? document.body);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${made.id}`);
  });
});

describe('a due date months after a start', () => {
  test('keeps the day, or the month’s last day when the month is shorter', () => {
    expect(monthsAfter('2026-12-01', 4)).toBe('2027-04-01');
    expect(monthsAfter('2026-10-31', 4)).toBe('2027-02-28');
    expect(monthsAfter('2027-10-31', 4)).toBe('2028-02-29');
    expect(monthsAfter('2026-08-15', 4)).toBe('2026-12-15');
  });
});
