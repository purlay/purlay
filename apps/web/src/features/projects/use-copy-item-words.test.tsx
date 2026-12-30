/** Copy branch name and Copy as Markdown (D-524), from an item's menu: what reaches the clipboard, and what is said when nothing does. */
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { WorkItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import {
  ITEMS,
  clearToasts,
  id,
  leave,
  must,
  open,
  recordOf,
  rowOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';
import { openCopies } from './testing/open-copies';

installDom();
tallViewports();

const RAF = 'Raf montajı';
const REFERRED = id(5);

// What writes a plain description as Markdown is a chunk of its own: read first, so a cold run does not outlast `settle`'s turns.
beforeAll(async () => {
  await import('../content/editing/plain-text');
});

let copied: string[] = [];
let refuses = false;

beforeEach(() => {
  copied = [];
  refuses = false;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string): Promise<void> => {
        if (refuses) return Promise.reject(new Error('not allowed'));
        copied.push(text);
        return Promise.resolve();
      },
    },
  });
});
afterEach(async () => {
  await clearToasts();
});

/** The item as the server has it, which the row does not: its description, and a title changed since the row was read. */
const reads = (over: Partial<WorkItem>) => (): Promise<WorkItem> =>
  Promise.resolve({ ...recordOf(must(ITEMS.find((item) => item.id === id(6)))), ...over });

const press = async (world: World, entry: string): Promise<void> => {
  fireEvent.contextMenu(rowOf(world, RAF), { clientX: 120, clientY: 80, button: 2 });
  const menu = await world.view.findByRole('menu', { name: 'More for IZM-6' });
  fireEvent.click(within(await openCopies(menu)).getByRole('menuitem', { name: entry }));
  await settle();
};

describe('copying what an item is called elsewhere', () => {
  test('the branch name is the key and the title in plain letters, and is said', async () => {
    const world = await open();
    await press(world, 'Copy branch name');
    expect(copied).toEqual(['izm-6-raf-montaji']);
    expect(world.view.getAllByText('Copied izm-6-raf-montaji').length).toBeGreaterThan(0);
    await leave(world);
  });

  test('the Markdown is the item as the server has it now, its references opening the item', async () => {
    const world = await open({
      over: {
        workItem: reads({
          title: 'Raf montajı, 2. kat',
          body: `- [ ] ölç\n- [ ] [IZM-5](purlay:item/${REFERRED})`,
          bodyFormat: 'markdown',
        }),
      },
    });
    await press(world, 'Copy as Markdown');
    expect(copied).toEqual([
      `# IZM-6 Raf montajı, 2. kat\n\n- [ ] ölç\n- [ ] [IZM-5](${window.location.origin}/w/acme/projects/i/${REFERRED})`,
    ]);
    expect(world.view.getAllByText('Copied IZM-6 as Markdown').length).toBeGreaterThan(0);
    await leave(world);
  });

  test('a description kept plain has its marks escaped, and is as typed where Markdown cannot say it', async () => {
    const plain = await open({ over: { workItem: reads({ body: '*not a list' }) } });
    await press(plain, 'Copy as Markdown');
    expect(copied.at(-1)).toBe('# IZM-6 Raf montajı\n\n\\*not a list');
    await leave(plain);

    const spaced = await open({ over: { workItem: reads({ body: '  indented' }) } });
    await press(spaced, 'Copy as Markdown');
    expect(copied.at(-1)).toBe('# IZM-6 Raf montajı\n\n  indented');
    await leave(spaced);
  });

  test('an item that cannot be read copies nothing and says why; so does a browser that refuses', async () => {
    const gone = await open({
      over: { workItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')) },
    });
    await press(gone, 'Copy as Markdown');
    expect(copied).toEqual([]);
    expect(gone.view.queryByText('Copied IZM-6 as Markdown')).toBeNull();
    expect(gone.view.getAllByText(/no longer/).length).toBeGreaterThan(0);
    await leave(gone);

    refuses = true;
    const world = await open();
    await press(world, 'Copy as Markdown');
    expect(copied).toEqual([]);
    expect(world.view.getAllByText(/couldn’t copy|could not copy/i).length).toBeGreaterThan(0);
    await leave(world);
  });
});
