/**
 * An item is made once though the first answer was lost (#2850): sent again as it was, it goes under the id it had (New
 * item's own is in `new-item.test.tsx`). That every way of adding one sends an id is held by `testing/asked-item.ts`, which each of their tests reads by.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import type { CreateWorkItemRequest, WorkItem } from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  clearToasts,
  item,
  leave,
  open,
  recordOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
  personLeft();
});

const LOST = new ApiError(0, 'NETWORK', 'offline');

/** A server that answers each make with the next of these, and what it was sent. */
const server = (
  ...answers: readonly (Error | 'made' | 'never')[]
): { readonly over: Pick<Api, 'createWorkItem'>; readonly sent: CreateWorkItemRequest[] } => {
  const sent: CreateWorkItemRequest[] = [];
  return {
    sent,
    over: {
      createWorkItem: (_workspaceId, input): Promise<WorkItem> => {
        sent.push(input);
        const answer = answers[sent.length - 1] ?? 'made';
        if (answer instanceof Error) return Promise.reject(answer);
        if (answer === 'never') return new Promise(() => undefined);
        return Promise.resolve(recordOf(item(60 + sent.length, { title: input.title })));
      },
    },
  };
};
const ids = (sent: readonly CreateWorkItemRequest[]): number =>
  new Set(sent.map(({ id }) => id)).size;

const lineUnderPlan = async (world: World): Promise<HTMLInputElement> => {
  await person().click(within(world.main()).getByRole('button', { name: 'Add item to Plan' }));
  await settle();
  return within(world.main()).getByPlaceholderText<HTMLInputElement>('Item title, then Enter');
};

describe('an add line', () => {
  test('its title given back after a lost answer and sent again is asked for under the same id', async () => {
    const { over, sent } = server(LOST, LOST);
    const world = await open({ over });
    const field = await lineUnderPlan(world);
    await person().type(field, 'Ölçü kâğıdı{Enter}');
    await settle();
    expect(field.value).toBe('Ölçü kâğıdı');
    for (let press = 0; press < 2; press++) {
      await person().type(field, '{Enter}');
      await settle();
    }
    expect(sent.map(({ title }) => title)).toEqual(Array<string>(3).fill('Ölçü kâğıdı'));
    expect(ids(sent)).toBe(1);
    expect(field.value).toBe('');
    // Made: the same title typed anew is another item.
    await person().type(field, 'Ölçü kâğıdı{Enter}');
    await settle();
    expect(ids(sent)).toBe(2);
    await leave(world);
  });

  test('with its words changed since, it is another item: what was written is not lost to the first', async () => {
    const { over, sent } = server(LOST);
    const world = await open({ over });
    const field = await lineUnderPlan(world);
    await person().type(field, 'Boya{Enter}');
    await settle();
    await person().type(field, ' siparişi{Enter}');
    await settle();
    expect(sent.map(({ title }) => title)).toEqual(['Boya', 'Boya siparişi']);
    expect(ids(sent)).toBe(2);
    await leave(world);
  });

  test('the same title typed twice, the first still on its way, is two items', async () => {
    const { over, sent } = server('never', 'never');
    const world = await open({ over });
    const field = await lineUnderPlan(world);
    await person().type(field, 'Süt al{Enter}Süt al{Enter}');
    await settle();
    expect(sent).toHaveLength(2);
    expect(ids(sent)).toBe(2);
    await leave(world);
  });

  test('one whose first item is in the trash by now is made anew by the same press', async () => {
    const { over, sent } = server(LOST, new ApiError(409, 'WORK_ITEM_ID_REUSED', 'taken'));
    const world = await open({ over });
    const field = await lineUnderPlan(world);
    await person().type(field, 'Boya{Enter}');
    await settle();
    await person().type(field, '{Enter}');
    await settle();
    expect(sent.map(({ title }) => title)).toEqual(Array<string>(3).fill('Boya'));
    expect(sent[1]?.id).toBe(sent[0]?.id);
    expect(ids(sent)).toBe(2);
    expect(field.value).toBe('');
    await leave(world);
  });
});
