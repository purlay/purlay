/**
 * A card of the Board as the approved design draws it: its key and title, what it is in, its priority, its foot of due day,
 * blocking, sub-items, comments and assignee, and the refusal said on it while it stands.
 */
import { describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { BoardCard, type CardFacts } from './board-card';

installDom();

const ITEM: SnapshotItem = {
  id: '00000000-0000-7000-8000-000000000006',
  rank: 'V',
  number: 6,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: 'type-task',
  title: 'Raf montajı',
  state: 'open',
  statusId: 'status-to-do',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
};

const FACTS: CardFacts = {
  key: 'IZM-6',
  within: 'Hazırlık',
  subItems: null,
  sub: false,
  assignee: null,
};

const TODAY = '2026-12-01';

describe('a card of the Board', () => {
  test('shows its key, title and what it is in, with no foot facts it has none of', async () => {
    const { getByText, container } = await renderApp(
      <BoardCard item={ITEM} facts={FACTS} today={TODAY} menu={null} />,
    );
    expect(getByText('IZM-6')).toBeTruthy();
    expect(getByText('Raf montajı')).toBeTruthy();
    expect(getByText('Hazırlık')).toBeTruthy();
    expect(container.querySelector('[data-chip]')).toBeNull();
    expect(container.querySelector('[title]')).toBeNull();
  });

  test('names a high priority, its due day, its sub-items done, its comments and its assignee; a day past is the red one', async () => {
    const { getByText, container } = await renderApp(
      <BoardCard
        item={{ ...ITEM, priority: 'urgent', dueOn: '2026-11-25', commentCount: 3 }}
        facts={{
          ...FACTS,
          subItems: { done: 1, total: 4 },
          assignee: { name: 'Ayşe Demir', username: 'ayse' },
        }}
        today={TODAY}
        menu={null}
      />,
    );
    expect(getByText('Urgent')).toBeTruthy();
    expect(getByText('Nov 25').className).toContain('text-pill-red-ink');
    expect(getByText('1/4').getAttribute('title')).toBe('1 of 4 sub-items done');
    expect(getByText('3').getAttribute('title')).toBe('3 comments');
    expect(
      container.querySelector('[aria-label="Ayşe Demir"], [title="Ayşe Demir"]'),
    ).not.toBeNull();
  });

  test('a day still to come is not red', async () => {
    const { getByText } = await renderApp(
      <BoardCard item={{ ...ITEM, dueOn: '2026-12-09' }} facts={FACTS} today={TODAY} menu={null} />,
    );
    expect(getByText('Dec 9').className).not.toContain('text-pill-red-ink');
  });

  test('says what blocks it and what it holds back: chips for the eye, one sentence each for a screen reader', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        menu={null}
        blockedCount={3}
        firstBlocker="IZM-2 Boya"
        blocksCount={2}
      />,
    );
    expect(container.querySelector('[data-chip="blocked"]')?.textContent).toBe('Blocked3');
    expect(container.querySelector('[data-chip="blocks"]')?.textContent).toBe('Blocks2');
    expect(container.textContent).toContain('Blocked by IZM-2 Boya and 2 more');
    expect(container.textContent).toContain('Blocks 2 open items');
  });

  test('a refusal is said under the title in place of what it is in; red when refused, amber when only warned', async () => {
    const refused = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        menu={null}
        note={{ words: 'Not moved: it is blocked', refused: true }}
      />,
    );
    const refusedLine = refused.getByText('Not moved: it is blocked');
    expect(refusedLine.className).toContain('text-pill-red-ink');
    expect(refusedLine.getAttribute('title')).toBe('Not moved: it is blocked');
    expect(refused.queryByText('Hazırlık')).toBeNull();
    refused.unmount();

    const warned = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        menu={null}
        note={{ words: 'Finished anyway', refused: false }}
      />,
    );
    expect(warned.getByText('Finished anyway').className).toContain('text-pill-amber-ink');
  });

  test('a refused finish over open blockers has a line of its own with its actions, under the card’s foot', async () => {
    const { container, getByRole } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        menu={null}
        note={{ words: 'It has open blockers', more: 'Finish them first', refused: true }}
        refusalActions={<button type="button">Finish anyway</button>}
      />,
    );
    const line = container.querySelector<HTMLElement>(`[data-refusal-line="${ITEM.id}"]`);
    if (line === null) throw new Error('no refusal line');
    expect(within(line).getByText('It has open blockers').getAttribute('title')).toBe(
      'It has open blockers',
    );
    expect(within(line).getByText('Finish them first')).toBeTruthy();
    expect(within(line).getByRole('button', { name: 'Finish anyway' })).toBe(
      getByRole('button', { name: 'Finish anyway' }),
    );
    // The card's own line under the title is then the stage it is in, not the refusal said twice.
    expect(container.textContent.match(/It has open blockers/g)).toHaveLength(1);
    expect(container.textContent).toContain('Hazırlık');
  });

  test('a refusal with no actions to show says nothing in a line of its own', async () => {
    const { container } = await renderApp(
      <BoardCard
        item={ITEM}
        facts={FACTS}
        today={TODAY}
        menu={null}
        refusalActions={<button type="button">Finish anyway</button>}
      />,
    );
    expect(container.querySelector('[data-refusal-line]')).toBeNull();
  });

  test('in a windowed column its foot stays one line, its chips giving way, so a full card keeps the row’s height; elsewhere it wraps', async () => {
    const full = { ...ITEM, priority: 'urgent' as const, dueOn: '2026-11-20', commentCount: 12 };
    const facts = {
      ...FACTS,
      subItems: { done: 3, total: 7 },
      assignee: { name: 'Ayşe Yılmaz', username: 'ayse' },
    };
    const footOf = (container: HTMLElement): HTMLElement => {
      const foot = container.querySelector<HTMLElement>('[data-card-foot] > [data-card-facts]');
      if (foot === null) throw new Error('no foot');
      return foot;
    };
    const windowed = await renderApp(
      <BoardCard
        item={full}
        facts={facts}
        today={TODAY}
        menu={null}
        fixed
        blockedCount={2}
        firstBlocker="IZM-2 Kira sözleşmesi"
        blocksCount={3}
      />,
    );
    const foot = footOf(windowed.container);
    expect(foot.className).not.toContain('flex-wrap');
    expect(foot.className).toContain('overflow-hidden');
    // Its facts never fold their own words onto a second line either: a shrunk "Jan 6" made the foot two lines tall.
    expect(foot.className).toContain('whitespace-nowrap');
    expect(foot.className).toContain('*:shrink-0');
    // The face is never the one cut.
    expect(windowed.container.querySelector('[data-card-foot] > .shrink-0')).not.toBeNull();
    windowed.unmount();
    const listed = await renderApp(
      <BoardCard
        item={full}
        facts={facts}
        today={TODAY}
        menu={null}
        blockedCount={2}
        blocksCount={3}
      />,
    );
    expect(footOf(listed.container).className).toContain('flex-wrap');
  });
});
