/**
 * New item from anywhere in Projects (design §6.34, G1.4, addendum Q6): the sidebar head's button and C open the current stage's
 * add line on a project's screen and the New item dialog on the Overview; an item made is said, with Open; a guest is offered
 * neither.
 */
import { groupNameOf } from '../../testing/group-name';
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type { OverviewRow } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { PlainRichSurface } from '../../testing/plain-rich-surface';
import { IDS } from '../../testing/fixtures';
import { person } from '../../testing/user';
import { expectFocusOn } from '../../testing/focus';
import {
  DOING,
  PROJECT,
  PROJECT_ID,
  STAGE,
  TASK,
  clearToasts,
  id,
  item,
  leave,
  open,
  recordOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';
import { settleHold } from './testing/settle-hold';

installDom();
tallViewports();

/** The dialog's description once its editor has come (here the plain stand-in the editor's module is replaced with). */
const descriptionIn = async (dialog: HTMLElement): Promise<HTMLTextAreaElement> => {
  // Reached, the field makes its editor there.
  const standIn = dialog.querySelector<HTMLElement>('[data-description-stand-in]');
  if (standIn !== null) fireEvent.focus(standIn);
  return await waitFor(() => {
    const found = dialog.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description"]');
    if (found === null) throw new Error('the description’s editor has not come');
    return found;
  });
};

/*
 * The description's formatted surface needs a browser's contenteditable input to be typed into: here its text is typed into a
 * plain field that keeps the editor's contract (`description-editor.test.tsx` draws the real one).
 */
const realEditor = await import('../content/editing/rich-editor');
await mock.module('../content/editing/rich-editor', () => ({
  ...realEditor,
  RichEditor: PlainRichSurface,
}));
afterAll(async () => {
  await mock.module('../content/editing/rich-editor', () => realEditor);
});

afterEach(async () => {
  await clearToasts();
});

const OTHER_ROW: OverviewRow = {
  projectId: id(701),
  name: 'Tedarik',
  leadId: null,
  health: 'on_track',
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: 1,
  overdueItems: 0,
  totalItems: 1,
  doneItems: 0,
  containerItems: 0,
  finishedAt: null,
};

describe('New item', () => {
  test('the sidebar head’s button opens the add line of the current stage', async () => {
    const world = await open();
    const sidebar = await world.view.findByRole('complementary', { name: 'Workspace' });
    await person().click(within(sidebar).getByRole('button', { name: 'New item' }));
    await settle();
    expect(document.activeElement?.getAttribute('placeholder')).toBe('Add an item and press Enter');
    expect(world.main().textContent).toContain('In “Hazırlık”');
    await leave(world);
  });

  test('an item it makes is said with Open, which opens it', async () => {
    const world = await open({ path: '?new=item' });
    await person().keyboard('Kira ödemesi{Enter}');
    await settle();
    expect(world.created.at(-1)).toMatchObject({ title: 'Kira ödemesi' });
    const said = await world.view.findByText('IZM-41 added');
    const openIt = within(said.parentElement?.parentElement ?? document.body).getByRole('button', {
      name: 'Open',
    });
    await person().click(openIt);
    await settle();
    expect(world.here()).toContain('item=');
    await leave(world);
  });

  /** The Overview, reached from its place on the rail as a person would (D-437), its heading drawn (its screen is a lazy one). */
  const toOverview = async (world: World): Promise<void> => {
    const rail = await world.view.findByRole('navigation', { name: 'Places' });
    await person().click(within(rail).getByRole('link', { name: 'Overview' }));
    await world.view.findByRole('heading', { level: 1, name: 'Overview' });
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
  };

  test('C on the Overview opens the New item dialog there: Title, Project (No project), Type; Enter makes it in no project', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    // The person stays where they were (addendum Q6): no jump to No project's add line.
    expect(world.here()).toBe('/w/acme/projects?new=item');
    expectFocusOn(within(dialog).getByRole('textbox', { name: 'Title' }));
    expect(within(dialog).getByRole('button', { name: 'Project: No project' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Type: Item' })).toBeDefined();
    await person().keyboard('Tabela ölçüleri{Enter}');
    await settle();
    expect(world.created.at(-1)).toEqual({ title: 'Tabela ölçüleri' });
    // Made in no project, and said so: the toast names where it went (r5 Coord 2).
    expect(await world.view.findByText('“Tabela ölçüleri” added to No project')).toBeDefined();
    // Created shows for its hold before the dialog goes.
    await settleHold();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    expect(world.here()).toBe('/w/acme/projects');
    await leave(world);
  });

  test('the dialog in full: status, assignee, due date, priority, place and a description are sent as chosen', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await person().click(await within(dialog).findByRole('button', { name: 'Status: To do' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'In progress' }));
    await person().click(within(dialog).getByRole('button', { name: 'Assignee: Nobody' }));
    await person().click(await world.view.findByRole('option', { name: /Ayşe Yılmaz/ }));
    await person().click(within(dialog).getByRole('button', { name: 'Due: No date' }));
    const picker = await world.view.findByRole('dialog', { name: 'Due' });
    await person().type(within(picker).getByRole('textbox', { name: 'Due' }), '24.12.2026{Enter}');
    await person().click(within(dialog).getByRole('button', { name: 'Priority: No priority' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'High' }));
    await person().click(await within(dialog).findByRole('button', { name: 'Under: Hazırlık' }));
    await person().click(await world.view.findByRole('option', { name: /Plan/ }));
    await person().type(await descriptionIn(dialog), 'Üç **teklif**');
    await person().type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Kapı ölçüsü');
    await person().click(within(dialog).getByRole('button', { name: 'Create' }));
    await settle();
    expect(world.created.at(-1)).toEqual({
      title: 'Kapı ölçüsü',
      body: 'Üç **teklif**',
      bodyFormat: 'markdown',
      priority: 'high',
      assigneeId: IDS.alice,
      dueOn: '2026-12-24',
      projectId: PROJECT_ID,
      typeId: TASK,
      parentId: id(1),
      statusId: DOING,
    });
    await leave(world);
  });

  test('its footer is one row of one height: Cancel and Create and add another are Create’s 36 (buttons v1: every tier one height in a row)', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    const heightOf = (name: RegExp): readonly string[] =>
      within(dialog)
        .getByRole('button', { name })
        .className.split(' ')
        .filter((each) => each.startsWith('h-'));
    for (const name of [/^Cancel$/, /^Create and add another/, /^Create$/]) {
      expect(heightOf(name), String(name)).toEqual(['h-primary']);
    }
  });

  test('Create and add another keeps the dialog, its project and choices, and empties the title and the description', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await within(dialog).findByRole('button', { name: 'Type: Task' });
    await person().type(await descriptionIn(dialog), 'Not');
    await person().type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Birinci');
    await person().click(within(dialog).getByRole('button', { name: /^Create and add another/ }));
    await settle();
    expect(world.created.at(-1)).toEqual({
      title: 'Birinci',
      body: 'Not',
      bodyFormat: 'markdown',
      projectId: PROJECT_ID,
      typeId: TASK,
      parentId: id(2),
    });
    const title = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' });
    expect(title.value).toBe('');
    expectFocusOn(title);
    expect((await descriptionIn(dialog)).value).toBe('');
    expect(within(dialog).getByRole('button', { name: `Project: ${PROJECT.name}` })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });

  test('Create and add another keeps the focus while it waits and after a refusal', async () => {
    let refuse: () => void = () => undefined;
    const world = await open({
      over: {
        createWorkItem: () =>
          new Promise((_, reject): void => {
            refuse = (): void => {
              reject(new ApiError(500, 'INTERNAL', 'no'));
            };
          }),
      },
    });
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Birinci');
    const another = within(dialog).getByRole('button', { name: /^Create and add another/ });
    await person().click(another);
    await settle();
    expect(another.getAttribute('aria-disabled')).toBe('true');
    expectFocusOn(another);
    refuse();
    await settle();
    expect(another.getAttribute('aria-disabled')).toBeNull();
    expectFocusOn(another);
    // Emptied, so no draft is left for the next opening.
    await person().clear(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });

  test('in a chosen project its first type of work goes into the current stage; ⌘/Ctrl Enter makes it and keeps the dialog open', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    expect(await within(dialog).findByRole('button', { name: 'Type: Task' })).toBeDefined();
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('Kapı ölçüsü{Control>}{Enter}{/Control}');
    await settle();
    expect(world.created.at(-1)).toEqual({
      title: 'Kapı ölçüsü',
      projectId: PROJECT_ID,
      typeId: TASK,
      parentId: id(2),
    });
    expect(await world.view.findByText('IZM-41 added')).toBeDefined();
    // Still open, emptied for the next one, the focus in its title.
    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    expect((title as HTMLInputElement).value).toBe('');
    expectFocusOn(title);
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    expect(world.here()).toBe('/w/acme/projects');
    await leave(world);
  });

  test('a title begun and closed with Escape is back, with its project, when the dialog opens again; once made, it opens empty', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    let dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().keyboard('Vitrin camı');
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await within(dialog).findByRole('button', { name: 'Type: Task' });
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    expect(world.created).toHaveLength(0);
    await person().keyboard('c');
    dialog = await world.view.findByRole('dialog', { name: 'New item' });
    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    expect((title as HTMLInputElement).value).toBe('Vitrin camı');
    expect(within(dialog).getByRole('button', { name: `Project: ${PROJECT.name}` })).toBeDefined();
    await person().keyboard('{Enter}');
    await settle();
    expect(world.created.at(-1)).toMatchObject({ title: 'Vitrin camı', projectId: PROJECT_ID });
    await settleHold();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    await person().keyboard('c');
    dialog = await world.view.findByRole('dialog', { name: 'New item' });
    expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe('');
    expect(within(dialog).getByRole('button', { name: 'Project: No project' })).toBeDefined();
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('while Created shows, a second Enter makes nothing more and Escape closes at once without keeping the title as a draft', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    await world.view.findByRole('dialog', { name: 'New item' });
    await person().keyboard('Cam balkon{Enter}');
    await settle();
    expect(world.created).toHaveLength(1);
    // Still open, showing Created: a second Enter is ignored.
    expect(world.view.queryByRole('dialog', { name: 'New item' })).not.toBeNull();
    await person().keyboard('{Enter}');
    await settle();
    expect(world.created).toHaveLength(1);
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe('');
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('a second Create while the project’s place is read makes nothing more', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await within(dialog).findByRole('button', { name: 'Type: Task' });
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('Kapı ölçüsü{Control>}{Enter}{Enter}{/Control}');
    await settle();
    expect(world.created.filter((each) => each.title === 'Kapı ölçüsü')).toHaveLength(1);
    await leave(world);
  });

  test('a guest is offered no New item', async () => {
    const world = await open({ guest: true });
    const sidebar = await world.view.findByRole('complementary', { name: 'Workspace' });
    expect(within(sidebar).queryByRole('button', { name: 'New item' })).toBeNull();
    await leave(world);
  });

  const toDialog = async (world: World): Promise<HTMLElement> => {
    await toOverview(world);
    await person().keyboard('c');
    return await world.view.findByRole('dialog', { name: 'New item' });
  };

  test('a title of only spaces is said under the field, marks it invalid, and sends nothing', async () => {
    const world = await open();
    const dialog = await toDialog(world);
    await person().keyboard('   {Enter}');
    await settle();
    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    expect(title.getAttribute('aria-invalid')).toBe('true');
    expect(dialog.textContent).toContain(
      'This title is only spaces. Write something people can see.',
    );
    expect(world.created).toHaveLength(0);
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('Open in the toast of an item made goes to the item', async () => {
    const world = await open();
    await toDialog(world);
    await person().keyboard('Tabela ölçüleri{Enter}');
    await settle();
    const said = await world.view.findByText('“Tabela ölçüleri” added to No project');
    // The dialog shows Created for a moment and goes; the toast is reachable once it has.
    await settleHold();
    await person().click(
      within(said.parentElement?.parentElement ?? document.body).getByRole('button', {
        name: 'Open',
      }),
    );
    await settle();
    // It goes to the item's own address, which sends one that lives in a project on to its project.
    expect(world.here()).toMatch(new RegExp(`^/w/acme/projects/(i/${id(41)}|p/${PROJECT_ID})`));
    await leave(world);
  });

  test('the project chosen can be given up for No project, and its type with it', async () => {
    const world = await open();
    const dialog = await toDialog(world);
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await within(dialog).findByRole('button', { name: 'Type: Task' });
    await person().click(within(dialog).getByRole('button', { name: `Project: ${PROJECT.name}` }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'No project' }));
    expect(within(dialog).getByRole('button', { name: 'Project: No project' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Type: Item' })).toBeDefined();
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('another type of the project can be chosen, and a stage is made at the top, in no stage', async () => {
    const world = await open();
    const dialog = await toDialog(world);
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await person().click(await within(dialog).findByRole('button', { name: 'Type: Task' }));
    expect(groupNameOf(await world.view.findByRole('menuitemradio', { name: 'Stage' }))).toBe(
      'Type',
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Stage' }));
    expect(within(dialog).getByRole('button', { name: 'Type: Stage' })).toBeDefined();
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('Teslim{Enter}');
    await settle();
    expect(world.created.at(-1)).toEqual({ title: 'Teslim', projectId: PROJECT_ID, typeId: STAGE });
    await settleHold();
    await leave(world);
  });

  test('a project that cannot be read says so beside its choice, and Create waits for a project that can', async () => {
    const world = await open({
      over: {
        projectOverview: () =>
          Promise.resolve({
            rows: [{ ...OTHER_ROW, projectId: PROJECT_ID, name: PROJECT.name }, OTHER_ROW],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
        project: (_workspace, projectId) =>
          projectId === OTHER_ROW.projectId
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve(PROJECT),
      },
    });
    const dialog = await toDialog(world);
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Tedarik' }));
    expect(
      await within(dialog).findByText(
        'This project couldn’t be read. Choose it again, or another.',
      ),
    ).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(
      true,
    );
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('where the project’s items cannot be read, that is said beside its choice and Create waits: nothing is made', async () => {
    const world = await open({
      over: {
        projectOverview: () =>
          Promise.resolve({ rows: [OTHER_ROW], noProjectCount: 0, myOpenCount: 0 }),
        project: () => Promise.resolve({ ...PROJECT, id: OTHER_ROW.projectId, name: 'Tedarik' }),
        projectSnapshot: (_workspace, projectId) =>
          projectId === OTHER_ROW.projectId
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve({ projectId, items: [] }),
      },
    });
    const dialog = await toDialog(world);
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Tedarik' }));
    await within(dialog).findByRole('button', { name: 'Type: Task' });
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('Kapı ölçüsü{Enter}');
    await settle();
    expect(
      await within(dialog).findByText(
        'This project couldn’t be read. Choose it again, or another.',
      ),
    ).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(world.created).toHaveLength(0);
    expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe(
      'Kapı ölçüsü',
    );
    // Escape keeps a title begun as a draft: taken away by key, so the next test opens clean.
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('{Backspace}'.repeat('Kapı ölçüsü'.length));
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });

  test('an item the server refuses is said in a toast, the dialog stays and the title is given back', async () => {
    const world = await open({
      over: { createWorkItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')) },
    });
    const dialog = await toDialog(world);
    await person().keyboard('Tabela ölçüleri{Enter}');
    await settle();
    expect(
      await world.view.findByText(/^The item was not added\. Check your connection/),
    ).toBeDefined();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).not.toBeNull();
    expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe(
      'Tabela ölçüleri',
    );
    // Escape keeps a title begun as a draft: taken away by key, so the next test opens clean.
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('{Backspace}'.repeat('Tabela ölçüleri'.length));
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });

  test('Create pressed again after a lost answer asks under the same id, so it is made once (#2850)', async () => {
    const ids: (string | undefined)[] = [];
    const world = await open({
      over: {
        createWorkItem: (_workspace, input) => {
          ids.push(input.id);
          return ids.length === 1
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve(recordOf(item(60, { title: input.title })));
        },
      },
    });
    const dialog = await toDialog(world);
    await person().keyboard('Tabela ölçüleri{Enter}');
    await settle();
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('{Enter}');
    await settle();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeDefined();
    expect(ids[1]).toBe(ids[0]);
    await settleHold();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    await leave(world);
  });

  test('an item the server gives no number is said by its title', async () => {
    const world = await open({
      over: {
        createWorkItem: (_workspace, input) =>
          Promise.resolve({ ...recordOf(item(60, { title: input.title })), number: null }),
      },
    });
    const dialog = await toDialog(world);
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await within(dialog).findByRole('button', { name: 'Type: Task' });
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('Cam balkon{Enter}');
    await settle();
    expect(await world.view.findByText('“Cam balkon” added')).toBeDefined();
    await settleHold();
    await leave(world);
  });

  test('a title past the limit is said as it is typed, with its count, and is not sent', async () => {
    const world = await open();
    const dialog = await toDialog(world);
    // The limit is reached by a paste, one event, and crossed by a key: 201 typed keys cost 201 renders of the dialog (#1851).
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().paste('x'.repeat(200));
    expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe(
      'x'.repeat(200),
    );
    expect(dialog.textContent).not.toContain('A title is at most');
    await person().keyboard('x');
    expect(dialog.textContent).toContain('A title is at most 200 characters; this one has 201.');
    await person().keyboard('{Enter}');
    await settle();
    expect(world.created).toHaveLength(0);
    // Kept as a draft however the dialog goes: taken away, so the next test opens clean.
    await person().clear(within(dialog).getByRole('textbox', { name: 'Title' }));
    await leave(world);
  });

  test('what was begun is there again when its page went from under it, not closed (#2474)', async () => {
    const world = await open();
    const dialog = await toDialog(world);
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().paste('Yarım kalan iş');
    await leave(world);
    const again = await open();
    const title = within(await toDialog(again)).getByRole<HTMLInputElement>('textbox', {
      name: 'Title',
    });
    expect(title.value).toBe('Yarım kalan iş');
    await person().clear(title);
    await leave(again);
  });

  test('a paste of several lines is refused and counted, the field kept as it was; one line is pasted as it is', async () => {
    const world = await open();
    const dialog = await toDialog(world);
    const title = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' });
    const paste = (text: string): boolean =>
      fireEvent.paste(title, { clipboardData: { getData: () => text } });
    expect(paste('Bir\nİki\nÜç')).toBe(false);
    expect(
      await within(dialog).findByText(
        'That’s 3 lines, and a title is one. Paste the lines one at a time.',
      ),
    ).toBeDefined();
    expect(title.value).toBe('');
    expect(paste('Tek satır')).toBe(true);
    await leave(world);
  });

  test('in no project the only type is Item, listed under Type and kept when chosen', async () => {
    const world = await open();
    const dialog = await toDialog(world);
    await person().click(within(dialog).getByRole('button', { name: 'Type: Item' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Item' }));
    expect(within(dialog).getByRole('button', { name: 'Type: Item' })).toBeDefined();
    await leave(world);
  });
});
