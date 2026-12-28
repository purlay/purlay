/**
 * The List view as a keyboard walks it: one row in the Tab order, ↑ and ↓ to the next row and back, Home and End to the ends,
 * never past either. The app draws it today with the one item a link opened (`opened-item.tsx`), where a walk has nowhere to
 * go; the view is a pluggable one that takes any number of items (`item-views.ts`), so its walk is held here, with several.
 */
import { describe, expect, test } from 'bun:test';
import { useState } from 'react';
import { act, within } from '@testing-library/react';
import { WORK_ITEM_BODY_MAX, type WorkItem, type WorkspaceMember } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { Toaster } from '../../../ui/toast';
import { WorkToaster } from '../parts/work-toast';
import { installDom } from '../../../testing/dom';
import { ALICE, IDS, aSignedInApi, someMembers } from '../../../testing/fixtures';
import type { Api } from '../../../data/api';
import { renderApp } from '../../../testing/render';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { inTrash } from '../testing/project-world';
import ListView from './list-view';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const anItem = (n: number, title: string): WorkItem => ({
  id: `0199155c-${(0x7100 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`,
  rank: null,
  title,
  body: '',
  bodyFormat: 'plain',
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
});

const TITLES = ['Çorum teklifi', 'İzmir sevkiyatı', 'Şile kurulumu', 'Ağrı denetimi'];

const draw = async (): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <ListView
          items={TITLES.map((title, at) => anItem(at + 1, title))}
          members={[]}
          canDelete={() => true}
          arrival={() => ({})}
          label="Items"
          scope="all"
          heading={{ current: null }}
        />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi({}) },
  );
  await settle();
  return view;
};

/** The title of the row that has focus, read from its name. */
const focusedRow = (): string | undefined =>
  TITLES.find((title) => document.activeElement?.getAttribute('aria-label')?.startsWith(title));

describe('the List walked by the keyboard', () => {
  test('one row is in the Tab order, and the arrows, Home and End move between the rows, never past the ends', async () => {
    const view = await draw();
    const rows = [...view.getByRole('list', { name: 'Items' }).querySelectorAll('[data-item-row]')];
    expect(rows.map((row) => row.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1']);

    const keys = person();
    await keys.tab();
    expect(focusedRow()).toBe('Çorum teklifi');
    await keys.keyboard('{ArrowDown}');
    expect(focusedRow()).toBe('İzmir sevkiyatı');
    await keys.keyboard('{ArrowDown}');
    expect(focusedRow()).toBe('Şile kurulumu');
    await keys.keyboard('{ArrowUp}');
    expect(focusedRow()).toBe('İzmir sevkiyatı');
    await keys.keyboard('{End}');
    expect(focusedRow()).toBe('Ağrı denetimi');
    await keys.keyboard('{ArrowDown}');
    expect(focusedRow()).toBe('Ağrı denetimi');
    await keys.keyboard('{Home}');
    expect(focusedRow()).toBe('Çorum teklifi');
    await keys.keyboard('{ArrowUp}');
    expect(focusedRow()).toBe('Çorum teklifi');
    view.unmount();
  });
});

/** What the tests below can reach of the list they draw: the calls it made. */
interface Drawn {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly updates: { readonly id: string; readonly input: unknown }[];
  readonly deleted: string[];
}

interface Options {
  readonly items?: readonly WorkItem[];
  readonly members?: readonly WorkspaceMember[];
  readonly canDelete?: boolean;
  /** Answers an update with this failure instead of success. */
  readonly refuse?: ApiError;
  readonly over?: Partial<Api>;
}

/** A list that keeps its items as the server would: a delete or an update takes effect, and the list is drawn again. */
const drawWorld = async ({
  items = TITLES.map((title, at) => anItem(at + 1, title)),
  members = [],
  canDelete = true,
  refuse,
  over = {},
}: Options = {}): Promise<Drawn> => {
  const updates: { id: string; input: unknown }[] = [];
  const deleted: string[] = [];
  let remove: (id: string) => void = () => undefined;
  let apply: (id: string, change: Partial<WorkItem>) => void = () => undefined;
  const heading: { current: HTMLHeadingElement | null } = { current: null };
  const World = (): React.JSX.Element => {
    const [held, setHeld] = useState(items);
    remove = (id): void => {
      setHeld((was) => was.filter((item) => item.id !== id));
    };
    apply = (id, change): void => {
      setHeld((was) => was.map((item) => (item.id === id ? { ...item, ...change } : item)));
    };
    return (
      <>
        <h1
          tabIndex={-1}
          ref={(node) => {
            heading.current = node;
          }}
        >
          Work
        </h1>
        <ListView
          items={held}
          members={members}
          canDelete={() => canDelete}
          arrival={() => ({})}
          label="Items"
          scope="all"
          heading={heading}
        />
        <Toaster dismissLabel="Dismiss" />
        <WorkToaster />
      </>
    );
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <World />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({
        updateWorkItem: (_workspace, id, input) => {
          updates.push({ id, input });
          if (refuse !== undefined) return Promise.reject(refuse);
          apply(id, { ...input });
          return Promise.resolve({ ...anItem(1, 'saved'), previousUpdatedBy: null });
        },
        deleteWorkItem: (_workspace, id) => {
          deleted.push(id);
          remove(id);
          return Promise.resolve({
            deletionId: '019a0000-0000-7000-8000-0000000000de',
            subItems: 2,
          });
        },
        ...over,
      }),
    },
  );
  await settle();
  return { view, updates, deleted };
};

const rowOf = (view: Drawn['view'], title: string): HTMLElement => {
  const row = view
    .getByRole('list', { name: 'Items' })
    .querySelector<HTMLElement>(`[data-item-row][aria-label^="${title}"]`);
  if (row === null) throw new Error(`no row for ${title}`);
  return row;
};

describe('the List edits and changes an item', () => {
  test('Enter on a row opens its form with the caret in the title, and a saved change sends only what changed and closes it', async () => {
    const { view, updates } = await drawWorld({ members: someMembers() });
    const keys = person();
    const first = rowOf(view, 'Şile kurulumu');
    first.focus();
    await keys.keyboard('{Enter}');
    const title = view.getByLabelText('Title');
    expectFocusOn(title);

    await keys.type(title, '{Backspace}'.repeat('Şile kurulumu'.length));
    await keys.type(title, '  Şile montajı ');
    await keys.type(view.getByLabelText('Details'), 'Kapıdan önce ara');
    await keys.selectOptions(view.getByLabelText('Assignee'), ALICE.displayName);
    await keys.click(view.getByRole('button', { name: 'Save' }));
    await settle();

    expect(updates).toEqual([
      {
        id: anItem(3, 'Şile kurulumu').id,
        input: {
          title: 'Şile montajı',
          body: 'Kapıdan önce ara',
          bodyFormat: 'plain',
          assigneeId: ALICE.id,
        },
      },
    ]);
    expect(view.queryByLabelText('Title')).toBeNull();
    expect(rowOf(view, 'Şile montajı').getAttribute('aria-label')).toBe(
      'Şile montajı, Open, Alice',
    );
    view.unmount();
  });

  test('Save with nothing changed closes the form without asking the server', async () => {
    const { view, updates } = await drawWorld();
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit Çorum teklifi' }));
    await keys.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(updates).toEqual([]);
    expect(view.queryByLabelText('Title')).toBeNull();
    expectFocusOn(rowOf(view, 'Çorum teklifi'));
    view.unmount();
  });

  test('Escape and Cancel close the form and give focus back to the row; Shift+Escape stays the page’s', async () => {
    const { view } = await drawWorld();
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit İzmir sevkiyatı' }));
    await keys.keyboard('{Shift>}{Escape}{/Shift}');
    expect(view.queryByLabelText('Title')).not.toBeNull();
    await keys.keyboard('{Escape}');
    expect(view.queryByLabelText('Title')).toBeNull();
    expectFocusOn(rowOf(view, 'İzmir sevkiyatı'));

    await keys.click(view.getByRole('button', { name: 'Edit Ağrı denetimi' }));
    await keys.click(view.getByRole('button', { name: 'Cancel' }));
    expect(view.queryByLabelText('Title')).toBeNull();
    expectFocusOn(rowOf(view, 'Ağrı denetimi'));
    view.unmount();
  });

  test('only one form is open: opening another item’s closes the first', async () => {
    const { view } = await drawWorld();
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit Çorum teklifi' }));
    await keys.click(view.getByRole('button', { name: 'Edit Şile kurulumu' }));
    const forms = view.getAllByLabelText('Title');
    expect(forms).toHaveLength(1);
    expect((forms[0] as HTMLInputElement).value).toBe('Şile kurulumu');
    expectFocusOn(forms[0] ?? null);
    view.unmount();
  });

  test('a title with nothing to see is said at once, and Save sends nothing and puts the caret back in it', async () => {
    const { view, updates } = await drawWorld();
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit Çorum teklifi' }));
    await keys.type(view.getByLabelText('Title'), '{Backspace}'.repeat('Çorum teklifi'.length));
    expect(view.getByText('Write a title.')).not.toBeNull();
    await keys.click(view.getByRole('button', { name: 'Save' }));
    expect(updates).toEqual([]);
    expectFocusOn(view.getByLabelText('Title'));
    view.unmount();
  });

  test('details over the limit are counted beside the field and Save puts the caret there', async () => {
    const { view, updates } = await drawWorld({
      items: [{ ...anItem(1, 'Çorum teklifi'), body: 'ş'.repeat(WORK_ITEM_BODY_MAX) }],
    });
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit Çorum teklifi' }));
    const details = view.getByLabelText('Details');
    // Details already at the limit: one more letter is one past it.
    await keys.type(details, 'ş');
    const alert = view.getByRole('alert');
    expect(alert.textContent).toContain('at most');
    expect(details.getAttribute('aria-invalid')).toBe('true');
    await keys.click(view.getByRole('button', { name: 'Save' }));
    expect(updates).toEqual([]);
    expectFocusOn(details);
    view.unmount();
  });

  test('a refusal naming the title is said beside it, keeps the form open with the caret there, and typing clears it', async () => {
    const { view } = await drawWorld({
      refuse: new ApiError(422, 'VALIDATION_FAILED', 'no', { title: 'bad' }),
    });
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit Çorum teklifi' }));
    await keys.type(view.getByLabelText('Title'), '!');
    await keys.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(view.getByLabelText('Title').getAttribute('aria-invalid')).toBe('true');
    expectFocusOn(view.getByLabelText('Title'));
    // It was said in place, so no toast repeats it.
    expect(within(view.getByRole('status')).queryByText(/not saved/)).toBeNull();
    await keys.type(view.getByLabelText('Title'), '?');
    expect(view.getByLabelText('Title').getAttribute('aria-invalid')).toBeNull();
    view.unmount();
  });

  test('a refusal naming the details puts the caret in them and says why beside the field', async () => {
    const { view } = await drawWorld({
      refuse: new ApiError(422, 'VALIDATION_FAILED', 'no', { body: 'bad' }),
    });
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit Çorum teklifi' }));
    await keys.type(view.getByLabelText('Details'), 'x');
    await keys.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expectFocusOn(view.getByLabelText('Details'));
    expect(view.getByRole('alert')).not.toBeNull();
    await keys.type(view.getByLabelText('Details'), 'y');
    expect(view.queryByRole('alert')).toBeNull();
    view.unmount();
  });

  test('any other failure of a save is a toast, and the form stays open', async () => {
    const { view } = await drawWorld({ refuse: new ApiError(500, 'INTERNAL', 'boom') });
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Edit Çorum teklifi' }));
    await keys.type(view.getByLabelText('Title'), '!');
    await keys.click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(within(view.getByRole('status')).getByText(/The change was not saved\./)).not.toBeNull();
    expect(view.queryByLabelText('Title')).not.toBeNull();
    view.unmount();
  });

  test('an assignee who left is named as such and kept in the form, and a known one is shown by name', async () => {
    const gone = { ...anItem(9, 'Sivas'), assigneeId: IDS.bob };
    const known = { ...anItem(10, 'Van'), assigneeId: IDS.alice };
    const { view } = await drawWorld({
      items: [gone, known],
      members: someMembers().filter((member) => member.user.id === IDS.alice),
    });
    expect(rowOf(view, 'Sivas').textContent).toContain('Assigned to a former member');
    expect(rowOf(view, 'Van').textContent).toContain('Alice');
    await person().click(view.getByRole('button', { name: 'Edit Sivas' }));
    const select = view.getByLabelText('Assignee') as HTMLSelectElement;
    expect(select.value).toBe(IDS.bob);
    expect([...select.options].map((option) => option.text)).toContain(
      'Assigned to a former member',
    );
    view.unmount();
  });

  test('marking done asks the server and the row reads Done; a done item offers to reopen', async () => {
    const { view, updates } = await drawWorld();
    const keys = person();
    await keys.click(view.getByRole('button', { name: 'Mark done: Çorum teklifi' }));
    await settle();
    expect(updates.map((update) => update.input)).toEqual([{ state: 'done' }]);
    expect(rowOf(view, 'Çorum teklifi').getAttribute('aria-label')).toContain('Done');
    await keys.click(view.getByRole('button', { name: 'Reopen Çorum teklifi' }));
    await settle();
    expect(updates[1]?.input).toEqual({ state: 'open' });
    view.unmount();
  });

  test('a failed mark is a toast naming the failure', async () => {
    const { view } = await drawWorld({ refuse: new ApiError(500, 'INTERNAL', 'boom') });
    await person().click(view.getByRole('button', { name: 'Mark done: Çorum teklifi' }));
    await settle();
    expect(within(view.getByRole('status')).getByText(/The change was not saved\./)).not.toBeNull();
    view.unmount();
  });
});

describe('the List deletes an item', () => {
  const confirm = async (view: Drawn['view'], title: string): Promise<void> => {
    const keys = person();
    await keys.click(view.getByRole('button', { name: `Delete ${title}` }));
    await settle();
  };

  test('Delete is only offered where the person may, and the item goes at once, said with Undo', async () => {
    const closed = await drawWorld({ canDelete: false });
    expect(closed.view.queryByRole('button', { name: 'Delete Çorum teklifi' })).toBeNull();
    closed.view.unmount();

    const { view, deleted } = await drawWorld();
    await person().click(view.getByRole('button', { name: 'Delete İzmir sevkiyatı' }));
    await settle();
    expect(deleted).toHaveLength(1);
    expect(
      within(view.getByRole('list', { name: 'Items' })).queryByText('İzmir sevkiyatı'),
    ).toBeNull();
    expect(await view.findByText('Moved to the trash with the 2 items under it')).toBeDefined();
    view.unmount();
  });

  const lost = (): Promise<never> => Promise.reject(new ApiError(0, 'NETWORK', 'lost'));

  test('made, its answer lost, is said as any other, with Undo, never as not deleted', async () => {
    const { view } = await drawWorld({
      over: {
        deleteWorkItem: lost,
        trashedItem: (_workspace, itemId) => Promise.resolve(inTrash(itemId, { subItems: 2 })),
      },
    });
    await confirm(view, 'İzmir sevkiyatı');
    expect(await view.findByText('Moved to the trash with the 2 items under it')).toBeDefined();
    expect(view.getByRole('button', { name: 'Undo' })).toBeDefined();
    expect(view.queryByText(/not deleted/)).toBeNull();
    view.unmount();
  });

  test('deleted by somebody else first is said to have been gone, never as not deleted', async () => {
    const { view } = await drawWorld({
      over: {
        deleteWorkItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')),
      },
    });
    await confirm(view, 'İzmir sevkiyatı');
    expect(
      await view.findByText('That item was already gone, so there was nothing to delete.'),
    ).toBeDefined();
    expect(view.queryByText(/not deleted/)).toBeNull();
    view.unmount();
  });

  test('refused says why, and a delete that succeeds afterwards takes that back', async () => {
    let refusals = 1;
    const { view } = await drawWorld({
      over: {
        deleteWorkItem: () => {
          if (refusals === 0)
            return Promise.resolve({
              deletionId: '019a0000-0000-7000-8000-0000000000de',
              subItems: 0,
            });
          refusals -= 1;
          return Promise.reject(new ApiError(409, 'TRASH_LIMIT', 'full'));
        },
      },
    });
    await confirm(view, 'İzmir sevkiyatı');
    expect((await view.findByText(/^The item was not deleted\./)).textContent).toMatch(/trash/);
    await confirm(view, 'İzmir sevkiyatı');
    expect(await view.findByText('Moved to the trash')).toBeDefined();
    expect(view.queryByText(/not deleted/)).toBeNull();
    view.unmount();
  });

  test('focus goes to the next row when an item leaves, and to the heading when none is left', async () => {
    const { view } = await drawWorld({ items: [anItem(1, 'Bir'), anItem(2, 'İki')] });
    rowOf(view, 'Bir').focus();
    await confirm(view, 'Bir');
    expectFocusOn(rowOf(view, 'İki'));
    await confirm(view, 'İki');
    expectFocusOn(view.getByRole('heading', { name: 'Work' }));
    view.unmount();
  });

  test('the last row leaving gives focus to the one before it', async () => {
    const { view } = await drawWorld({ items: [anItem(1, 'Bir'), anItem(2, 'İki')] });
    await confirm(view, 'İki');
    expectFocusOn(rowOf(view, 'Bir'));
    view.unmount();
  });
});
