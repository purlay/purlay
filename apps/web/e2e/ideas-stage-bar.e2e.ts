/**
 * The stage bar of an idea's panel in Turkish, whose stage names are the longer ones: every step's name is read whole, and
 * the bar stays inside the panel (#2245). Layout, so only a browser can say it.
 */
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { isNarrow, uniqueName, wallClock } from './support';

test.use({ locale: 'tr-TR' });

for (const width of [1440, 820]) {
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
    expect(await bar.evaluate((list) => list.scrollWidth - list.clientWidth)).toBeLessThanOrEqual(
      0,
    );
  });
}
