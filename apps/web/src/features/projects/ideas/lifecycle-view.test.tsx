/**
 * Fikirden ürüne through the real frame (D-450 §8): the ratio bar's counts, the road's groups with a release's day and an
 * idea's days to it, no filters, a merged idea's row opening the idea it went into, and the panel open beside the road, where
 * each row says its stage in words (S9).
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { openIdeas as open } from '../testing/idea-screen-world';
import { aDecidedIdea, anIdea, aReferencedWork, resolving } from '../testing/idea-world';
import { must, settle } from '../testing/project-world';
import { expectElements } from '../../../testing/expect-elements';

installDom();

const ITEM = '0190a000-0000-7000-8000-0000000000aa';
const RELEASE = '0190a000-0000-7000-8000-0000000000bb';

const shipped = aDecidedIdea('do', {
  title: 'Modülün yerleri',
  createdAt: '2026-12-06T09:00:00.000Z',
  works: [{ itemId: ITEM, state: 'done', started: true, finishedAt: '2026-12-16T09:00:00.000Z' }],
  milestones: ['done'],
  release: { itemId: RELEASE, title: 'v0.15.0', finishedAt: '2026-12-17T09:00:00.000Z' },
});
const waiting = anIdea({ title: 'Takvim görünümü' });
const later = aDecidedIdea('later', { title: 'Emoji tepkileri' });
const merged = anIdea({
  title: 'Takvim haftası',
  state: { status: 'merged', mergedIntoId: waiting.id },
});
const ALL = [shipped, waiting, later, merged];

const groupNames = (): string[] =>
  [...document.querySelectorAll('[id^="lifecycle-group-"]')].map((heading) => heading.textContent);
const rowOf = (title: string): HTMLElement =>
  must(
    [...document.querySelectorAll<HTMLElement>('[data-idea-row]')].find((row) =>
      row.textContent.includes(title),
    ),
  );

describe('Fikirden ürüne', () => {
  test('the counts per stage, the groups, a release’s day and the days to it, and no filters', async () => {
    const { view } = await open(ALL, {}, '?tab=lifecycle');
    const counts = must(view.getByRole('list', { name: 'Ideas at each stage' }));
    expect([...counts.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      '1 New',
      '0 Evaluating',
      '1 Decided',
      '0 Planned',
      '0 In progress',
      '1 Shipped',
    ]);
    expect(groupNames()).toEqual(['Shipped: v0.15.01', 'Waiting1', 'Stopped1', 'Merged1']);
    expect(view.getByText('Released December 17')).toBeTruthy();
    expect(rowOf('Modülün yerleri').textContent).toContain('shipped in 11 days');
    expect(rowOf('Modülün yerleri').querySelectorAll('[data-mark]')).toHaveLength(6);
    expect(view.queryByRole('button', { name: /^Type/ })).toBeNull();
    view.unmount();
  });

  test('a merged idea’s row opens the idea it went into', async () => {
    const { view } = await open(ALL, {}, '?tab=lifecycle');
    const row = rowOf('Takvim haftası');
    expect(row.getAttribute('href')).toContain(`idea=${waiting.id}`);
    expect(row.textContent).toContain(`F-${String(waiting.number)}`);
    view.unmount();
  });

  test('with the panel open beside it, a row says its stage in words instead of the six steps', async () => {
    const { view } = await open(ALL, {}, `?tab=lifecycle&idea=${shipped.id}`);
    expect(document.querySelector('[data-idea-panel]')).not.toBeNull();
    const row = rowOf('Emoji tepkileri');
    expect(row.textContent).toContain('Later');
    // No row draws its six steps beside the panel; without it, they do.
    expect(document.querySelector('[data-idea-row] [data-mark]')).toBeNull();
    expect(rowOf('Modülün yerleri').getAttribute('aria-current')).toBe('true');
    view.unmount();
  });

  test('planned work names the release it goes out with; a row says its stage and outcome to a screen reader', async () => {
    const planned = aDecidedIdea('do', {
      title: 'Takvimde pazartesi',
      works: [{ itemId: ITEM, state: 'open', started: false, finishedAt: null }],
      milestones: ['open'],
      release: { itemId: RELEASE, title: 'v0.16.0', finishedAt: null },
    });
    const { view } = await open([planned, later], {}, '?tab=lifecycle');
    expect(groupNames()).toEqual(['On the way1', 'Stopped1']);
    expect(rowOf('Takvimde pazartesi').textContent).toContain('Planned, v0.16.0');
    // A Sonra is named by its stage, then its decision and day of return: never "Later, Later".
    expect(rowOf('Emoji tepkileri').textContent).toMatch(/Stopped, Later, Back on/);
    view.unmount();
  });

  test('a row with work links it by key beside the row, never inside it; Tab reaches it only from the row Tab reaches', async () => {
    const work = aReferencedWork();
    const planned = aDecidedIdea('do', {
      title: 'Takvimde pazartesi',
      works: [{ itemId: work.id, state: 'open', started: true, finishedAt: null }],
    });
    // The shipped idea's row comes first; its work is not this reader's, so it is said unavailable, not linked.
    const { view } = await open(
      [shipped, waiting, planned],
      { referencedItems: resolving(work) },
      '?tab=lifecycle',
    );
    expect(must(rowOf('Modülün yerleri').closest('li')).textContent).toContain('Unavailable');
    const link = view.getByRole('link', { name: /^KDK-13, Şube açılışı/ });
    expect(link.getAttribute('href')).toContain(work.id);
    expect(link.closest('[data-idea-row]')).toBeNull();
    expect(must(link.closest('li')).textContent).toContain('Takvimde pazartesi');
    // The first row is the one Tab reaches; this row is not, so neither is its work.
    expect(rowOf('Takvimde pazartesi').tabIndex).toBe(-1);
    expect(link.tabIndex).toBe(-1);
    act(() => {
      rowOf('Takvimde pazartesi').focus();
    });
    await settle();
    expect(link.tabIndex).toBe(0);
    // An idea with no work draws no link.
    expect(
      must(rowOf('Takvim görünümü').closest('li')).querySelector('a:not([data-idea-row])'),
    ).toBeNull();
    view.unmount();
  });

  test('the arrows, Home and End walk the rows, and the row walked to is the one Tab reaches', async () => {
    const { view } = await open(ALL, {}, '?tab=lifecycle');
    const rows = (): HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>('[data-idea-row]'),
    ];
    const first = must(rows()[0]);
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expectFocusOn(must(rows()[1]));
    fireEvent.keyDown(document.activeElement ?? first, { key: 'End' });
    expectFocusOn(must(rows().at(-1)));
    fireEvent.keyDown(document.activeElement ?? first, { key: 'ArrowUp' });
    expectFocusOn(must(rows().at(-2)));
    // A key with a modifier is not the list's.
    fireEvent.keyDown(document.activeElement ?? first, { key: 'Home', shiftKey: true });
    expectFocusOn(must(rows().at(-2)));
    fireEvent.keyDown(document.activeElement ?? first, { key: 'Home' });
    expectFocusOn(first);
    await settle();
    expectElements(
      rows().filter((row) => row.tabIndex === 0),
      [first],
    );
    view.unmount();
  });

  test('with more ideas to read, the counts say they cover the first ones and More reads on', async () => {
    let asked = 0;
    const { view } = await open(
      [],
      {
        ideas: (_workspace, query) => {
          asked += 1;
          return Promise.resolve(
            query.cursor === undefined
              ? { data: [shipped, waiting], nextCursor: 'page-2' }
              : { data: [later], nextCursor: null },
          );
        },
      },
      '?tab=lifecycle',
    );
    expect(view.getByText('The first 2 ideas; load more to count them all')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Show more ideas' }));
    await settle();
    expect(asked).toBeGreaterThan(1);
    expect(view.queryByText(/load more to count them all/)).toBeNull();
    expect(groupNames()).toContain('Stopped1');
    view.unmount();
  });
});
