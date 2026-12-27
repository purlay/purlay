/**
 * One page head for Chat and Projects (#2353), as only a laid out page can say it: the name stands in one place in one type on
 * every list page; the Feed | Open questions track does not move when a view is chosen, though the list under it was scrolled;
 * and on a window with the bar a page's name is drawn once and read once, and the bar that waits for a screen's code is the one
 * the screen has.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { isNarrow, shellReady } from './support';

/** Chat's list pages and the core's, by their address in a workspace. Open questions stands on the channel's line instead. */
const LISTS = ['inbox', 'drafts', 'followed', 'saved', 'search', 'shared', 'unreads', 'updates'];
/** Projects' pages that carry the same head. */
const WORK = ['projects', 'projects/ideas', 'projects/mine'];

interface Name {
  readonly x: number;
  readonly y: number;
  readonly type: string;
}

const nameOf = (page: Page): Promise<Name> =>
  page
    .getByRole('main')
    .getByRole('heading', { level: 1 })
    .evaluate((heading) => {
      const box = heading.getBoundingClientRect();
      const style = getComputedStyle(heading);
      return {
        x: Math.round(box.left),
        y: Math.round(box.top),
        type: [style.fontSize, style.lineHeight, style.fontWeight, style.letterSpacing].join(' '),
      };
    });

/** Holds the script of the name in `held.code` until `release`, for one load after another. */
const holdScripts = async (
  page: Page,
): Promise<{ readonly held: { code: string }; readonly release: () => void }> => {
  const held = { code: '' };
  let waiting: (() => void)[] = [];
  await page.route('**/assets/*.js', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    if (held.code !== '' && name.startsWith(`${held.code}-`))
      await new Promise<void>((resolve) => waiting.push(resolve));
    await route.continue();
  });
  return {
    held,
    release: (): void => {
      held.code = '';
      for (const go of waiting) go();
      waiting = [];
    },
  };
};

/** The bar the menu button is in, and the button, by their boxes. */
const barOf = (page: Page): Promise<Record<'bar' | 'menu', readonly number[]>> =>
  page
    .getByRole('main')
    .getByRole('button', { name: 'Open navigation' })
    .evaluate((menu) => {
      const boxOf = (element: Element): readonly number[] => {
        const box = element.getBoundingClientRect();
        return [box.left, box.top, box.width, box.height];
      };
      let bar: Element = menu;
      while (bar.parentElement !== null && bar.getBoundingClientRect().width < innerWidth)
        bar = bar.parentElement;
      return { bar: boxOf(bar), menu: boxOf(menu) };
    });

test.describe('the page head', () => {
  test('puts the name in one place and one type on every page @look', async ({
    page,
    signIn,
    world,
  }) => {
    test.skip(isNarrow(page), 'the bar over the page says the name on a narrow window');
    await signIn();
    const seen: Record<string, Name> = {};
    for (const path of [...LISTS, ...WORK]) {
      await page.goto(`/w/${world.workspace.slug}/${path}`);
      await shellReady(page);
      seen[path] = await nameOf(page);
    }
    const first = seen['inbox'];
    if (first === undefined) throw new Error('the inbox was not read');
    expect(seen).toEqual(Object.fromEntries(Object.keys(seen).map((path) => [path, first])));

    // One of a channel's views: the same edge and type, on the line the channel's name is on.
    await page.goto(`/w/${world.workspace.slug}/questions`);
    await shellReady(page);
    const questions = await nameOf(page);
    expect({ x: questions.x, type: questions.type }).toEqual({ x: first.x, type: first.type });
  });

  test('keeps the views where they are when one is chosen', async ({ page, signIn, room, api }) => {
    test.skip(isNarrow(page), 'a narrow window has a glyph in place of the track');
    // A channel of its own: the track is as wide as its count, which nobody else may change here.
    const made = await room({ members: ['dogancan', 'carol'] });
    for (let asked = 1; asked <= 8; asked++) {
      const question = await api('carol').say(made.id, `question ${String(asked)}?`);
      await api('carol').say(made.id, 'the answer', { parentId: question.id });
    }
    await signIn();
    const views = page.getByRole('main').getByRole('navigation', { name: 'Views' });
    for (const width of [1440, 1000]) {
      await page.setViewportSize({ width, height: 600 });
      await page.goto(made.path);
      await shellReady(page);
      // Its count is part of its width.
      await expect(views.getByRole('link', { name: 'Open questions 8' })).toBeVisible();
      const inChannel = await views.boundingBox();

      await views.getByRole('link', { name: /^Open questions/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Open questions' })).toBeVisible();
      await expect(views.getByRole('link', { name: 'Open questions 8' })).toBeVisible();
      expect(await views.boundingBox(), `${String(width)}: chosen`).toEqual(inChannel);

      const rows = page.getByRole('main').getByRole('listitem');
      await expect(rows.first()).toBeVisible();
      await rows.last().scrollIntoViewIfNeeded();
      expect(await views.boundingBox(), `${String(width)}: scrolled`).toEqual(inChannel);

      await views.getByRole('link', { name: 'Feed' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Open questions' })).toHaveCount(0);
      await expect(views.getByRole('link', { name: 'Open questions 8' })).toBeVisible();
      expect(await views.boundingBox(), `${String(width)}: back`).toEqual(inChannel);
    }
  });

  // The phone, and the widest window that still has the bar. A test each: a page is loaded for every name, and the
  // two widths together were more loads than a slow runner makes in one test's time (#2524).
  for (const width of [390, 899])
    test(`says the name once under the bar, to the eye and to a screen reader, at ${String(width)}`, async ({
      page,
      signIn,
      world,
    }) => {
      test.skip(!isNarrow(page), 'a wide window has no bar over the page');
      await signIn();
      await page.setViewportSize({ width, height: 844 });
      const main = page.getByRole('main');
      for (const path of [...LISTS, 'questions', ...WORK]) {
        await page.goto(`/w/${world.workspace.slug}/${path}`);
        await shellReady(page);
        const heading = main.getByRole('heading', { level: 1 });
        await expect(heading, path).toHaveCount(1);
        const name = (await heading.textContent()) ?? '';
        const said = await main.evaluate((element, words) => {
          const texts = [...element.querySelectorAll('h1, span, p, h2')].filter(
            (each) => each.childElementCount === 0 && each.textContent.trim() === words,
          );
          const inTheBar = texts.filter((each) => {
            const box = each.getBoundingClientRect();
            return box.width > 1 && box.height > 1 && box.top < 100;
          });
          return {
            drawn: inTheBar.length,
            read: texts.filter((each) => each.closest('[aria-hidden="true"]') === null).length,
          };
        }, name);
        expect(said, `${path}: ${name}`).toEqual({ drawn: 1, read: 1 });
      }
    });

  test('is drawn on paper, which has no bar to say the name', async ({ page, signIn, world }) => {
    test.skip(!isNarrow(page), 'a wide window draws it everywhere');
    await signIn();
    // An A4 page's width: under the narrow line, as every sheet held upright is.
    await page.setViewportSize({ width: 794, height: 1123 });
    for (const path of [...LISTS, 'questions', ...WORK]) {
      await page.emulateMedia({ media: 'screen' });
      await page.goto(`/w/${world.workspace.slug}/${path}`);
      await shellReady(page);
      const heading = page.getByRole('main').getByRole('heading', { level: 1 });
      await expect(heading, path).toHaveCount(1);
      await page.emulateMedia({ media: 'print' });
      const box = await heading.boundingBox();
      expect(box?.width, path).toBeGreaterThan(24);
      expect(box?.height, path).toBeGreaterThan(20);
    }
  });

  test('leaves a phone’s bar room for the whole name, and for the whole ring of what stands beside it @look', async ({
    page,
    signIn,
    room,
    api,
    world,
  }) => {
    test.skip(!isNarrow(page), 'a wide window has no bar over the page');
    // The longest words the bar holds: the Turkish inbox with something unread in it.
    const made = await room({ members: ['dogancan', 'carol'] });
    await api('carol').say(made.id, '@dogancan bakar mısın?');
    await signIn();
    await page.addInitScript(() => {
      localStorage.setItem('purlay.locale', 'tr');
    });
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/w/${world.workspace.slug}/inbox`);
      const main = page.getByRole('main');
      const read = main.getByRole('button', { name: 'Tümünü okundu yap' });
      await expect(read).toBeVisible();
      const cut = await main
        .getByRole('heading', { level: 1, name: 'Gelen kutusu' })
        .evaluate((heading) => heading.scrollWidth - heading.clientWidth);
      expect(cut, `${String(width)}: the name`).toBe(0);

      // Focused as by the keyboard, so its ring is drawn.
      await page.keyboard.press('Tab');
      await read.focus();
      const stands = await read.evaluate((button) => {
        const style = getComputedStyle(button);
        const words = document.createRange();
        words.selectNodeContents(button);
        const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        return {
          drawn: style.outlineStyle,
          ringLeft: innerWidth - button.getBoundingClientRect().right - ring,
          wordsLeft: Math.round(innerWidth - words.getBoundingClientRect().right),
        };
      });
      expect(stands.drawn).toBe('solid');
      expect(stands.ringLeft, `${String(width)}: the ring`).toBeGreaterThanOrEqual(2);
      // The page's 16, and the button's own hairline.
      expect(stands.wordsLeft, `${String(width)}: the words`).toBe(17);
    }
  });

  test('waits for a screen’s code under the bar the screen will have', async ({
    page,
    signIn,
    world,
  }) => {
    test.skip(!isNarrow(page), 'a wide window has no bar over the page');
    await signIn();
    await page.setViewportSize({ width: 390, height: 844 });
    const { held, release } = await holdScripts(page);
    for (const [path, code] of [
      ...LISTS.map((list) => [list, list === 'updates' ? 'updates-screen' : 'chat'] as const),
      ['questions', 'chat'],
      [`c/${world.channels.api}`, 'chat'],
      ...WORK.map((work) => [work, 'no-project-screen'] as const),
    ] as const) {
      held.code = code;
      await page.goto(`/w/${world.workspace.slug}/${path}`);
      const main = page.getByRole('main');
      await expect(
        main.getByRole('status').getByText('Loading', { exact: true }),
        path,
      ).toBeAttached();
      await expect(main.getByRole('heading', { level: 1 }), path).toHaveCount(0);
      const waiting = await barOf(page);
      release();
      await expect(main.getByRole('heading', { level: 1 }), path).toHaveCount(1);
      expect(await barOf(page), path).toEqual(waiting);
    }
  });
});
