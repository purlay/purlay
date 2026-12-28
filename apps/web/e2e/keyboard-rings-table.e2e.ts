/**
 * No keyboard ring on the Overview's Table is cut, nor on the card for a filter that keeps nothing, at a desk and on a phone, light
 * and dark; and a health tab the keyboard reaches is whole in view with its ring (`UX.md` §7). The Dashboard is walked in
 * `whole-rings.e2e.ts`, which says why these are two files.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, type Newcomer } from './fixtures';
import { deliveriesWorld, pinToday } from './projects-world';
import { MOST_STOPS, overviewWorld, resize, RING_SIZES, ringWalk, THEMES } from './ring-walk';
import { isNarrow } from './support';

/** The Table with a tab for every health, as the preview's portfolio has: at 1280 they do not all fit beside its controls. */
const everyHealth = async (
  newcomer: (label: string) => Promise<Newcomer>,
): Promise<{ readonly page: Page; readonly path: string; readonly tabs: Locator }> => {
  const own = await overviewWorld(newcomer);
  const page = await own.page();
  await deliveriesWorld(
    own.api,
    { id: own.workspaceId, slug: own.slug },
    own.userId,
    await pinToday(page),
  );
  return {
    page,
    path: `/w/${own.slug}/projects?view=table`,
    tabs: page.getByRole('group', { name: /^(Show projects|Projeleri göster)$/ }),
  };
};

test.describe('keyboard rings on the Table are whole', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the widths are set inside the test');
  });

  test('on the Overview’s Table no keyboard ring is cut by a box that clips it, at 1440, 1280 and 390, light and dark @look', async ({
    newcomer,
  }) => {
    test.setTimeout(300_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await page.goto(`/w/${own.slug}/projects?view=table`);
    await expect(page.getByRole('main').getByRole('table')).toBeVisible();
    const cut: string[] = [];
    for (const size of RING_SIZES) {
      await resize(page, size);
      cut.push(...(await ringWalk(page, THEMES, `table, ${String(size.width)}`)).cut);
    }
    // Filtered and sorted (spec v1.7 §3): the line's chips, Clear filters, Group by health, the sorting headers and the
    // phone's menu are walked too.
    await page.goto(`/w/${own.slug}/projects?view=table&lead=${own.userId}&sort=due&dir=desc`);
    await expect(page.locator('[data-d~="tline"] [data-d~="fchip"]')).toBeVisible();
    for (const size of [RING_SIZES[0], RING_SIZES[2]]) {
      await resize(page, size);
      cut.push(...(await ringWalk(page, THEMES, `table sorted, ${String(size.width)}`)).cut);
    }
    expect(cut, 'every ring is drawn whole').toEqual([]);
  });

  test('every health tab of the Table the keyboard reaches is whole in view, clear of the fade, at 1280 and 390, in English and Turkish (r3 M11) @look', async ({
    newcomer,
    browserName,
  }) => {
    // Safari on a Mac steps to a button only with Option held; its engine elsewhere, and the others, with Tab alone.
    const step = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    // Every health has a tab here (late or at risk, on track, done, no work yet), as the preview's portfolio has: at 1280 the
    // tabs do not all fit beside the Table's own controls, and Done once sat wholly past the scroller with the focus on it.
    test.setTimeout(300_000);
    const { page, path, tabs } = await everyHealth(newcomer);
    const hidden: string[] = [];
    await page.goto(path);
    for (const locale of ['en', 'tr'] as const) {
      await page.evaluate((chosen) => {
        localStorage.setItem('purlay.locale', chosen);
      }, locale);
      for (const size of [RING_SIZES[1], RING_SIZES[2]]) {
        await page.setViewportSize(size);
        await page.goto(path);
        await expect(tabs).toBeVisible();
        const count = await tabs.getByRole('button').count();
        expect(
          count,
          `${locale} ${String(size.width)}: a tab for every health`,
        ).toBeGreaterThanOrEqual(5);
        let reached = 0;
        for (let stop = 0; stop < MOST_STOPS && reached < count; stop++) {
          await page.keyboard.press(step);
          const seen = await page.evaluate(async () => {
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            const tab = document.activeElement;
            const group = tab?.closest('[role="group"][data-more], [role="group"]');
            if (!(tab instanceof HTMLElement) || group === null || group === undefined) return null;
            if (!group.matches('main [role="group"]') || tab.getAttribute('aria-pressed') === null)
              return null;
            // Past a smooth scroll's end, so the box read is where it rests.
            await new Promise((done) => setTimeout(done, 400));
            const look = getComputedStyle(tab);
            const reach = Math.max(
              0,
              parseFloat(look.outlineWidth) + parseFloat(look.outlineOffset),
            );
            const box = tab.getBoundingClientRect();
            const edge = group.getBoundingClientRect();
            // The fade over the scroller's end (`mask-r-from-85%`) dims what is under it: that is out of view.
            const fade = group.hasAttribute('data-more') ? edge.width * 0.15 : 0;
            const left = edge.left + group.clientLeft;
            const right = left + group.clientWidth - fade;
            const out = [
              box.left - reach < left - 0.5 ? `left ${(left - box.left + reach).toFixed(1)}` : '',
              box.right + reach > right + 0.5
                ? `right ${(box.right + reach - right).toFixed(1)}`
                : '',
            ].filter((side) => side !== '');
            const at = `scrolled ${String(group.scrollLeft)} of ${String(group.scrollWidth)} in ${String(group.clientWidth)}`;
            return { name: tab.textContent.trim(), out, at };
          });
          if (seen === null) continue;
          reached += 1;
          if (seen.out.length > 0)
            hidden.push(
              `${locale} ${String(size.width)} “${seen.name}”: ${seen.out.join(', ')} (${seen.at})`,
            );
        }
        expect(reached, `${locale} ${String(size.width)}: the keyboard reaches every tab`).toBe(
          count,
        );
      }
    }
    expect(
      hidden,
      'every focused tab, its ring too, lies inside the scroller and clear of its fade',
    ).toEqual([]);
  });

  test('the card for a filter that keeps nothing keeps every keyboard ring whole, on the Dashboard, under the hero and in the Table, light and dark @look', async ({
    newcomer,
  }) => {
    test.setTimeout(300_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    const cut: string[] = [];
    for (const [state, query] of [
      ['dashboard', `?view=dashboard&lead=${own.userId}&type=software-team`],
      ['under the hero', `?view=dashboard&lead=${own.userId}&health=done`],
      ['table', `?view=table&lead=${own.userId}&type=software-team`],
    ] as const) {
      await page.goto(`/w/${own.slug}/projects${query}`);
      await expect(page.locator('[data-d~="nomatch"]')).toBeVisible();
      for (const size of [RING_SIZES[0], RING_SIZES[2]]) {
        await resize(page, size);
        cut.push(
          ...(await ringWalk(page, THEMES, `no match, ${state}, ${String(size.width)}`)).cut,
        );
      }
    }
    expect(cut, 'every ring is drawn whole').toEqual([]);
    // Each control takes the card away: the keyboard's place goes to the filter it named, never to the page's body.
    await page.setViewportSize(RING_SIZES[0]);
    await page.goto(`/w/${own.slug}/projects?view=dashboard&lead=${own.userId}&type=software-team`);
    const card = page.locator('[data-d~="nomatch"]');
    await card.getByRole('button', { name: 'Remove the Type filter' }).focus();
    await page.keyboard.press('Enter');
    await expect(card).toHaveCount(0);
    await expect(page.locator('[data-filter="type"]')).toBeFocused();
    await page.goto(`/w/${own.slug}/projects?view=table&lead=${own.userId}&type=software-team`);
    await card.getByRole('button', { name: 'Clear filters' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main').getByRole('table')).toBeVisible();
    await expect(page.locator('[data-filter="lead"]')).toBeFocused();
  });
});

/**
 * The fade over the health tabs' end says there is more to the right. It follows what is drawn, not the news of a scroll or of
 * the scroller's own size, so it holds where one is lost and where only the words in it change (#2683).
 */
test.describe('the fade at the end of the health tabs', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the width is set inside the test');
  });

  /** Words so small that every tab fits: what is in the scroller changes its width, the scroller does not. */
  const ALL_FIT = `[role="group"][aria-label="Show projects"] > button { font-size: 9px !important; padding-inline: 2px !important }`;

  test('goes when the tabs come to fit, with no scroll', async ({ newcomer }) => {
    const { page, path, tabs } = await everyHealth(newcomer);
    await page.setViewportSize(RING_SIZES[1]);
    await page.goto(path);
    await expect(tabs).toHaveAttribute('data-more', '');
    const width = await tabs.evaluate((group) => group.clientWidth);
    await page.addStyleTag({ content: ALL_FIT });
    await expect(tabs, 'all fit: no fade').not.toHaveAttribute('data-more', '');
    expect(await tabs.evaluate((group) => group.clientWidth), 'the scroller as wide').toBe(width);
  });

  test('comes when the tabs no longer fit, with no scroll', async ({ newcomer }) => {
    const { page, path, tabs } = await everyHealth(newcomer);
    await page.addInitScript((content) => {
      window.addEventListener('DOMContentLoaded', () => {
        const style = document.head.appendChild(document.createElement('style'));
        style.id = 'all-fit';
        style.textContent = content;
      });
    }, ALL_FIT);
    await page.setViewportSize(RING_SIZES[1]);
    await page.goto(path);
    await expect(tabs.getByRole('button').last()).toBeInViewport({ ratio: 1 });
    await expect(tabs).not.toHaveAttribute('data-more', '');
    const width = await tabs.evaluate((group) => group.clientWidth);
    await page.locator('#all-fit').evaluate((style) => {
      style.remove();
    });
    await expect(tabs, 'they no longer fit: the fade').toHaveAttribute('data-more', '');
    expect(await tabs.evaluate((group) => group.clientWidth), 'the scroller as wide').toBe(width);
  });

  test('goes from the last tab the keyboard reaches also where the scroller’s own scroll is never heard', async ({
    newcomer,
    browserName,
  }) => {
    // Safari on a Mac steps to a button only with Option held; its engine elsewhere, and the others, with Tab alone.
    const step = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    const { page, path, tabs } = await everyHealth(newcomer);
    await page.addInitScript(() => {
      window.addEventListener(
        'scroll',
        (event) => {
          event.stopImmediatePropagation();
        },
        true,
      );
    });
    await page.setViewportSize(RING_SIZES[1]);
    await page.goto(path);
    await expect(tabs).toHaveAttribute('data-more', '');
    const done = tabs.getByRole('button').last();
    for (let stop = 0; stop < MOST_STOPS; stop += 1) {
      await page.keyboard.press(step);
      if (await done.evaluate((tab) => tab === document.activeElement)) break;
    }
    await expect(done).toBeFocused();
    await expect(tabs).not.toHaveAttribute('data-more', '');
  });
});
