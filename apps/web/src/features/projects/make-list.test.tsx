/**
 * A list pasted into an add line and made into items (D-535): asked first, made by one request all or none, once however often it is
 * sent, said with one Undo that leaves what others have worked on.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type { CreateWorkItemsRequest, CreatedWorkItems } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { IDS } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  ITEMS,
  PROJECT_ID,
  TASK,
  clearToasts,
  id,
  leave,
  must,
  open,
  settle,
  tallViewports,
  wholeLine,
  type World,
} from './testing/project-world';

installDom();
tallViewports();
afterEach(async () => {
  await clearToasts();
});

const LIST = '- Iğdır şubesi\r\n- İzmir çatısı\r\n- Şube açılışı';
const TITLES = ['Iğdır şubesi', 'İzmir çatısı', 'Şube açılışı'];
const ASKS = '3 lines pasted. Make 3 items?';

/** The stage Plan's add line, open, with `text` pasted into it. */
const pasteIn = async (world: World, text = LIST): Promise<HTMLInputElement> => {
  await person().click(within(world.main()).getByRole('button', { name: 'Add item to Plan' }));
  await settle();
  const field = within(world.main()).getByPlaceholderText<HTMLInputElement>(
    'Item title, then Enter',
  );
  await pasteAgain(field, text);
  return field;
};
const pasteAgain = async (field: HTMLElement, text = LIST): Promise<void> => {
  await person().click(field);
  await person().paste(text);
  await settle();
};
const press = async (world: World, name: string): Promise<void> => {
  await person().click(world.view.getByRole('button', { name }));
  await settle();
};
const refusal = (status: number, code: string, fields: Record<string, string> = {}): ApiError =>
  new ApiError(status, code as ConstructorParameters<typeof ApiError>[1], 'no', fields);

/** A world that keeps the requests it was sent, each answered as `answers` says by its number. */
const recorded = (
  answers: (ask: number, made: () => Promise<unknown>) => Promise<void> = () => Promise.resolve(),
): {
  readonly asked: CreateWorkItemsRequest[];
  readonly batchAnswers: NonNullable<Parameters<typeof open>[0]>['batchAnswers'] & {};
} => {
  const asked: CreateWorkItemsRequest[] = [];
  return {
    asked,
    batchAnswers: async (input, make): Promise<CreatedWorkItems> => {
      asked.push(input);
      await answers(asked.length, make);
      return await make();
    },
  };
};
const idsOf = (request: CreateWorkItemsRequest | undefined): readonly string[] =>
  must(request).items.map((each) => each.id);

describe('a list pasted into an add line', () => {
  test('is asked about first; Make makes an item of each under the stage, in one request, and the field is ready for the next', async () => {
    const { asked, batchAnswers } = recorded();
    const world = await open({ batchAnswers });
    const field = await pasteIn(world);
    expect(world.view.getByRole('alert').textContent).toBe(ASKS);
    expect(asked).toEqual([]);
    await press(world, 'Make 3');
    expect(asked).toHaveLength(1);
    expect(world.created).toEqual(
      TITLES.map((title) => ({ title, projectId: PROJECT_ID, parentId: id(1) })),
    );
    // Listed by their ids where nothing else orders them: they keep the list's order.
    expect(idsOf(asked[0])).toEqual([...idsOf(asked[0])].sort());
    expect(world.view.queryByRole('alert')).toBeNull();
    expect(world.view.getByText('3 items added')).toBeDefined();
    for (const title of TITLES) expect(within(world.main()).getByText(title)).toBeDefined();
    expectFocusOn(field);
    await leave(world);
  });

  test('Enter is the yes; Escape gives the field back, and closes the line only when pressed again', async () => {
    const world = await open();
    const field = await pasteIn(world);
    await person().keyboard('{Escape}');
    expect(world.view.queryByRole('alert')).toBeNull();
    expectFocusOn(field);
    await pasteAgain(field);
    await person().keyboard('{Enter}');
    await settle();
    expect(world.created).toHaveLength(3);
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByPlaceholderText('Item title, then Enter')).toBeNull();
    await leave(world);
  });

  test('Cancel makes nothing, by the pointer and by the keyboard; typing lets the list go, too', async () => {
    const world = await open();
    const field = await pasteIn(world);
    await press(world, 'Cancel');
    expect(world.view.queryByRole('alert')).toBeNull();
    expectFocusOn(field);
    await pasteAgain(field);
    await person().tab();
    const make = world.view.getByRole('button', { name: 'Make 3' });
    expectFocusOn(make);
    // Each answer prints its key and says it.
    const answers = [make, world.view.getByRole('button', { name: 'Cancel' })];
    expect(answers.map((each) => each.querySelector('kbd')?.textContent)).toEqual(['Enter', 'Esc']);
    expect(answers.map((each) => each.getAttribute('aria-keyshortcuts'))).toEqual([
      'Enter',
      'Escape',
    ]);
    await person().keyboard('{Escape}');
    expectFocusOn(field);
    await pasteAgain(field);
    await person().type(field, 'a');
    expect(world.view.queryByRole('alert')).toBeNull();
    expect(world.created).toEqual([]);
    await leave(world);
  });

  test('is not made by leaving the line, which goes on asking', async () => {
    const world = await open();
    await pasteIn(world);
    await person().click(must(document.querySelector('h1')));
    await settle();
    expect(world.view.getByRole('alert').textContent).toBe(ASKS);
    expect(world.created).toEqual([]);
    await leave(world);
  });

  test('with a line that is no title says which, and too long a list says how many go: nothing to press, nothing sent', async () => {
    const world = await open();
    const field = await pasteIn(world, 'Bir\nAyşe\t12.12.2026\nÜç');
    expect(world.view.getByRole('alert').textContent).toStartWith('Line 2, “Ayşe\t12.12.2026”: ');
    expect(world.view.queryByRole('button', { name: /^Make/u })).toBeNull();
    await pasteAgain(field, `Bir\nİki\n${'ş'.repeat(300)}`);
    expect(world.view.getByRole('alert').textContent).toStartWith(`Line 3, “${'ş'.repeat(40)}…”: `);
    await pasteAgain(
      field,
      Array.from({ length: 101 }, (_, at) => `Satır ${String(at)}`).join('\n'),
    );
    expect(world.view.getByRole('alert').textContent).toBe(
      'That’s 101 lines, and at most 100 items are made at once. Paste them in parts.',
    );
    await person().keyboard('{Enter}');
    await settle();
    expect(world.created).toEqual([]);
    await leave(world);
  });

  test('in New item’s row makes them in the current stage, where the next item goes, of the type chosen, and Escape leaves the row open', async () => {
    const world = await open();
    await person().keyboard('c');
    await settle();
    const field = within(world.main()).getByRole('textbox', { name: 'New item' });
    await pasteAgain(field);
    await person().keyboard('{Escape}');
    expectFocusOn(field);
    await pasteAgain(field);
    await press(world, 'Make 3');
    expect(world.created).toEqual(
      TITLES.map((title) => ({ title, projectId: PROJECT_ID, typeId: TASK, parentId: id(2) })),
    );
    expect(world.view.getByText('3 items added')).toBeDefined();
    for (const title of TITLES) expect(within(world.main()).getByText(title)).toBeDefined();
    await leave(world);
  });

  test('on the Board and among sub-items makes them there', async () => {
    const board = await open({ path: '?view=board' });
    await person().click(
      must(within(board.main()).getAllByRole('button', { name: 'Add item' })[0]),
    );
    await settle();
    await pasteAgain(within(board.main()).getByRole('textbox', { name: 'New item title' }));
    await person().tab();
    await person().tab();
    // The line stays while the focus is on its answers.
    expectFocusOn(board.view.getByRole('button', { name: 'Cancel' }));
    await press(board, 'Make 3');
    expect(board.created.map((each) => each.title)).toEqual(TITLES);
    await leave(board);

    const panel = await open({ path: `?item=${id(4)}` });
    await person().click(
      must((await panel.view.findAllByRole('button', { name: 'Add sub-item' })).at(-1)),
    );
    const field = await panel.view.findByRole('textbox', { name: 'Add sub-item' });
    await pasteAgain(field);
    expect(panel.view.getByRole('alert').textContent).toBe('3 lines pasted. Make 3 sub-items?');
    await person().keyboard('{Escape}');
    expectFocusOn(field);
    await pasteAgain(field);
    await press(panel, 'Make 3');
    expect(panel.created.map((each) => each.parentId)).toEqual([id(4), id(4), id(4)]);
    await leave(panel);
  });

  test('sent again after an answer that was lost asks for the same items, which are made once', async () => {
    const { asked, batchAnswers } = recorded(async (ask, make) => {
      if (ask > 1) return;
      await make();
      throw refusal(0, 'NETWORK');
    });
    const world = await open({ batchAnswers });
    await pasteIn(world);
    await press(world, 'Make 3');
    expect(world.view.getByText(/^No answer came/u)).toBeDefined();
    // The question is back, with the list it was asked of.
    expect(world.view.getByText(ASKS)).toBeDefined();
    await press(world, 'Make 3');
    expect(idsOf(asked[1])).toEqual(idsOf(asked[0]));
    expect(world.created).toHaveLength(3);
    // Those are made: the same list pasted again is another three.
    await pasteAgain(world.view.getByPlaceholderText('Item title, then Enter'));
    await press(world, 'Make 3');
    expect(world.created).toHaveLength(6);
    await leave(world);
  });

  test('is asked for under new ids where one of its own was used elsewhere', async () => {
    const { asked, batchAnswers } = recorded((ask) =>
      ask === 1 ? Promise.reject(refusal(409, 'WORK_ITEM_ID_REUSED')) : Promise.resolve(),
    );
    const world = await open({ batchAnswers });
    await pasteIn(world);
    await press(world, 'Make 3');
    expect(asked).toHaveLength(2);
    expect(idsOf(asked[1])).not.toEqual(idsOf(asked[0]));
    expect(world.created).toHaveLength(3);
    await leave(world);
  });

  test('refused says why and that nothing was added, naming the line where it is one line’s', async () => {
    const wip = new ApiError(
      409,
      'WIP_LIMIT_REACHED',
      'no',
      {},
      undefined,
      [],
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      {
        statusId: id(800),
        limit: 4,
        count: 3,
      },
    );
    const said: readonly (readonly [ApiError, RegExp])[] = [
      [refusal(400, 'VALIDATION_FAILED', { 'items/1/title': 'no' }), /“İzmir çatısı” was refused/u],
      [
        refusal(400, 'VALIDATION_FAILED', { 'items/0/parentId': 'no' }),
        /go under is no longer there/u,
      ],
      [wip, /takes at most 4 items/u],
      [refusal(409, 'PROJECT_ARCHIVED'), /^Nothing was added\. This project is archived/u],
      [refusal(403, 'FORBIDDEN'), /^Nothing was added\. You don’t have permission/u],
    ];
    const { batchAnswers } = recorded((ask) => Promise.reject(must(said[ask - 1])[0]));
    const world = await open({ batchAnswers });
    await pasteIn(world);
    for (const [, words] of said) {
      await press(world, 'Make 3');
      expect(world.view.getByText(words)).toBeDefined();
      await clearToasts();
    }
    expect(world.created).toEqual([]);
    await leave(world);
  });

  test('refused after another was pasted leaves the later one asked about', async () => {
    let refuse: (() => void) | undefined;
    const world = await open({
      batchAnswers: async () => {
        await new Promise<void>((resolve) => {
          refuse = resolve;
        });
        throw refusal(409, 'PROJECT_ARCHIVED');
      },
    });
    const field = await pasteIn(world);
    await press(world, 'Make 3');
    await pasteAgain(field, 'Bir\nİki');
    must(refuse)();
    await settle();
    expect(world.view.getByRole('button', { name: 'Make 2' })).toBeDefined();
    await leave(world);
  });
});

describe('the Undo of a pasted list', () => {
  const made = async (over: Parameters<typeof open>[0] = {}): Promise<World> => {
    const world = await open(over);
    await pasteIn(world);
    await press(world, 'Make 3');
    return world;
  };

  test('takes them all back in one request, by the toast or by Cmd/Ctrl+Z', async () => {
    for (const undo of [
      async (world: World): Promise<void> => {
        await press(world, 'Undo');
      },
      async (world: World): Promise<void> => {
        await person().keyboard('{Escape}{Escape}');
        await settle();
        await person().keyboard('{Meta>}z{/Meta}');
        await settle();
        expect(world.manyRequests).toEqual([3]);
      },
    ]) {
      const world = await made();
      await undo(world);
      await waitFor(() => {
        expect(world.items().filter((each) => TITLES.includes(each.title))).toEqual([]);
      });
      expect(world.deleted).toHaveLength(3);
      for (const title of TITLES) expect(within(world.main()).queryByText(title)).toBeNull();
      await leave(world);
    }
  });

  test('leaves what somebody has worked on since, and names it', async () => {
    const world = await made();
    const mine = world.items().filter((each) => TITLES.includes(each.title));
    await world.elsewhere((items) =>
      items
        .filter((each) => each.id !== mine[2]?.id)
        .map((each) =>
          each.id === mine[1]?.id
            ? { ...each, updatedAt: '2026-12-09T09:00:00.000Z', updatedBy: IDS.alice }
            : each,
        ),
    );
    await press(world, 'Undo');
    expect(world.view.getByText('Took back 1 item')).toBeDefined();
    expect(world.view.getByText(wholeLine(/IZM-\d+.*IZM-\d+/u))).toBeDefined();
    expect(world.items().filter((each) => TITLES.includes(each.title))).toHaveLength(1);
    await leave(world);
  });

  test('takes nothing back where the server refuses, or the project cannot be read, and says why', async () => {
    const refused = await made({
      over: { deleteWorkItems: () => Promise.reject(refusal(403, 'FORBIDDEN')) },
    });
    await press(refused, 'Undo');
    expect(refused.view.getByText('Nothing was put back')).toBeDefined();
    expect(refused.view.getByText(wholeLine(/^Remaining: IZM-/u))).toBeDefined();
    expect(refused.items().filter((each) => TITLES.includes(each.title))).toHaveLength(3);
    await leave(refused);

    let isLost = false;
    const lost = await open({
      over: {
        projectSnapshot: () =>
          isLost
            ? Promise.reject(refusal(0, 'NETWORK'))
            : Promise.resolve({
                projectId: PROJECT_ID,
                items: [...ITEMS],
                links: [],
                linkedItems: [],
              }),
      },
    });
    await pasteIn(lost);
    await press(lost, 'Make 3');
    isLost = true;
    await press(lost, 'Undo');
    expect(lost.view.getByText(/^Nothing was put back\. ./u)).toBeDefined();
    expect(lost.deleted).toEqual([]);
    await leave(lost);
  });
});
