/**
 * The tabs of Chat's list pages (#2348) and of Ideas (#2456), as only a laid out page can say it: on a phone the inbox's five
 * Turkish names are whole on a strip that slides, the chosen one in view though the page was opened by its address, each a
 * finger's size to press; on a wide window the inbox's filter stands on the tabs' line. No name of a tab or of a filter is cut on any phone in either language,
 * and what waits past an edge shows at it wherever the strip stands. Ideas' tabs are links: one opens in a new tab of the browser,
 * and one chosen by a key keeps the focus. A question's quiet line has its owner whole.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { shellReady, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['alice'], per: 'file' } });

const TOUCH = 44;
const OWNER = 'Doğancan Özdemiroğlu';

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

/** The pages with tabs, a filter or both. */
const PAGES = [
  'inbox',
  'inbox?category=threads',
  'questions',
  'questions?show=mine&order=oldest',
  'saved',
  'shared',
  'drafts',
  'followed',
  'projects/ideas',
  'projects/ideas?tab=lifecycle',
] as const;
const PHONES = [320, 360, 375, 390] as const;
/** A row of tabs, of tabs that are links, or of a filter's choices; and what each is made of. */
const STRIPS = '[role="tablist"], [role="group"], nav';
const PARTS = '[role="tab"], [aria-pressed], a[href]';
/** The least of a name that has to stand in the fade for it to say that more waits there. */
const TRACE_PX = 10;

interface Strip {
  readonly name: string;
  readonly cut: readonly string[];
  readonly slides: boolean;
  /** Where the strip was slid to when an edge with more past it had no name under its fade. */
  readonly bare: readonly string[];
}

/** Every row of tabs and every filter of the page: the names cut short in it, and the places an edge says nothing. */
const stripsOf = async (page: Page): Promise<readonly Strip[]> =>
  await page.getByRole('main').evaluate(
    async (main, [trace, ofStrips, ofParts]) => {
      const wordsOf = (part: Element): DOMRect => {
        const words = document.createRange();
        words.selectNodeContents(part);
        return words.getBoundingClientRect();
      };
      const strips = [...main.querySelectorAll<HTMLElement>(ofStrips)].filter(
        (strip) => strip.querySelector(ofParts) !== null,
      );
      const seen = [];
      for (const strip of strips) {
        const parts = [...strip.querySelectorAll<HTMLElement>(ofParts)];
        const more = strip.scrollWidth - strip.clientWidth;
        const bare: string[] = [];
        for (let at = 0; at <= more; at += 4) {
          strip.scrollLeft = at;
          await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
          const box = strip.getBoundingClientRect();
          // As wide as it is drawn: the mask's one length. An edge with no fade has none, and is said to be bare.
          const fade = Math.max(
            0,
            ...[...getComputedStyle(strip).maskImage.matchAll(/([\d.]+)px/g)].map((px) =>
              Number(px[1]),
            ),
          );
          for (const [side, waits, from, to] of [
            ['start', strip.scrollLeft > 2, box.left, box.left + fade],
            ['end', strip.scrollLeft < more - 2, box.right - fade, box.right],
          ] as const) {
            if (strip.hasAttribute(`data-more-${side}`) !== waits)
              bare.push(`${side} ${String(at)}: no fade`);
            const under = parts
              .map(wordsOf)
              .map((w) => Math.min(w.right, to) - Math.max(w.left, from));
            if (waits && Math.max(...under) < trace)
              bare.push(`${side} ${String(at)}: ${String(Math.max(...under))}`);
          }
        }
        seen.push({
          name: strip.getAttribute('aria-label') ?? '',
          cut: parts
            .filter(
              (part) =>
                wordsOf(part).width > part.clientWidth + 1 ||
                [...part.querySelectorAll<HTMLElement>('*')].some(
                  (box) =>
                    getComputedStyle(box).display !== 'inline' && box.scrollWidth > box.clientWidth,
                ),
            )
            .map((part) => part.textContent),
          slides: more > 0,
          bare,
        });
      }
      return seen;
    },
    [TRACE_PX, STRIPS, PARTS] as const,
  );

test.describe('a list page’s tabs', () => {
  for (const locale of ['tr', 'en'] as const)
    test(`no name of a tab or a filter is cut on a phone, and an edge with more past it says so (${locale}) @look`, async ({
      page,
      signIn,
      tenant,
    }) => {
      if (locale === 'tr') await inTurkish(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn('dogancan');
      let slid = 0;
      for (const address of PAGES) {
        await page.goto(`/w/${tenant.slug}/${address}`);
        await expect(page.getByRole('main').locator(STRIPS).first()).toBeVisible();
        for (const width of PHONES) {
          await page.setViewportSize({ width, height: 844 });
          for (const strip of await stripsOf(page)) {
            expect(strip.cut, `${address} at ${String(width)}, ${strip.name}`).toEqual([]);
            expect(strip.bare, `${address} at ${String(width)}, ${strip.name}`).toEqual([]);
            slid += Number(strip.slides);
          }
        }
      }
      // The check above has strips to look at: at 320 at least the inbox's tabs and the questions' filter slide.
      expect(slid).toBeGreaterThanOrEqual(2);
    });

  for (const locale of ['tr', 'en'] as const)
    test(`a filter a key reaches at 320 is slid clear of the fade, both ways, and the page stays (${locale})`, async ({
      page,
      signIn,
      tenant,
      browserName,
    }) => {
      // Safari on a Mac steps to a button only with Option held; its engine elsewhere, and the others, with Tab alone.
      const step = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      if (locale === 'tr') await inTurkish(page);
      await page.setViewportSize({ width: 320, height: 844 });
      await signIn('dogancan');
      await page.goto(`/w/${tenant.slug}/questions`);
      const filters = page.getByRole('main').getByRole('group');
      await expect(filters.first()).toBeVisible();
      const slid = await filters.evaluateAll((groups) =>
        groups.flatMap((group, at) => (group.scrollWidth > group.clientWidth ? [at] : [])),
      );
      expect(slid.length).toBeGreaterThan(0);
      for (const at of slid) {
        const choices = filters.nth(at).getByRole('button');
        const last = (await choices.count()) - 1;
        await choices.first().focus();
        for (const [key, order] of [
          [step, Array.from({ length: last }, (_, index) => index + 1)],
          [`Shift+${step}`, Array.from({ length: last }, (_, index) => last - 1 - index)],
        ] as const)
          for (const reached of order) {
            await page.keyboard.press(key);
            const choice = choices.nth(reached);
            await expect(choice).toBeFocused();
            const seen = await choice.evaluate((button) => {
              const strip = button.parentElement;
              if (strip === null) throw new Error('not in a strip');
              const room = strip.getBoundingClientRect();
              const box = button.getBoundingClientRect();
              const more = strip.scrollWidth - strip.clientWidth;
              return {
                start: Math.round(box.left - room.left - (strip.scrollLeft > 2 ? 40 : 0)),
                end: Math.round(room.right - box.right - (strip.scrollLeft < more - 2 ? 40 : 0)),
                page: [window.scrollY, document.querySelector('main')?.scrollTop],
              };
            });
            const where = `${key} to ${await choice.innerText()}`;
            expect(seen.start, where).toBeGreaterThanOrEqual(-1);
            expect(seen.end, where).toBeGreaterThanOrEqual(-1);
            expect(seen.page, where).toEqual([0, 0]);
          }
      }
    });

  for (const width of [1440, 390])
    test(`a key adds no step to go back over, and the focus stays on the chosen tab, Back too (${String(width)})`, async ({
      page,
      signIn,
      tenant,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await signIn('dogancan');
      for (const [address, other] of [
        ['inbox', '?category=threads'],
        ['saved', '?state=completed'],
        ['shared', '?view=links'],
      ] as const) {
        /** A step in the client itself, as a link on the page makes. */
        const step = (to: string): Promise<void> =>
          page.evaluate((next) => {
            history.pushState(null, '', next);
            dispatchEvent(new PopStateEvent('popstate'));
          }, `/w/${tenant.slug}/${to}`);
        await page.goto(`/w/${tenant.slug}/drafts`);
        await expect(page.getByRole('main').getByRole('tablist')).toBeVisible();
        // Come to from another page, after which a page drawn anew on a phone takes the focus to itself.
        await step(address);
        const tabs = page.getByRole('main').getByRole('tablist').getByRole('tab');
        const chosen = page.getByRole('main').getByRole('tab', { selected: true });
        await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
        await expect(page).toHaveURL(new RegExp(`${address}$`));
        await tabs.first().focus();
        const before = await page.evaluate(() => history.length);
        await page.keyboard.press('End');
        await expect(tabs.last(), address).toHaveAttribute('aria-selected', 'true');
        await expect(tabs.last(), address).toBeFocused();
        await page.keyboard.press('Home');
        await expect(tabs.first(), address).toBeFocused();
        expect(await page.evaluate(() => history.length), address).toBe(before);
        await step(`${address}${other}`);
        await expect(tabs.first(), address).toHaveAttribute('aria-selected', 'false');
        await expect(chosen, address).toBeFocused();
        await page.goBack();
        await expect(tabs.first(), address).toHaveAttribute('aria-selected', 'true');
        await expect(tabs.first(), address).toBeFocused();
      }
    });

  for (const width of [390, 360, 320])
    test(`at ${String(width)} each name is whole, and the chosen one is in view from the address on @look`, async ({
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

  for (const width of [1440, 320])
    test(`Ideas’ tabs are links: a new tab of the browser for one, the focus kept on one chosen by a key (${String(width)}) @look`, async ({
      page,
      signIn,
      tenant,
      expectNoAxe,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await signIn('dogancan');
      await page.goto(`/w/${tenant.slug}/projects/ideas?tab=lifecycle`);
      const tabs = page.getByRole('navigation', { name: 'Ideas by decision' });
      const links = tabs.getByRole('link');
      const current = tabs.locator('[aria-current="page"]');
      await expect(links).toHaveText(['Awaiting', 'Decisions', 'From idea to product']);
      await expect(current).toHaveText('From idea to product');
      await expectNoAxe(tabs);
      // The chosen one is in view from the address on, though at 320 the names are wider than the window.
      await expect
        .poll(async () => {
          const { x, width: wide } = await boxOf(current);
          return x >= 0 && x + wide <= width;
        })
        .toBe(true);
      if (width === 320)
        for (const link of await links.all()) {
          const { wide, high } = await link.evaluate((element) => ({
            wide: parseFloat(getComputedStyle(element, '::after').width),
            high: element.getBoundingClientRect().height,
          }));
          expect(wide).toBeGreaterThanOrEqual(TOUCH);
          expect(high).toBeGreaterThanOrEqual(TOUCH);
        }
      const [other] = await Promise.all([
        page.context().waitForEvent('page'),
        links.filter({ hasText: 'Decisions' }).click({ modifiers: ['ControlOrMeta'] }),
      ]);
      await expect(other).toHaveURL(/\/projects\/ideas\?tab=decided$/);
      await other.close();
      await expect(current).toHaveText('From idea to product');
      const first = links.filter({ hasText: 'Awaiting' });
      await first.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/projects\/ideas$/);
      await expect(current).toHaveText('Awaiting');
      await expect(first).toBeFocused();
      await expect.poll(async () => (await boxOf(first)).x).toBeGreaterThanOrEqual(0);
      await page.goBack();
      await expect(current).toHaveText('From idea to product');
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

  for (const [locale, width] of [
    ['tr', 320],
    ['en', 320],
    ['en', 360],
  ] as const)
    test(`a question’s quiet line has its replies and its owner whole, in two lines at most (${locale}, ${String(width)}) @look`, async ({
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
      await asker.put(`/api/messages/${root.id}/knowledge`, {
        version: 0,
        isQuestion: true,
        assigneeId: tenant.userIds.alice,
        acceptedAnswerId: null,
        decisionNote: '',
        decisionUrl: null,
      });
      if (locale === 'tr') await inTurkish(page);
      await page.setViewportSize({ width, height: 844 });
      await signIn('alice');
      // The seeded people's names are short, and a name is GitHub's to change.
      await page.route('**/api/workspaces/*/members*', async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body: (await response.text()).replaceAll(
            /"displayName":"[^"]*"/g,
            `"displayName":"${OWNER}"`,
          ),
        });
      });
      await page.goto(`/w/${tenant.slug}/questions`);
      const row = page.getByRole('button', { name: question });
      await expect(row).toHaveAccessibleName(
        new RegExp(
          `1 (yanıt · son: .+ · 1 günden az bekliyor|reply · last .+ · Waiting less than a day) · ${OWNER}`,
        ),
      );
      const line = row.getByText(OWNER).last();
      await expect(line).toBeVisible();
      const { lines, cut } = await line.evaluate((element) => ({
        lines: Math.round(
          element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight),
        ),
        cut:
          element.scrollWidth > element.clientWidth ||
          element.scrollHeight > element.clientHeight + 1,
      }));
      expect(lines).toBeLessThanOrEqual(2);
      expect(cut).toBe(false);
    });
});
