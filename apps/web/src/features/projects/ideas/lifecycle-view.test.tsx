/**
 * Fikirden ürüne through the real frame (D-450 §8): the ratio bar's counts, the road's groups with a release's day and an
 * idea's days to it, no filters, a merged idea's row opening the idea it went into, and the panel open beside the road, where
 * each row says its stage in words (S9).
 */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { openIdeas as open } from '../testing/idea-screen-world';
import { aDecidedIdea, anIdea } from '../testing/idea-world';
import { must } from '../testing/project-world';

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
});
