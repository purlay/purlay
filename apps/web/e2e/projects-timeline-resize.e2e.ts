/**
 * A Timeline bar resized from its edges in a real browser (D-412): the grip shows under the pointer, a held end follows it a day
 * at a time with a slip saying the days, the drop writes that one day and Undo gives it back; Escape puts a held edge back; and
 * Ctrl or ⌘ with Left moves the start from the keyboard without the browser taking the key as Back.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, snapshotOf, pinToday } from './projects-world';
import { uniqueName } from './support';

const DAY_MS = 86_400_000;

/** A day `offset` days after `day`, as the API writes it (the browser tests' zone is UTC). */
const dayAfter = (day: string, offset: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + offset * DAY_MS).toISOString().slice(0, 10);

/** The width of a day the grid draws at, from its one custom property. */
const dayWidth = (page: Page): Promise<number> =>
  page
    .locator('[data-timeline-scroller]')
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).getPropertyValue('--day')));

/** Presses an edge and carries it `px` across, in steps, as a hand does; the caller lets go. */
const pull = async (page: Page, edge: Locator, px: number): Promise<void> => {
  const box = await edge.boundingBox();
  if (box === null) throw new Error('the edge is not drawn');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + px, y, { steps: 8 });
};

test.describe('the Timeline’s edges', () => {
  test('a bar’s end dragged later writes its due day alone with Undo; Escape puts a start back; Ctrl or ⌘ ← moves the start @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Zaman kenarı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [stage] = made.stages;
    if (stage === undefined) throw new Error('no stage');
    await signIn();
    // Every day the test names, from the page's own today read once: a run across midnight compares the same days.
    const today = await pinToday(page);
    const start = dayAfter(today, -2);
    const due = dayAfter(today, 4);
    const dueLater = dayAfter(today, 6);
    const startEarlier = dayAfter(today, -3);
    const added = await addItem(owner, tenant.workspaceId, made.detail.id, 'Sözleşme taslağı', {
      parentId: stage.id,
      startsOn: start,
      dueOn: due,
    });
    const daysOf = async (): Promise<string> => {
      const item = (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
        (each) => each.id === added.id,
      );
      return `${item?.startsOn ?? '-'} ${item?.dueOn ?? '-'}`;
    };

    await page.goto(`${made.path}?view=timeline`);
    const row = page.locator(`[data-timeline-row][data-item-id="${added.id}"]`);
    const bar = row.locator('[data-timeline-bar]');
    await expect(bar).toBeVisible();
    const perDay = await dayWidth(page);
    const end = bar.locator('[data-timeline-edge="end"]');
    const grip = end.locator('span');

    // At rest the grip is not drawn; under the pointer it is.
    await expect(grip).toHaveCSS('opacity', '0');
    await bar.hover();
    await expect(grip).toHaveCSS('opacity', '1');
    await expect(end).toHaveCSS('cursor', 'col-resize');

    await pull(page, end, perDay * 2.2);
    await expect(bar).toHaveAttribute('data-resizing', 'end');
    await expect(page.locator('[data-timeline-resize]')).toHaveText(/ · 9 (days|gün)$/);
    await page.mouse.up();
    await expect(page.locator('[data-timeline-resize]')).toHaveCount(0);
    await expect.poll(daysOf).toBe(`${start} ${dueLater}`);
    await page.getByRole('button', { name: /^(Undo|Geri al)$/ }).click();
    await expect.poll(daysOf).toBe(`${start} ${due}`);

    // A start held and given up writes nothing and leaves the bar as drawn.
    const before = await bar.evaluate((element) => element.getBoundingClientRect().width);
    await pull(page, bar.locator('[data-timeline-edge="start"]'), -perDay * 3);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(bar).not.toHaveAttribute('data-resizing');
    expect(await bar.evaluate((element) => element.getBoundingClientRect().width)).toBe(before);

    // From the keyboard: the focused row, Ctrl or ⌘ with Left, and the page stays where it is.
    const url = page.url();
    await row.focus();
    await page.keyboard.press('ControlOrMeta+ArrowLeft');
    await expect.poll(daysOf).toBe(`${startEarlier} ${due}`);
    expect(page.url()).toBe(url);
  });
});
