/**
 * The tabs of Chat's list pages (#2348), as only a laid out page can say it: on a phone the inbox's five Turkish names are whole
 * on a strip that slides, the chosen one in view though the page was opened by its address, each a finger's size to press; on a
 * wide window the inbox's filter stands on the tabs' line. A question's quiet line stays one line on a phone.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { shellReady, uniqueName } from './support';

const TOUCH = 44;

const boxOf = async (
  part: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await part.boundingBox();
  if (box === null) throw new Error('not drawn');
  return box;
};

const inTurkish = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    localStorage.setItem('purlay.locale', 'tr');
  });
};

test.describe('a list page’s tabs', () => {
  for (const width of [390, 360, 320])
    test(`at ${String(width)} each name is whole, and the chosen one is in view from the address on`, async ({
      page,
      signIn,
      tenant,
    }) => {
      await inTurkish(page);
      await page.setViewportSize({ width, height: 844 });
      await signIn('dogancan');
      await page.goto(`/w/${tenant.slug}/inbox?category=updates`);
      const tabs = page.getByRole('tablist', { name: 'Kategori' }).getByRole('tab');
      const last = tabs.filter({ hasText: 'Güncellemeler' });
      await expect(last).toHaveAttribute('aria-selected', 'true');
      await expect
        .poll(async () => {
          const { x, width: wide } = await boxOf(last);
          return x >= 0 && x + wide <= width;
        })
        .toBe(true);
      expect(await tabs.allTextContents()).toEqual([
        'Tümü',
        'Bahsetmeler',
        'Doğrudan',
        'Konular',
        'Güncellemeler',
      ]);
      for (const tab of await tabs.all()) {
        const { cut, wide, high } = await tab.evaluate((element) => {
          const press = getComputedStyle(element, '::after');
          const words = document.createRange();
          words.selectNodeContents(element);
          return {
            cut: words.getBoundingClientRect().width > element.clientWidth + 1,
            wide: parseFloat(press.width),
            high: element.getBoundingClientRect().height,
          };
        });
        expect(cut).toBe(false);
        expect(wide).toBeGreaterThanOrEqual(TOUCH);
        expect(high).toBeGreaterThanOrEqual(TOUCH);
      }
      // The keys choose along the strip, and what they reach comes into view.
      await last.focus();
      await page.keyboard.press('Home');
      const first = tabs.filter({ hasText: 'Tümü' });
      await expect(first).toHaveAttribute('aria-selected', 'true');
      await expect(first).toBeFocused();
      await expect.poll(async () => (await boxOf(first)).x).toBeGreaterThanOrEqual(0);
    });

  test('on a wide window the inbox’s filter stands at the right end of the tabs’ line', async ({
    page,
    signIn,
    tenant,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn('dogancan');
    await page.goto(`/w/${tenant.slug}/inbox`);
    await shellReady(page);
    const tabs = await boxOf(page.getByRole('tablist', { name: 'Category' }));
    const filter = await boxOf(page.getByRole('group', { name: 'Show' }));
    const panel = await boxOf(page.getByRole('tabpanel'));
    expect(filter.y).toBeLessThan(tabs.y + tabs.height);
    expect(tabs.y).toBeLessThan(filter.y + filter.height);
    expect(Math.round(filter.x + filter.width)).toBe(Math.round(panel.x + panel.width));
  });

  test('on a phone a question’s quiet line is one line, and its whole words are in the row’s name', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const question = uniqueName('Sürüm ne zaman çıkıyor');
    const asker = api('alice');
    const channel = await asker.post<{ id: string }>(
      `/api/workspaces/${tenant.workspaceId}/channels`,
      { name: uniqueName('soru'), type: 'public' },
    );
    const root = await asker.say(channel.id, question);
    await asker.say(channel.id, 'Cuma günü.', { parentId: root.id });
    await inTurkish(page);
    await page.setViewportSize({ width: 360, height: 844 });
    await signIn('alice');
    await page.goto(`/w/${tenant.slug}/questions?channel=${channel.id}`);
    const row = page.getByRole('button', { name: question });
    await expect(row).toHaveAccessibleName(
      /1 yanıt · son: .+ · 1 günden az bekliyor · Sorumlu yok/,
    );
    const line = row.getByText(/1 günden az bekliyor/);
    await expect(line).toBeVisible();
    const { lines, cut } = await line.evaluate((element) => ({
      lines: Math.round(
        element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight),
      ),
      cut: element.scrollWidth > element.clientWidth,
    }));
    expect(lines).toBe(1);
    expect(cut).toBe(false);
  });
});
