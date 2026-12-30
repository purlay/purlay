/**
 * Edit project (design §6.10): its name, description, dates and lead saved together; a lead only the lead or an admin
 * changes; its types and statuses each edited as a list — renamed, reordered, added to, removed — and saved whole, a list
 * still in use refused on its own and put back; the dialog opened from a button gives the focus back to it when it closes.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { useState } from 'react';
import type {
  MeResponse,
  ProjectDetail,
  PutProjectStatusesRequest,
  PutProjectTypesRequest,
  UpdateProjectRequest,
} from '@purlay/types';
import { ApiError } from '../../data/errors';
import { pageIsFor, personLeft } from '../../lib/page-person';
import { expectNoAxeViolations } from '../../testing/axe';
import { typeDay } from '../../testing/date';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { ALICE, IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import EditProjectDialog from './edit-project-dialog';
import { settleHold } from './testing/settle-hold';

installDom();

// What was typed and not saved waits for the page's life: each test starts with nobody's.
beforeEach(() => {
  personLeft();
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const id = (n: number): string => `0199155c-${(0x9000 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;

const PROJECT: ProjectDetail = {
  id: id(700),
  name: 'Yeni şube açılışı',
  key: 'IZM',
  description: 'Alsancak şubesi',
  leadId: IDS.me,
  startsOn: '2026-11-01',
  dueOn: '2026-12-26',
  archivedAt: null,
  templateName: null,
  createdBy: null,
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-11-01T09:00:00.000Z',
  types: [
    { id: id(901), name: 'Görev', position: 0, glyph: 'task', contains: false },
    { id: id(900), name: 'Aşama', position: 1, glyph: 'stage', contains: true },
  ],
  statuses: [
    {
      id: id(800),
      name: 'Yapılacak',
      position: 0,
      category: 'open',
      tone: 'neutral',
      glyph: 'dashed',
      wipLimit: null,
      wipMode: 'soft',
    },
    {
      id: id(802),
      name: 'Bitti',
      position: 1,
      category: 'done',
      tone: 'green',
      glyph: 'check',
      wipLimit: null,
      wipMode: 'soft',
    },
  ],
  itemCounts: { total: 0, open: 0, done: 0, finishedAt: null },
};

interface Asked {
  readonly project: UpdateProjectRequest[];
  readonly types: PutProjectTypesRequest[];
  readonly statuses: PutProjectStatusesRequest[];
}

/** The dialog opened from a button, as the project's menu opens it, and taken away when it closes. */
const Opener = ({ project }: { readonly project: ProjectDetail }): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Edit
      </button>
      {open && (
        <EditProjectDialog
          project={project}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
};

const draw = async ({
  project = PROJECT,
  role = 'owner',
  updateProject,
  putProjectTypes,
  putProjectStatuses,
  readProject,
  saved = { now: project },
}: {
  readonly project?: ProjectDetail;
  readonly role?: 'owner' | 'member';
  readonly updateProject?: () => Promise<ProjectDetail>;
  readonly putProjectTypes?: () => Promise<ProjectDetail>;
  readonly putProjectStatuses?: () => Promise<ProjectDetail>;
  readonly readProject?: () => Promise<ProjectDetail>;
  /** The project as the server holds it: a test saves in it what somebody else saved. */
  readonly saved?: { now: ProjectDetail };
} = {}): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  asked: Asked;
  dialog: HTMLElement;
}> => {
  const asked: Asked = { project: [], types: [], statuses: [] };
  const session = aSession();
  const me: MeResponse = {
    ...session,
    modules: ['chat', 'projects'],
    memberships: session.memberships.map((membership) => ({ ...membership, role })),
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Opener project={project} />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({
        me: () => Promise.resolve(me),
        project: () => readProject?.() ?? Promise.resolve(saved.now),
        updateProject: (_workspace, _project, input) => {
          asked.project.push(input);
          if (updateProject !== undefined) return updateProject();
          saved.now = { ...saved.now, ...input };
          return Promise.resolve(saved.now);
        },
        putProjectTypes: (_workspace, _project, input) => {
          asked.types.push(input);
          if (putProjectTypes !== undefined) return putProjectTypes();
          saved.now = {
            ...saved.now,
            types: input.types.map((type, position) => ({
              ...type,
              id: type.id ?? id(950 + position),
              position,
            })),
          };
          return Promise.resolve(saved.now);
        },
        putProjectStatuses: (_workspace, _project, input) => {
          asked.statuses.push(input);
          if (putProjectStatuses !== undefined) return putProjectStatuses();
          saved.now = {
            ...saved.now,
            statuses: input.statuses.map((status, position) => ({
              tone: 'neutral',
              glyph: 'dashed',
              wipLimit: null,
              wipMode: 'soft',
              ...status,
              id: status.id ?? id(850 + position),
              position,
            })),
          };
          return Promise.resolve(saved.now);
        },
      }),
    },
  );
  await settle();
  await person().click(view.getByRole('button', { name: 'Edit' }));
  await settle();
  return { view, asked, dialog: view.getByRole('dialog', { name: 'Edit project' }) };
};

describe('Edit project', () => {
  test('opens with what the project holds, the caret after its name, and saves what was changed together', async () => {
    const { view, asked, dialog } = await draw();
    const panel = within(dialog);
    const name = panel.getByLabelText<HTMLInputElement>('Name');
    expect(name.value).toBe('Yeni şube açılışı');
    expectFocusOn(name);
    // The caret is at the end: a key typed adds to the name rather than replacing it.
    expect(name.selectionStart).toBe(name.value.length);
    await person().type(name, ' — Alsancak');
    await person().clear(panel.getByLabelText('Description'));
    await person().type(panel.getByLabelText('Description'), 'Kira, tadilat, açılış');
    expect(panel.getByRole('button', { name: /^Start: / }).textContent).toBe('Nov 1, 2026');
    await typeDay(panel, 'Start', '2.11.2026');
    await typeDay(panel, 'Due', '15.1.2027');
    await person().click(panel.getByRole('button', { name: /^Lead:/ }));
    await person().click(view.getByRole('menuitemradio', { name: ALICE.displayName }));
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked.project).toEqual([
      {
        name: 'Yeni şube açılışı — Alsancak',
        description: 'Kira, tadilat, açılış',
        startsOn: '2026-11-02',
        dueOn: '2027-01-15',
        leadId: ALICE.id,
      },
    ]);
    // Saved, it shows Saved for its hold, then closes, and the button that opened it has the focus again.
    await settleHold();
    expect(view.queryByRole('dialog')).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'Edit' }));
  });

  test('a start after the due date is refused in its picker with the reason; No date takes the due date off', async () => {
    const { asked, dialog } = await draw();
    const panel = within(dialog);
    const picker = await typeDay(panel, 'Start', '27.12.2026');
    expect(within(picker).getByRole('alert').textContent).toBe(
      'Read as Sunday, December 27, 2026. The start can’t be after the due date.',
    );
    // Escape leaves the picker alone: the dialog under it stays, its start as it was, the focus back on the field.
    await person().keyboard('{Escape}');
    expect(dialog.isConnected).toBe(true);
    expectFocusOn(panel.getByRole('button', { name: 'Start: Nov 1, 2026' }));
    panel.getByRole('button', { name: /^Due: / }).focus();
    await person().keyboard('{Enter}');
    const due = within(document.body).getByRole('dialog', { name: 'Due' });
    within(due).getByRole('button', { name: 'No date' }).focus();
    await person().keyboard('{Enter}');
    expectFocusOn(panel.getByRole('button', { name: 'Due: No date' }));
    // With no due date the start has no bound: the day refused before is taken.
    await typeDay(panel, 'Start', '27.12.2026');
    panel.getByRole('button', { name: 'Save' }).focus();
    await person().keyboard('{Enter}');
    await settle();
    expect(asked.project[0]).toMatchObject({ startsOn: '2026-12-27', dueOn: null });
  });

  test('a name with nothing in it is said, and Save waits for one', async () => {
    const { asked, dialog } = await draw();
    const panel = within(dialog);
    const name = panel.getByLabelText<HTMLInputElement>('Name');
    name.setSelectionRange(0, name.value.length);
    await person().keyboard('{Backspace}');
    expect(name.value).toBe('');
    expect(panel.getByText('Write a name.')).toBeDefined();
    expect(panel.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
    expect(asked.project).toEqual([]);
  });

  test('a refused save is said, and what was typed stays', async () => {
    const { asked, dialog } = await draw({
      updateProject: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    const panel = within(dialog);
    await person().type(panel.getByLabelText('Name'), '!');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked.project).toHaveLength(1);
    expect(panel.getByText(/^The project was not saved\./)).toBeDefined();
    expect(panel.getByLabelText<HTMLInputElement>('Name').value).toBe('Yeni şube açılışı!');
  });

  test('a member who does not lead sees the lead, and changing it is not offered or sent', async () => {
    const { asked, dialog } = await draw({
      role: 'member',
      project: { ...PROJECT, leadId: ALICE.id },
    });
    const panel = within(dialog);
    expect(panel.queryByRole('button', { name: /^Lead:/ })).toBeNull();
    expect(panel.getByText('Only the lead or an admin changes the lead.')).toBeDefined();
    expect(panel.getByText(ALICE.displayName)).toBeDefined();
    await person().type(panel.getByLabelText('Name'), '!');
    await person().click(panel.getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked.project).toEqual([{ name: 'Yeni şube açılışı!' }]);
  });

  test('nothing changed, Save sends nothing and closes', async () => {
    const { view, asked, dialog } = await draw();
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    await settleHold();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(asked.project).toEqual([]);
  });
});

describe('what was typed and not saved (#2483)', () => {
  const BACK = 'The draft you closed is back';
  const nameIn = (dialog: HTMLElement): HTMLInputElement =>
    within(dialog).getByLabelText<HTMLInputElement>('Name');

  test.each(['Close', 'Escape', 'another screen'])(
    'left by %s, is there again, says so, and Clear shows the project as it is saved',
    async (way) => {
      const first = await draw();
      await person().type(nameIn(first.dialog), ' 2');
      const types = within(first.dialog.querySelector('section') ?? first.dialog);
      await person().click(types.getByRole('button', { name: 'Add' }));
      if (way === 'Close')
        await person().click(within(first.dialog).getByRole('button', { name: 'Close' }));
      if (way === 'Escape') await person().keyboard('{Escape}');
      await settle();
      expect(first.asked.project).toEqual([]);
      first.view.unmount();

      const { view, dialog } = await draw();
      const names = (): string[] =>
        within(dialog.querySelector('section') ?? dialog)
          .getAllByRole<HTMLInputElement>('textbox', { name: 'Types' })
          .map((each) => each.value);
      expect(nameIn(dialog).value).toBe('Yeni şube açılışı 2');
      expect(names()).toEqual(['Görev', 'Aşama', 'New type']);
      expect(within(dialog).getByText(BACK)).toBeDefined();
      await expectNoAxeViolations(dialog);
      // An entry added now is another than the one brought back.
      await person().click(
        within(dialog.querySelector('section') ?? dialog).getByRole('button', { name: 'Add' }),
      );
      expect(names()).toHaveLength(4);
      await person().click(within(dialog).getByRole('button', { name: 'Clear' }));
      expect(nameIn(dialog).value).toBe(PROJECT.name);
      expect(names()).toEqual(['Görev', 'Aşama']);
      expect(within(dialog).queryByText(BACK)).toBeNull();
      expectFocusOn(nameIn(dialog));
      view.unmount();
    },
  );

  test('Clear lets go why it was not saved too', async () => {
    const first = await draw();
    await person().type(nameIn(first.dialog), ' 2');
    first.view.unmount();
    const { dialog } = await draw({
      updateProject: () => Promise.reject(new ApiError(0, 'NETWORK', 'Lost.')),
    });
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(within(dialog).getByText(/^The project was not saved\./)).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'Clear' }));
    expect(within(dialog).queryAllByText(/^The project was not saved\./).length).toBe(0);
  });

  test('is let go by Cancel, and by a save', async () => {
    for (const way of ['Cancel', 'Save']) {
      const first = await draw();
      await person().type(nameIn(first.dialog), ' 2');
      await person().click(within(first.dialog).getByRole('button', { name: way }));
      await settle();
      await settleHold();
      expect(first.view.queryByRole('dialog')).toBeNull();
      expect(first.asked.project).toEqual(way === 'Save' ? [{ name: 'Yeni şube açılışı 2' }] : []);
      first.view.unmount();
      const { view, dialog } = await draw();
      expect(nameIn(dialog).value).toBe(PROJECT.name);
      expect(within(dialog).queryByText(BACK)).toBeNull();
      view.unmount();
    }
  });

  test('brought back, is not selected when the menu that opened it gives its focus away', async () => {
    /** What is selected once the closed menu has put the focus on its button and the dialog has taken it back. */
    const selectedIn = async (view: HTMLElement, dialog: HTMLElement): Promise<string> => {
      const opener = [...view.querySelectorAll('button')].find(
        (button) => button.textContent === 'Edit',
      );
      act(() => {
        opener?.focus();
      });
      await settle();
      const name = nameIn(dialog);
      expectFocusOn(name);
      return name.value.slice(name.selectionStart ?? 0, name.selectionEnd ?? 0);
    };
    const first = await draw();
    expect(await selectedIn(first.view.container, first.dialog)).toBe(PROJECT.name);
    await person().type(nameIn(first.dialog), ' 2');
    first.view.unmount();
    const { view, dialog } = await draw();
    expect(await selectedIn(view.container, dialog)).toBe('');
    await person().keyboard('!');
    expect(nameIn(dialog).value).toBe('Yeni şube açılışı 2!');
  });

  test('is not there for another person', async () => {
    const first = await draw();
    await person().type(nameIn(first.dialog), ' 2');
    first.view.unmount();
    pageIsFor(ALICE.id);
    const { dialog } = await draw();
    expect(nameIn(dialog).value).toBe(PROJECT.name);
  });

  test('names what somebody changed meanwhile, and sends only what the person changed', async () => {
    const first = await draw();
    await person().type(nameIn(first.dialog), ' 2');
    await typeDay(within(first.dialog), 'Due', '15.1.2027');
    first.view.unmount();
    const { asked, dialog } = await draw({
      project: { ...PROJECT, name: 'Alsancak', description: 'Başkasının yazdığı' },
    });
    expect(
      within(dialog).getByText(`${BACK}. Changed meanwhile: Name. Saving puts yours in its place.`),
    ).toBeDefined();
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>('Description').value).toBe(
      'Başkasının yazdığı',
    );
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(asked.project).toEqual([{ name: 'Yeni şube açılışı 2', dueOn: '2027-01-15' }]);
  });
});

describe('its types and statuses', () => {
  test('a row’s controls are one height, a control’s 32: its name, its kind, Move up, Move down and Remove (Fitts floor)', async () => {
    const { dialog } = await draw();
    const types = within(
      within(dialog).getByRole('heading', { name: 'Types' }).closest('section') ?? dialog,
    );
    for (const button of types.getAllByRole('button', {
      name: /^(Move .+ (up|down)|Remove .+)$/,
    })) {
      expect(button.className.split(' '), button.getAttribute('aria-label') ?? '').toContain(
        'size-control',
      );
    }
    for (const name of types.getAllByRole('textbox', { name: 'Types' })) {
      expect(name.className.split(' ')).toContain('h-control');
    }
    const statuses = within(
      within(dialog).getByRole('heading', { name: 'Statuses' }).closest('section') ?? dialog,
    );
    for (const kind of statuses.getAllByRole('button', { name: /^Status: / })) {
      expect(kind.className.split(' ')).toContain('h-control');
    }
  });

  test('types are renamed, moved, added, made gates and removed, and saved whole', async () => {
    const { asked, dialog } = await draw();
    const panel = within(dialog);
    const types = within(
      panel.getByRole('heading', { name: 'Types' }).closest('section') ?? dialog,
    );
    const [first] = types.getAllByRole<HTMLInputElement>('textbox', { name: 'Types' });
    await person().clear(first ?? document.body);
    await person().type(first ?? document.body, 'İş');
    await person().click(types.getByRole('button', { name: 'Move İş down' }));
    await person().click(types.getByRole('button', { name: 'Add' }));
    const gates = types.getAllByRole('checkbox', { name: 'Holds others (a gate)' });
    await person().click(gates.at(-1) ?? document.body);
    await person().click(types.getByRole('button', { name: 'Remove Aşama' }));
    await person().click(types.getByRole('button', { name: 'Save the list' }));
    await settle();
    expect(asked.types).toEqual([
      {
        types: [
          { id: id(901), name: 'İş', glyph: 'task', contains: false },
          { name: 'New type', glyph: 'task', contains: true },
        ],
      },
    ]);
  });

  test('a type items still use is refused on its list, and the list is put back', async () => {
    const { dialog } = await draw({
      putProjectTypes: () => Promise.reject(new ApiError(409, 'TYPE_IN_USE', 'in use')),
    });
    const types = within(dialog.querySelector('section') ?? dialog);
    await person().click(types.getByRole('button', { name: 'Remove Aşama' }));
    await person().click(types.getByRole('button', { name: 'Save the list' }));
    await settle();
    expect(
      types.getByText(
        'Items still use it, perhaps in the trash. Move them, or delete them from the trash for good, first.',
      ),
    ).toBeDefined();
    expect(
      types.getAllByRole<HTMLInputElement>('textbox', { name: 'Types' }).map((each) => each.value),
    ).toEqual(['Görev', 'Aşama']);
  });

  test('statuses take a category, move up, are added and saved whole; another failure is said with its reason', async () => {
    const { asked, dialog } = await draw({
      putProjectStatuses: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    const statuses = within(dialog.querySelectorAll('section')[1] ?? dialog);
    // The kind is the Projects menu, not the browser's own select (G0a audit B3).
    expect(statuses.queryByRole('combobox')).toBeNull();
    const kinds = statuses.getAllByRole('button', { name: /^Status: / });
    expect(kinds[0]?.getAttribute('aria-label')).toBe('Status: Open');
    await person().click(kinds[0] ?? document.body);
    await person().click(await within(document.body).findByRole('menuitemradio', { name: 'Done' }));
    await person().click(statuses.getByRole('button', { name: 'Move Bitti up' }));
    await person().click(statuses.getByRole('button', { name: 'Add' }));
    await person().click(statuses.getByRole('button', { name: 'Save the list' }));
    await settle();
    expect(asked.statuses).toEqual([
      {
        statuses: [
          { id: id(802), name: 'Bitti', category: 'done' },
          { id: id(800), name: 'Yapılacak', category: 'done' },
          { name: 'New status', category: 'open' },
        ],
      },
    ]);
    expect(statuses.getByText(/^The list was not saved\./)).toBeDefined();
    // Lost on its way, it stays as the person has it: only a list whose entry is in use is put back.
    expect(
      statuses
        .getAllByRole<HTMLInputElement>('textbox', { name: 'Statuses' })
        .map((each) => each.value),
    ).toEqual(['Bitti', 'Yapılacak', 'New status']);
  });

  test('Save also saves a list changed and not yet saved on its own, so nothing typed is lost; a refused list keeps the dialog open', async () => {
    const { asked, view, dialog } = await draw();
    const statuses = within(dialog.querySelectorAll('section')[1] ?? dialog);
    const [first] = statuses.getAllByRole<HTMLInputElement>('textbox');
    if (first === undefined) throw new Error('no status');
    await person().clear(first);
    await person().type(first, 'Gözden geçirme');
    await person().click(within(dialog).getByRole('button', { name: /^Save$/ }));
    await settle();
    expect(asked.statuses).toHaveLength(1);
    expect(asked.statuses[0]?.statuses[0]?.name).toBe('Gözden geçirme');
    // Nothing of the project itself was changed: nothing of it is sent.
    expect(asked.project).toEqual([]);
    await settleHold();
    expect(view.queryByRole('dialog', { name: 'Edit project' })).toBeNull();
  });

  test('a list refused on Save keeps the dialog open with its reason, and the project is not saved over it', async () => {
    const { asked, view, dialog } = await draw({
      putProjectStatuses: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    const statuses = within(dialog.querySelectorAll('section')[1] ?? dialog);
    await person().click(statuses.getByRole('button', { name: 'Add' }));
    await person().click(within(dialog).getByRole('button', { name: /^Save$/ }));
    await settle();
    expect(asked.statuses).toHaveLength(1);
    expect(asked.project).toHaveLength(0);
    expect(view.getByRole('dialog', { name: 'Edit project' })).toBeDefined();
    expect(within(dialog).getByText(/^The list was not saved\./)).toBeDefined();
  });
});

describe('what somebody else saved while it was open (#2483)', () => {
  const NOT_YET = 'Not saved yet: it changed meanwhile. Look it over, then save again.';
  const save = async (dialog: HTMLElement): Promise<void> => {
    await person().click(within(dialog).getByRole('button', { name: /^(Save|Try again)$/ }));
    await settle();
  };
  const typesIn = (dialog: HTMLElement): readonly string[] =>
    within(dialog.querySelector('section') ?? dialog)
      .getAllByRole<HTMLInputElement>('textbox', { name: 'Types' })
      .map((each) => each.value);
  const THEIR_TYPE = {
    id: id(903),
    name: 'Belge',
    position: 1,
    glyph: 'document',
    contains: false,
  } as const;

  test('is read as the form opens: shown in what the person left alone', async () => {
    const saved = { now: { ...PROJECT, description: 'Başkasının yazdığı' } };
    const { dialog } = await draw({ saved });
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>('Description').value).toBe(
      'Başkasının yazdığı',
    );
  });

  test('is said before anything is sent, and a second Save sends the person’s', async () => {
    const saved = { now: PROJECT };
    const { asked, dialog } = await draw({ saved });
    await person().type(within(dialog).getByLabelText('Description'), ', kira');
    saved.now = { ...PROJECT, description: 'Başkasının yazdığı', dueOn: '2027-02-01' };
    await save(dialog);
    expect(asked.project).toEqual([]);
    expect(
      within(dialog).getByText('Changed meanwhile: Description. Saving puts yours in its place.'),
    ).toBeDefined();
    expect(within(dialog).getByRole('alert').textContent).toBe(NOT_YET);
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>('Description').value).toBe(
      'Alsancak şubesi, kira',
    );
    await save(dialog);
    expect(asked.project).toEqual([{ description: 'Alsancak şubesi, kira' }]);
    expect(saved.now.dueOn).toBe('2027-02-01');
  });

  test('in a field the person left alone stops nothing and is not sent back', async () => {
    const saved = { now: PROJECT };
    const { asked, dialog } = await draw({ saved });
    await person().type(within(dialog).getByLabelText('Name'), ' 2');
    saved.now = {
      ...PROJECT,
      description: 'Başkasının yazdığı',
      types: [...PROJECT.types, THEIR_TYPE],
    };
    await save(dialog);
    expect(asked.project).toEqual([{ name: 'Yeni şube açılışı 2' }]);
    expect([asked.types, asked.statuses]).toEqual([[], []]);
  });

  test.each(['Save', 'Save the list'])(
    'a list changed by both is said, and %s then lays the person’s change on theirs',
    async (button) => {
      const saved = { now: PROJECT };
      const { asked, dialog } = await draw({ saved });
      const types = within(dialog.querySelector('section') ?? dialog);
      const press = async (): Promise<void> => {
        if (button === 'Save') await save(dialog);
        else {
          await person().click(types.getByRole('button', { name: button }));
          await settle();
        }
      };
      await person().click(types.getByRole('button', { name: 'Add' }));
      saved.now = { ...PROJECT, types: [...PROJECT.types, THEIR_TYPE] };
      await press();
      expect(asked.types).toEqual([]);
      expect(within(dialog).getByRole('alert').textContent).toBe(NOT_YET);
      expect(
        within(dialog).getByText('Changed meanwhile: Types. Saving adds your changes to it.'),
      ).toBeDefined();
      expect([...typesIn(dialog)].sort()).toEqual(['Aşama', 'Belge', 'Görev', 'New type']);
      await press();
      expect(asked.types).toHaveLength(1);
      expect(saved.now.types.map((type) => type.name).sort()).toEqual([
        'Aşama',
        'Belge',
        'Görev',
        'New type',
      ]);
      expect(saved.now.types.find((type) => type.name === 'Belge')?.id).toBe(THEIR_TYPE.id);
    },
  );

  test('a read that fails is said as a refused save, and nothing is sent', async () => {
    let read = 0;
    const { asked, dialog } = await draw({
      readProject: () => {
        read += 1;
        return read === 1
          ? Promise.resolve(PROJECT)
          : Promise.reject(new ApiError(0, 'NETWORK', 'offline'));
      },
    });
    await person().type(within(dialog).getByLabelText('Name'), ' 2');
    await save(dialog);
    expect(asked.project).toEqual([]);
    expect(within(dialog).getByText(/^The project was not saved\./)).toBeDefined();
    expect(within(dialog).getByLabelText<HTMLInputElement>('Name').value).toBe(
      'Yeni şube açılışı 2',
    );
  });

  test('one’s own list, saved by itself, is no news, though the items are slow to be read', async () => {
    const { dialog, view } = await draw();
    const slow = Promise.withResolvers<undefined>();
    const { client } = view.world;
    const invalidate = client.invalidateQueries.bind(client);
    client.invalidateQueries = async (...asked): Promise<void> => {
      await invalidate(...asked);
      await slow.promise;
    };
    const types = within(dialog.querySelector('section') ?? dialog);
    await person().click(types.getByRole('button', { name: 'Add' }));
    await person().click(types.getByRole('button', { name: 'Save the list' }));
    await settle();
    expect(within(dialog).queryByText(/Changed meanwhile/)).toBeNull();
    expect(typesIn(dialog)).toEqual(['Görev', 'Aşama', 'New type']);
    slow.resolve(undefined);
    await settle();
    expect(within(dialog).queryByText(/Changed meanwhile/)).toBeNull();
  });

  test('what is typed while a save is on its way stays for the next opening', async () => {
    const answer = Promise.withResolvers<ProjectDetail>();
    const { dialog, view } = await draw({ updateProject: () => answer.promise });
    const name = within(dialog).getByLabelText<HTMLInputElement>('Name');
    await person().type(name, ' 2');
    await save(dialog);
    await person().type(name, '3');
    answer.resolve({ ...PROJECT, name: 'Yeni şube açılışı 2' });
    await settle();
    expect(name.value).toBe('Yeni şube açılışı 23');
    view.unmount();
    const again = await draw({ project: { ...PROJECT, name: 'Yeni şube açılışı 2' } });
    expect(within(again.dialog).getByLabelText<HTMLInputElement>('Name').value).toBe(
      'Yeni şube açılışı 23',
    );
    expect(within(again.dialog).queryByText(/Changed meanwhile/)).toBeNull();
  });

  const THEIR_STATUS = {
    id: id(803),
    name: 'Beklemede',
    position: 1,
    category: 'open',
    tone: 'neutral',
    glyph: 'dashed',
    wipLimit: null,
    wipMode: 'soft',
  } as const;
  const bothLists = {
    ...PROJECT,
    types: [...PROJECT.types, THEIR_TYPE],
    statuses: [...PROJECT.statuses, THEIR_STATUS],
  };
  const addToBoth = async (dialog: HTMLElement): Promise<void> => {
    for (const add of within(dialog).getAllByRole('button', { name: 'Add' }))
      await person().click(add);
  };
  const namesOf = (rows: readonly { readonly name: string }[]): readonly string[] =>
    rows.map((row) => row.name).sort();

  test('saved with theirs, the lists are no draft: opened again, theirs is there and is not sent', async () => {
    const saved = { now: PROJECT };
    const { dialog, view } = await draw({ saved });
    await addToBoth(dialog);
    saved.now = bothLists;
    await save(dialog);
    await save(dialog);
    view.unmount();
    const both = saved.now;
    expect(namesOf(both.types)).toEqual(['Aşama', 'Belge', 'Görev', 'New type']);
    expect(namesOf(both.statuses)).toEqual(['Beklemede', 'Bitti', 'New status', 'Yapılacak']);

    const again = await draw({ project: both, saved });
    expect(within(again.dialog).queryByText('The draft you closed is back')).toBeNull();
    expect(typesIn(again.dialog)).toEqual(both.types.map((type) => type.name));
    await person().type(within(again.dialog).getByLabelText('Description'), ', kira');
    await save(again.dialog);
    expect(again.asked.project).toEqual([{ description: 'Alsancak şubesi, kira' }]);
    expect([again.asked.types, again.asked.statuses]).toEqual([[], []]);
  });

  test('what is written in a list while its merged save is on its way is all that is left of it', async () => {
    const saved = { now: PROJECT };
    const answer = Promise.withResolvers<ProjectDetail>();
    const { asked, dialog, view } = await draw({ saved, putProjectTypes: () => answer.promise });
    const types = within(dialog.querySelector('section') ?? dialog);
    await person().click(types.getByRole('button', { name: 'Add' }));
    saved.now = { ...PROJECT, types: [...PROJECT.types, THEIR_TYPE] };
    await save(dialog);
    await save(dialog);
    const added = types
      .getAllByRole<HTMLInputElement>('textbox', { name: 'Types' })
      .find((each) => each.value === 'New type');
    if (added === undefined) throw new Error('no new type');
    await person().type(added, '!');
    saved.now = {
      ...saved.now,
      types: (asked.types[0]?.types ?? []).map((type, position) => ({
        ...type,
        id: type.id ?? id(990),
        position,
      })),
    };
    answer.resolve(saved.now);
    await settle();
    view.unmount();

    const again = await draw({ project: saved.now, saved });
    expect([...typesIn(again.dialog)].sort()).toEqual(['Aşama', 'Belge', 'Görev', 'New type!']);
    await save(again.dialog);
    expect(again.asked.types).toHaveLength(1);
    expect(saved.now.types.find((type) => type.name === 'New type!')?.id).toBe(id(990));
    expect(namesOf(saved.now.types)).toEqual(['Aşama', 'Belge', 'Görev', 'New type!']);
  });

  test('refused, a merged list is there on opening again, theirs in it', async () => {
    const saved = { now: PROJECT };
    const { dialog, view } = await draw({
      saved,
      putProjectTypes: () => Promise.reject(new ApiError(500, 'INTERNAL', 'no')),
    });
    await person().click(
      within(dialog.querySelector('section') ?? dialog).getByRole('button', { name: 'Add' }),
    );
    saved.now = { ...PROJECT, types: [...PROJECT.types, THEIR_TYPE] };
    await save(dialog);
    await save(dialog);
    view.unmount();
    const again = await draw({ project: saved.now, saved });
    expect(within(again.dialog).getByText(/^The draft you closed is back/)).toBeDefined();
    expect([...typesIn(again.dialog)].sort()).toEqual(['Aşama', 'Belge', 'Görev', 'New type']);
  });
});
