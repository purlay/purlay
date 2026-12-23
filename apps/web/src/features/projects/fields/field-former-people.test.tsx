/**
 * A person a field names who has left is named in the List's cell and the panel's field (`ProjectDetail.formerPeople`), told apart
 * from the current people; elsewhere they are a former member, and no picker offers them.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { erasedPerson } from '@purlay/types';
import type {
  ProjectDetail,
  ProjectField,
  ProjectSnapshot,
  SnapshotItem,
  User,
} from '@purlay/types';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  ITEMS,
  PROJECT,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const GONE: User = { id: id(999), username: 'selin', displayName: 'Selin Ak', avatarUrl: null };
const OWNER_FIELD: ProjectField = { id: id(990), name: 'Sorumlu', kind: 'person' };
const WITH_FORMER: ProjectDetail = { ...PROJECT, formerPeople: [GONE] };
const HELD: readonly SnapshotItem[] = ITEMS.map((each) =>
  each.id === id(6) ? { ...each, values: { '0': GONE.id } } : each,
);
const SERVED: Partial<Api> = {
  projectSnapshot: () =>
    Promise.resolve<ProjectSnapshot>({
      projectId: PROJECT_ID,
      items: [...HELD],
      links: [],
      linkedItems: [],
      fields: [OWNER_FIELD],
    }),
};

const opened = async (path = '', project: ProjectDetail = WITH_FORMER): Promise<World> => {
  const world = await open({ path, project, over: SERVED });
  await settle();
  return world;
};

const ownerCell = (world: World): HTMLElement =>
  must(rowOf(world, 'Raf montajı').querySelector<HTMLElement>(`[data-cell="f:${OWNER_FIELD.id}"]`));

describe('a person who left, named by a field (#2179)', () => {
  test('is named in the List’s cell, faded and said to be a former member', async () => {
    const world = await opened();
    const mark = within(ownerCell(world)).getByTitle('Selin Ak (former member)');
    expect(mark.className).toContain('text-ink-tertiary');
    expect(mark.textContent).toContain('Selin Ak (former member)');
    await leave(world);
  });

  test('is named in the item panel, and said to be a former member', async () => {
    const world = await opened(`?item=${id(6)}`);
    const section = await world.view.findByRole('region', { name: /^Fields/ });
    expect(
      within(section).getByRole('button', { name: 'Sorumlu: Selin Ak (former member)' }),
    ).toBeDefined();
    await leave(world);
  });

  test('once erased is the deleted user, never what they were called', async () => {
    const world = await opened('', { ...PROJECT, formerPeople: [erasedPerson(GONE.id)] });
    expect(ownerCell(world).textContent).toContain('Deleted user');
    expect(ownerCell(world).textContent).not.toContain('former member');
    await leave(world);
  });

  test('is a former member everywhere else, as before: a group’s heading', async () => {
    const world = await opened(`?group=f:${OWNER_FIELD.id}`);
    expect(world.main().textContent).toContain('Former member');
    await leave(world);
  });

  test('is not offered by the cell’s picker', async () => {
    const world = await opened();
    const cell = ownerCell(world);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    const list = await world.view.findByRole('listbox', { name: /Sorumlu/ });
    expect(within(list).getAllByRole('option').length).toBeGreaterThan(0);
    expect(list.textContent).not.toContain('Selin Ak');
    await leave(world);
  });
});
