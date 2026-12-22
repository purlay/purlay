/**
 * The item panel's link back to the idea the item came from (#2192): an item an idea became names that idea, by key and title,
 * and opens it in Fikirler; an item no idea became draws no row, and a guest, who never sees Fikirler, is not asked for one.
 */
import { describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { aDecidedIdea } from '../testing/idea-world';
import { id, leave, must, open, settle } from '../testing/project-world';

installDom();

const panel = (): HTMLElement => must(document.querySelector<HTMLElement>('[data-item-panel]'));

describe('the item panel and the idea its item came from', () => {
  test('names the idea by key and title, and opens it in Fikirler', async () => {
    const idea = aDecidedIdea('do', { number: 11, title: 'Fatura özeti' });
    const asked: string[] = [];
    const ideaOfWorkItem: Api['ideaOfWorkItem'] = (_workspace, itemId) => {
      asked.push(itemId);
      return Promise.resolve(idea);
    };
    const world = await open({ path: `?item=${id(1)}`, over: { ideaOfWorkItem } });
    await settle();
    expect(asked).toEqual([id(1)]);
    const link = within(panel()).getByRole('link', { name: /^F-11 Fatura özeti/ });
    expect(link.getAttribute('href')).toContain(`idea=${idea.id}`);
    expect(link.getAttribute('href')).toContain('/projects/ideas');
    await leave(world);
  });

  test('an item no idea became has no idea row; a guest is not asked', async () => {
    const asked: string[] = [];
    const ideaOfWorkItem: Api['ideaOfWorkItem'] = (_workspace, itemId) => {
      asked.push(itemId);
      return Promise.resolve(null);
    };
    const world = await open({ path: `?item=${id(1)}`, over: { ideaOfWorkItem } });
    await settle();
    expect(asked).toEqual([id(1)]);
    expect(within(panel()).queryByRole('link', { name: /^F-/ })).toBeNull();
    await leave(world);
    asked.length = 0;
    const guest = await open({ path: `?item=${id(1)}`, guest: true, over: { ideaOfWorkItem } });
    await settle();
    expect(document.querySelector('[data-item-panel]')).not.toBeNull();
    expect(asked).toEqual([]);
    await leave(guest);
  });
});
