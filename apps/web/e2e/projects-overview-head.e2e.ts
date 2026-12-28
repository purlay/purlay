/**
 * The Overview's head in a window between the phone and the wide desk (#2416): its title whole on one line, no control over it
 * and none cut off, with the actions on the title's row where they fit and under it where they do not. Measured, in both
 * languages, in the Weekly review (whose title is the longest there is) and with its text at twice the size.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { makeProject } from './projects-world';
import { isNarrow, uniqueName } from './support';

const WIDTHS = [901, 960, 1000, 1100, 1200, 1440] as const;

/** Text twice its size, as a browser's text-only zoom draws it: every length the head's words are set in is in pixels. */
const DOUBLE_TEXT = `.work-dash-head h1 { font-size: 48px !important; }
  .work-dash-head button, .work-dash-head a, .work-dash-head button span, .work-dash-head a span { font-size: 26px !important; }`;

/** What is wrong with the head as it stands; empty when nothing is. */
const faults = (page: Page): Promise<readonly string[]> =>
  page.locator('.work-dash-head').evaluate((head) => {
    const found: string[] = [];
    const title = head.querySelector('h1');
    if (title === null) return ['no title'];
    const words = document.createRange();
    words.selectNodeContents(title);
    const lines = new Set([...words.getClientRects()].map((rect) => Math.round(rect.top)));
    // Two lines only where the words are wider than the whole head, as twice their size can be.
    const probe = title.cloneNode(true) as HTMLElement;
    probe.style.cssText = 'position:absolute;visibility:hidden;width:max-content;font-size:inherit';
    probe.style.fontSize = getComputedStyle(title).fontSize;
    head.append(probe);
    const whole = probe.getBoundingClientRect().width;
    probe.remove();
    if (lines.size !== 1 && whole <= head.getBoundingClientRect().width)
      found.push(`title on ${String(lines.size)} lines`);
    const text = words.getBoundingClientRect();
    const box = title.getBoundingClientRect();
    if (text.right > box.right + 1) found.push('title outside its own box');
    const controls = [
      ...head.querySelectorAll<HTMLElement>('[data-d~="head-actions"] :is(button, a)'),
    ].filter((each) => each.getBoundingClientRect().width > 0);
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      const name = control.textContent.trim() || (control.getAttribute('aria-label') ?? '');
      if (rect.right > innerWidth + 0.5 || rect.left < 0) found.push(`${name}: past the window`);
      if (control.scrollWidth > control.clientWidth + 1) found.push(`${name}: its words cut`);
      if (
        rect.left < text.right &&
        rect.right > text.left &&
        rect.top < text.bottom &&
        rect.bottom > text.top
      )
        found.push(`${name}: over the title`);
    }
    return found;
  });

/** How many rows the head's controls stand on. */
const controlRows = (page: Page): Promise<number> =>
  page.locator('.work-dash-head').evaluate((head) => {
    const middles = [...head.querySelectorAll('[data-d~="head-actions"] :is(button, a)')]
      .map((each) => each.getBoundingClientRect())
      .filter((rect) => rect.width > 0)
      .map((rect) => Math.round((rect.top + rect.bottom) / 2 / 8));
    return new Set(middles).size;
  });

/** Whether the title and the first control stand on one row. */
const onOneRow = (page: Page): Promise<boolean> =>
  page.locator('.work-dash-head').evaluate((head) => {
    const title = head.querySelector('h1')?.getBoundingClientRect();
    const control = head.querySelector('[data-d~="switch"]')?.getBoundingClientRect();
    if (title === undefined || control === undefined) return false;
    return control.top < title.bottom && control.bottom > title.top;
  });

test.describe('the Overview’s head from 901px up', () => {
  for (const [locale, name] of [
    ['en', 'Overview'],
    ['tr', 'Genel bakış'],
  ] as const)
    test(`keeps its title whole and every control in the window, in ${locale} @look`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.skip(isNarrow(page), 'the phone’s head has a bar of its own');
      await makeProject(
        api('dogancan'),
        { id: tenant.workspaceId, slug: tenant.slug },
        uniqueName('Şube'),
      );
      await signIn();
      await page.addInitScript((chosen) => {
        localStorage.setItem('purlay.locale', chosen);
      }, locale);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/w/${tenant.slug}/projects`);
      // Not `shellReady`, whose landmarks are named in English.
      const head = page.locator('.work-dash-head');
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      // The dashboard's Export has taken its place.
      await expect(head.locator('[data-d~="x-wait"]')).toBeHidden();
      await page.evaluate(() => document.fonts.ready);

      for (const review of [false, true]) {
        if (review) await head.getByRole('switch').click();
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          const at = `${String(width)}${review ? ', in the Weekly review' : ''}`;
          await expect.poll(() => faults(page), at).toEqual([]);
          // Never a row for one control alone: Export folds to its glyph where the head is narrow.
          await expect.poll(() => controlRows(page), `${at}: rows of controls`).toBe(1);
          // At the width the design was drawn for, the actions stay on the title's row.
          if (width === 1440) expect(await onOneRow(page), `${at}: one row`).toBe(true);
        }
      }
      // Folded, Export is named for a screen reader as before and says its name to a pointer; wide, its words are drawn.
      await head.getByRole('switch').click();
      const exporting = head.getByRole('button', {
        name: locale === 'en' ? 'Export' : 'Dışa aktar',
        exact: true,
      });
      const tip = page.getByRole('tooltip');
      await page.setViewportSize({ width: 901, height: 900 });
      await expect.poll(async () => (await exporting.boundingBox())?.width).toBeLessThan(44);
      await exporting.hover();
      await expect(tip).toHaveText(locale === 'en' ? 'Export' : 'Dışa aktar');
      await page.mouse.move(0, 0);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect.poll(async () => (await exporting.boundingBox())?.width).toBeGreaterThan(44);
      await exporting.hover();
      await expect(tip).toHaveCount(0);
      await page.mouse.move(0, 0);
      const atEveryWidth = async (what: string): Promise<void> => {
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          await expect.poll(() => faults(page), `${String(width)}, ${what}`).toEqual([]);
        }
      };
      const doubled = await page.addStyleTag({ content: DOUBLE_TEXT });
      await atEveryWidth('text at twice');
      await doubled.evaluate((style) => {
        (style as HTMLStyleElement).remove();
      });
      // Words longer than any catalogue's today, written over the buttons' own.
      await head.evaluate((element) => {
        for (const words of element.querySelectorAll('[data-d~="icon-phone"] span:not([class])'))
          if (words.children.length === 0 && words.textContent !== '')
            words.textContent = 'Değerlendirilebilecek yeni ortak çalışma başlat';
      });
      await atEveryWidth('long words');
    });
});
