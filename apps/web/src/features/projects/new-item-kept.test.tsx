/**
 * New item's window loses nothing that was written in it (#2483, D-520): not the words of a press whose answer is not there yet,
 * nor what was written while it was on its way, however the window went; and one item asked for twice is made once.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type { CreateWorkItemRequest, WorkItem } from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import {
  newItemTitle as titleIn,
  newItemWindow as windowOf,
  toOverview,
} from './testing/new-item-window';
import {
  OTHER_PROJECT_ID,
  PROJECT,
  PROJECT_ID,
  ROW,
  TODO,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  recordOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';
import { settleHold } from './testing/settle-hold';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
  personLeft();
});

const LOST = new ApiError(0, 'NETWORK', 'offline');
const BACK = 'The draft you closed is back';

interface Server {
  readonly over: Pick<Api, 'createWorkItem' | 'workItem'>;
  readonly sent: CreateWorkItemRequest[];
  /** The items whose own page was gone to. */
  readonly opened: string[];
  /** Answers the oldest request not answered: with what is held under its id, made then unless an earlier one was. */
  readonly make: () => Promise<void>;
  /** The oldest is lost on its way back, `made` or not. */
  readonly lose: (made: boolean) => Promise<void>;
  /** The oldest is refused, as what its id made is in the trash. */
  readonly inTrash: () => Promise<void>;
  /** The oldest is refused, as the person may add nothing here by now. */
  readonly forbid: () => Promise<void>;
  /** Somebody else moves everything made to this project, or out of all. */
  readonly move: (projectId: string | null) => void;
}

const server = (): Server => {
  const sent: CreateWorkItemRequest[] = [];
  const opened: string[] = [];
  const items = new Map<string, WorkItem>();
  const trash = new Set<string>();
  const waiting: {
    readonly under: string;
    readonly make: () => WorkItem;
    answer: ReturnType<typeof Promise.withResolvers<WorkItem>>;
  }[] = [];
  const next = (): (typeof waiting)[number] => {
    const first = waiting.shift();
    if (first === undefined) throw new Error('nothing was asked');
    return first;
  };
  return {
    sent,
    opened,
    over: {
      createWorkItem: async (_workspace, input): Promise<WorkItem> => {
        const under = input.id ?? '';
        sent.push(input);
        const make = (): WorkItem => {
          const there =
            items.get(under) ??
            ({
              ...recordOf(
                item(60 + items.size, { title: input.title, priority: input.priority ?? 'none' }),
              ),
              projectId: input.projectId ?? null,
              typeId: input.typeId ?? null,
              parentId: input.parentId ?? null,
              // A project gives one where none was chosen.
              statusId: input.projectId === undefined ? null : (input.statusId ?? TODO),
            } satisfies WorkItem);
          items.set(under, there);
          return there;
        };
        const answer = Promise.withResolvers<WorkItem>();
        waiting.push({ under, make, answer });
        return await answer.promise;
      },
      workItem: (_workspace, itemId): Promise<WorkItem> => {
        if (trash.has(itemId))
          return Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'in the trash'));
        opened.push(itemId);
        return Promise.resolve(recordOf(item(60)));
      },
    },
    make: async (): Promise<void> => {
      const { make, answer } = next();
      answer.resolve(make());
      await settle();
    },
    lose: async (made): Promise<void> => {
      const { make, answer } = next();
      if (made) make();
      answer.reject(LOST);
      await settle();
    },
    inTrash: async (): Promise<void> => {
      const { under, answer } = next();
      trash.add(under);
      answer.reject(new ApiError(409, 'WORK_ITEM_ID_REUSED', 'taken'));
      await settle();
    },
    forbid: async (): Promise<void> => {
      next().answer.reject(new ApiError(403, 'FORBIDDEN', 'a guest'));
      await settle();
    },
    move: (projectId): void => {
      for (const [under, there] of items) items.set(under, { ...there, projectId });
    },
  };
};

const choosePriority = async (
  world: Awaited<ReturnType<typeof open>>,
  dialog: HTMLElement,
  name: string,
): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name: /^Priority: / }));
  await person().click(await world.view.findByRole('menuitemradio', { name }));
};

const press = async (dialog: HTMLElement, name: string | RegExp): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name }));
  await settle();
};
const escape = async (world: World): Promise<void> => {
  await person().keyboard('{Escape}');
  await settle();
  expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
};
/** The window with `title` sent from it, its answer still to come. */
const sentOff = async (world: World, title: string): Promise<HTMLElement> => {
  const dialog = await windowOf(world);
  await person().type(titleIn(dialog), title);
  await press(dialog, 'Create');
  expect(titleIn(dialog).value).toBe('');
  return dialog;
};
const back = (dialog: HTMLElement): HTMLElement | null => within(dialog).queryByText(BACK);

describe('a window closed while Create waits', () => {
  test('keeps what was written since, and not what was made', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await sentOff(world, 'Boya');
    await person().type(titleIn(dialog), 'Fırça');
    await escape(world);
    await asked.make();
    expect(world.view.getByText('IZM-60 added')).toBeDefined();
    const again = await windowOf(world);
    expect(titleIn(again).value).toBe('Fırça');
    expect(back(again)).not.toBeNull();
    await press(again, 'Create');
    expect(asked.sent.map(({ title }) => title)).toEqual(['Boya', 'Fırça']);
    expect(asked.sent[1]?.id).not.toBe(asked.sent[0]?.id ?? '');
    await asked.make();
    await leave(world);
  });

  test('with nothing written since opens empty once it is made, and with the title where it was refused', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    await sentOff(world, 'Boya');
    await escape(world);
    await asked.lose(true);
    const again = await windowOf(world);
    expect(titleIn(again).value).toBe('Boya');
    expect(back(again)).not.toBeNull();
    await press(again, 'Create');
    expect(asked.sent[1]?.id).toBe(asked.sent[0]?.id ?? '');
    await escape(world);
    await asked.make();
    const last = await windowOf(world);
    expect(titleIn(last).value).toBe('');
    expect(back(last)).toBeNull();
    await leave(world);
  });

  test('and opened again before the answer gives up what was made, and only that', async () => {
    for (const since of ['', ' fırçası']) {
      const asked = server();
      const world = await open({ over: asked.over });
      await sentOff(world, 'Boya');
      await escape(world);
      const again = await windowOf(world);
      expect(titleIn(again).value).toBe('Boya');
      if (since !== '') await person().type(titleIn(again), since);
      await asked.make();
      expect(titleIn(again).value).toBe(since === '' ? '' : `Boya${since}`);
      expect(back(again) === null).toBe(since === '');
      await person().type(titleIn(again), ' 2');
      await press(again, 'Create');
      expect(asked.sent[1]?.id).not.toBe(asked.sent[0]?.id ?? '');
      await asked.make();
      await leave(world);
      personLeft();
    }
  });

  test('pressed again in one opened since, makes one item, though the first answer comes last', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    await sentOff(world, 'Boya');
    await escape(world);
    const again = await windowOf(world);
    await press(again, 'Create');
    expect(asked.sent[1]?.id).toBe(asked.sent[0]?.id ?? '');
    await asked.make();
    // It is there, whatever became of the second answer.
    await asked.lose(true);
    expect(world.view.queryByText(/not added/)).toBeNull();
    await settleHold();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    const last = await windowOf(world);
    expect(titleIn(last).value).toBe('');
    expect(back(last)).toBeNull();
    await leave(world);
  });

  test('made anew where the first is in the trash, is not made again from the next opening', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await sentOff(world, 'Boya');
    await asked.lose(true);
    await press(dialog, 'Create');
    await escape(world);
    // Asked for from a third window too, before the first of the two has heard.
    await press(await windowOf(world), 'Create');
    await asked.inTrash();
    await asked.inTrash();
    const ids = asked.sent.map(({ id: under }) => under);
    expect(ids[1]).toBe(ids[0] ?? '');
    expect(ids[3]).not.toBe(ids[0] ?? '');
    expect(ids[4]).toBe(ids[3] ?? '');
    await asked.make();
    await asked.make();
    await settleHold();
    expect(titleIn(await windowOf(world)).value).toBe('');
    await leave(world);
  });

  test('and refused after another title was typed waits behind it, and is said by name', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await sentOff(world, 'Boya');
    await person().type(titleIn(dialog), 'Fırça');
    await escape(world);
    await asked.lose(true);
    expect(world.view.getByText(/^“Boya” was not added/)).toBeDefined();
    const again = await windowOf(world);
    expect(titleIn(again).value).toBe('Fırça');
    await choosePriority(world, again, 'Low');
    await press(again, /^Create and add another/);
    expect(asked.sent[1]).toMatchObject({ title: 'Fırça', priority: 'low' });
    expect(asked.sent[1]?.id).not.toBe(asked.sent[0]?.id ?? '');
    await asked.make();
    expect(titleIn(again).value).toBe('Boya');
    expect(within(again).getByRole('button', { name: 'Priority: No priority' })).toBeDefined();
    expect(within(again).getByText('“Boya” was not added')).toBeDefined();
    // The one made is said in its toast: the button is of the one in the window.
    expect(within(again).queryByRole('button', { name: 'Created' })).toBeNull();
    expect(within(again).getByRole('button', { name: 'Create' })).toBeDefined();
    await press(again, 'Create');
    expect(asked.sent[2]).toEqual(asked.sent[0] ?? { title: '' });
    await asked.make();
    await settleHold();
    expect(titleIn(await windowOf(world)).value).toBe('');
    await leave(world);
  });

  test('by one who has left since keeps nothing', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await sentOff(world, 'Boya');
    await person().type(titleIn(dialog), 'Fırça');
    personLeft();
    await escape(world);
    await asked.make();
    expect(titleIn(await windowOf(world)).value).toBe('');
    await leave(world);
  });
});

describe('Cancel lets the draft go (#3059)', () => {
  test('one just written, and one that came back; Escape and a press outside keep it', async () => {
    const world = await open({ over: server().over });
    await person().type(titleIn(await windowOf(world)), 'Boya');
    await escape(world);
    const again = await windowOf(world);
    expect(titleIn(again).value).toBe('Boya');
    await person().type(titleIn(again), ' fırçası');
    await press(again, 'Cancel');
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    const last = await windowOf(world);
    expect(titleIn(last).value).toBe('');
    expect(back(last)).toBeNull();
    await person().type(titleIn(last), 'Fırça');
    await person().click(must(last.parentElement));
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    expect(titleIn(await windowOf(world)).value).toBe('Fırça');
    await leave(world);
  });

  test('with what is on its way: refused, it does not come back, nor does what waited behind it', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await windowOf(world);
    await person().type(titleIn(dialog), 'Boya');
    await press(dialog, /^Create and add another/);
    await person().type(titleIn(dialog), 'Fırça');
    await asked.lose(false);
    await press(dialog, 'Create');
    await press(dialog, 'Cancel');
    await asked.lose(false);
    const again = await windowOf(world);
    expect(titleIn(again).value).toBe('');
    expect(back(again)).toBeNull();
    await leave(world);
  });
});

test('the same title typed again while Create and add another waits is the next one’s', async () => {
  const asked = server();
  const world = await open({ over: asked.over });
  const dialog = await windowOf(world);
  await person().type(titleIn(dialog), 'Boya');
  await press(dialog, /^Create and add another/);
  await person().type(titleIn(dialog), 'Boya');
  await asked.make();
  expect(titleIn(dialog).value).toBe('Boya');
  await leave(world);
});

test('Clear while Create waits lets go of what is in sight: refused, the item is there again under its id', async () => {
  const asked = server();
  const world = await open({ over: asked.over });
  await person().type(titleIn(await windowOf(world)), 'Boya');
  await escape(world);
  const again = await windowOf(world);
  await press(again, 'Create');
  await press(again, 'Clear');
  await asked.lose(true);
  expect(titleIn(again).value).toBe('Boya');
  await press(again, 'Create');
  expect(asked.sent[1]?.id).toBe(asked.sent[0]?.id ?? '');
  await asked.make();
  await leave(world);
});

test('a title taken out before the window closed is not a draft: the next item goes under an id of its own', async () => {
  const asked = server();
  const world = await open({ over: asked.over });
  const dialog = await sentOff(world, 'Boya');
  await asked.lose(true);
  await person().clear(titleIn(dialog));
  await escape(world);
  const again = await windowOf(world);
  expect(back(again)).toBeNull();
  await person().type(titleIn(again), 'Fatura');
  await press(again, 'Create');
  expect(asked.sent[1]?.id).not.toBe(asked.sent[0]?.id ?? '');
  await asked.make();
  await leave(world);
});

test('refused to one who is a guest by now, the window closed: the words are there again', async () => {
  const asked = server();
  const world = await open({ over: asked.over });
  await sentOff(world, 'Boya');
  await escape(world);
  await asked.forbid();
  expect(world.view.getByText(/^The item was not added/)).toBeDefined();
  expect(titleIn(await windowOf(world)).value).toBe('Boya');
  await leave(world);
});

test('of a project deleted since, the words stand in the window and go to another place, made once', async () => {
  const asked = server();
  const before = await open({ over: asked.over });
  await sentOff(before, 'Boya');
  await escape(before);
  await asked.lose(false);
  await leave(before);
  const world = await open({
    over: {
      ...asked.over,
      project: () => Promise.reject(new ApiError(404, 'PROJECT_NOT_FOUND', 'gone')),
    },
  });
  await toOverview(world);
  await person().keyboard('c');
  const dialog = await world.view.findByRole('dialog', { name: 'New item' });
  await settle();
  expect(titleIn(dialog).value).toBe('Boya');
  expect(within(dialog).getByText(/^This project couldn’t be read/)).toBeDefined();
  await press(dialog, 'Create');
  expect(asked.sent).toHaveLength(1);
  await person().click(within(dialog).getByRole('button', { name: /^Project: / }));
  await person().click(await world.view.findByRole('menuitemradio', { name: 'No project' }));
  await press(dialog, 'Create');
  expect(asked.sent[1]?.id).toBe(asked.sent[0]?.id ?? '');
  await asked.make();
  expect(await world.view.findByText('“Boya” added to No project')).toBeDefined();
  await leave(world);
});

test('one somebody moved before it was asked for again is said where it is', async () => {
  for (const [projectId, said] of [
    [OTHER_PROJECT_ID, 'It is in Beta now.'],
    [null, '“Boya” added to No project'],
  ] as const) {
    const asked = server();
    const world = await open({
      over: {
        ...asked.over,
        projectOverview: () =>
          Promise.resolve({
            rows: [ROW, { ...ROW, projectId: OTHER_PROJECT_ID, name: 'Beta' }],
            noProjectCount: 0,
            myOpenCount: 0,
          }),
      },
    });
    const dialog = await sentOff(world, 'Boya');
    await asked.lose(true);
    asked.move(projectId);
    await press(dialog, 'Create');
    await asked.make();
    expect(world.view.getByText(said)).toBeDefined();
    await leave(world);
    personLeft();
  }
});

test('what is written while Created shows is the next one’s', async () => {
  const asked = server();
  const world = await open({ over: asked.over });
  const dialog = await sentOff(world, 'Boya');
  await asked.make();
  await person().type(titleIn(dialog), 'Fırça');
  await settleHold();
  expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
  expect(titleIn(await windowOf(world)).value).toBe('Fırça');
  await leave(world);
});

describe('changed after a lost answer and sent again', () => {
  test('is asked for under the same id: the item made then is opened and said so, and the words stay', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await sentOff(world, 'Boya');
    await asked.lose(true);
    await person().type(titleIn(dialog), ' siparişi');
    await press(dialog, 'Create');
    expect(asked.sent.map(({ title }) => title)).toEqual(['Boya', 'Boya siparişi']);
    expect(asked.sent[1]?.id).toBe(asked.sent[0]?.id ?? '');
    await asked.make();
    expect(await world.view.findByText('IZM-60 had been made already')).toBeDefined();
    await waitFor(() => {
      expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    });
    expect(asked.opened).toContain(id(60));
    const again = await windowOf(world);
    expect(titleIn(again).value).toBe('Boya siparişi');
    await press(again, 'Create');
    expect(asked.sent[2]?.id).not.toBe(asked.sent[0]?.id ?? '');
    await asked.make();
    await leave(world);
  });

  test('where the first never arrived, it is made with the words of the second', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await sentOff(world, 'Boya');
    await asked.lose(false);
    await person().type(titleIn(dialog), ' siparişi');
    await press(dialog, 'Create');
    await asked.make();
    expect(world.view.getByText('IZM-60 added')).toBeDefined();
    await leave(world);
  });

  test('for another project, it is the same item still; closed before the answer, the person stays where they are', async () => {
    const asked = server();
    const world = await open({ over: asked.over });
    const dialog = await sentOff(world, 'Boya');
    await asked.lose(true);
    await person().click(within(dialog).getByRole('button', { name: `Project: ${PROJECT.name}` }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'No project' }));
    await press(dialog, 'Create');
    expect(asked.sent.map(({ projectId }) => projectId)).toEqual([PROJECT_ID, undefined]);
    expect(asked.sent[1]?.id).toBe(asked.sent[0]?.id ?? '');
    await escape(world);
    const left = world.here();
    await asked.make();
    const said = await world.view.findByText(`It is as you first asked, in ${PROJECT.name}.`);
    expect(world.view.getByText('“Boya” had been made already')).toBeDefined();
    expect(world.here()).toBe(left);
    expect(asked.opened).toEqual([]);
    const toasts = said.closest<HTMLElement>('[data-work-toasts]');
    if (toasts === null) throw new Error('no toasts');
    expect(within(toasts).getByRole('button', { name: 'Open' })).toBeDefined();
    // Only its project was another: that is chosen on the item, and no second one waits to be made.
    expect(titleIn(await windowOf(world)).value).toBe('');
    await leave(world);
  });
});

test('changed, its first answer come and the item binned before the second, it is not made beside the words kept of it', async () => {
  const asked = server();
  const world = await open({ over: asked.over });
  await sentOff(world, 'Boya');
  await escape(world);
  const dialog = await windowOf(world);
  await person().type(titleIn(dialog), ' 2');
  await press(dialog, 'Create');
  await asked.make();
  await asked.inTrash();
  expect(asked.sent.map(({ title }) => title)).toEqual(['Boya', 'Boya 2']);
  await settleHold();
  expect(titleIn(await windowOf(world)).value).toBe('Boya 2');
  await leave(world);
});

test('Clear empties the words, leaves the choices and the person in Title, and what is made next is another item', async () => {
  const asked = server();
  const world = await open({ over: asked.over });
  const dialog = await sentOff(world, 'Boya');
  await asked.lose(true);
  await choosePriority(world, dialog, 'High');
  await escape(world);
  const again = await windowOf(world);
  await press(again, 'Clear');
  expect(titleIn(again).value).toBe('');
  expectFocusOn(titleIn(again));
  expect(back(again)).toBeNull();
  expect(within(again).getByRole('button', { name: 'Priority: High' })).toBeDefined();
  await person().type(titleIn(again), 'Boya');
  await press(again, 'Create');
  expect(asked.sent[1]?.id).not.toBe(asked.sent[0]?.id ?? '');
  await asked.make();
  await leave(world);
});
