/**
 * The No project screen (D-364; the Issues screen of D-254, which projects absorbed) as a person meets it: the list and its
 * state filter in the address, making an item, marking it done, editing it, deleting it only where the server would let
 * them, the old Issues address landing here, and the module's absence \u2014 no rail link, no palette entry, no screen, and no
 * request \u2014 on a server that does not run it.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { ChangedWorkItem, MeResponse, ModuleId, WorkItem, WorkItemPage } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { expectFocusOn } from '../../testing/focus';
import { installDom } from '../../testing/dom';
import { IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';
import { filterIn } from './no-project-screen';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** A change's answer: the item, and who changed it before (nobody known here). */
const changedOf = (item: WorkItem): ChangedWorkItem => ({ ...item, previousUpdatedBy: null });

const anItem = (n: number, over: Partial<WorkItem> = {}): WorkItem => ({
  id: `0199155c-${(0x7000 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`,
  title: `Item ${String(n)}`,
  body: '',
  state: 'open',
  assigneeId: null,
  createdBy: IDS.alice,
  createdAt: '2026-09-09T11:00:00.000Z',
  updatedAt: '2026-09-09T11:00:00.000Z',
  updatedBy: IDS.alice,
  projectId: null,
  typeId: null,
  statusId: null,
  parentId: null,
  number: null,
  priority: 'none',
  commentCount: 0,
  depth: 1,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  ...over,
});

/** The `n`th of what was found, or the test fails saying there is none. */
const nth = (found: readonly HTMLElement[], n: number): HTMLElement => {
  const element = found[n];
  if (element === undefined) throw new Error(`no element ${String(n)} of ${String(found.length)}`);
  return element;
};

const page = (data: readonly WorkItem[], nextCursor: string | null = null): WorkItemPage => ({
  data: [...data],
  nextCursor,
});

/** A session on a server that runs these modules, in this role. */
const session = (modules: readonly ModuleId[], role: 'owner' | 'member' = 'owner'): MeResponse => {
  const base = aSession();
  return {
    ...base,
    modules: [...modules],
    memberships: base.memberships.map((membership) => ({ ...membership, role })),
  };
};

const visit = async (
  api: Partial<Api>,
  options: {
    path?: string;
    modules?: readonly ModuleId[];
    role?: 'owner' | 'member';
    locale?: 'tr';
  } = {},
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const modules = options.modules ?? ['chat', 'projects'];
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    {
      path: options.path ?? '/w/acme/projects/none',
      api: aSignedInApi({
        me: () => Promise.resolve(session(modules, options.role ?? 'owner')),
        // The sidebar's overview: no project in use.
        projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
        ...api,
      }),
      ...(options.locale === undefined ? {} : { locale: options.locale }),
    },
  );
  await settle();
  return view;
};

describe('the address the Issues screen had', () => {
  test('lands on the items with no project, in place of itself, so Back does not return to it', async () => {
    const view = await visit(
      { workItems: () => Promise.resolve(page([anItem(1)])) },
      { path: '/w/acme/issues' },
    );
    expect(view.world.history.stack).toEqual(['/w/acme/projects/none']);
    expect(view.getByRole('heading', { level: 1, name: 'No project' })).toBeDefined();
    expect(view.getByText('Item 1')).toBeDefined();
    view.unmount();
  });
});

describe('the address', () => {
  test('names the state; anything else is All', () => {
    expect(filterIn('?state=open')).toBe('open');
    expect(filterIn('?state=done')).toBe('done');
    expect(filterIn('?state=closed')).toBe('all');
    expect(filterIn('')).toBe('all');
  });
});

describe('the No project screen', () => {
  test('says it is loading while the list is on its way', async () => {
    const view = await visit({ workItems: () => new Promise<WorkItemPage>(() => undefined) });
    expect(view.getByText('Loading the items')).toBeDefined();
    view.unmount();
  });

  test('lists the items with no project, newest first, with who they are given to, and has nothing for axe to object to', async () => {
    const asked: unknown[] = [];
    const view = await visit({
      workItems: (_workspace, query) => {
        asked.push(query);
        return Promise.resolve(
          page([
            anItem(2, { body: 'with details', assigneeId: IDS.bob, state: 'done' }),
            anItem(1, { assigneeId: '00000000-0000-4000-8000-00000000ffff' }),
          ]),
        );
      },
    });
    expect(view.getByRole('heading', { level: 1, name: 'No project' })).toBeDefined();
    expect(asked).toEqual([{ project: 'none' }]);
    const rows = within(view.getByRole('main')).getAllByRole('listitem');
    expect(rows[0]?.textContent).toContain('Item 2');
    expect(rows[0]?.textContent).toContain('with details');
    expect(rows[0]?.textContent).toContain('Bob');
    // A row heard from the keyboard says what it is, where it stands and who has it, once.
    expect(rows[0]?.getAttribute('aria-label')).toBe('Item 2, Done, Bob');
    expect(rows[1]?.getAttribute('aria-label')).toBe('Item 1, Open, Assigned to a former member');
    expect(rows[0]?.textContent).toContain('Done');
    expect(rows[1]?.textContent).toContain('Assigned to a former member');
    // Projects' door marks the product; the sidebar's No project is the page.
    expect(view.getByRole('link', { name: 'Projects' }).getAttribute('aria-current')).toBe('true');
    expect(view.getByRole('link', { name: /^No project/ }).getAttribute('aria-current')).toBe(
      'page',
    );
    await expectNoAxeViolations(view.container);
    view.unmount();
  });

  test('a state is asked for and kept in the address, and More reads the next page from the cursor', async () => {
    const asked: unknown[] = [];
    const view = await visit({
      workItems: (_workspace, query) => {
        asked.push(query);
        return Promise.resolve(
          query?.before === undefined ? page([anItem(2)], anItem(2).id) : page([anItem(1)]),
        );
      },
    });
    await person().click(view.getByRole('button', { name: 'Load more' }));
    await settle();
    expect(asked).toEqual([{ project: 'none' }, { project: 'none', before: anItem(2).id }]);
    expect(view.getByText('Item 1')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Done' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none?state=done');
    expect(asked.at(-1)).toEqual({ project: 'none', state: 'done' });
    view.unmount();
  });

  test('an empty list invites the first item, in the language asked for', async () => {
    const view = await visit({ workItems: () => Promise.resolve(page([])) });
    expect(view.getByText('No items yet')).toBeDefined();
    view.unmount();
    const turkish = await visit({ workItems: () => Promise.resolve(page([])) }, { locale: 'tr' });
    expect(turkish.getByRole('heading', { level: 1, name: 'Projesiz' })).toBeDefined();
    expect(turkish.getByText('Henüz iş yok')).toBeDefined();
    turkish.unmount();
  });

  test('a list the server will not give says so and can be asked again', async () => {
    let tries = 0;
    const view = await visit({
      workItems: () => {
        tries += 1;
        return tries === 1
          ? Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'down'))
          : Promise.resolve(page([anItem(1)]));
      },
    });
    expect(view.getByText('The items could not be loaded')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(view.getByText('Item 1')).toBeDefined();
    view.unmount();
  });

  test('makes an item from a title, empties the field and reads the list again', async () => {
    const made: unknown[] = [];
    let reads = 0;
    const view = await visit({
      workItems: () => {
        reads += 1;
        return Promise.resolve(page(made.length === 0 ? [] : [anItem(1, { title: 'Fix it' })]));
      },
      createWorkItem: (_workspace, input) => {
        made.push(input);
        return Promise.resolve(anItem(1, { title: 'Fix it' }));
      },
    });
    const add = view.getByRole('button', { name: 'Add item' });
    expect(add.hasAttribute('disabled')).toBe(true);
    await person().type(view.getByRole('textbox', { name: 'New item' }), '  Fix it ');
    await person().click(add);
    await settle();
    expect(made).toEqual([{ title: 'Fix it' }]);
    expect((view.getByRole('textbox', { name: 'New item' }) as HTMLInputElement).value).toBe('');
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(view.getByText('Fix it')).toBeDefined();
    view.unmount();
  });

  test('a refused item keeps the title and says why', async () => {
    const view = await visit({
      workItems: () => Promise.resolve(page([])),
      createWorkItem: () => Promise.reject(new ApiError(400, 'VALIDATION_FAILED', 'no')),
    });
    await person().type(view.getByRole('textbox', { name: 'New item' }), 'Fix it');
    await person().click(view.getByRole('button', { name: 'Add item' }));
    await settle();
    expect(view.getByText(/The item was not added\./)).toBeDefined();
    expect((view.getByRole('textbox', { name: 'New item' }) as HTMLInputElement).value).toBe(
      'Fix it',
    );
    view.unmount();
  });

  test('marks an item done, and open again, by asking for the state', async () => {
    const changes: unknown[] = [];
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1), anItem(2, { state: 'done' })])),
      updateWorkItem: (_workspace, id, input) => {
        changes.push([id, input]);
        return Promise.resolve(changedOf(anItem(1)));
      },
    });
    await person().click(view.getByRole('button', { name: 'Mark done: Item 1' }));
    await person().click(view.getByRole('button', { name: 'Reopen Item 2' }));
    await settle();
    expect(changes).toEqual([
      [anItem(1).id, { state: 'done' }],
      [anItem(2).id, { state: 'open' }],
    ]);
    view.unmount();
  });

  test('edits only what changed: the title and the assignee, from the members; nothing changed asks nothing', async () => {
    const changes: unknown[] = [];
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1, { body: 'old' })])),
      updateWorkItem: (_workspace, id, input) => {
        changes.push([id, input]);
        return Promise.resolve(changedOf(anItem(1)));
      },
    });
    await person().click(view.getByRole('button', { name: 'Edit Item 1' }));
    await person().click(view.getByRole('button', { name: 'Cancel' }));
    await person().click(view.getByRole('button', { name: 'Edit Item 1' }));
    await person().click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(changes).toEqual([]);
    expect(view.queryByRole('textbox', { name: 'Title' })).toBeNull();

    await person().click(view.getByRole('button', { name: 'Edit Item 1' }));
    const title = view.getByRole('textbox', { name: 'Title' });
    await person().clear(title);
    await person().type(title, 'Renamed');
    const details = view.getByRole('textbox', { name: 'Details' });
    // Details are shown as plain text, so the hint promises a length and not Markdown.
    const hintId = details.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(hintId)?.textContent).toBe('Up to 10,000 characters');
    await person().type(details, ' more');
    await person().selectOptions(view.getByRole('combobox', { name: 'Assignee' }), IDS.bob);
    await person().click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(changes).toEqual([
      [anItem(1).id, { title: 'Renamed', body: 'old more', assigneeId: IDS.bob }],
    ]);
    view.unmount();
  });

  test('an item given to somebody who has left keeps saying so in the form, and can be given to nobody', async () => {
    const changes: unknown[] = [];
    const view = await visit({
      workItems: () =>
        Promise.resolve(page([anItem(1, { assigneeId: '00000000-0000-4000-8000-00000000ffff' })])),
      updateWorkItem: (_workspace, id, input) => {
        changes.push([id, input]);
        return Promise.resolve(changedOf(anItem(1)));
      },
    });
    await person().click(view.getByRole('button', { name: 'Edit Item 1' }));
    const select = view.getByRole('combobox', { name: 'Assignee' });
    expect(
      within(select).getByRole('option', { name: 'Assigned to a former member' }),
    ).toBeDefined();
    await person().selectOptions(select, '');
    await person().click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(changes).toEqual([[anItem(1).id, { assigneeId: null }]]);
    view.unmount();
  });

  test('a refused change keeps the form open and says why', async () => {
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1)])),
      updateWorkItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')),
    });
    await person().click(view.getByRole('button', { name: 'Edit Item 1' }));
    await person().type(view.getByRole('textbox', { name: 'Title' }), '!');
    await person().click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(view.getByText(/The change was not saved\./)).toBeDefined();
    expect(view.getByRole('textbox', { name: 'Title' })).toBeDefined();
    view.unmount();
  });

  test('deletes after asking, and not before', async () => {
    const deleted: string[] = [];
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1)])),
      deleteWorkItem: (_workspace, id) => {
        deleted.push(id);
        return Promise.resolve();
      },
    });
    await person().click(view.getByRole('button', { name: 'Delete Item 1' }));
    expect(deleted).toEqual([]);
    await person().click(within(view.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(deleted).toEqual([anItem(1).id]);
    view.unmount();
  });

  test('a member is offered Delete on what they made and not on what others made; an owner on both', async () => {
    const items = [anItem(1, { createdBy: IDS.me }), anItem(2, { createdBy: IDS.alice })];
    const member = await visit(
      { workItems: () => Promise.resolve(page(items)) },
      { role: 'member' },
    );
    expect(member.getAllByRole('button', { name: /^Delete / })).toHaveLength(1);
    member.unmount();
    const owner = await visit({ workItems: () => Promise.resolve(page(items)) });
    expect(owner.getAllByRole('button', { name: /^Delete / })).toHaveLength(2);
    owner.unmount();
  });
});

describe('the edit form, from the keyboard', () => {
  const twoItems: Partial<Api> = {
    workItems: () => Promise.resolve(page([anItem(1), anItem(2)])),
    updateWorkItem: () => Promise.resolve(changedOf(anItem(1))),
  };
  const rowOf = (view: Awaited<ReturnType<typeof visit>>, n: number): HTMLElement =>
    nth(within(view.getByRole('main')).getAllByRole('listitem'), n);
  const editOf = (view: Awaited<ReturnType<typeof visit>>, n: number): HTMLElement =>
    within(rowOf(view, n)).getByRole('button', { name: /^Edit / });

  test('Enter on a focused Edit puts the caret in the title; Escape closes the form and gives focus back to the row', async () => {
    const view = await visit(twoItems);
    const someone = person();
    act(() => {
      editOf(view, 1).focus();
    });
    await someone.keyboard('{Enter}');
    await settle();
    expectFocusOn(view.getByRole('textbox', { name: 'Title' }));
    await someone.keyboard('{Escape}');
    await settle();
    expect(view.queryByRole('textbox', { name: 'Title' })).toBeNull();
    expectFocusOn(rowOf(view, 1));
    view.unmount();
  });

  test('Escape from the details or the assignee closes it too, and Cancel, a Save with nothing changed and a Save that lands all give focus back to the row, where Enter opens it again', async () => {
    const view = await visit(twoItems);
    const someone = person();
    await someone.click(editOf(view, 0));
    act(() => {
      view.getByRole('textbox', { name: 'Details' }).focus();
    });
    await someone.keyboard('{Escape}');
    await settle();
    expectFocusOn(rowOf(view, 0));

    await someone.keyboard('{Enter}');
    act(() => {
      view.getByRole('combobox', { name: 'Assignee' }).focus();
    });
    await someone.keyboard('{Escape}');
    await settle();
    expectFocusOn(rowOf(view, 0));

    await someone.keyboard('{Enter}');
    await someone.click(view.getByRole('button', { name: 'Cancel' }));
    await settle();
    expectFocusOn(rowOf(view, 0));

    await someone.keyboard('{Enter}');
    await someone.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expectFocusOn(rowOf(view, 0));

    await someone.keyboard('{Enter}');
    await someone.type(view.getByRole('textbox', { name: 'Title' }), '!{Enter}');
    await settle();
    expect(view.queryByRole('textbox', { name: 'Title' })).toBeNull();
    expectFocusOn(rowOf(view, 0));
    view.unmount();
  });

  test('one form is open at a time: Edit on another item closes the first and puts the caret in the second, above or below', async () => {
    const view = await visit(twoItems);
    const someone = person();
    await someone.click(editOf(view, 0));
    await someone.click(view.getByRole('button', { name: 'Edit Item 2' }));
    await settle();
    expect(view.getAllByRole('textbox', { name: 'Title' })).toHaveLength(1);
    expectFocusOn(view.getByRole('textbox', { name: 'Title' }));
    expect((document.activeElement as HTMLInputElement).value).toBe('Item 2');

    await someone.click(view.getByRole('button', { name: 'Edit Item 1' }));
    await settle();
    expect(view.getAllByRole('textbox', { name: 'Title' })).toHaveLength(1);
    expect((document.activeElement as HTMLInputElement).value).toBe('Item 1');
    view.unmount();
  });
});

describe('focus when an item leaves the list from under it', () => {
  test('a deleted item hands focus to the next row, and the last one to the heading', async () => {
    let items = [anItem(1), anItem(2)];
    const view = await visit({
      workItems: () => Promise.resolve(page(items)),
      deleteWorkItem: (_workspace, id) => {
        items = items.filter((item) => item.id !== id);
        return Promise.resolve();
      },
    });
    const someone = person();
    await someone.click(view.getByRole('button', { name: 'Delete Item 1' }));
    await someone.click(within(view.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(view.queryByText('Item 1')).toBeNull();
    expectFocusOn(view.getByRole('listitem', { name: /^Item 2,/ }));

    await someone.click(view.getByRole('button', { name: 'Delete Item 2' }));
    await someone.click(within(view.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await settle();
    expectFocusOn(view.getByRole('heading', { level: 1, name: 'No project' }));
    view.unmount();
  });

  test('an item marked done under Open hands focus to the row that was before it', async () => {
    let items = [anItem(1), anItem(2)];
    const view = await visit(
      {
        workItems: () => Promise.resolve(page(items.filter((item) => item.state === 'open'))),
        updateWorkItem: (_workspace, id, input) => {
          items = items.map((item) => (item.id === id ? { ...item, ...input } : item));
          return Promise.resolve(changedOf(anItem(1)));
        },
      },
      { path: '/w/acme/projects/none?state=open' },
    );
    await person().click(view.getByRole('button', { name: 'Mark done: Item 2' }));
    await settle();
    expect(view.queryByText('Item 2')).toBeNull();
    expectFocusOn(view.getByRole('listitem', { name: /^Item 1,/ }));
    view.unmount();
  });
});

describe('a title or details the server refuses', () => {
  const refusing = (field: string): Partial<Api> => ({
    workItems: () => Promise.resolve(page([anItem(1)])),
    updateWorkItem: () =>
      Promise.reject(
        new ApiError(400, 'VALIDATION_FAILED', 'no', {
          [field]: `Expected string to match 'name' format`,
        }),
      ),
    createWorkItem: () =>
      Promise.reject(
        new ApiError(400, 'VALIDATION_FAILED', 'no', {
          [field]: `Expected string to match 'name' format`,
        }),
      ),
  });

  /** The sentence the field is described by, once it is marked wrong. */
  const reasonOf = (field: HTMLElement): string => {
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const said = (field.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id))
      .find((element) => element?.getAttribute('role') === 'alert');
    return said?.textContent ?? '';
  };

  test('a refused title says why beside the field, in place of a toast, and the field is put right by typing', async () => {
    const view = await visit(refusing('title'));
    await person().click(view.getByRole('button', { name: 'Edit Item 1' }));
    const title = view.getByRole('textbox', { name: 'Title' });
    await person().type(title, '!{Enter}');
    await settle();
    expect(reasonOf(title)).toBe(
      'The title holds a character that cannot be saved. Remove it and try again.',
    );
    expect(view.queryByText(/The change was not saved\./)).toBeNull();
    expectFocusOn(title);
    await person().type(title, 'x');
    expect(title.getAttribute('aria-invalid')).toBeNull();
    await expectNoAxeViolations(view.container);
    view.unmount();
  });

  test('refused details say why beside the details', async () => {
    const view = await visit(refusing('body'));
    await person().click(view.getByRole('button', { name: 'Edit Item 1' }));
    const details = view.getByRole('textbox', { name: 'Details' });
    await person().type(details, 'x');
    await person().click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(reasonOf(details)).toBe(
      'The details hold a character that cannot be saved. Remove it and try again.',
    );
    expectFocusOn(details);
    view.unmount();
  });

  test('a refused new title says why beside the field, in the language asked for', async () => {
    const view = await visit(refusing('title'), { locale: 'tr' });
    const field = view.getByRole('textbox', { name: 'Yeni iş' });
    await person().type(field, 'Fix it{Enter}');
    await settle();
    expect(reasonOf(field)).toBe(
      'Başlıkta kaydedilemeyen bir karakter var. Kaldırıp yeniden deneyin.',
    );
    expect(view.queryByText(/İş eklenemedi\./)).toBeNull();
    expect((field as HTMLInputElement).value).toBe('Fix it');
    view.unmount();
  });
});

describe('what a title or details may hold, said beside the field before anything is sent', () => {
  /** The sentence beside a field, or '' when it says none. */
  const saidBeside = (field: HTMLElement): string =>
    (field.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id))
      .find((element) => element?.getAttribute('role') === 'alert')?.textContent ?? '';

  /**
   * Pastes into a field as a person does. In this test DOM a paste puts the text in the field without React
   * hearing of it, so a key typed and taken back after it makes the field say what it now holds.
   */
  const pasteInto = async (
    someone: ReturnType<typeof person>,
    field: HTMLElement,
    text: string,
  ): Promise<void> => {
    await someone.click(field);
    await someone.paste(text);
    await someone.keyboard('a{Backspace}');
  };

  const counting = (): {
    readonly api: Partial<Api>;
    readonly made: unknown[];
    readonly changed: unknown[];
  } => {
    const made: unknown[] = [];
    const changed: unknown[] = [];
    const api: Partial<Api> = {
      workItems: () => Promise.resolve(page([anItem(1)])),
      createWorkItem: (_workspace, input) => {
        made.push(input);
        return Promise.resolve(anItem(2));
      },
      updateWorkItem: (_workspace, _id, input) => {
        changed.push(input);
        return Promise.resolve(changedOf(anItem(1)));
      },
    };
    return { api, made, changed };
  };

  const REASONS = {
    lineBreak: [
      'a\u2028b',
      'A title is one line. Remove the line break.',
      'Başlık tek satırdır. Satır sonunu kaldırın.',
    ],
    tab: [
      'a\tb',
      'A title cannot hold a tab. Put a space in its place.',
      'Başlıkta sekme olamaz. Yerine boşluk koyun.',
    ],
    direction: [
      'gpj\u202Eexe',
      'The title holds a hidden mark that turns the direction of the text. Remove it: it can make the title read in another order than it was written.',
      'Başlıkta yazının yönünü çeviren gizli bir işaret var. Kaldırın: başlığın yazıldığından farklı bir sırayla okunmasına yol açabilir.',
    ],
    control: [
      'a\u0007b',
      'The title holds a control character, which cannot be seen. Remove it.',
      'Başlıkta görünmeyen bir denetim karakteri var. Kaldırın.',
    ],
  } as const;

  test('each character the server refuses in a title has its own reason, said as it is pasted, and Add asks nothing', async () => {
    const { api, made } = counting();
    const view = await visit(api);
    const someone = person();
    const field = view.getByRole('textbox', { name: 'New item' });
    const said = new Set<string>();
    for (const [pasted, reason] of Object.values(REASONS)) {
      await someone.clear(field);
      await pasteInto(someone, field, pasted);
      expect((field as HTMLInputElement).value).toBe(pasted);
      expect(saidBeside(field)).toBe(reason);
      await someone.keyboard('{Enter}');
      await settle();
      said.add(saidBeside(field));
      expectFocusOn(field);
    }
    expect(said.size).toBe(Object.keys(REASONS).length);
    expect(made).toEqual([]);
    await expectNoAxeViolations(view.container);
    view.unmount();
  });

  test('the same reasons are said in Turkish', async () => {
    const view = await visit(counting().api, { locale: 'tr' });
    const someone = person();
    const field = view.getByRole('textbox', { name: 'Yeni iş' });
    for (const [pasted, , reason] of Object.values(REASONS)) {
      await someone.clear(field);
      await pasteInto(someone, field, pasted);
      expect(saidBeside(field)).toBe(reason);
    }
    view.unmount();
  });

  test('a title of only spaces, or only invisible characters, says so when it is added or saved, and an emptied title asks for one', async () => {
    const { api, made, changed } = counting();
    const view = await visit(api);
    const someone = person();
    const field = view.getByRole('textbox', { name: 'New item' });
    await someone.type(field, '   ');
    // Typing is not yet trying: the reason waits for Add.
    expect(saidBeside(field)).toBe('');
    await someone.click(view.getByRole('button', { name: 'Add item' }));
    await settle();
    expect(saidBeside(field)).toBe('This title is only spaces. Write something people can see.');
    expectFocusOn(field);
    await someone.clear(field);
    await pasteInto(someone, field, '\u200B\u200D');
    await someone.keyboard('{Enter}');
    await settle();
    expect(saidBeside(field)).toBe(
      'This title is only invisible characters. Write something people can see.',
    );
    await someone.type(field, 'x');
    expect(saidBeside(field)).toBe('');

    await someone.click(view.getByRole('button', { name: 'Edit Item 1' }));
    const title = view.getByRole('textbox', { name: 'Title' });
    await someone.clear(title);
    await someone.type(title, 'a{Backspace}');
    await someone.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(saidBeside(title)).toBe('Write a title.');
    expectFocusOn(title);
    expect(made).toEqual([]);
    expect(changed).toEqual([]);
    view.unmount();
  });

  test('in the edit form, a title left with only spaces or only invisible characters is said while it is typed, not only on Save', async () => {
    const { api, changed } = counting();
    const view = await visit(api);
    const someone = person();
    await someone.click(view.getByRole('button', { name: 'Edit Item 1' }));
    const title = view.getByRole('textbox', { name: 'Title' });
    await someone.clear(title);
    await someone.type(title, '   ');
    expect(saidBeside(title)).toBe('This title is only spaces. Write something people can see.');
    await someone.clear(title);
    await pasteInto(someone, title, '\u200B\u2060');
    expect(saidBeside(title)).toBe(
      'This title is only invisible characters. Write something people can see.',
    );
    // A title with padding is counted once trimmed: 200 emoji between spaces are not too long.
    await someone.clear(title);
    await pasteInto(someone, title, ` ${'\u{1F600}'.repeat(200)}  `);
    expect(saidBeside(title)).toBe('');
    await someone.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(changed).toEqual([{ title: '\u{1F600}'.repeat(200) }]);
    view.unmount();
  });

  test('the reasons for an empty or blank title are said in Turkish', async () => {
    const view = await visit(counting().api, { locale: 'tr' });
    const someone = person();
    const field = view.getByRole('textbox', { name: 'Yeni iş' });
    await someone.type(field, '  {Enter}');
    await settle();
    expect(saidBeside(field)).toBe(
      'Bu başlık yalnızca boşluklardan oluşuyor. Görülebilen bir şey yazın.',
    );
    await someone.clear(field);
    await pasteInto(someone, field, '\u200B');
    await someone.keyboard('{Enter}');
    await settle();
    expect(saidBeside(field)).toBe(
      'Bu başlık yalnızca görünmeyen karakterlerden oluşuyor. Görülebilen bir şey yazın.',
    );
    await someone.click(view.getByRole('button', { name: 'Item 1 işini düzenle' }));
    const title = view.getByRole('textbox', { name: 'Başlık' });
    await someone.clear(title);
    await someone.keyboard('{Enter}');
    await settle();
    expect(saidBeside(title)).toBe('Bir başlık yazın.');
    view.unmount();
  });

  test('a pasted title over 200 characters is kept whole and said too long; 200 emoji are 200 characters and are sent', async () => {
    const { api, made } = counting();
    const view = await visit(api);
    const someone = person();
    const field = view.getByRole('textbox', { name: 'New item' });
    expect(field.hasAttribute('maxlength')).toBe(false);
    await pasteInto(someone, field, 'x'.repeat(201));
    expect((field as HTMLInputElement).value).toBe('x'.repeat(201));
    expect(saidBeside(field)).toBe('A title is at most 200 characters; this one has 201.');
    await someone.keyboard('{Enter}');
    await settle();
    expect(made).toEqual([]);
    expect((field as HTMLInputElement).value).toBe('x'.repeat(201));

    await someone.clear(field);
    await pasteInto(someone, field, '\u{1F600}'.repeat(200));
    expect(saidBeside(field)).toBe('');
    await someone.keyboard('{Enter}');
    await settle();
    expect(made).toEqual([{ title: '\u{1F600}'.repeat(200) }]);
    view.unmount();
  });

  test('details over 10,000 characters are kept whole and said too long, and Save asks nothing; 10,000 emoji are not', async () => {
    const { api, changed } = counting();
    const view = await visit(api);
    const someone = person();
    await someone.click(view.getByRole('button', { name: 'Edit Item 1' }));
    const details = view.getByRole('textbox', { name: 'Details' });
    expect(details.hasAttribute('maxlength')).toBe(false);
    await pasteInto(someone, details, 'y'.repeat(10_001));
    expect((details as HTMLTextAreaElement).value).toHaveLength(10_001);
    expect(saidBeside(details)).toBe(
      'The details are at most 10,000 characters; these have 10,001.',
    );
    await someone.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(changed).toEqual([]);
    expectFocusOn(details);

    await someone.clear(details);
    await pasteInto(someone, details, '\u{1F600}'.repeat(10_000));
    expect(saidBeside(details)).toBe('');
    await someone.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(changed).toEqual([{ body: '\u{1F600}'.repeat(10_000) }]);
    view.unmount();
  });

  test('length reasons are said in Turkish', async () => {
    const view = await visit(counting().api, { locale: 'tr' });
    const someone = person();
    const field = view.getByRole('textbox', { name: 'Yeni iş' });
    await pasteInto(someone, field, 'x'.repeat(201));
    expect(saidBeside(field)).toBe(
      'Başlık en fazla 200 karakter olabilir; bunda 201 karakter var.',
    );
    await someone.click(view.getByRole('button', { name: 'Item 1 işini düzenle' }));
    const details = view.getByRole('textbox', { name: 'Ayrıntılar' });
    await pasteInto(someone, details, 'y'.repeat(10_001));
    expect(saidBeside(details)).toBe(
      'Ayrıntılar en fazla 10.000 karakter olabilir; bunlarda 10.001 karakter var.',
    );
    view.unmount();
  });
});

describe('the buttons of a row', () => {
  test('each says which item it is for, in either language, beginning with the word it shows', async () => {
    const items = [anItem(1), anItem(2, { state: 'done' })];
    const view = await visit({ workItems: () => Promise.resolve(page(items)) });
    for (const name of [
      'Mark done: Item 1',
      'Edit Item 1',
      'Delete Item 1',
      'Reopen Item 2',
      'Edit Item 2',
      'Delete Item 2',
    ]) {
      expect(view.getByRole('button', { name })).toBeDefined();
    }
    view.unmount();
    const turkish = await visit(
      { workItems: () => Promise.resolve(page(items)) },
      { locale: 'tr' },
    );
    for (const name of [
      'Item 1 işini bitti olarak işaretle',
      'Item 1 işini düzenle',
      'Item 1 işini sil',
      'Item 2 işini yeniden aç',
    ]) {
      expect(turkish.getByRole('button', { name })).toBeDefined();
    }
    turkish.unmount();
  });
});

describe('the List view, from the keyboard', () => {
  const three: Partial<Api> = {
    workItems: () => Promise.resolve(page([anItem(3), anItem(2), anItem(1)])),
  };
  const rows = (view: Awaited<ReturnType<typeof visit>>): HTMLElement[] =>
    within(view.getByRole('main')).getAllByRole('listitem');

  test('one row is in the Tab order; the arrows, Home and End walk the rows, and Enter opens the row’s form', async () => {
    const view = await visit(three);
    const someone = person();
    expect(rows(view).map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    act(() => {
      nth(rows(view), 0).focus();
    });
    await someone.keyboard('{ArrowDown}');
    expectFocusOn(nth(rows(view), 1));
    await someone.keyboard('{ArrowDown}{ArrowDown}');
    expectFocusOn(nth(rows(view), 2));
    await someone.keyboard('{Home}');
    expectFocusOn(nth(rows(view), 0));
    await someone.keyboard('{End}');
    expectFocusOn(nth(rows(view), 2));
    await someone.keyboard('{ArrowUp}');
    expectFocusOn(nth(rows(view), 1));
    // The row last walked to is the one Tab comes back to.
    expect(rows(view).map((row) => row.tabIndex)).toEqual([-1, 0, -1]);
    await someone.keyboard('{Enter}');
    await settle();
    const title = view.getByRole('textbox', { name: 'Title' });
    expectFocusOn(title);
    expect((title as HTMLInputElement).value).toBe('Item 2');
    await someone.keyboard('{Escape}');
    await settle();
    expectFocusOn(nth(rows(view), 1));
    view.unmount();
  });

  test('a key on one of a row’s buttons is the button’s, not the row’s', async () => {
    const view = await visit(three);
    act(() => {
      view.getByRole('button', { name: 'Edit Item 3' }).focus();
    });
    await person().keyboard('{ArrowDown}');
    expectFocusOn(view.getByRole('button', { name: 'Edit Item 3' }));
    view.unmount();
  });

  test('a 200-character title wraps inside its row rather than widening it', async () => {
    const long = `${'Uzun başlık İŞ ışık '.repeat(10).trim()}!`;
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1, { title: long })])),
    });
    const title = within(nth(rows(view), 0)).getByText(long);
    expect(title.className).toContain('wrap-anywhere');
    view.unmount();
  });
});

describe('the views of the list', () => {
  test('List is the view, chosen in a tablist, and an address naming no view or an unknown one opens it', async () => {
    for (const path of ['/w/acme/projects/none', '/w/acme/projects/none?view=board']) {
      const view = await visit({ workItems: () => Promise.resolve(page([anItem(1)])) }, { path });
      const tabs = view.getByRole('tablist', { name: 'Views' });
      const list = within(tabs).getByRole('tab', { name: 'List' });
      expect(list.getAttribute('aria-selected')).toBe('true');
      const panel = view.getByRole('tabpanel', { name: 'List' });
      expect(within(panel).getByText('Item 1')).toBeDefined();
      view.unmount();
    }
  });

  test('the filter keeps the view, and the view keeps the filter, in the address', async () => {
    const view = await visit(
      { workItems: () => Promise.resolve(page([anItem(1)])) },
      { path: '/w/acme/projects/none?view=list' },
    );
    await person().click(view.getByRole('button', { name: 'Open' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none?state=open');
    view.unmount();
  });

  test('in Turkish, the tabs and the columns are Turkish', async () => {
    const view = await visit(
      { workItems: () => Promise.resolve(page([anItem(1)])) },
      { locale: 'tr' },
    );
    expect(view.getByRole('tablist', { name: 'Görünümler' })).toBeDefined();
    expect(view.getByRole('tab', { name: 'Liste' })).toBeDefined();
    view.unmount();
  });
});

describe('deleting an item', () => {
  test('the question names the item, whole, so the right one of a long list is deleted', async () => {
    const title = `${'\u{1F680}'.repeat(150)} İŞ ışık`;
    const view = await visit({
      workItems: () => Promise.resolve(page([anItem(1, { title })])),
    });
    await person().click(view.getByRole('button', { name: `Delete ${title}` }));
    const dialog = view.getByRole('dialog');
    expect(dialog.textContent).toContain(`“${title}” is deleted for everybody`);
    await person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    view.unmount();
    const turkish = await visit(
      { workItems: () => Promise.resolve(page([anItem(1, { title: 'Iğdır sayımı' })])) },
      { locale: 'tr' },
    );
    await person().click(turkish.getByRole('button', { name: 'Iğdır sayımı işini sil' }));
    expect(turkish.getByRole('dialog').textContent).toContain(
      '“Iğdır sayımı” çalışma alanındaki herkes için silinir',
    );
    turkish.unmount();
  });

  test('a failed delete is said, and taken back when the same delete then succeeds', async () => {
    let fail = true;
    let items = [anItem(1), anItem(2)];
    const view = await visit({
      workItems: () => Promise.resolve(page(items)),
      deleteWorkItem: (_workspace, id) => {
        if (fail) return Promise.reject(new ApiError(500, 'INTERNAL', 'down'));
        items = items.filter((item) => item.id !== id);
        return Promise.resolve();
      },
    });
    const remove = async (): Promise<void> => {
      await person().click(view.getByRole('button', { name: 'Delete Item 1' }));
      await person().click(
        within(view.getByRole('dialog')).getByRole('button', { name: 'Delete' }),
      );
      await settle();
    };
    await remove();
    expect(view.getByText(/The item was not deleted\./)).toBeDefined();
    fail = false;
    await remove();
    expect(view.queryByText('Item 1')).toBeNull();
    expect(view.queryByText(/The item was not deleted\./)).toBeNull();
    view.unmount();
  });

  test('its button is quiet on every row: the danger tone only under the pointer or focus', async () => {
    const view = await visit({ workItems: () => Promise.resolve(page([anItem(1)])) });
    const button = view.getByRole('button', { name: 'Delete Item 1' });
    const classes = button.className.split(' ');
    expect(classes).not.toContain('bg-danger-subtle');
    expect(classes).not.toContain('text-danger-text');
    expect(classes).toContain('hover:text-danger-text');
    view.unmount();
  });
});

describe('where the server does not run the module', () => {
  test('the address is not found and nothing of projects is asked for, drawn or offered', async () => {
    const view = await visit(
      {
        // The test's own double: a call to it fails the test by name.
        workItems: () => {
          throw new Error('asked for work items on a server that does not run them');
        },
      },
      { modules: ['chat'] },
    );
    expect(view.queryByRole('heading', { level: 1, name: 'No project' })).toBeNull();
    expect(view.queryByRole('link', { name: 'Projects' })).toBeNull();
    view.unmount();
  });

  test('the rail offers it where it runs, beside chat or alone', async () => {
    for (const modules of [['chat', 'projects'], ['projects']] as const) {
      const view = await visit({ workItems: () => Promise.resolve(page([])) }, { modules });
      expect(view.getByRole('link', { name: 'Projects' })).toBeDefined();
      view.unmount();
    }
  });
});

describe('an item a link opens', () => {
  const PROJECT = '0199155c-9000-7b7f-8c11-2a4d3f9e1b70';
  const opened = (view: Awaited<ReturnType<typeof visit>>): HTMLElement =>
    view.getByRole('region', { name: /Opened item/ });

  test('in a project, archived or not, past the first page, it opens on its project’s screen with the item in the panel, the address replaced', async () => {
    const far = anItem(183, { projectId: PROJECT, title: 'Legal approval' });
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1)], anItem(1).id)),
        workItem: () => Promise.resolve(far),
      },
      { path: `/w/acme/projects/none?item=${far.id}` },
    );
    // In place of the No project address, so Back does not land on a screen that says the item has no project.
    expect(view.world.history.stack).toEqual([`/w/acme/projects/p/${PROJECT}?item=${far.id}`]);
    view.unmount();
  });

  test('one that is gone, or out of reach, is said as gone with the way back, not as a failure to retry', async () => {
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1)])),
        workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')),
      },
      { path: `/w/acme/projects/none?item=${anItem(9).id}` },
    );
    const section = opened(view);
    expect(section.textContent).toContain('This item is no longer available.');
    // Said where focus is, so a keyboard and a screen reader meet it, not the page's start.
    expect(section.contains(document.activeElement)).toBe(true);
    expect(within(section).queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(view.getByText('Item 1')).toBeDefined();
    await person().click(within(section).getByRole('button', { name: 'Close' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none');
    // Focus is on the screen's heading, where the keyboard goes on from, not lost to the page.
    expectFocusOn(view.getByRole('heading', { level: 1, name: 'No project' }));
    view.unmount();
  });

  test('an address whose item is not an id opens nothing and asks for nothing', async () => {
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1)])),
        workItem: () => {
          throw new Error('asked for a malformed id');
        },
      },
      { path: '/w/acme/projects/none?item=not-an-id' },
    );
    expect(view.queryByRole('region', { name: /Opened item/ })).toBeNull();
    view.unmount();
  });
});

describe('the module’s other addresses and the opened item’s ends', () => {
  test('an item’s own address goes on to where it lives: one with no project to No project with it open, the address replaced', async () => {
    const loose = anItem(4);
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([anItem(1), loose])),
        workItem: () => Promise.resolve(loose),
      },
      { path: `/w/acme/projects/i/${loose.id}` },
    );
    await settle();
    expect(view.world.history.stack).toEqual([`/w/acme/projects/none?item=${loose.id}`]);
    view.unmount();
  });

  test('an item’s own address sends one in a project to that project with it open; one gone says so with the way back; a failure can be asked again', async () => {
    const PROJECT = '0199155c-9000-7b7f-8c11-2a4d3f9e1b72';
    const placed = anItem(5, { projectId: PROJECT });
    const inProject = await visit(
      { workItem: () => Promise.resolve(placed) },
      { path: `/w/acme/projects/i/${placed.id}` },
    );
    await settle();
    expect(inProject.world.history.stack).toEqual([
      `/w/acme/projects/p/${PROJECT}?item=${placed.id}`,
    ]);
    inProject.unmount();

    const gone = await visit(
      { workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')) },
      { path: `/w/acme/projects/i/${placed.id}` },
    );
    await settle();
    expect(gone.getByText(/This item is no longer available\./).getAttribute('role')).toBe(
      'status',
    );
    await person().click(gone.getByRole('link', { name: 'Back to the overview' }));
    await settle();
    expect(gone.world.history.stack.at(-1)).toBe('/w/acme/projects');
    gone.unmount();

    let asked = 0;
    const failed = await visit(
      {
        workItem: () => {
          asked += 1;
          return asked === 1
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
            : Promise.resolve(placed);
        },
      },
      { path: `/w/acme/projects/i/${placed.id}` },
    );
    await settle();
    expect(failed.getByText('The item could not be loaded')).toBeDefined();
    await person().click(failed.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBe(2);
    expect(failed.world.history.stack.at(-1)).toBe(
      `/w/acme/projects/p/${PROJECT}?item=${placed.id}`,
    );
    failed.unmount();
  });

  test('the only item of the list, opened, is drawn once, above an empty list rather than an invitation', async () => {
    const only = anItem(1);
    const view = await visit(
      {
        workItems: () => Promise.resolve(page([only])),
        workItem: () => Promise.resolve(only),
      },
      { path: `/w/acme/projects/none?item=${only.id}` },
    );
    await settle();
    expect(view.getAllByText('Item 1')).toHaveLength(1);
    expect(view.queryByText(/Add the first/)).toBeNull();
    view.unmount();
  });

  test('choosing the view the list is on keeps its address', async () => {
    const view = await visit(
      { workItems: () => Promise.resolve(page([anItem(1)])) },
      { path: '/w/acme/projects/none?state=open' },
    );
    await person().click(view.getByRole('tab', { name: 'List' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/none?state=open');
    view.unmount();
  });

  test('New project’s address opens its dialog over the Overview, and closing it leaves the Overview, the address replaced', async () => {
    const view = await visit(
      {},
      {
        path: '/w/acme/projects/new',
      },
    );
    await settle();
    const dialog = view.getByRole('dialog');
    await person().keyboard('{Escape}');
    await settle();
    expect(dialog.isConnected).toBe(false);
    expect(view.world.history.stack).toEqual(['/w/acme/projects']);
    view.unmount();
  });

  test('on the Overview, an item of a project no longer in use says so; one that failed to load is asked for again', async () => {
    const PROJECT = '0199155c-9000-7b7f-8c11-2a4d3f9e1b71';
    const far = anItem(7, { projectId: PROJECT, title: 'Eski iş' });
    const view = await visit(
      { workItem: () => Promise.resolve(far) },
      { path: `/w/acme/projects?item=${far.id}` },
    );
    await settle();
    expect(view.getByRole('region', { name: /Opened item/ }).textContent).toContain(
      'In a project that is no longer in use',
    );
    view.unmount();

    const inUse = await visit(
      {
        workItem: () => Promise.resolve(far),
        projectOverview: () =>
          Promise.resolve({
            rows: [
              {
                projectId: PROJECT,
                name: 'Gebze deposu',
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
              },
            ],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
      },
      { path: `/w/acme/projects?item=${far.id}` },
    );
    await settle();
    expect(inUse.getByRole('region', { name: /Opened item/ }).textContent).toContain(
      'Project: Gebze deposu',
    );
    inUse.unmount();

    let asked = 0;
    const retried = await visit(
      {
        workItem: () => {
          asked += 1;
          return asked === 1
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
            : Promise.resolve(far);
        },
      },
      { path: `/w/acme/projects?item=${far.id}` },
    );
    await settle();
    const section = retried.getByRole('region', { name: /Opened item/ });
    expect(section.textContent).toContain('The item could not be loaded');
    await person().click(within(section).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBe(2);
    expect(retried.getByRole('region', { name: /Opened item/ }).textContent).toContain('Eski iş');
    retried.unmount();
  });
});
