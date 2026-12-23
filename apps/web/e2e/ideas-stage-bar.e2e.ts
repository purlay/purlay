/**
 * The stage bar of an idea's panel in Turkish, whose stage names are the longer ones: every step's name is read whole, and
 * the bar stays inside the panel (#2245). Layout, so only a browser can say it.
 */
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { isNarrow, uniqueName, wallClock } from './support';

test.use({ locale: 'tr-TR' });

// 720 is the narrowest window that names every step; below it only the current one is named.
for (const width of [1440, 820, 720]) {
  test(`at ${String(width)}px every step of the stage bar says its whole name`, async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    // On a phone only the current step is named.
    test.skip(isNarrow(page), 'named at a desk');
    const title = uniqueName('Şablon olarak kaydet');
    await api('dogancan').post(`/api/workspaces/${tenant.workspaceId}/ideas`, {
      id: messageId(wallClock()),
      title,
      detail: { kind: 'idea' },
      source: 'web',
    });
    await signIn();
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/w/${tenant.slug}/projects/ideas`);
    await page.locator('[data-idea-row]', { hasText: title }).click();
    const bar = page.locator('[data-idea-panel] ol');
    await expect(bar.getByText('Değerlendiriliyor')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const cut = await bar.evaluate((list) =>
      [...list.querySelectorAll<HTMLElement>('span[title]')]
        .filter((name) => name.scrollWidth > name.clientWidth)
        .map((name) => name.title),
    );
    expect(cut).toEqual([]);
    // No name runs into the next one: at least 8 px of nothing after each.
    const close = await bar.evaluate((list) =>
      [...list.querySelectorAll<HTMLElement>('span[title]')].flatMap((name, index, names) => {
        const next = names[index + 1];
        if (next === undefined) return [];
        const words = document.createRange();
        words.selectNodeContents(name);
        const gap = next.getBoundingClientRect().left - words.getBoundingClientRect().right;
        return gap < 7.5 ? [name.title] : [];
      }),
    );
    expect(close).toEqual([]);
    expect(await bar.evaluate((list) => list.scrollWidth - list.clientWidth)).toBeLessThanOrEqual(
      0,
    );
  });
}
