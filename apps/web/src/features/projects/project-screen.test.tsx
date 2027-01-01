/**
 * A project's screen as a person meets it, through the real frame over an API the test writes (approved design, 2026-11-30):
 * its head and views' bar, the List as a tree of stages walked by the keyboard, New item with its type and Add stage for the
 * lead or an admin, a stage's refusal with the server's count, the Board and its keys, the search, filter, grouping and sort
 * kept in the address, the bulk bar, the project's menu, a guest's read-only screen, and the states it loads and fails in.
 */
import { groupNameOf } from '../../testing/group-name';
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type { ChangedWorkItem, ProjectDetail } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { IDS, WHEN, aUser } from '../../testing/fixtures';
import { person } from '../../testing/user';
import {
  DOING,
  DONE,
  ITEMS,
  PROJECT,
  PROJECT_ID,
  ROW,
  STAGE,
  TASK,
  TODO,
  blockingLeadRefusal,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  recordOf,
  rowOf,
  settle,
  stageOf,
  tallViewports,
  type World,
} from './testing/project-world';
import { openCopies } from './testing/open-copies';

installDom();

/**
 * C, the quick way to add: the add row opens on the kind New item remembers (the toolbar's New item opens the dialog in full).
 */
const quickAdd = async (): Promise<void> => {
  act(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await person().keyboard('c');
  await settle();
};
tallViewports();

/** What a screen reader says after an element's name: the words of the elements its `aria-describedby` points at. */
const descriptionOf = (element: Element): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();

/**
 * The fake clock run on by `ms`, then the turns of what React and the answers queued on it. Each turn is a millisecond: a
 * 0 ms timer runs a millisecond on, and Bun's fake clock moves a millisecond on an advance by 0 too.
 */
const onTheClock = async (ms: number): Promise<void> => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
  for (let turn = 0; turn < 9; turn += 1)
    await act(async () => {
      jest.advanceTimersByTime(1);
      await Promise.resolve();
    });
};

afterEach(async () => {
  await clearToasts();
});

describe('the head', () => {
  test('names the project, its health, lead, due date, current stage and progress, and the tab says its name', async () => {
    const world = await open();
    const main = within(world.main());
    expect(main.getByRole('heading', { level: 1, name: PROJECT.name })).toBeDefined();
    expect(world.main().textContent).toContain('Ayşe Yılmaz');
    expect(world.main().textContent).toContain('Hazırlık');
    expect(main.getByRole('progressbar', { name: 'Progress' }).getAttribute('aria-valuenow')).toBe(
      '25',
    );
    expect(document.title).toContain(PROJECT.name);
    await leave(world);
  });

  test('its health is the overview’s, read without the chains: held by a late item of another project, it says so (plan G5)', async () => {
    const asked: (string | undefined)[] = [];
    const world = await open({
      over: {
        projectOverview: (_workspace, _today, _signal, detail) => {
          asked.push(detail);
          return Promise.resolve({
            rows: [
              {
                ...ROW,
                health: 'at_risk',
                reason: {
                  code: 'blocked_by_late',
                  item: 'Kurulum',
                  blocker: 'Tedarikçi onayı',
                  project: 'Satın alma',
                  archived: false,
                  days: 5,
                },
              },
            ],
            noProjectCount: 0,
            myOpenCount: 1,
          });
        },
      },
    });
    expect(world.main().textContent).toContain('Waiting on a late item');
    expect(asked.every((detail) => detail === undefined)).toBe(true);
    await leave(world);
  });

  test('an epic project calls its container Epic, never Stage: the head, the Group menu, Close and No epic (G0c PM-10)', async () => {
    const project: ProjectDetail = {
      ...PROJECT,
      types: PROJECT.types.map((type) =>
        type.contains ? { ...type, name: 'Epic', glyph: 'epic' as const } : type,
      ),
    };
    const world = await open({ project, items: [...ITEMS, item(9, { title: 'Serbest iş' })] });
    const main = within(world.main());
    expect(world.main().textContent).toContain('EpicHazırlık');
    expect(main.getByRole('button', { name: /^Group/ }).textContent).toContain('Epic');
    expect(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close epic' }),
    ).toBeDefined();
    expect(main.getAllByRole('row').some((row) => row.textContent.startsWith('No epic'))).toBe(
      true,
    );
    await leave(world);
  });

  test('its progress follows a status changed in the List, without reading the project again (G0c PM-9)', async () => {
    const world = await open();
    const progress = (): string | null =>
      within(world.main())
        .getByRole('progressbar', { name: 'Progress' })
        .getAttribute('aria-valuenow');
    // Of the four tasks and sub-tasks (stages are not counted), one is done.
    expect(progress()).toBe('25');
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of Raf montajı/ }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(progress()).toBe('50');
    await leave(world);
  });
});

describe('the List', () => {
  test('draws the stages as headings with their items beneath, a stage’s progress and lateness, and each row’s cells', async () => {
    const world = await open();
    expect(
      [...world.main().querySelectorAll('[data-stage-row]')].map((row) => row.textContent),
    ).toEqual([
      expect.stringContaining('Plan') as unknown as string,
      expect.stringContaining('Hazırlık') as unknown as string,
    ]);
    expect(stageOf(world, 'Plan').textContent).toContain('1/3 done');
    expect(stageOf(world, 'Hazırlık').textContent).toContain('late');
    const busy = rowOf(world, 'Tadilat firması seçimi');
    expect(busy.textContent).toContain('IZM-4');
    expect(
      within(busy).getByRole('button', { name: /^Status of Tadilat firması seçimi: In progress/ }),
    ).toBeDefined();
    await leave(world);
  });

  test('is walked by the keyboard: ← and → close and open a branch, → on an open one enters its cells, ↓ keeps the column, ← goes back to the row and up, Enter opens the item', async () => {
    const world = await open();
    const parent = rowOf(world, 'Tadilat firması seçimi');
    act(() => {
      parent.focus();
    });
    // A branch below the top starts closed: → opens it.
    expect(world.main().textContent).not.toContain('Açılış daveti');
    await person().keyboard('{ArrowRight}');
    await settle();
    expect(world.main().textContent).toContain('Açılış daveti');
    await person().keyboard('{ArrowLeft}');
    await settle();
    expect(world.main().textContent).not.toContain('Açılış daveti');
    await person().keyboard('{ArrowRight}');
    await settle();
    expect(world.main().textContent).toContain('Açılış daveti');
    // Open, → enters its cells (D-446): Item's, then ↓ to the same cell of its first sub-item.
    await person().keyboard('{ArrowRight}');
    await settle();
    expect(document.activeElement?.getAttribute('data-cell')).toBe('title');
    expect(document.activeElement?.textContent).toContain('Tadilat firması seçimi');
    await person().keyboard('{ArrowDown}');
    await settle();
    expect(document.activeElement?.getAttribute('data-cell')).toBe('title');
    expect(document.activeElement?.textContent).toContain('Açılış daveti');
    // ← on the first cell gives the focus back to the row; ← on a leaf goes up to its parent.
    await person().keyboard('{ArrowLeft}');
    await settle();
    expect(document.activeElement?.getAttribute('role')).toBe('row');
    await person().keyboard('{ArrowLeft}');
    await settle();
    expect(document.activeElement?.textContent).toContain('Tadilat firması seçimi');
    expect(document.activeElement?.getAttribute('role')).toBe('row');
    await person().keyboard('{Enter}');
    await settle();
    expect(world.here()).toContain(`item=${id(4)}`);
    await leave(world);
  });

  test('a stage’s chevron folds it and unfolds it, and Enter on its heading opens it in the panel', async () => {
    const world = await open();
    const plan = stageOf(world, 'Plan');
    await person().click(within(plan).getByRole('button', { name: /^Plan/ }));
    await settle();
    expect(world.main().textContent).not.toContain('Kira sözleşmesi');
    await person().click(within(stageOf(world, 'Plan')).getByRole('button', { name: /^Plan/ }));
    await settle();
    expect(world.main().textContent).toContain('Kira sözleşmesi');
    act(() => {
      stageOf(world, 'Plan').focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    expect(world.here()).toContain(`item=${id(1)}`);
    await leave(world);
  });

  test('New item keeps what is typed while one saves; a refused title comes back only to an empty field (G0c CO-P1)', async () => {
    const asked: string[] = [];
    const answers: ((ok: boolean) => void)[] = [];
    const world = await open({
      over: {
        createWorkItem: (_workspace, input) => {
          asked.push(input.title);
          return new Promise((resolve, reject) =>
            answers.push((ok) => {
              if (ok) resolve(recordOf(item(60 + asked.length, { title: input.title })));
              else reject(new ApiError(0, 'NETWORK', 'offline'));
            }),
          );
        },
      },
    });
    await quickAdd();
    await settle();
    const field = within(world.main()).getByPlaceholderText<HTMLInputElement>(
      'Add an item and press Enter',
    );
    await person().type(field, 'Alfa{Enter}Bravo');
    await settle();
    expect(field.value).toBe('Bravo');
    await person().type(field, '{Enter}Charlie');
    await settle();
    expect(asked).toEqual(['Alfa', 'Bravo']);
    // Alfa is refused while Charlie is in the field: Charlie stays.
    await act(async () => {
      must(answers[0])(false);
      must(answers[1])(true);
      await Promise.resolve();
    });
    await settle();
    expect(field.value).toBe('Charlie');
    await clearToasts();
    await leave(world);
  });

  test('a stage’s add line makes an item under it, and Escape gives the keyboard back to the line', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Add item to Plan' }));
    await settle();
    const field = within(world.main()).getByPlaceholderText('Item title, then Enter');
    await person().type(field, 'Ölçü kâğıdı{Enter}');
    await settle();
    expect(world.created).toEqual([
      { title: 'Ölçü kâğıdı', projectId: PROJECT_ID, parentId: id(1) },
    ]);
    await person().keyboard('{Escape}');
    await settle();
    expect(within(world.main()).queryByPlaceholderText('Item title, then Enter')).toBeNull();
    // The heading's own Add opens the same line.
    await person().click(
      within(stageOf(world, 'Hazırlık')).getByRole('button', { name: 'Add item' }),
    );
    await settle();
    expect(within(world.main()).getByPlaceholderText('Item title, then Enter')).toBeDefined();
    await leave(world);
  });

  test('every add row says why a title cannot be added, under it, and keeps the words: too long, only spaces, a direction mark (G0a B2)', async () => {
    const tooLong = 'ı'.repeat(201);
    const says = async (
      world: World,
      field: HTMLElement,
      typed: string,
      words: string,
    ): Promise<void> => {
      fireEvent.change(field, { target: { value: typed } });
      await person().type(field, '{Enter}');
      await settle();
      const alert = await world.view.findByRole('alert');
      expect(alert.textContent).toBe(words);
      expect((field as HTMLInputElement).value).toBe(typed);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(field.getAttribute('aria-describedby')).toBe(alert.id);
    };
    const list = await open();
    await person().click(within(list.main()).getByRole('button', { name: 'Add item to Plan' }));
    await settle();
    const line = within(list.main()).getByPlaceholderText('Item title, then Enter');
    await says(list, line, tooLong, 'A title is at most 200 characters; this one has 201.');
    await says(list, line, '   ', 'This title is only spaces. Write something people can see.');
    // Typing again lets the reason go, and a title that is fine is sent.
    await person().clear(line);
    await person().type(line, 'Ölçü');
    await settle();
    expect(list.view.queryByRole('alert')).toBeNull();
    await person().keyboard('{Escape}');
    await quickAdd();
    await settle();
    const top = within(list.main()).getByPlaceholderText('Add an item and press Enter');
    await says(list, top, '   ', 'This title is only spaces. Write something people can see.');
    expect(list.created).toEqual([]);
    await leave(list);

    const board = await open({ path: '?view=board' });
    await person().click(
      must(within(board.main()).getAllByRole('button', { name: 'Add item' })[0]),
    );
    await settle();
    const card = within(board.main()).getByRole('textbox', { name: 'New item title' });
    await says(
      board,
      card,
      'Etiket ‮ters',
      'The title holds a hidden mark that turns the direction of the text. Remove it: it can make the title read in another order than it was written.',
    );
    expect(board.created).toEqual([]);
    await leave(board);
  });

  test('a list of lines pasted into an add line is not run into one title: the field keeps what it had, and the line asks (r5 Coord 1, D-535)', async () => {
    const pasted =
      'Deneme sevkiyatı 1\nDeneme sevkiyatı 2\r\n\nWMS stok sayımı\nRaf etiketleri\nSayım raporu\n';
    const asks = async (world: World, field: HTMLElement): Promise<void> => {
      await person().click(field);
      await person().paste(pasted);
      await settle();
      const alert = await world.view.findByRole('alert');
      expect(alert.textContent).toBe('5 lines pasted. Make 5 items?');
      expect((field as HTMLInputElement).value).toBe('');
      expect(field.getAttribute('aria-describedby')).toBe(alert.id);
      expect(world.created).toEqual([]);
      // Escape lets the list go; a title typed before the paste is still there, and Enter sends it.
      await person().type(field, 'Raf etiketleri');
      await person().paste(pasted);
      await person().type(field, '{Escape}{Enter}');
      await settle();
      expect(world.created).toMatchObject([{ title: 'Raf etiketleri' }]);
      // One line pasted, with its line break, is a title: the field takes it as it would.
      const getData = (): string => 'Sayım raporu\n';
      expect(fireEvent.paste(field, { clipboardData: { getData } })).toBe(true);
      // Typing lets the reason go.
      await person().type(field, 'Sayım raporu');
      await settle();
      expect(world.view.queryByRole('alert')).toBeNull();
    };
    const list = await open();
    await person().click(within(list.main()).getByRole('button', { name: 'Add item to Plan' }));
    await settle();
    await asks(list, within(list.main()).getByPlaceholderText('Item title, then Enter'));
    await leave(list);

    const board = await open({ path: '?view=board' });
    await person().click(
      must(within(board.main()).getAllByRole('button', { name: 'Add item' })[0]),
    );
    await settle();
    await asks(board, within(board.main()).getByRole('textbox', { name: 'New item title' }));
    await leave(board);
  });

  test('a row’s status menu moves it, by a click or its number key', async () => {
    const world = await open();
    const row = rowOf(world, 'Raf montajı');
    await person().click(within(row).getByRole('button', { name: /^Status of Raf montajı/ }));
    expect(groupNameOf(await world.view.findByRole('menuitemradio', { name: /In progress/ }))).toBe(
      'Status',
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(6), request: { status: DOING } }]);
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of Raf montajı/ }),
    );
    await person().keyboard('3');
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { status: DONE } });
    await leave(world);
  });

  test('a row’s quick actions open it, copy its link and assign it to me; More deletes it after asking', async () => {
    const world = await open();
    const row = rowOf(world, 'Kira sözleşmesi');
    const quick = within(within(row).getByRole('group', { name: 'Quick actions' }));
    await person().click(quick.getByRole('button', { name: 'Open' }));
    await settle();
    expect(world.here()).toContain(`item=${id(3)}`);
    await person().click(
      within(
        within(rowOf(world, 'Raf montajı')).getByRole('group', { name: 'Quick actions' }),
      ).getByRole('button', { name: 'Copy link' }),
    );
    await person().click(
      within(
        within(rowOf(world, 'Raf montajı')).getByRole('group', { name: 'Quick actions' }),
      ).getByRole('button', { name: /^More for / }),
    );
    await person().click(await world.view.findByRole('menuitem', { name: /^Assign to me/ }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { assigneeId: IDS.me } });
    await person().click(
      within(
        within(rowOf(world, 'Raf montajı')).getByRole('group', { name: 'Quick actions' }),
      ).getByRole('button', { name: /^More for / }),
    );
    await person().click(
      within(await openCopies(await world.view.findByRole('menu'))).getByRole('menuitem', {
        name: 'Copy link',
      }),
    );
    await person().click(
      within(
        within(rowOf(world, 'Raf montajı')).getByRole('group', { name: 'Quick actions' }),
      ).getByRole('button', { name: /^More for / }),
    );
    await settle();
    await person().click(await world.view.findByRole('menuitem', { name: /^Open/ }));
    await settle();
    expect(world.here()).toContain(`item=${id(6)}`);
    await leave(world);
  });

  test('chosen rows share a bar that changes their status and assignee, or deletes them', async () => {
    const world = await open();
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('checkbox', { name: 'Select Raf montajı' }),
    );
    act(() => {
      rowOf(world, 'Kira sözleşmesi').focus();
    });
    await person().keyboard(' ');
    await settle();
    const bar = within(world.view.getByRole('toolbar', { name: 'Selected items' }));
    expect(bar.getAllByText('2 selected').length).toBeGreaterThan(0);
    await person().click(bar.getByRole('button', { name: 'Status' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    expect(world.updated.map((each) => each.request)).toMatchObject([
      { status: DOING },
      { status: DOING },
    ]);
    await person().click(bar.getByRole('button', { name: 'Assignee' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Ayşe Yılmaz/ }));
    await settle();
    expect(world.updated.at(-1)?.request).toMatchObject({ assigneeId: IDS.alice });
    await person().click(bar.getByRole('button', { name: 'Delete' }));
    await settle();
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(world.deleted.toSorted()).toEqual([id(3), id(6)].toSorted());
    // The keyboard carries on from the row after the first one deleted, not from the page's start.
    expect(document.activeElement?.textContent).toContain('Tadilat firması seçimi');
    await leave(world);
  });

  test('the bar’s status menu takes a status’s number key, as a row’s does, and closes', async () => {
    const world = await open();
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('checkbox', { name: 'Select Raf montajı' }),
    );
    await person().click(
      within(rowOf(world, 'Kira sözleşmesi')).getByRole('checkbox', {
        name: 'Select Kira sözleşmesi',
      }),
    );
    const bar = within(world.view.getByRole('toolbar', { name: 'Selected items' }));
    await person().click(bar.getByRole('button', { name: 'Status' }));
    await world.view.findByRole('menuitemradio', { name: /In progress/ });
    await person().keyboard('2');
    await settle();
    expect(world.updated.map((each) => [each.itemId, each.request.status]).toSorted()).toEqual(
      [
        [id(3), DOING],
        [id(6), DOING],
      ].toSorted(),
    );
    expect(world.view.queryByRole('menu', { name: 'Status' })).toBeNull();
    await leave(world);
  });

  test('Clear selection lets the chosen rows go', async () => {
    const world = await open();
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('checkbox', { name: 'Select Raf montajı' }),
    );
    await person().click(world.view.getByRole('button', { name: 'Clear selection' }));
    await settle();
    expect(world.view.queryByRole('toolbar', { name: 'Selected items' })).toBeNull();
    await leave(world);
  });
});

describe('New item and Add stage', () => {
  test('a kind chosen from New item’s menu opens the dialog on that kind, over a draft begun on another', async () => {
    const world = await open();
    const main = within(world.main());
    await person().click(main.getByRole('button', { name: 'New item' }));
    let dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Yarım');
    await person().keyboard('{Escape}');
    await settle();
    await person().click(main.getByRole('button', { name: 'Other kinds of item' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Stage/ }));
    dialog = await world.view.findByRole('dialog', { name: 'New item' });
    expect(await within(dialog).findByRole('button', { name: 'Type: Stage' })).toBeDefined();
    expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe(
      'Yarım',
    );
    await person().clear(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('{Escape}');
    await settle();
    localStorage.clear();
    await leave(world);
  });

  test('a dialog that closes as its person leaves does not put their draft back (#694)', async () => {
    const world = await open();
    const main = within(world.main());
    await person().click(main.getByRole('button', { name: 'New item' }));
    let dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Yarım');
    act(() => {
      personLeft();
    });
    await person().keyboard('{Escape}');
    await settle();
    await person().click(main.getByRole('button', { name: 'New item' }));
    dialog = await world.view.findByRole('dialog', { name: 'New item' });
    expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Title' }).value).toBe('');
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });

  test('closed, the dialog finds New item again when the toolbar drew a new one meanwhile (audit F11)', async () => {
    const world = await open();
    const opener = within(world.main()).getByRole('button', { name: 'New item' });
    await person().click(opener);
    await world.view.findByRole('dialog', { name: 'New item' });
    // The toolbar draws its button again while the dialog is open: the node that opened it is gone.
    const drawnAgain = opener.cloneNode(true) as HTMLElement;
    opener.replaceWith(drawnAgain);
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(drawnAgain);
    drawnAgain.replaceWith(opener);
    await leave(world);
  });

  test('the toolbar’s New item opens the dialog in full, on this project and its kind of work', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'New item' }));
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    expect(await within(dialog).findByRole('button', { name: 'Type: Task' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: `Project: ${PROJECT.name}` })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Create and add another' })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    // Closed, the focus is back on the button that opened it.
    expectFocusOn(within(world.main()).getByRole('button', { name: 'New item' }));
    await leave(world);
  });

  test('New item opens the add row with a type: an owner may make a stage there, and what is chosen is what is sent', async () => {
    const world = await open();
    await quickAdd();
    await settle();
    const type = within(world.main()).getByRole('button', { name: 'Type of the new item: Task' });
    await person().click(type);
    const choices = (await world.view.findAllByRole('menuitemradio')).map(
      (each) => each.textContent,
    );
    expect(choices).toEqual(['Stage', 'Task']);
    expect(world.view.getAllByRole('menuitemradio').map(groupNameOf)).toEqual([
      'Type of the new item',
      'Type of the new item',
    ]);
    await person().click(world.view.getByRole('menuitemradio', { name: 'Stage' }));
    await settle();
    const field = within(world.main()).getByPlaceholderText('Add an item and press Enter');
    await person().type(field, 'Teslim{Enter}');
    await settle();
    expect(world.created).toEqual([{ title: 'Teslim', projectId: PROJECT_ID, typeId: STAGE }]);
    await person().type(field, '{Escape}');
    await settle();
    expect(within(world.main()).queryByPlaceholderText('Add an item and press Enter')).toBeNull();
    await leave(world);
  });

  test('with two kinds New item is a split: its menu opens the add row on the kind chosen, which New item then opens on (buttons v1)', async () => {
    const world = await open();
    const main = within(world.main());
    expect(main.getByRole('group', { name: 'New item' })).toBeDefined();
    await person().click(main.getByRole('button', { name: 'Other kinds of item' }));
    const choices = await world.view.findAllByRole('menuitemradio');
    expect(choices.map((each) => [each.textContent, each.getAttribute('aria-checked')])).toEqual([
      ['Stage1', 'false'],
      ['Task', 'true'],
    ]);
    await person().click(world.view.getByRole('menuitemradio', { name: /Stage/ }));
    await settle();
    // The kind chosen runs New item in full: the dialog opens on it, in this project.
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    expect(await within(dialog).findByRole('button', { name: 'Type: Stage' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: `Project: ${PROJECT.name}` })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    // Remembered, it is what C's quick line then opens on.
    await quickAdd();
    expect(main.getByRole('button', { name: 'Type of the new item: Stage' })).toBeDefined();
    localStorage.clear();
    await leave(world);
  });

  test('a bug is added with the bug’s own glyph in the add row and its type menu, not a task’s, and the bug type is what is sent', async () => {
    const BUG = id(903);
    const software = {
      ...PROJECT,
      types: [
        ...PROJECT.types,
        { id: BUG, name: 'Bug', position: 2, glyph: 'bug' as const, contains: false },
      ],
    };
    const world = await open({ project: software });
    const main = within(world.main());
    await person().click(main.getByRole('button', { name: 'Other kinds of item' }));
    const bugItem = await world.view.findByRole('menuitemradio', { name: /Bug/ });
    const bugArt = must(bugItem.querySelector('svg')).innerHTML;
    await person().click(bugItem);
    await settle();
    // The dialog opens on the bug; closed, C's quick line opens on the kind remembered.
    await world.view.findByRole('dialog', { name: 'New item' });
    await person().keyboard('{Escape}');
    await settle();
    await quickAdd();
    const trigger = main.getByRole('button', { name: 'Type of the new item: Bug' });
    expect(must(trigger.querySelector('svg')).innerHTML).toBe(bugArt);
    await person().click(trigger);
    const inMenu = await world.view.findByRole('menuitemradio', { name: /Bug/ });
    expect(must(inMenu.querySelector('svg')).innerHTML).toBe(bugArt);
    await person().click(inMenu);
    await settle();
    await person().type(main.getByPlaceholderText('Add an item and press Enter'), 'Çökme{Enter}');
    await settle();
    expect(world.created.at(-1)).toMatchObject({ title: 'Çökme', typeId: BUG });
    localStorage.clear();
    await leave(world);
  });

  test('a member who does not lead the project makes tasks only, with no choice of type and no Add stage', async () => {
    const world = await open({ role: 'member' });
    await quickAdd();
    await settle();
    expect(
      within(world.main()).queryByRole('button', { name: /^Type of the new item/ }),
    ).toBeNull();
    await person().type(
      within(world.main()).getByPlaceholderText('Add an item and press Enter'),
      'Boya{Enter}',
    );
    await settle();
    // A task lands in the current stage, the open one due first, and the row says where (G0c UX-H4).
    expect(within(world.main()).getByText('In “Hazırlık”')).toBeDefined();
    expect(world.created).toEqual([
      { title: 'Boya', projectId: PROJECT_ID, typeId: TASK, parentId: id(2) },
    ]);
    expect(within(world.main()).queryByRole('button', { name: 'Add stage' })).toBeNull();
    // Nor is a stage closed by a member: the server would refuse it.
    expect(
      within(stageOf(world, 'Plan')).queryByRole('button', { name: 'Close stage' }),
    ).toBeNull();
    await leave(world);
  });

  test('the List’s Add stage, after the last stage, opens the add row for a stage', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Add stage' }));
    await settle();
    expect(
      within(world.main()).getByRole('button', { name: 'Type of the new item: Stage' }),
    ).toBeDefined();
    await leave(world);
  });

  test('a project with no items says so and offers New item and Add stage; a refused make says why', async () => {
    const world = await open({
      items: [],
      over: { createWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')) },
    });
    const main = within(world.main());
    expect(main.getByText(`${PROJECT.name} has no items yet`)).toBeDefined();
    expect(main.getByText(/or a stage to group items under/)).toBeDefined();
    await person().click(must(main.getAllByRole('button', { name: 'Add stage' })[0]));
    await settle();
    await person().type(main.getByPlaceholderText('Add an item and press Enter'), 'Plan{Enter}');
    await settle();
    expect(world.view.getByRole('alert').textContent).toContain('The item was not added.');
    await leave(world);
  });

  test('a project with no container type speaks of items alone, and New item makes a task', async () => {
    const plain = { ...PROJECT, types: [must(PROJECT.types[1])] };
    const world = await open({ project: plain, items: [] });
    expect(within(world.main()).getByText(/^Add the first item\. Health/)).toBeDefined();
    expect(within(world.main()).queryByRole('button', { name: 'Add stage' })).toBeNull();
    await leave(world);
    // Without stages, the List ungrouped is grouped by nothing, not by stage (G0 minor 19).
    const holding = await open({ project: plain, items: [item(1)] });
    expect(within(holding.main()).getByRole('button', { name: /^Group/ }).textContent).toBe(
      'GroupNone',
    );
    await leave(holding);
  });

  test('a project with no items offers the search alone and one New item, its empty state’s (polish v5.2)', async () => {
    const world = await open({ items: [] });
    const main = within(world.main());
    expect(main.getByRole('searchbox')).toBeDefined();
    for (const name of [/^Filter/, /^Group/, /^Sort/]) {
      expect(main.queryByRole('button', { name })).toBeNull();
    }
    expect(main.queryByRole('group', { name: 'Row density' })).toBeNull();
    expect(main.getAllByRole('button', { name: 'New item' })).toHaveLength(1);
    await leave(world);
  });

  test('an epic project’s button says Add epic, the type lower-cased mid-sentence (G0 minor 20)', async () => {
    const epics = {
      ...PROJECT,
      types: [
        { id: STAGE, name: 'Epic', position: 0, glyph: 'epic' as const, contains: true },
        must(PROJECT.types[1]),
      ],
    };
    const world = await open({ project: epics, items: [] });
    expect(within(world.main()).getByRole('button', { name: 'Add epic' })).toBeDefined();
    // Its words name what the button adds, never a stage it has not got (G0a O16).
    expect(
      within(world.main()).getByText(
        'Add the first item, or one epic to group items under. Health shows once something has a due date.',
      ),
    ).toBeDefined();
    await leave(world);
  });

  test('an address naming an item the project does not hold says so and lets it go; an unknown view is put right (G0 minor 16)', async () => {
    const world = await open({ path: `?item=${id(555)}` });
    expect(
      world.view.getByText('That item isn’t in this project. It may have been deleted or moved.'),
    ).toBeDefined();
    expect(world.here()).not.toContain('item=');
    await leave(world);
    const view = await open({ path: '?view=workload' });
    expect(view.here()).not.toContain('view=');
    await leave(view);
  });

  test('the palette’s New item lands with ?new=item: the add row opens and the address forgets it', async () => {
    const world = await open({ path: '?new=item' });
    expect(within(world.main()).getByPlaceholderText('Add an item and press Enter')).toBeDefined();
    expect(world.here()).not.toContain('new=item');
    await leave(world);
  });
});

describe('a stage that cannot close', () => {
  test('says so under the stage: a bold line with the server’s count of open items, what to do, and a way to dismiss it', async () => {
    // The screen held them done; somebody opened two again since, and the server says so.
    const world = await open({
      items: ITEMS.map((each) =>
        each.parentId === id(1) || each.parentId === id(4)
          ? { ...each, state: 'done' as const, statusId: DONE }
          : each,
      ),
      over: {
        updateWorkItem: () =>
          Promise.reject(
            new ApiError(
              409,
              'STAGE_HAS_OPEN_ITEMS',
              'open',
              {},
              undefined,
              [],
              null,
              null,
              null,
              null,
              2,
            ),
          ),
      },
    });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    await person().click(await world.view.findByRole('button', { name: 'Close stage' }));
    await settle();
    const alerts = within(world.main()).getAllByRole('alert');
    const alert =
      alerts.find((each) => each.textContent.includes('can’t close')) ?? must(alerts[0]);
    expect(alert.textContent).toContain('Stage can’t close: 2 items open.');
    // This project has one way to be done: nothing says to mark items not needed.
    expect(alert.textContent).toContain('Finish them, then close the stage.');
    expect(alert.textContent).not.toContain('not needed');
    await person().click(within(alert).getByRole('button', { name: 'Close' }));
    await settle();
    // The line under the stage goes; the toast that said it too (design §6.34) keeps its own time.
    expect(
      within(world.main())
        .queryAllByRole('alert')
        .filter(
          (each) =>
            each.closest('[aria-live]') === null && each.textContent.includes('can’t close'),
        ),
    ).toHaveLength(0);
    await leave(world);
  });

  test('a task’s refused status is said beside its row and moves back', async () => {
    const world = await open({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(409, 'STAGE_HAS_OPEN_ITEMS', 'open')),
      },
    });
    const row = rowOf(world, 'Tadilat firması seçimi');
    await person().click(within(row).getByRole('button', { name: /^Status of Tadilat/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain(
      'IZM-4 can’t be done yet: 1 sub-item is open.',
    );
    fireEvent.animationEnd(must(rowOf(world, 'Tadilat firması seçimi').firstElementChild));
    await leave(world);
  });

  test('a finish refused over an open blocker says what holds it back and who may, beside its row and once to a screen reader', async () => {
    const world = await open({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(409, 'BLOCKED_BY_OPEN_ITEM', 'waits')),
      },
    });
    const row = rowOf(world, 'Raf montajı');
    await person().click(within(row).getByRole('button', { name: /^Status of Raf montajı/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    const reason = 'can’t be done yet: something it waits on is still open.';
    const who = 'Only the project’s lead, an owner or an admin can finish it anyway.';
    expect(rowOf(world, 'Raf montajı').textContent).toContain(reason);
    // Said by the error toast alone: the screen's own status line stays quiet.
    const said = [...world.view.baseElement.querySelectorAll('[role="status"], [role="alert"]')]
      .map((each) => each.textContent)
      .filter((text) => text.includes(reason));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(who);
    fireEvent.animationEnd(must(rowOf(world, 'Raf montajı').firstElementChild));
    await leave(world);
  });
});

describe('a block’s say (D-378)', () => {
  test('a reopen refused because something finished waits on it says who may reopen it, beside its row', async () => {
    const world = await open({
      over: { updateWorkItem: () => Promise.reject(blockingLeadRefusal('reopen')) },
    });
    const row = rowOf(world, 'Kira sözleşmesi');
    await person().click(within(row).getByRole('button', { name: /^Status of Kira sözleşmesi/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /To do/ }));
    await settle();
    expect(rowOf(world, 'Kira sözleşmesi').textContent).toContain(
      'Something finished waits on this. Only the lead of that item’s project, an owner or an admin can reopen it.',
    );
    fireEvent.animationEnd(must(rowOf(world, 'Kira sözleşmesi').firstElementChild));
    await leave(world);
  });

  test('a project’s delete refused because its work holds back another project’s names an owner or an admin alone when a project has no lead', async () => {
    const world = await open({
      over: { deleteProject: () => Promise.reject(blockingLeadRefusal('delete', true)) },
    });
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete project' }));
    const ask = await world.view.findByRole('dialog', { name: 'Delete this project?' });
    await person().click(within(ask).getByRole('button', { name: 'Delete project' }));
    await settle();
    expect(
      await world.view.findByText(
        /This holds back open work\. Only an owner or an admin can delete it\./,
      ),
    ).toBeDefined();
    expect(world.here()).not.toBe('/w/acme/projects');
    await clearToasts();
    await leave(world);
  });
});

describe('a change lost to the connection (G0a B6)', () => {
  test('is said beside its row while offline, and the words go when the connection comes back', async () => {
    const world = await open({
      over: { updateWorkItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')) },
    });
    const row = rowOf(world, 'Raf montajı');
    await person().click(within(row).getByRole('button', { name: /^Status of Raf montajı/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    fireEvent.animationEnd(must(rowOf(world, 'Raf montajı').firstElementChild));
    await settle();
    expect(rowOf(world, 'Raf montajı').textContent).toContain(
      'Check your connection and try again.',
    );
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(rowOf(world, 'Raf montajı').textContent).not.toContain(
      'Check your connection and try again.',
    );
    await leave(world);
  });
});

describe('a closed stage, and closing one (G0 M1)', () => {
  const closed = ITEMS.map((each) =>
    each.id === id(2) ? { ...each, state: 'done' as const, statusId: DONE } : each,
  );
  const NOT_NEEDED = id(803);
  /** The project with a second way to be done: what the rest of a stage can be marked with. */
  const project: ProjectDetail = {
    ...PROJECT,
    statuses: [
      ...PROJECT.statuses,
      {
        id: NOT_NEEDED,
        name: 'Not needed',
        position: 3,
        category: 'done',
        tone: 'neutral',
        glyph: 'check',
        wipLimit: null,
        wipMode: 'soft',
      },
    ],
  };

  test('a closed stage offers Reopen and no way to add to it; Reopen is said with Undo once the server takes it', async () => {
    const world = await open({ items: closed });
    const stage = within(stageOf(world, 'Hazırlık'));
    expect(stage.queryByRole('button', { name: 'Add item' })).toBeNull();
    expect(stage.queryByRole('button', { name: 'Close stage' })).toBeNull();
    expect(within(world.main()).queryByRole('button', { name: 'Add item to Hazırlık' })).toBeNull();
    await person().click(stage.getByRole('button', { name: 'Reopen stage' }));
    await settle();
    expect(world.updated).toEqual([
      { itemId: id(2), request: { status: TODO, expectedUpdatedAt: WHEN } },
    ]);
    expect(world.view.getByText('Reopened Hazırlık')).toBeDefined();
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated.at(-1)?.request.status).toBe(DONE);
    await leave(world);
  });

  test('closing a stage with nothing open asks, and the close is said once it is taken', async () => {
    const finished = ITEMS.map((each) =>
      each.parentId === id(1) || each.parentId === id(4)
        ? { ...each, state: 'done' as const, statusId: DONE }
        : each,
    );
    const world = await open({ items: finished });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = await world.view.findByRole('dialog');
    expect(dialog.textContent).toContain('Close “Plan”?');
    await person().click(within(dialog).getByRole('button', { name: 'Close stage' }));
    await settle();
    expect(world.updated.map((each) => each.request.status)).toEqual([DONE]);
    expect(world.view.getByText('Closed Plan')).toBeDefined();
    await leave(world);
  });

  test('with items still open it offers no close that must fail: it moves them to the next stage, then closes (G0c)', async () => {
    const world = await open();
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    expect(dialog.getByText(/2 items in it are still open\./)).toBeDefined();
    expect(dialog.queryByRole('button', { name: 'Close stage' })).toBeNull();
    await person().click(dialog.getByRole('button', { name: 'Move them to “Hazırlık” and close' }));
    await settle();
    // The open task goes with its sub-task; the done one stays; then the stage closes.
    expect(world.updated.map((each) => [each.itemId, each.request])).toEqual([
      [id(4), { parentId: id(2), expectedUpdatedAt: WHEN }],
      [id(1), { status: DONE, expectedUpdatedAt: WHEN }],
    ]);
    expect(world.view.getByText('Closed Plan')).toBeDefined();
    await leave(world);
  });

  test('where the project has a way to be done without doing, it marks the rest so, deepest first, then closes (G0c)', async () => {
    const world = await open({ project });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    await person().click(
      dialog.getByRole('button', { name: 'Mark the rest “Not needed” and close' }),
    );
    await settle();
    expect(world.updated.map((each) => [each.itemId, each.request.status])).toEqual([
      [id(5), NOT_NEEDED],
      [id(4), NOT_NEEDED],
      [id(1), DONE],
    ]);
    // One press, one sentence, one Undo: the stage opens again, then the items are as they were, from the top down.
    const closed = must((await world.view.findByText('Closed Plan')).closest('div'));
    expect(closed.textContent).toContain('Moved 2 items to Not needed');
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated.slice(3).map((each) => [each.itemId, each.request.status])).toEqual([
      [id(1), TODO],
      [id(4), DOING],
      [id(5), TODO],
    ]);
    expect(world.view.getByText('Undone: Closed Plan')).toBeDefined();
    await leave(world);
  });

  test('Undo of a close opens the stage again and leaves an item somebody has changed since as they put it, by name', async () => {
    const world = await open({ project });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    await person().click(
      dialog.getByRole('button', { name: 'Mark the rest “Not needed” and close' }),
    );
    await settle();
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === id(5)
          ? { ...each, statusId: DONE, updatedAt: '2026-12-01T08:00:00.000Z' }
          : each,
      ),
    );
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    // The stage and the item nobody touched are back; the other is not even asked for.
    expect(world.updated.slice(3).map((each) => [each.itemId, each.request.status])).toEqual([
      [id(1), TODO],
      [id(4), DOING],
    ]);
    expect(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    ).toBeDefined();
    const said = must((await world.view.findByText('Undone: Closed Plan')).closest('div'));
    expect(said.textContent).toContain('Not put back: IZM-5 (it changed meanwhile)');
    await leave(world);
  });

  test('a stage of many open items is marked in one request, then closed (D-511)', async () => {
    const many = Array.from({ length: 25 }, (_, at) =>
      item(100 + at, { parentId: id(2), depth: 2, title: `İş ${String(at + 1)}` }),
    );
    const world = await open({ project, items: [...ITEMS, ...many] });
    await person().click(
      within(stageOf(world, 'Hazırlık')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Mark the rest “Not needed” and close' }));
    await settle();
    // 26 open items (Raf montajı and the 25), then the stage by its own route.
    expect(world.manyRequests).toEqual([26]);
    expect(world.updated.map((each) => each.request.status)).toEqual([
      ...Array.from({ length: 26 }, () => NOT_NEEDED),
      DONE,
    ]);
    await leave(world);
  });

  test('a stage whose open item the server will not move stays open: its close is not asked for', async () => {
    const world = await open({ refuse: () => true });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    await person().click(dialog.getByRole('button', { name: 'Move them to “Hazırlık” and close' }));
    await settle();
    // The task alone was asked for: the stage's own change is never sent.
    expect(world.updated.map((each) => each.itemId)).toEqual([id(4)]);
    expect(world.view.queryByText('Closed Plan')).toBeNull();
    await leave(world);
  });

  test('a stage refused once its rest is marked says what became of the rest, whose Undo puts it back and asks nothing of the stage', async () => {
    const world = await open({ project, refuse: (itemId) => itemId === id(1) });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    await person().click(
      dialog.getByRole('button', { name: 'Mark the rest “Not needed” and close' }),
    );
    await settle();
    expect(world.updated.map((each) => each.itemId)).toEqual([id(5), id(4), id(1)]);
    expect(world.view.queryByText('Closed Plan')).toBeNull();
    expect(world.view.getByText('Moved 2 items to Not needed')).toBeDefined();
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated.slice(3).map((each) => [each.itemId, each.request.status])).toEqual([
      [id(4), DOING],
      [id(5), TODO],
    ]);
    await leave(world);
  });

  test('a stage whose rest the server will not mark stays open: its close is not asked for', async () => {
    const world = await open({ project, refuse: () => true });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    await person().click(
      dialog.getByRole('button', { name: 'Mark the rest “Not needed” and close' }),
    );
    await settle();
    // Its two items were asked for, each judged on its own; the stage was not.
    expect(world.updated.map((each) => each.itemId)).toEqual([id(5), id(4)]);
    expect(world.view.queryByText('Closed Plan')).toBeNull();
    expect(world.view.getByText('Nothing was changed')).toBeDefined();
    await leave(world);
  });

  test('Show open items lets the dialog go and opens the stage down to them (G0c)', async () => {
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    const world = await open();
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    const dialog = within(await world.view.findByRole('dialog'));
    await person().click(dialog.getByRole('button', { name: 'Show open items' }));
    await settle();
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(rowOf(world, 'Açılış daveti')).toBeDefined();
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('items in no stage are under a No stage heading of their own, not seemingly the last stage’s (G0c UX-H4)', async () => {
    const world = await open({ items: [...ITEMS, item(9, { title: 'Serbest iş' })] });
    const heading = within(world.main())
      .getAllByRole('row')
      .find((row) => row.textContent.startsWith('No stage'));
    expect(heading?.textContent).toBe('No stage1');
    await leave(world);
  });

  test('a member who does not lead closes and reopens nothing', async () => {
    const world = await open({ items: closed, role: 'member' });
    expect(
      within(stageOf(world, 'Hazırlık')).queryByRole('button', { name: 'Reopen stage' }),
    ).toBeNull();
    expect(
      within(stageOf(world, 'Plan')).queryByRole('button', { name: 'Close stage' }),
    ).toBeNull();
    await leave(world);
  });
});

describe('a change that moves no row (D-369)', () => {
  test('is drawn in its row, and a folded parent’s overdue count follows it', async () => {
    const late = ITEMS.map((each) => (each.id === id(5) ? { ...each, dueOn: '2026-11-21' } : each));
    // Folded as a project never opened here starts: whatever an earlier test opened is let go.
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    const world = await open({ items: late, path: `?item=${id(5)}` });
    // Tadilat firması seçimi is folded, its late sub-item under it.
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain('1 overdue below');
    // The panel's chunk may come after the screen: its status is the only one of the folded sub-item's.
    await person().click(
      await world.view.findByRole('button', { name: /^Status of Açılış daveti/ }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(world.updated.map((each) => each.request.status)).toEqual([DONE]);
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).not.toContain('overdue below');
    // Its neighbours are the same rows as before.
    expect(rowOf(world, 'Kira sözleşmesi').textContent).toContain('IZM-3');
    await leave(world);
  });
});

describe('a status change, and what it moves besides its row', () => {
  const statusTo = async (world: World, title: string, status: RegExp): Promise<void> => {
    await person().click(
      within(rowOf(world, title)).getByRole('button', { name: new RegExp(`^Status of ${title}`) }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: status }));
    await settle();
  };

  test("a sub-item done moves its parent's count and its stage's progress", async () => {
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    const world = await open();
    await person().click(
      within(rowOf(world, 'Tadilat firması seçimi')).getByRole('button', {
        name: 'Show what is under Tadilat firması seçimi',
      }),
    );
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain('0/1');
    expect(stageOf(world, 'Plan').textContent).toContain('1/3 done');
    await statusTo(world, 'Açılış daveti', /Done/);
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain('1/1');
    expect(stageOf(world, 'Plan').textContent).toContain('2/3 done');
    await leave(world);
  });

  test('a late task done leaves the overdue count, and the Overdue filter lets its row go', async () => {
    const world = await open();
    await statusTo(world, 'Raf montajı', /Done/);
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    expect((await world.view.findByRole('menuitemradio', { name: /Overdue/ })).textContent).toBe(
      'Overdue1',
    );
    await leave(world);
    const filtered = await open({ path: '?only=overdue' });
    await statusTo(filtered, 'Tadilat firması seçimi', /Done/);
    expect(
      [...filtered.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent),
    ).toEqual([expect.stringContaining('Raf montajı') as unknown as string]);
    await leave(filtered);
  });

  test('shown before the server answers, it moves the head’s progress, the overdue count, its stage and a folded parent', async () => {
    const late = ITEMS.map((each) => (each.id === id(5) ? { ...each, dueOn: '2026-11-21' } : each));
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    // The server never answers: what is seen is the change shown at once, worked out from the row it told.
    const world = await open({
      items: late,
      over: { updateWorkItem: () => new Promise<never>(() => undefined) },
    });
    const progress = (): string | null =>
      within(world.main())
        .getByRole('progressbar', { name: 'Progress' })
        .getAttribute('aria-valuenow');
    expect(progress()).toBe('25');
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain('1 overdue below');
    await statusTo(world, 'Raf montajı', /Done/);
    expect(progress()).toBe('50');
    expect(stageOf(world, 'Hazırlık').textContent).toContain('1/1 done');
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    expect((await world.view.findByRole('menuitemradio', { name: /Overdue/ })).textContent).toBe(
      'Overdue2',
    );
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await settle();
    // The folded parent's late sub-item, done from its own panel: the parent says nothing is late below it.
    await person().click(
      within(rowOf(world, 'Tadilat firması seçimi')).getByRole('button', {
        name: 'Show what is under Tadilat firması seçimi',
      }),
    );
    await statusTo(world, 'Açılış daveti', /Done/);
    await person().click(
      within(rowOf(world, 'Tadilat firması seçimi')).getByRole('button', {
        name: 'Hide what is under Tadilat firması seçimi',
      }),
    );
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).not.toContain('overdue below');
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain('1/1');
    expect(stageOf(world, 'Plan').textContent).toContain('2/3 done');
    expect(progress()).toBe('75');
    await leave(world);
  });

  test('grouped by status, a row changed moves to its new status’s group', async () => {
    const world = await open({ path: '?group=status' });
    await statusTo(world, 'Raf montajı', /Done/);
    const headings = [
      ...world.main().querySelectorAll('[role="row"][aria-level="1"]:not([data-item-row])'),
      // The heading's pill: its name and count, not the summary beside it.
    ].map((row) => row.querySelector('[data-group-pill]')?.textContent);
    expect(headings).toEqual(['To do1', 'In progress1', 'Done2']);
    await leave(world);
  });
});

describe('what counts is work, never a stage (G0 M2)', () => {
  test('grouped by status, the stages are no rows and no part of a count', async () => {
    const world = await open({ path: '?group=status' });
    const rows = [...world.main().querySelectorAll('[data-item-row]')].map(
      (row) => row.textContent,
    );
    expect(rows.some((row) => row.includes('Plan') || row.includes('Hazırlık'))).toBe(false);
    expect(rows).toHaveLength(4);
    const headings = [
      ...world.main().querySelectorAll('[role="row"][aria-level="1"]:not([data-item-row])'),
      // The heading's pill: its name and count, not the summary beside it.
    ].map((row) => row.querySelector('[data-group-pill]')?.textContent);
    // To do: Açılış daveti and Raf montajı — not the two stages besides.
    expect(headings).toEqual(['To do2', 'In progress1', 'Done1']);
    await leave(world);
  });

  test('the Overdue filter counts the late tasks only, as the Overview does, and a stage keeps its whole progress', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    // Tadilat firması seçimi and Raf montajı: not the late stage Hazırlık besides.
    expect((await world.view.findByRole('menuitemradio', { name: /Overdue/ })).textContent).toBe(
      'Overdue2',
    );
    await person().click(world.view.getByRole('menuitemradio', { name: /Overdue/ }));
    await settle();
    expect(
      [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent),
    ).toEqual([
      expect.stringContaining('Tadilat firması seçimi') as unknown as string,
      expect.stringContaining('Raf montajı') as unknown as string,
    ]);
    // Filtered to one task, Plan still says what it holds: 1 of 3 done, 3 in all.
    expect(stageOf(world, 'Plan').textContent).toContain('1/3 done');
    expect(stageOf(world, 'Plan').textContent).toContain('Plan3');
    await leave(world);
  });

  test('Sort by title orders the items, never the stages: they keep the plan’s order', async () => {
    const world = await open({ path: '?sort=title' });
    expect(
      [...world.main().querySelectorAll('[data-stage-row]')].map((row) => row.textContent),
    ).toEqual([
      expect.stringContaining('Plan') as unknown as string,
      expect.stringContaining('Hazırlık') as unknown as string,
    ]);
    await leave(world);
  });

  test('grouped by assignee, the viewer comes first, then everyone by name, and nobody last', async () => {
    const world = await open({ path: '?group=assignee' });
    const headings = [
      ...world.main().querySelectorAll('[role="row"][aria-level="1"]:not([data-item-row])'),
      // The heading's pill: its name and count, not the summary beside it.
    ].map((row) => row.querySelector('[data-group-pill]')?.textContent);
    expect(headings).toEqual(['Dogancan1', 'Ayşe Yılmaz1', 'Nobody2']);
    await leave(world);
  });
});

describe('a guest', () => {
  test('sees the project, its List and its Board, with nothing that would change them', async () => {
    const world = await open({ guest: true });
    const main = within(world.main());
    expect(main.queryByRole('button', { name: 'New item' })).toBeNull();
    expect(main.queryByRole('button', { name: 'Project actions' })).toBeNull();
    expect(main.queryAllByRole('checkbox')).toHaveLength(0);
    expect(main.queryByRole('button', { name: /^Status of/ })).toBeNull();
    expect(main.queryByRole('button', { name: /^Add item to/ })).toBeNull();
    expect(main.queryByRole('button', { name: 'Add stage' })).toBeNull();
    act(() => {
      rowOf(world, 'Kira sözleşmesi').focus();
    });
    await person().keyboard(' ');
    await settle();
    expect(world.view.queryByRole('toolbar', { name: 'Selected items' })).toBeNull();
    await person().click(
      within(
        within(rowOf(world, 'Raf montajı')).getByRole('group', { name: 'Quick actions' }),
      ).getByRole('button', { name: /^More for / }),
    );
    expect(world.view.queryByRole('menuitem', { name: 'Assign to me' })).toBeNull();
    expect(world.view.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    await person().keyboard('{Escape}');
    await leave(world);

    const board = await open({ guest: true, path: '?view=board' });
    expect(within(board.main()).queryByRole('button', { name: 'Add item' })).toBeNull();
    expect(board.main().textContent).not.toContain('Drag a card');
    const card = within(board.main()).getByRole('listitem', { name: /^IZM-6 Raf montajı,/ });
    act(() => {
      card.focus();
    });
    await person().keyboard('2');
    await settle();
    expect(board.updated).toEqual([]);
    await leave(board);
  });
});

describe('the toolbar', () => {
  test('the search keeps the items whose title or key has the words, marks folded away, with the stages above them', async () => {
    const world = await open();
    await person().type(
      within(world.main()).getByRole('searchbox', { name: 'Search items' }),
      'RAF MONTAJI',
    );
    await settle();
    const rows = [...world.main().querySelectorAll('[data-item-row]')].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual([expect.stringContaining('Raf montajı') as unknown as string]);
    expect(stageOf(world, 'Hazırlık')).toBeDefined();
    const search = within(world.main()).getByRole('searchbox', { name: 'Search items' });
    await person().clear(search);
    await person().type(search, 'nothing like it');
    await settle();
    expect(world.main().textContent).toContain('No items match “nothing like it”.');
    await person().click(within(world.main()).getByRole('button', { name: 'Clear search' }));
    await settle();
    expect(rowOf(world, 'Kira sözleşmesi')).toBeDefined();
    await leave(world);
  });

  test('a filter that keeps nothing says so where the rows were, with Show everything, as a search does (r5 Coord 8)', async () => {
    const world = await open({ path: '?priority=urgent' });
    expect(world.main().textContent).toContain('No items match these filters.');
    expect(world.main().querySelectorAll('[data-item-row], [data-stage-row]')).toHaveLength(0);
    await person().click(within(world.main()).getByRole('button', { name: 'Show everything' }));
    await settle();
    expect(world.here()).not.toContain('priority=');
    expect(rowOf(world, 'Kira sözleşmesi')).toBeDefined();
    await leave(world);
  });

  test('Filter keeps mine or the overdue ones in the address, and Show everything lets them go', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Assigned to me/ }));
    await settle();
    expect(world.here()).toContain('only=mine');
    expect(
      [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent),
    ).toEqual([expect.stringContaining('Tadilat firması seçimi') as unknown as string]);
    await person().click(within(world.main()).getByRole('button', { name: /^Filter/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Overdue/ }));
    await settle();
    expect(world.here()).toContain('only=overdue');
    await person().click(within(world.main()).getByRole('button', { name: /^Filter/ }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Show everything' }));
    await settle();
    expect(world.here()).not.toContain('only=');
    await leave(world);
  });

  test('Hide finished keeps the finished out, in the address, counted on Filter with any other filter; Show everything lets both go', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    // On or off by itself, not one of a set: a check box of the menu (r3 S12).
    await person().click(
      await world.view.findByRole('menuitemcheckbox', { name: /Hide finished/ }),
    );
    await settle();
    expect(world.here()).toContain('done=hide');
    expect(world.main().querySelector('[data-item-row]')).not.toBeNull();
    expect(world.main().textContent).not.toContain('Kira sözleşmesi');
    const filter = within(world.main()).getByRole('button', { name: /^Filter/ });
    expect(filter.textContent).toBe('FilterHide finished');
    expect(filter.getAttribute('aria-pressed')).toBe('true');
    await person().click(filter);
    await person().click(await world.view.findByRole('menuitemradio', { name: /Assigned to me/ }));
    await settle();
    expect(within(world.main()).getByRole('button', { name: /^Filter/ }).textContent).toBe(
      'Filter2',
    );
    await person().click(within(world.main()).getByRole('button', { name: /^Filter/ }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Show everything' }));
    await settle();
    expect(world.here()).not.toContain('done=');
    expect(world.here()).not.toContain('only=');
    expect(rowOf(world, 'Kira sözleşmesi')).toBeDefined();
    await leave(world);
  });

  test('Hide finished alone keeps the folded stages folded', async () => {
    localStorage.setItem(`purlay.projects.expanded.${PROJECT_ID}`, JSON.stringify([]));
    const world = await open({ path: '?done=hide' });
    expect(stageOf(world, 'Plan')).toBeDefined();
    expect(world.main().textContent).not.toContain('Tadilat firması seçimi');
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    await leave(world);
  });

  test('More filters read from the address narrow the List, and a status the project no longer has is left out and said', async () => {
    const gone = '0199155c-a3e7-7b7f-8c11-2a4d3f9e1b70';
    const world = await open({ path: `?status=${DOING},${gone}&priority=none` });
    await settle();
    expect(
      await world.view.findByText(
        'A filter in the address named a status, a type or a person this project no longer has. It was left out.',
      ),
    ).toBeDefined();
    expect(world.here()).toContain(`status=${DOING}`);
    expect(world.here()).not.toContain(gone);
    expect(
      [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent),
    ).toEqual([expect.stringContaining('Tadilat firması seçimi') as unknown as string]);
    expect(within(world.main()).getByRole('button', { name: /^Filter/ }).textContent).toBe(
      'Filter2',
    );
    await leave(world);
  });

  test('a search shows what it finds inside a folded stage and a folded parent; cleared, they are folded again', async () => {
    localStorage.setItem(`purlay.projects.expanded.${PROJECT_ID}`, JSON.stringify([]));
    const world = await open();
    expect(world.main().textContent).not.toContain('Açılış daveti');
    const search = within(world.main()).getByRole('searchbox', { name: 'Search items' });
    await person().type(search, 'davet');
    await settle();
    expect(rowOf(world, 'Açılış daveti')).toBeDefined();
    expect(rowOf(world, 'Tadilat firması seçimi')).toBeDefined();
    // The stage keeps its whole progress, counted over everything it holds.
    expect(stageOf(world, 'Plan').textContent).toContain('1/3 done');
    await person().type(search, '{Backspace>5/}');
    await settle();
    expect(stageOf(world, 'Hazırlık')).toBeDefined();
    expect(world.main().textContent).not.toContain('Açılış daveti');
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    await leave(world);
  });

  test('a phone’s options say the chosen key’s direction and the keys kept after it, each with its own, read with it (D-432)', async () => {
    const world = await open({ path: '?sort=priority.asc,due.desc,title' });
    await person().click(within(world.main()).getByRole('button', { name: 'Display options' }));
    const menu = await world.view.findByRole('menu', { name: 'Display options' });
    // Priority is a grouping too since D-445: the sort's is in its own named group.
    const sorting = within(menu).getByRole('group', { name: 'Sort items in each group' });
    const priority = within(sorting).getByRole('menuitemradio', { name: 'Priority' });
    expect(priority.getAttribute('aria-checked')).toBe('true');
    const line = 'Ascending, then Due descending, Item ascending';
    expect(priority.textContent).toContain(line);
    expect(descriptionOf(priority)).toBe(line);
    // Each direction is drawn as its own arrow beside its word: up for ascending, down for descending.
    expect(priority.querySelectorAll('[data-sort-way="asc"]')).toHaveLength(2);
    expect(priority.querySelectorAll('[data-sort-way="desc"]')).toHaveLength(1);
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Start' }));
    await settle();
    // A new key first keeps the chain at three: the last goes.
    expect(new URLSearchParams(world.here().split('?')[1]).get('sort')).toBe(
      'start.asc,priority.asc,due.desc',
    );
    await leave(world);
  });

  test('the phone’s options button says the sort and the grouping in force, in the desk buttons’ words (#1872)', async () => {
    const said = (): string => {
      const button = within(world.main()).getByRole('button', { name: 'Display options' });
      const id = button.getAttribute('aria-describedby') ?? '';
      return document.getElementById(id)?.textContent ?? '';
    };
    const world = await open({ path: '?sort=priority.desc,due.asc&group=assignee' });
    expect(said()).toBe('Sorted by Priority, descending, then Due, ascending; Group Assignee');
    await leave(world);
  });

  test('on a phone one View options button holds the filter, the grouping and the sort, each still kept in the address (G0a O9)', async () => {
    const world = await open();
    const options = within(world.main()).getByRole('button', { name: 'Display options' });
    await person().click(options);
    const menu = await world.view.findByRole('menu', { name: 'Display options' });
    expect(within(menu).getByRole('menuitemradio', { name: /Assigned to me/ })).toBeDefined();
    // Status and Assignee are groupings and, since D-432, sorts: each is said inside its own named group.
    const grouping = within(menu).getByRole('group', { name: 'Group by' });
    const sorting = within(menu).getByRole('group', { name: 'Sort items in each group' });
    for (const name of ['Status', 'Assignee', 'Priority']) {
      expect(within(grouping).getAllByRole('menuitemradio', { name })).toHaveLength(1);
      expect(within(sorting).getAllByRole('menuitemradio', { name })).toHaveLength(1);
    }
    expect(within(menu).getByRole('group', { name: 'Show only' })).toBeDefined();
    // Manual order chosen: no direction is said.
    expect(
      within(sorting)
        .getByRole('menuitemradio', { name: 'Manual order' })
        .getAttribute('aria-describedby'),
    ).toBeNull();
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Due' }));
    await settle();
    expect(world.here()).toContain('sort=due');
    // The key already chosen turns: a phone has no head to click (D-432).
    await person().click(options);
    await person().click(
      within(await world.view.findByRole('menu', { name: 'Display options' })).getByRole(
        'menuitemradio',
        { name: 'Due' },
      ),
    );
    await settle();
    expect(new URLSearchParams(world.here().split('?')[1]).get('sort')).toBe('due.desc');
    await person().click(options);
    await person().click(
      within(await world.view.findByRole('menu', { name: 'Display options' })).getByRole(
        'menuitemradio',
        { name: /Overdue/ },
      ),
    );
    await settle();
    expect(world.here()).toContain('only=overdue');
    expect(options.getAttribute('aria-pressed')).toBe('true');
    await leave(world);
  });

  test('Group by status and by assignee draws a heading for each, kept in the address; Sort by due date too', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Status' }));
    await settle();
    expect(world.here()).toContain('group=status');
    expect(world.main().textContent).toContain('In progress');
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Assignee' }));
    await settle();
    expect(world.here()).toContain('group=assignee');
    expect(world.main().textContent).toContain('Nobody');
    // The List's Sort is a menu (the approved F6 prototype): Manual order and each key, each with its glyph, applied at once.
    const sortButton = within(world.main()).getByRole('button', { name: /^Sort/ });
    const sortMenu = async (): Promise<HTMLElement> => {
      await person().click(sortButton);
      return await world.view.findByRole('menu', { name: /^Sort/ });
    };
    const sortOf = (): string | null => new URLSearchParams(world.here().split('?')[1]).get('sort');
    let sort = await sortMenu();
    expect(
      within(sort)
        .getByRole('menuitemradio', { name: 'Manual order' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    // Manual order has no direction to choose.
    expect(within(sort).queryByRole('group', { name: 'Direction' })).toBeNull();
    const keys = within(sort)
      .getAllByRole('menuitemradio')
      .map((choice) => choice.textContent);
    expect(keys).toEqual([
      'Manual order',
      'Due',
      'Priority',
      'Start',
      'Item',
      'Created',
      'Status',
      'Assignee',
      'Estimate',
      'Last edited',
      'Created by',
    ]);
    for (const choice of within(sort).getAllByRole('menuitemradio'))
      expect(choice.querySelector('svg')).not.toBeNull();
    await person().click(within(sort).getByRole('menuitemradio', { name: 'Due' }));
    await settle();
    expect(sortOf()).toBe('due');
    // A key chosen, its direction is a choice of its own above the keys, and empty values are said to stay last.
    sort = await sortMenu();
    const direction = within(sort).getByRole('group', { name: 'Direction' });
    expect(
      within(direction)
        .getByRole('menuitemradio', { name: 'Ascending' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(within(sort).getByText('Empty values stay last either way.')).toBeDefined();
    await person().click(within(direction).getByRole('menuitemradio', { name: 'Descending' }));
    await settle();
    expect(sortOf()).toBe('due.desc');
    // Another key goes first in its own first direction, the one before kept after it (spec §10).
    sort = await sortMenu();
    await person().click(within(sort).getByRole('menuitemradio', { name: 'Created' }));
    await settle();
    expect(sortOf()).toBe('created.asc,due.desc');
    expect(sortButton.textContent).toContain('Created+1');
    // Manual order is the default, and leaves the address.
    sort = await sortMenu();
    await person().click(within(sort).getByRole('menuitemradio', { name: 'Manual order' }));
    await settle();
    expect(world.here()).not.toContain('sort=');
    await leave(world);
  });

  test('a chain of three in the Sort menu: Direction turns its first key and keeps the rest, named under that key', async () => {
    const world = await open({ path: '?sort=due,priority,title' });
    const sortButton = within(world.main()).getByRole('button', { name: /^Sort/ });
    const sortOf = (): string | null => new URLSearchParams(world.here().split('?')[1]).get('sort');
    await person().click(sortButton);
    let sort = await world.view.findByRole('menu', { name: /^Sort/ });
    const due = within(sort).getByRole('menuitemradio', { name: 'Due' });
    expect(due.getAttribute('aria-checked')).toBe('true');
    expect(descriptionOf(due)).toBe('Ascending, then Priority descending, Item ascending');
    await person().click(
      within(within(sort).getByRole('group', { name: 'Direction' })).getByRole('menuitemradio', {
        name: 'Descending',
      }),
    );
    await settle();
    expect(sortOf()).toBe('due.desc,priority.desc,title.asc');
    // The first key chosen again turns, as on a phone; one key alone names nothing under it.
    await person().click(sortButton);
    sort = await world.view.findByRole('menu', { name: /^Sort/ });
    await person().click(within(sort).getByRole('menuitemradio', { name: 'Due' }));
    await settle();
    expect(sortOf()).toBe('due.asc,priority.desc,title.asc');
    await leave(world);
    const lone = await open({ path: '?sort=due' });
    await person().click(within(lone.main()).getByRole('button', { name: /^Sort/ }));
    const menu = await lone.view.findByRole('menu', { name: /^Sort/ });
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Due' }).getAttribute('aria-describedby'),
    ).toBeNull();
    await leave(lone);
  });
});

describe('manual order (design §6.28)', () => {
  // The same world, each item given a key in the order it was made, so a step moves it among distinct neighbours.
  const RANKED = ITEMS.map((each) => ({ ...each, rank: String.fromCharCode(64 + each.number) }));
  const titlesUnderPlan = (world: World): string[] =>
    [...world.main().querySelectorAll('[data-item-row]')]
      .map((row) => row.textContent)
      .filter((text) => text.includes('Kira') || text.includes('Tadilat'))
      .map((text) => (text.includes('Kira') ? 'Kira' : 'Tadilat'));

  test('Move down from a row’s menu puts it after its next sibling at once, keeps it there, and leaves the change time', async () => {
    const world = await open({ items: RANKED });
    expect(titlesUnderPlan(world)).toEqual(['Kira', 'Tadilat']);
    await person().click(
      within(
        within(rowOf(world, 'Kira sözleşmesi')).getByRole('group', { name: 'Quick actions' }),
      ).getByRole('button', { name: /^More for / }),
    );
    await person().click(await world.view.findByRole('menuitem', { name: /Move down/ }));
    await settle();
    expect(world.updated.at(-1)).toEqual({ itemId: id(3), request: { after: id(4) } });
    expect(titlesUnderPlan(world)).toEqual(['Tadilat', 'Kira']);
    await leave(world);
  });

  test('Alt+↑ on a focused row moves it up among its siblings, and the row keeps the focus', async () => {
    const world = await open({ items: RANKED });
    const row = rowOf(world, 'Tadilat firması seçimi');
    act(() => {
      row.focus();
    });
    fireEvent.keyDown(row, { key: 'ArrowUp', altKey: true });
    await settle();
    expect(world.updated.at(-1)).toEqual({ itemId: id(4), request: { after: null } });
    expect(titlesUnderPlan(world)).toEqual(['Tadilat', 'Kira']);
    expectFocusOn(rowOf(world, 'Tadilat firması seçimi'));
    // At the top, Alt+↑ again sends nothing.
    fireEvent.keyDown(rowOf(world, 'Tadilat firması seçimi'), { key: 'ArrowUp', altKey: true });
    await settle();
    expect(world.updated).toHaveLength(1);
    await leave(world);
  });

  test('Alt+↓ with the focus on a control of the row (its box) moves the row too, and the page stays (addendum A5)', async () => {
    const world = await open({ items: RANKED });
    const box = within(rowOf(world, 'Kira sözleşmesi')).getByRole('checkbox');
    act(() => {
      box.focus();
    });
    const pressed = fireEvent.keyDown(box, { key: 'ArrowDown', altKey: true });
    await settle();
    expect(world.updated.at(-1)).toEqual({ itemId: id(3), request: { after: id(4) } });
    // Kept from chat's own Alt+↓, which would have left Projects.
    expect(pressed).toBe(false);
    expect(world.here()).toContain('/projects/p/');
    await leave(world);
  });

  test('in a sorted List, Alt+↓ changes no manual order the List does not show, and says why (G9.6 W2)', async () => {
    const world = await open({ items: RANKED, path: '?sort=due' });
    const row = rowOf(world, 'Kira sözleşmesi');
    act(() => {
      row.focus();
    });
    const pressed = fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true });
    await settle();
    expect(world.updated).toEqual([]);
    // Still taken from chat's Alt+↓, and said where a screen reader hears it.
    expect(pressed).toBe(false);
    const said = await world.view.findByText('Sort by Manual order to move up or down');
    expect(said.closest('[aria-live="polite"]')).not.toBeNull();
    // Held, the chord repeats: still one toast, and still nothing sent.
    for (let repeat = 0; repeat < 3; repeat++)
      fireEvent.keyDown(rowOf(world, 'Kira sözleşmesi'), {
        key: 'ArrowDown',
        altKey: true,
        repeat: true,
      });
    await settle();
    expect(world.view.getAllByText('Sort by Manual order to move up or down')).toHaveLength(1);
    expect(world.updated).toEqual([]);
    expectFocusOn(rowOf(world, 'Kira sözleşmesi'));
    await leave(world);
  });

  test('with a filter on, Alt+↓ moves nothing past a hidden sibling, and says why (G9.6 W2)', async () => {
    // Kira is done and hidden: Alt+↑ on Tadilat would go above a row nobody sees.
    const world = await open({ items: RANKED, path: '?done=hide' });
    fireEvent.keyDown(rowOf(world, 'Tadilat firması seçimi'), { key: 'ArrowUp', altKey: true });
    await settle();
    expect(world.updated).toEqual([]);
    expect(
      await world.view.findByText('To move up or down, remove grouping and filters'),
    ).toBeDefined();
    await leave(world);
  });

  test('in a sorted List, the menu’s Move up and Move down are off, with the reason beside them (G9.6 W2)', async () => {
    const world = await open({ items: RANKED, path: '?sort=due' });
    await person().click(
      within(
        within(rowOf(world, 'Kira sözleşmesi')).getByRole('group', { name: 'Quick actions' }),
      ).getByRole('button', { name: /^More for / }),
    );
    const down = await world.view.findByRole('menuitem', { name: /Move down/ });
    expect(down.getAttribute('aria-disabled')).toBe('true');
    expect(
      (await world.view.findByRole('menuitem', { name: /Move up/ })).getAttribute('aria-disabled'),
    ).toBe('true');
    expect(
      within(world.view.getByRole('menu')).getByText('Sort by Manual order to move up or down'),
    ).toBeDefined();
    await person().click(down);
    await settle();
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a reorder the server refuses moves back', async () => {
    const asked: unknown[] = [];
    const world = await open({
      items: RANKED,
      over: {
        updateWorkItem: (_workspace, _item, request) => {
          asked.push(request);
          return Promise.reject(
            new ApiError(400, 'VALIDATION_FAILED', 'The request did not match the contract.'),
          );
        },
      },
    });
    fireEvent.keyDown(rowOf(world, 'Kira sözleşmesi'), { key: 'ArrowDown', altKey: true });
    await settle();
    expect(asked).toEqual([{ after: id(4) }]);
    expect(titlesUnderPlan(world)).toEqual(['Kira', 'Tadilat']);
    await leave(world);
  });

  test('Priority puts urgent first and none last, ties in manual order; an old address’s sort=created still opens', async () => {
    const prioritised = RANKED.map((each) =>
      each.id === id(4) ? { ...each, priority: 'urgent' as const } : each,
    );
    const world = await open({ items: prioritised, path: '?sort=priority' });
    expect(titlesUnderPlan(world)).toEqual(['Tadilat', 'Kira']);
    await leave(world);
    const old = await open({ items: RANKED, path: '?sort=created' });
    await person().click(within(old.main()).getByRole('button', { name: /^Sort/ }));
    const menu = await old.view.findByRole('menu', { name: /^Sort/ });
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Created' }).getAttribute('aria-checked'),
    ).toBe('true');
    await leave(old);
  });
});

describe('the Board', () => {
  test('a card moved twice keeps one toast, saying its last move, whose Undo takes back that move alone (G0a B3)', async () => {
    const world = await open({ path: '?view=board' });
    const focusCard = (): void => {
      act(() => {
        within(world.main())
          .getByRole('listitem', { name: /^IZM-6 Raf montajı,/ })
          .focus();
      });
    };
    focusCard();
    await person().keyboard('2');
    await settle();
    expect(await world.view.findByText('Moved IZM-6 to In progress')).toBeDefined();
    focusCard();
    await person().keyboard('3');
    await settle();
    expect(await world.view.findByText('Moved IZM-6 to Done')).toBeDefined();
    // The earlier move's toast is gone: its Undo would have taken back both moves while it said one.
    expect(world.view.queryByText('Moved IZM-6 to In progress')).toBeNull();
    expect(world.view.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated.map((each) => each.request.status)).toEqual([DOING, DONE, DOING]);
    await leave(world);
  });

  test('is reached by its tab and kept in the address; its cards walk by the arrows, open by Enter and move by a number', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('link', { name: 'Board' }));
    await settle();
    expect(world.here()).toContain('view=board');
    const card = within(world.main()).getByRole('listitem', { name: /^IZM-6 Raf montajı,/ });
    act(() => {
      card.focus();
    });
    await person().keyboard('{ArrowDown}');
    await person().keyboard('{ArrowUp}');
    await person().keyboard('{ArrowRight}');
    await person().keyboard('{ArrowLeft}');
    await settle();
    act(() => {
      within(world.main())
        .getByRole('listitem', { name: /^IZM-6 Raf montajı,/ })
        .focus();
    });
    await person().keyboard('2');
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(6), request: { status: DOING } }]);
    // Said with its Undo, as the design's toast is.
    const toast = await world.view.findByText('Moved IZM-6 to In progress');
    await person().click(
      within(toast.closest('div') as HTMLElement).getByRole('button', { name: 'Undo' }),
    );
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { status: TODO } });
    act(() => {
      within(world.main())
        .getByRole('listitem', { name: /^IZM-6 Raf montajı,/ })
        .focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    expect(world.here()).toContain(`item=${id(6)}`);
    await person().click(within(world.main()).getByRole('link', { name: 'List' }));
    await settle();
    expect(world.here()).not.toContain('view=board');
    await leave(world);
  });

  test('a card’s menu moves it, and a column adds an item in its status', async () => {
    const world = await open({ path: '?view=board' });
    await person().click(within(world.main()).getByRole('button', { name: 'More for IZM-6' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(6), request: { status: DONE } }]);
    await person().click(
      within(world.main()).getByRole('button', { name: 'Add an item to To do' }),
    );
    await settle();
    await person().type(
      within(world.main()).getByRole('textbox', { name: 'New item title' }),
      'Etiket{Enter}',
    );
    await settle();
    // In its status, and in the current stage (G0c).
    expect(world.created).toEqual([
      { title: 'Etiket', projectId: PROJECT_ID, statusId: TODO, parentId: id(2) },
    ]);
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('a card dragged by the pointer to another column moves there', async () => {
    const world = await open({ path: '?view=board' });
    const card = within(world.main()).getByRole('listitem', { name: /^IZM-6 Raf montajı,/ });
    const columns = [...world.main().querySelectorAll<HTMLElement>('[data-board-column]')];
    const doing = columns.find((column) => column.dataset['boardColumn'] === DOING);
    if (doing === undefined) throw new Error('no column');
    // The whole well takes a card, its head and padding too (D-418).
    doing.getBoundingClientRect = (): DOMRect => new DOMRect(300, 100, 280, 600);
    fireEvent.pointerDown(card, { button: 0, pointerType: 'mouse', clientX: 10, clientY: 10 });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 320, clientY: 200 }));
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 330, clientY: 210 }));
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 330, clientY: 210 }));
      await Promise.resolve();
    });
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(6), request: { status: DOING } }]);
    await leave(world);
  });
});

describe('the project’s menu', () => {
  test('leads to the project’s trash', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Trash' }));
    await settle();
    expect(world.here()).toBe(`/w/acme/projects/p/${PROJECT_ID}/trash`);
    await leave(world);
  });

  test('archives the project, opens Edit project, and deletes it after asking, going back to the Overview', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Archive' }));
    await settle();
    expect(world.projectChanges).toEqual([{ archived: true }]);
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Edit project' }));
    await settle();
    expect(await world.view.findByRole('dialog', { name: /Edit project/ })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete project' }));
    const ask = await world.view.findByRole('dialog', { name: 'Delete this project?' });
    await person().click(within(ask).getByRole('button', { name: 'Delete project' }));
    await settle();
    expect(world.here()).toBe('/w/acme/projects');
    await leave(world);
  });

  test('the delete asks in the Projects dialog: an edged 36px Cancel beside a 36px red Delete project (G0a audit B2)', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete project' }));
    const ask = await world.view.findByRole('dialog', { name: 'Delete this project?' });
    // The Projects dialog's surface, not chat's.
    expect(ask.closest('.work-type')).not.toBeNull();
    const cancel = within(ask).getByRole('button', { name: 'Cancel' });
    const remove = within(ask).getByRole('button', { name: 'Delete project' });
    expect(cancel.className).toContain('border-button-edge');
    expect(cancel.className).toContain('h-primary');
    expect(remove.className).toContain('bg-danger-fill');
    expect(remove.className).toContain('h-primary');
    await person().click(cancel);
    await settle();
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });

  test('the delete asks naming the work that goes with it, tasks and sub-tasks, never the stages (G0a)', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete project' }));
    const ask = await world.view.findByRole('dialog', { name: 'Delete this project?' });
    // Three tasks under the two stages, and one sub-task under a task.
    expect(ask.textContent).toContain(
      '“Yeni şube açılışı — İzmir” is deleted for everybody with 3 items and 1 sub-item.',
    );
    await person().keyboard('{Escape}');
    await leave(world);
    const stages = await open({ items: ITEMS.filter((each) => each.depth === 1) });
    await person().click(within(stages.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await stages.view.findByRole('menuitem', { name: 'Delete project' }));
    const bare = await stages.view.findByRole('dialog', { name: 'Delete this project?' });
    expect(bare.textContent).toContain(
      '“Yeni şube açılışı — İzmir” is deleted for everybody. It cannot be brought back.',
    );
    await person().keyboard('{Escape}');
    await leave(stages);
    // Tasks alone: no "and 0 sub-items".
    const flat = await open({ items: ITEMS.filter((each) => each.depth <= 2) });
    await person().click(within(flat.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await flat.view.findByRole('menuitem', { name: 'Delete project' }));
    const tasks = await flat.view.findByRole('dialog', { name: 'Delete this project?' });
    expect(tasks.textContent).toContain(
      '“Yeni şube açılışı — İzmir” is deleted for everybody with 3 items. It cannot be brought back.',
    );
    await person().keyboard('{Escape}');
    await leave(flat);
  });

  test('a refused archive and a refused delete are said', async () => {
    const world = await open({
      over: {
        updateProject: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
        deleteProject: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
      },
    });
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Archive' }));
    await settle();
    expect(await world.view.findByText(/^The project was not changed\./)).toBeDefined();
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete project' }));
    const ask = await world.view.findByRole('dialog', { name: 'Delete this project?' });
    await person().click(within(ask).getByRole('button', { name: 'Delete project' }));
    await settle();
    // A refusal of the person's right says so, never that the project is gone while it is on the screen (G0a B1).
    expect(
      await world.view.findByText(
        'The project was not deleted. You don’t have permission to do this here.',
      ),
    ).toBeDefined();
    await leave(world);
  });

  test('a member who neither made nor leads the project is offered neither its archive nor its delete; one who made it is (G0a B1, D-373)', async () => {
    const theirs = await open({ role: 'member', project: { ...PROJECT, createdBy: IDS.alice } });
    await person().click(within(theirs.main()).getByRole('button', { name: 'Project actions' }));
    expect(await theirs.view.findByRole('menuitem', { name: 'Edit project' })).toBeDefined();
    expect(theirs.view.queryByRole('menuitem', { name: 'Archive' })).toBeNull();
    expect(theirs.view.queryByRole('menuitem', { name: 'Delete project' })).toBeNull();
    await person().keyboard('{Escape}');
    await leave(theirs);
    const mine = await open({ role: 'member' });
    await person().click(within(mine.main()).getByRole('button', { name: 'Project actions' }));
    expect(await mine.view.findByRole('menuitem', { name: 'Delete project' })).toBeDefined();
    await person().keyboard('{Escape}');
    await leave(mine);
  });

  test('an archived project says so, offers to bring it back, and adds nothing', async () => {
    const world = await open({ project: { ...PROJECT, archivedAt: WHEN } });
    expect(within(world.main()).queryByRole('button', { name: 'New item' })).toBeNull();
    await person().click(within(world.main()).getByRole('button', { name: 'Project actions' }));
    await person().click(
      await world.view.findByRole('menuitem', { name: 'Bring back from the archive' }),
    );
    await settle();
    expect(world.projectChanges).toEqual([{ archived: false }]);
    await leave(world);
  });

  test('Share copies the project’s address and says so in the Projects toast, as the rest of Projects does (G0a audit B1)', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Share' }));
    await settle();
    // The person's clipboard is the test's (user-event's): what was put on it is read back.
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}/w/acme/projects/p/${PROJECT_ID}`,
    );
    const said = await world.view.findByText('Link copied');
    // The dark Projects toast at the foot of the work area, not chat's.
    expect(said.closest('.work-inverse')).not.toBeNull();
    await leave(world);
  });
});

describe('waiting and failing', () => {
  test('items that fail to load keep the head and the views’ bar, the failure in the view’s place, and Retry asks again', async () => {
    let asked = 0;
    const world = await open({
      over: {
        projectSnapshot: () => {
          asked += 1;
          return Promise.reject(new ApiError(500, 'INTERNAL', 'down'));
        },
      },
    });
    const main = within(world.main());
    expect(main.getByRole('heading', { level: 1, name: PROJECT.name })).toBeDefined();
    expect(main.getByRole('link', { name: 'List' })).toBeDefined();
    expect(main.getByText('The project could not be loaded')).toBeDefined();
    const before = asked;
    await person().click(main.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBeGreaterThan(before);
    await leave(world);
  });

  test('a Retry that succeeds leaves the focus on the page’s heading, not on nothing', async () => {
    let refusing = true;
    const world = await open({
      over: {
        projectSnapshot: () =>
          refusing
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
            : Promise.resolve({ projectId: PROJECT_ID, items: [], links: [], linkedItems: [] }),
      },
    });
    const main = within(world.main());
    refusing = false;
    await person().click(main.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(main.queryByRole('button', { name: 'Retry' })).toBeNull();
    expectFocusOn(main.getByRole('heading', { level: 1, name: PROJECT.name }));
    await leave(world);
  });

  test('a Retry whose answer comes late keeps the focus on the page, then gives it to the heading', async () => {
    let refusing = true;
    let answer: (detail: ProjectDetail) => void = () => undefined;
    const world = await open({
      over: {
        project: () =>
          refusing
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'down'))
            : new Promise<ProjectDetail>((resolve) => {
                answer = resolve;
              }),
      },
    });
    const main = within(world.main());
    refusing = false;
    await person().click(main.getByRole('button', { name: 'Retry' }));
    await settle();
    // The skeleton has no heading yet: the focus waits on the page, not on nothing.
    expectFocusOn(world.main());
    await act(async () => {
      answer(PROJECT);
      await Promise.resolve();
    });
    await settle();
    expectFocusOn(main.getByRole('heading', { level: 1, name: PROJECT.name }));
    await leave(world);
  });

  test('a project that fails to load says so with Retry; one that is gone says it is not available', async () => {
    const failing = await open({
      over: { project: () => Promise.reject(new ApiError(500, 'INTERNAL', 'down')) },
    });
    expect(within(failing.main()).getByText('The project could not be loaded')).toBeDefined();
    await person().click(within(failing.main()).getByRole('button', { name: 'Retry' }));
    await leave(failing);
    const gone = await open({
      over: { project: () => Promise.reject(new ApiError(404, 'PROJECT_NOT_FOUND', 'gone')) },
    });
    expect(
      within(gone.main()).getByRole('heading', { name: 'This project is not available' }),
    ).toBeDefined();
    // The way out is a control a person aims at, a secondary button's 32, not a line of link text.
    const back = within(gone.main()).getByRole('link', { name: 'Back to the overview' });
    expect(back.className.split(' ')).toContain('h-control');
    await leave(gone);
  });

  test('while the project comes, the screen stands in its own shape: crumbs, head lines, views’ bar, toolbar, summary, the view’s skeleton (D-441)', async () => {
    const world = await open({ over: { project: () => new Promise(() => undefined) } });
    const screen = must(world.main().querySelector<HTMLElement>('[data-screen="project"]'));
    const main = within(world.main());
    expect(main.queryByRole('heading', { level: 1 })).toBeNull();
    // The way back is there from the first frame, and so are the views and the toolbar the project will have.
    expect(main.getByRole('link', { name: 'Projects' })).toBeDefined();
    // Not named "Projects" as the sidebar's landmark is (#3049).
    expect(main.getByRole('navigation', { name: 'Where it is' })).toBeDefined();
    expect(main.getByRole('link', { name: 'List' })).toBeDefined();
    expect(main.getByRole('searchbox')).toBeDefined();
    // In the order the project draws them, so none of them moves when it lands.
    const order = [
      '[data-head-place]',
      '[data-view-bar]',
      'input[type="search"]',
      '[data-work-summary-waiting]',
      '[data-skeleton-row]',
    ].map((selector) => must(screen.querySelector(selector)));
    for (const [at, part] of order.entries()) {
      const next = order[at + 1];
      if (next === undefined) continue;
      expect(part.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    await leave(world);
  });

  test('the project read before the overview: the health pill’s place waits as a bar, so the meta line does not grow when it lands (D-441)', async () => {
    let land: () => void = () => undefined;
    const world = await open({
      over: {
        projectOverview: () =>
          new Promise((resolve) => {
            land = (): void => {
              resolve({
                rows: [{ ...ROW, name: PROJECT.name }],
                noProjectCount: 0,
                myOpenCount: 1,
              });
            };
          }),
      },
    });
    const main = within(world.main());
    expect(main.getByRole('heading', { level: 1, name: PROJECT.name })).toBeDefined();
    expect(world.main().querySelector('h1 + div .skeleton-shimmer.h-pill')).not.toBeNull();
    await act(async () => {
      land();
      await Promise.resolve();
    });
    await settle();
    expect(world.main().querySelector('h1 + div .skeleton-shimmer')).toBeNull();
    await leave(world);
  });

  test('arriving with an item open, its panel waits in its shape beside the screen until the item lands', async () => {
    const world = await open({
      path: `?item=${encodeURIComponent('item-x')}`,
      over: { projectSnapshot: () => new Promise(() => undefined) },
    });
    const waiting = must(world.main().querySelector<HTMLElement>('[data-item-panel-waiting]'));
    expect(within(waiting).getByRole('status').textContent).toContain('Loading the item');
    expect(within(waiting).getByRole('region', { name: 'Description' })).toBeDefined();
    // Beside the page on a desk it is no dialog, and the keyboard stays where it was.
    expect(waiting.getAttribute('role')).toBeNull();
    expect(document.activeElement === waiting).toBe(false);
    await leave(world);
  });

  test('on a phone, the waiting panel covers the page as the panel does: a dialog that holds the keyboard, said as the item loading (WCAG 2.4.11)', async () => {
    const real = window.matchMedia.bind(window);
    document.documentElement.style.setProperty('--size-phone', '720px');
    window.matchMedia = (query: string): MediaQueryList =>
      query === '(width < 720px)'
        ? ({
            media: query,
            matches: true,
            addEventListener: (): void => undefined,
            removeEventListener: (): void => undefined,
          } as unknown as MediaQueryList)
        : real(query);
    try {
      const world = await open({
        path: `?item=${encodeURIComponent('item-x')}`,
        over: { projectSnapshot: () => new Promise(() => undefined) },
      });
      const waiting = must(world.main().querySelector<HTMLElement>('[data-item-panel-waiting]'));
      expect(waiting.getAttribute('role')).toBe('dialog');
      expect(waiting.getAttribute('aria-modal')).toBe('true');
      expect(waiting.getAttribute('aria-label')).toBe('Loading the item');
      expectFocusOn(waiting);
      // Nothing in it to stop on yet, and nothing under it to reach: Tab stays.
      await person().keyboard('{Tab}');
      expectFocusOn(waiting);
      await leave(world);
    } finally {
      window.matchMedia = real;
      document.documentElement.style.removeProperty('--size-phone');
    }
  });

  test('a Board column renamed or recoloured shows its change at once, and goes back with a toast when the server refuses it (D-392)', async () => {
    let answer: (refused: boolean) => void = () => undefined;
    const world = await open({
      path: '?view=board',
      over: {
        putProjectStatuses: () =>
          new Promise((resolve, reject) => {
            answer = (refused): void => {
              if (refused) reject(new ApiError(500, 'INTERNAL', 'no'));
              else resolve(PROJECT);
            };
          }),
      },
    });
    const column = (name: string): HTMLElement =>
      must(
        [...world.main().querySelectorAll<HTMLElement>('section[data-board-column]')].find(
          (section) => section.getAttribute('aria-label')?.startsWith(`${name},`) === true,
        ),
      );
    await person().click(
      within(column('In progress')).getByRole('button', { name: 'More for In progress' }),
    );
    await person().click(await world.view.findByRole('menuitem', { name: 'Rename column' }));
    const field = await within(column('In progress')).findByRole('textbox', {
      name: 'Column name',
    });
    await person().clear(field);
    await person().type(field, 'Sürüyor{Enter}');
    await settle();
    // Drawn with its new name while the server has not answered yet.
    expect(column('Sürüyor').querySelector('header')?.textContent).toContain('Sürüyor');
    await act(async () => {
      answer(true);
      await Promise.resolve();
    });
    await settle();
    expect(column('In progress')).toBeDefined();
    expect(await world.view.findByText(/^The column wasn’t changed\./)).toBeDefined();
    await leave(world);
  });

  test('on the Board, while its items come, the skeleton is its columns in their statuses’ tones (D-392)', async () => {
    const world = await open({
      path: '?view=board',
      over: { projectSnapshot: () => new Promise(() => undefined) },
    });
    const columns = world.main().querySelectorAll('[data-skeleton-column]');
    expect(columns.length).toBe(PROJECT.statuses.length);
    expect(world.main().querySelector('[data-skeleton-row]')).toBeNull();
    await leave(world);
  });
});

describe('somebody else’s write', () => {
  /** The List's note line under a row (D-458): what it says, and where. */
  const noteLine = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-note-line]');
  const landedMeanwhile = {
    updateWorkItem: (
      _workspace: string,
      itemId: string,
      request: { status?: string },
    ): Promise<ChangedWorkItem> =>
      Promise.resolve({
        ...recordOf(ITEMS.find((each) => each.id === itemId) ?? item(99)),
        statusId: request.status ?? TODO,
        title: 'Raf montajı ve etiket',
        previousUpdatedBy: IDS.alice,
      } as ChangedWorkItem),
  };

  test('landing between is said on the List’s line under the row, whole, and stays until its OK (D-458, #2026)', async () => {
    const world = await open({ over: landedMeanwhile });
    jest.useFakeTimers();
    try {
      const clocked = person({ advanceTimers: jest.advanceTimersByTime });
      await clocked.click(
        within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of/ }),
      );
      await onTheClock(0);
      await clocked.click(world.view.getByRole('menuitemradio', { name: /In progress/ }));
      await onTheClock(0);
      const line = must(noteLine());
      expect(line.textContent).toContain('Changed by Ayşe Yılmaz meanwhile: title');
      // Not beside the title, where it was cut to an ellipsis.
      expect(rowOf(world, 'Raf montajı').textContent).not.toContain('meanwhile');
      // The page's ten seconds pass: on the List it stays, so the rows under it never move by themselves.
      await onTheClock(11_000);
      expect(noteLine()).toBe(line);
      act(() => {
        within(line).getByRole('button', { name: 'OK' }).focus();
      });
      await clocked.keyboard('{Enter}');
      await onTheClock(0);
      expect(noteLine()).toBeNull();
      expect(document.activeElement?.closest('[data-item-id]')?.getAttribute('data-item-id')).toBe(
        id(6),
      );
    } finally {
      act(() => {
        jest.runOnlyPendingTimers();
      });
      jest.useRealTimers();
    }
    await leave(world);
  });

  test('said on the List and the Board then chosen, it goes: it is not carried beside the card', async () => {
    const world = await open({ over: landedMeanwhile });
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of/ }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    expect(noteLine()?.textContent).toContain('Changed by Ayşe Yılmaz meanwhile: title');
    await person().click(within(world.main()).getByRole('link', { name: 'Board' }));
    await settle();
    // Only the page's spoken line still holds the words it said; the card says nothing of it.
    const card = must(world.main().querySelector<HTMLElement>(`[data-item-id="${id(6)}"]`));
    expect(card.textContent).toContain('Raf montajı ve etiket');
    expect(card.textContent).not.toContain('meanwhile');
    // Back on the List the note is gone: leaving cleared it, not only hid it.
    await person().click(within(world.main()).getByRole('link', { name: 'List' }));
    await settle();
    expect(rowOf(world, 'Raf montajı ve etiket')).toBeTruthy();
    expect(noteLine()).toBeNull();
    await leave(world);
  });

  test('landing twice with the same words is read out twice (#2606)', async () => {
    let writes = 0;
    const world = await open({
      over: {
        updateWorkItem: async (workspace, itemId, request) => ({
          ...(await landedMeanwhile.updateWorkItem(workspace, itemId, request)),
          title: `Raf montajı ${String((writes += 1))}`,
        }),
      },
    });
    const said = 'Changed by Ayşe Yılmaz meanwhile: title';
    const lineOf = (): string =>
      [...world.main().querySelectorAll('[role="status"]')]
        .map((each) => each.textContent)
        .find((words) => words.startsWith(said)) ?? '';
    const setTo = async (status: RegExp): Promise<void> => {
      await person().click(
        within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of/ }),
      );
      await person().click(await world.view.findByRole('menuitemradio', { name: status }));
      await settle();
    };
    await setTo(/In progress/);
    const first = lineOf();
    expect(first).toBe(said);
    await setTo(/To do/);
    expect(lineOf().trim()).toBe(said);
    expect(lineOf()).not.toBe(first);
    await leave(world);
  });

  test('by somebody unknown is said as changed elsewhere', async () => {
    const world = await open({
      over: {
        updateWorkItem: (_workspace, itemId) =>
          Promise.resolve({
            ...recordOf(ITEMS.find((each) => each.id === itemId) ?? item(99)),
            title: 'Raf montajı ve etiket',
            previousUpdatedBy: id(555),
          } as ChangedWorkItem),
      },
    });
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of/ }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    expect(noteLine()?.textContent).toContain('Changed elsewhere meanwhile: title');
    await leave(world);
  });

  test('a change refused as stale is sent again over theirs when it touched none of their fields, and theirs is said', async () => {
    let tries = 0;
    const theirs = {
      ...must(ITEMS[5]),
      title: 'Raf montajı ve etiket',
      updatedBy: IDS.alice,
      updatedAt: '2026-12-01T08:00:00.000Z',
    };
    const world = await open({
      over: {
        updateWorkItem: (_workspace, itemId, request) => {
          tries += 1;
          if (tries === 1) return Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'stale'));
          return Promise.resolve({
            ...recordOf(theirs),
            statusId: request.status ?? TODO,
            previousUpdatedBy: null,
          } as ChangedWorkItem);
        },
        workItem: () => Promise.resolve(recordOf(theirs)),
      },
    });
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of/ }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    expect(tries).toBe(2);
    expect(world.main().textContent).toContain(
      'Ayşe Yılmaz changed the title while you were editing.',
    );
    await leave(world);
  });
});

describe('the item panel over the List', () => {
  test('arriving with the item open, the panel that lands takes its waiting shape’s place without sliding in; opened from a row, it slides in (D-441)', async () => {
    const world = await open({ path: `?item=${id(6)}` });
    const panelOf = (): HTMLElement =>
      must(world.view.container.querySelector<HTMLElement>('[data-item-panel]'));
    expect(panelOf().className).not.toContain('animate-work-panel-in');
    await person().click(within(panelOf()).getByRole('button', { name: 'Close' }));
    fireEvent.animationEnd(panelOf());
    await waitFor(() => {
      expect(world.here()).not.toContain('item=');
    });
    // The keyboard is back on the row; Enter opens it again, from the List.
    await waitFor(() => {
      expect(document.activeElement?.textContent).toContain('Raf montajı');
    });
    await person().keyboard('{Enter}');
    await waitFor(() => {
      expect(panelOf().className).toContain('animate-work-panel-in');
    });
    await leave(world);
  });

  test('closing the panel gives the keyboard back to the row', async () => {
    const world = await open({ path: `?item=${id(6)}` });
    const panel = world.view.container.querySelector<HTMLElement>('[data-item-panel]');
    expect(panel).not.toBeNull();
    await person().click(within(panel ?? document.body).getByRole('button', { name: 'Close' }));
    // It slides away, and is gone when its slide ends.
    if (panel !== null) fireEvent.animationEnd(panel);
    await waitFor(() => {
      expect(world.here()).not.toContain('item=');
    });
    // The view focuses the row a frame or two after it is asked.
    await waitFor(() => {
      expect(document.activeElement?.textContent).toContain('Raf montajı');
    });
    await leave(world);
  });
});

describe('the people it names', () => {
  test('somebody the members list leaves out is read by the name the project tells', async () => {
    const zeynep = { ...aUser('zeynep', id(600)), displayName: 'Zeynep Kaya' };
    const world = await open({
      project: { ...PROJECT, people: [zeynep] },
      items: ITEMS.map((each) => (each.id === id(6) ? { ...each, assigneeId: zeynep.id } : each)),
    });
    expect(rowOf(world, 'Raf montajı').textContent).toContain('Zeynep Kaya');
    await leave(world);
  });
});

describe('a project whose container is not a stage', () => {
  test('offers Add and the container’s name, and New item from its empty state opens the dialog on a task', async () => {
    const epics = {
      ...PROJECT,
      types: [
        { id: STAGE, name: 'Epic', position: 0, glyph: 'epic' as const, contains: true },
        must(PROJECT.types[1]),
      ],
    };
    const world = await open({ project: epics, items: [] });
    const main = within(world.main());
    expect(main.getByRole('button', { name: 'Add epic' })).toBeDefined();
    await person().click(must(main.getAllByRole('button', { name: 'New item' }).at(-1)));
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    expect(await within(dialog).findByRole('button', { name: 'Type: Task' })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });
});

describe('the Board, further', () => {
  test('a card’s menu opens it and copies its link; a click opens it, a drag let go where it began does not move it', async () => {
    const world = await open({ path: '?view=board' });
    await person().click(within(world.main()).getByRole('button', { name: 'More for IZM-6' }));
    await person().click(
      within(await openCopies(await world.view.findByRole('menu'))).getByRole('menuitem', {
        name: 'Copy link',
      }),
    );
    await settle();
    await person().click(within(world.main()).getByRole('button', { name: 'More for IZM-6' }));
    await person().click(await world.view.findByRole('menuitem', { name: /^Open/ }));
    await settle();
    expect(world.here()).toContain(`item=${id(6)}`);
    const card = within(world.main()).getByRole('listitem', {
      name: /^IZM-4 Tadilat firması seçimi,/,
    });
    await person().click(card);
    await settle();
    expect(world.here()).toContain(`item=${id(4)}`);
    // Pressed and dragged, then let go off every column: it settles back, nothing is sent.
    fireEvent.pointerDown(card, { button: 0, pointerType: 'mouse', clientX: 10, clientY: 10 });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 5000, clientY: 5000 }));
      await Promise.resolve();
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 5000, clientY: 5000 }));
      await Promise.resolve();
    });
    await settle();
    fireEvent.click(card);
    fireEvent.animationEnd(card);
    // A drag Escape lets go of.
    fireEvent.pointerDown(card, { button: 0, pointerType: 'mouse', clientX: 10, clientY: 10 });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 60 }));
      await Promise.resolve();
    });
    await person().keyboard('{Escape}');
    await settle();
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a column’s Add item that is refused says why, and Escape closes it', async () => {
    const world = await open({
      path: '?view=board',
      over: { createWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')) },
    });
    const adds = within(world.main()).getAllByRole('button', { name: 'Add item' });
    await person().click(must(adds[0]));
    await settle();
    const field = within(world.main()).getByRole('textbox', { name: 'New item title' });
    await person().type(field, 'Etiket{Enter}');
    await settle();
    expect(await world.view.findByText(/^The item couldn’t be added\./)).toBeDefined();
    fireEvent.keyDown(field, { key: 'Escape' });
    await settle();
    expect(within(world.main()).queryByRole('textbox', { name: 'New item title' })).toBeNull();
    await leave(world);
  });

  test('a refused move is said and the card moves back', async () => {
    const world = await open({
      path: '?view=board',
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(409, 'STAGE_HAS_OPEN_ITEMS', 'open')),
      },
    });
    act(() => {
      within(world.main())
        .getByRole('listitem', { name: /^IZM-4 Tadilat firması seçimi,/ })
        .focus();
    });
    await person().keyboard('3');
    await settle();
    // Said in a toast, as it starts back (and to a screen reader), naming the item and what is open under it.
    expect(
      (await world.view.findAllByText('IZM-4 can’t be done yet: 1 sub-item is open.')).length,
    ).toBeGreaterThan(0);
    // A refused move is never first said as made (G0 M3): no success, no Undo.
    expect(world.view.queryByText(/^Moved IZM-4/)).toBeNull();
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    fireEvent.animationEnd(
      within(world.main()).getByRole('listitem', { name: /^IZM-4 Tadilat firması seçimi,/ }),
    );
    await settle();
    await leave(world);
  });

  test('a long column is drawn in a window, and its cards are walked and opened there too', async () => {
    const many = [
      ...ITEMS,
      ...Array.from({ length: 210 }, (_, at) =>
        item(100 + at, { parentId: id(2), depth: 2, title: `Koli ${String(at + 1)}` }),
      ),
    ];
    const world = await open({ path: `?view=board&item=${id(150)}`, items: many });
    expect(world.main().querySelector('[role="grid"], [role="treegrid"]')).not.toBeNull();
    const panel = world.view.container.querySelector<HTMLElement>('[data-item-panel]');
    await person().click(within(panel ?? document.body).getByRole('button', { name: 'Close' }));
    if (panel !== null) fireEvent.animationEnd(panel);
    await settle();
    expect(world.here()).not.toContain('item=');
    await leave(world);
  });
});

describe('the List, further', () => {
  test('a click on a row opens it; a folded branch says how many under it are late; its chevron unfolds it', async () => {
    const late = ITEMS.map((each) => (each.id === id(5) ? { ...each, dueOn: '2026-11-01' } : each));
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    const world = await open({ items: late });
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain('1 overdue');
    await person().click(
      within(rowOf(world, 'Tadilat firması seçimi')).getByRole('button', {
        name: 'Show what is under Tadilat firması seçimi',
      }),
    );
    await settle();
    expect(rowOf(world, 'Açılış daveti')).toBeDefined();
    await person().click(
      must(rowOf(world, 'Kira sözleşmesi').querySelector('[role="gridcell"]:nth-child(2)')),
    );
    await settle();
    expect(world.here()).toContain(`item=${id(3)}`);
    await leave(world);
  });

  test('a row’s Delete that fails says so', async () => {
    const world = await open({
      over: { deleteWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')) },
    });
    const quick = within(rowOf(world, 'Raf montajı')).getByRole('group', { name: 'Quick actions' });
    await person().click(within(quick).getByRole('button', { name: /^More for / }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(await world.view.findByText(/^The item was not deleted\./)).toBeDefined();
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    await leave(world);
  });

  test('Enter on a stage’s add line and on Add stage opens them; Add on a folded stage unfolds it first; a refused add keeps the title', async () => {
    const world = await open({
      over: { createWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')) },
    });
    const line = must(
      within(world.main())
        .getByRole('button', { name: 'Add item to Plan' })
        .closest<HTMLElement>('[role="row"]'),
    );
    act(() => {
      line.focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    const field = within(world.main()).getByPlaceholderText('Item title, then Enter');
    await person().type(field, 'Ölçü{Enter}');
    await settle();
    expect((field as HTMLInputElement).value).toBe('Ölçü');
    await person().keyboard('{Escape}');
    await settle();
    const addStage = must(
      within(world.main())
        .getByRole('button', { name: 'Add stage' })
        .closest<HTMLElement>('[role="row"]'),
    );
    act(() => {
      addStage.focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    expect(
      within(world.main()).getByRole('button', { name: 'Type of the new item: Stage' }),
    ).toBeDefined();
    await person().keyboard('{Escape}');
    // Folded, its Add opens it to draw the line.
    await person().click(
      within(stageOf(world, 'Hazırlık')).getByRole('button', { name: /^Hazırlık/ }),
    );
    await settle();
    await person().click(
      within(stageOf(world, 'Hazırlık')).getByRole('button', { name: 'Add item' }),
    );
    await settle();
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    await leave(world);
  });

  test('grouped by assignee, an item nobody has is under Nobody, and the stages’ own grouping is offered back', async () => {
    const world = await open({ path: '?group=assignee' });
    expect(world.main().textContent).toContain('Nobody');
    expect(world.main().textContent).toContain('Dogancan');
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Stage' }));
    await settle();
    expect(world.here()).not.toContain('group=');
    await leave(world);
  });

  test('a project of more than 300 items starts with its stages folded', async () => {
    const many = [
      ...ITEMS,
      ...Array.from({ length: 310 }, (_, at) =>
        item(400 + at, { parentId: id(2), depth: 2, title: `Koli ${String(at + 1)}` }),
      ),
    ];
    // Never opened on this device: what an earlier test left open is forgotten.
    localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
    const world = await open({ items: many });
    expect(world.main().querySelectorAll('[data-item-row]')).toHaveLength(0);
    await leave(world);
  });
});

describe('the List’s other shapes', () => {
  test('grouped by stage across levels, each stage heads its own items', async () => {
    const world = await open({ path: '?group=stage' });
    expect(world.here()).toContain('group=stage');
    expect(world.main().textContent).toContain('Plan');
    expect(world.main().textContent).toContain('Hazırlık');
    await leave(world);
  });

  test('a project whose container is an epic offers Add epic after its last one', async () => {
    const epics = {
      ...PROJECT,
      types: [
        { id: STAGE, name: 'Epic', position: 0, glyph: 'epic' as const, contains: true },
        must(PROJECT.types[1]),
      ],
    };
    const world = await open({ project: epics });
    expect(
      within(world.main()).getAllByRole('button', { name: 'Add epic' }).length,
    ).toBeGreaterThan(0);
    await leave(world);
  });

  test('a window that narrows to a phone’s draws the rows as a phone’s', async () => {
    const real = window.matchMedia.bind(window);
    const told: (() => void)[] = [];
    let narrow = false;
    // The List's phone is the stylesheet's `max-phone:` line, read from its token (`shell/narrow.ts`).
    document.documentElement.style.setProperty('--size-phone', '720px');
    window.matchMedia = (query: string): MediaQueryList => {
      if (query !== '(width < 720px)') return real(query);
      const list = {
        media: query,
        onchange: null,
        get matches(): boolean {
          return narrow;
        },
        addEventListener: (_type: string, listener: () => void): void => {
          told.push(listener);
        },
        removeEventListener: (): void => undefined,
        addListener: (listener: () => void): void => {
          told.push(listener);
        },
        removeListener: (): void => undefined,
        dispatchEvent: (): boolean => true,
      };
      return list as unknown as MediaQueryList;
    };
    try {
      const world = await open();
      // A desk's rows always keep the chevron's room: the List is not marked for it.
      expect(world.main().querySelector('[data-list-frame]')?.hasAttribute('data-nested')).toBe(
        false,
      );
      narrow = true;
      act(() => {
        for (const listener of told) listener();
      });
      await settle();
      // On a phone a row is the box and the title's cell (D-458): under the title, the status pill, the due day (a late one
      // said with its days to a screen reader) and the face.
      const row = rowOf(world, 'Tadilat firması seçimi');
      const cells = within(row).getAllByRole('gridcell');
      expect(cells).toHaveLength(2);
      within(must(cells[1])).getByRole('button', { name: /^Status of Tadilat firması seçimi: / });
      // A count of a thousand days and more is written with its comma.
      expect(row.textContent).toMatch(/Nov 25, [\d,]+ days? overdue/);
      // Its key is out of sight but first in what a screen reader hears.
      expect(within(row).getByText(/^[A-Z]+-4$/).className).toContain('max-phone:sr-only');
      // An item here has items under it, so every row keeps a chevron's room before its title.
      expect(row.closest('[data-list-frame]')?.hasAttribute('data-nested')).toBe(true);
      await leave(world);
    } finally {
      window.matchMedia = real;
      document.documentElement.style.removeProperty('--size-phone');
    }
  });
});
