/**
 * My work through the real server (plan G4, D-386): the person's items land in To plan; M's Move to places one, Alt+↑ moves it
 * one place, a drag carries a row straight (a translation, never a tilt or a scale) into another section and Escape puts a
 * drag back; the server holds each placement. To plan refuses a step and says why. Light and dark, wide and narrow, by the
 * run's projects.
 */
import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures';
import { shellReady, uniqueName } from './support';

interface Placed {
  readonly data: readonly { readonly id: string; readonly title: string }[];
  readonly placements: Readonly<
    Record<string, { readonly section: string; readonly rank: string } | null>
  >;
}

test.describe('My work', () => {
  test('places, steps and drags the person’s items between their sections, as the server holds them', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const workItems = `/api/workspaces/${tenant.workspaceId}/work-items`;
    const myWork = `/api/workspaces/${tenant.workspaceId}/my-work?state=open`;
    const me = tenant.userIds.dogancan;
    const first = uniqueName('Sözleşme taslağı');
    const second = uniqueName('Sürüm notları');
    const third = uniqueName('Envanter listesi');
    for (const title of [first, second, third])
      await api('dogancan').post(workItems, { title, assigneeId: me });
    const placement = async (title: string): Promise<string | null> => {
      const read = await api('dogancan').get<Placed>(myWork);
      const item = read.data.find((each) => each.title === title);
      return item === undefined ? null : (read.placements[item.id]?.section ?? null);
    };

    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/mine`);
    await shellReady(page);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'My work' })).toBeVisible();
    const row = (title: string): Locator => main.locator('[data-item-row]', { hasText: title });
    await expect(row(first)).toHaveAttribute('data-section', 'plan');
    await expectNoAxe();

    // M opens Move to on the row; the first line says who sees it.
    await row(first).focus();
    await page.keyboard.press('m');
    const menu = page.getByRole('menu');
    await expect(menu).toContainText('Only you see where your items sit');
    await menu.getByRole('menuitemradio', { name: /Do today/ }).click();
    await expect(row(first)).toHaveAttribute('data-section', 'today');
    await expect.poll(() => placement(first)).toBe('today');
    await expect(row(first)).toBeFocused();

    // In To plan a step is refused, and said.
    await row(second).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(
      page.getByText('Move to a section first: To plan stays in due order').first(),
    ).toBeVisible();
    await expect(row(second)).toHaveAttribute('data-section', 'plan');

    // A drag lifts the row straight into Do today, and lands under the row it was let go below.
    const from = await row(third).boundingBox();
    const target = await row(first).boundingBox();
    if (from === null || target === null) throw new Error('the rows are not laid out');
    await page.mouse.move(from.x + 200, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 210, from.y + from.height / 2 + 12, { steps: 4 });
    await page.mouse.move(target.x + 200, target.y + target.height - 6, { steps: 10 });
    const lifted = page.locator('[data-lifted]');
    await expect(lifted).toBeVisible();
    await expect(lifted).toContainText('Do today');
    // The slot's line, and the target section's pill ringed in the focus colour.
    await expect(main.locator('[data-drop-line]')).toBeVisible();
    const pill = main.locator('[data-line="head"][data-section="today"] [data-drop-target]');
    await expect(pill).toBeVisible();
    expect(await pill.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
    const transform = await lifted.evaluate((element) => getComputedStyle(element).transform);
    expect(transform).toMatch(/^matrix\(1, 0, 0, 1, /);
    await page.mouse.up();
    await expect(row(third)).toHaveAttribute('data-section', 'today');
    await expect.poll(() => placement(third)).toBe('today');

    // Escape puts a drag back: nothing moves.
    const again = await row(second).boundingBox();
    if (again === null) throw new Error('the row is not laid out');
    await page.mouse.move(again.x + 200, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + 210, target.y + 4, { steps: 8 });
    await expect(lifted).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(lifted).toHaveCount(0);
    await expect(row(second)).toHaveAttribute('data-section', 'plan');

    // Alt+↑ moves one place within Do today, and the server keeps the order.
    await row(third).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect
      .poll(async () => {
        const read = await api('dogancan').get<Placed>(myWork);
        const rankOf = (title: string): string =>
          read.placements[read.data.find((each) => each.title === title)?.id ?? '']?.rank ?? '';
        return rankOf(third) < rankOf(first);
      })
      .toBe(true);
  });
});
