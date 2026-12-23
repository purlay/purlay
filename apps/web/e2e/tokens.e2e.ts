/**
 * The tokens as a browser computes them.
 *
 * Every other test of the vocabulary compiles classes; none runs a cascade. That is how
 * `--radius-md: var(--radius-md)` — a theme key Tailwind writes to `:root` with the token's own
 * name, after the token — went unseen until somebody looked at a screenshot: a custom property
 * that refers to itself is invalid, so every radius, every icon (the SVG's own 24px) and the
 * whole font stack fell back to the browser's. This reads what the page actually has.
 */
import { expect, test } from './fixtures';
import { openNavigation } from './support';

test.describe('the tokens, as computed', () => {
  test.beforeEach(async ({ page, signIn }) => {
    // Bob: a visit marks channels read, and the viewer's unread state is the one other specs read.
    await signIn('bob');
    await page.goto('/');
    // `/` goes on to the workspace and then to a channel, and a navigation closes the overlay:
    // pressing the toggle on the way (measured in 50 of 180 runs, #505) opened a sidebar that the
    // next address shut. Wait for the channel, then open it and see it open.
    await page.waitForURL(/\/w\/[^/]+\/c\//);
    // Below the breakpoint the sidebar is an overlay, so it is opened to be measured.
    const sidebar = page.getByRole('complementary', { name: 'Workspace' });
    await openNavigation(page);
    // A column on a wide window; on a narrow one, inside the overlay the toggle opens.
    await expect(sidebar).toBeVisible();
    await page.waitForSelector('aside svg');
  });

  test('the custom properties hold their values, not an empty cycle @look', async ({ page }) => {
    const values = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const read = (name: string): string => root.getPropertyValue(name).trim();
      return {
        radius: read('--radius-md'),
        pill: read('--radius-pill'),
        icon: read('--size-icon-sm'),
        sans: read('--font-sans'),
        mono: read('--font-mono'),
      };
    });
    expect(values.radius).toBe('8px');
    expect(values.pill).toBe('9999px');
    expect(values.icon).toBe('12px');
    expect(values.sans).toContain('Inter');
    expect(values.mono).toContain('JetBrains Mono');
  });

  test('what the screen is drawn with: Inter and sized icons @look', async ({ page }) => {
    const drawn = await page.evaluate(() => {
      const style = (selector: string): CSSStyleDeclaration | null => {
        const node = document.querySelector(selector);
        return node === null ? null : getComputedStyle(node);
      };
      const icon = style('aside svg');
      const root = getComputedStyle(document.documentElement);
      return {
        body: style('body')?.fontFamily ?? '',
        iconWidth: icon?.width ?? '',
        iconHeight: icon?.height ?? '',
        iconStroke: icon?.strokeWidth ?? '',
        iconClass: document.querySelector('aside svg')?.getAttribute('class') ?? '',
        iconSizes: ['sm', 'compact', 'md', 'lg'].map((size) =>
          root.getPropertyValue(`--size-icon-${size}`).trim(),
        ),
      };
    });
    // The browser's default serif is what a broken font stack looks like.
    expect(drawn.body).toContain('Inter');
    // The icon scale is the tokens' four sizes, read as the page has them: 12 beside a caption, the approved design's small
    // icon (`.i-sm`, the workspace's chevron heading the sidebar) on the scale's 16 as a row's default (D-387 step 5), 20
    // beside a title (UX.md §9).
    expect(drawn.iconSizes).toEqual(['12px', '16px', '16px', '20px']);
    expect(drawn.iconSizes).toContain(drawn.iconWidth);
    // Sized by an icon token, not by a spacing step that happens to measure the same.
    expect(drawn.iconClass).toMatch(/(^|\s)size-icon-(sm|compact|md|lg)(\s|$)/);
    expect(drawn.iconHeight).toBe(drawn.iconWidth);
    expect(drawn.iconStroke).toBe('1.5px');
  });

  test('the faces are really served and loaded, Turkish letters included, and from this origin', async ({
    page,
  }) => {
    const loaded = await page.evaluate(async () => {
      const sans = await document.fonts.load('400 14px "Inter Variable"', 'ğşİıçöüő');
      const bold = await document.fonts.load('600 14px "Inter Variable"', 'Aa');
      const mono = await document.fonts.load('400 13px "JetBrains Mono"', 'ğş0123');
      const origins = performance
        .getEntriesByType('resource')
        .filter((entry) => entry.name.endsWith('.woff2'))
        .map((entry) => new URL(entry.name).origin);
      return {
        sans: sans.length,
        bold: bold.length,
        mono: mono.length,
        extended: performance
          .getEntriesByType('resource')
          .some((entry) => entry.name.endsWith('/fonts/inter-variable-latin-ext.woff2')),
        origins: [...new Set(origins)],
        here: location.origin,
      };
    });
    // `load` resolves to the faces that matched; an empty list is a family that was never declared.
    expect(loaded.sans).toBeGreaterThan(0);
    expect(loaded.bold).toBeGreaterThan(0);
    expect(loaded.mono).toBeGreaterThan(0);
    expect(loaded.origins).toEqual([loaded.here]);
    // ő lives in the Latin Extended file: if it was never fetched, it was drawn by a fallback.
    expect(loaded.extended).toBe(true);
  });

  test('words in Turkish fetch the six letters’ own small file, not the whole of Latin Extended', async ({
    browser,
  }) => {
    // The sign-in, which holds nobody's words but the interface's, in a browser that has fetched nothing yet.
    const context = await browser.newContext({ locale: 'tr-TR' });
    try {
      const page = await context.newPage();
      await page.goto('/sign-in');
      const inter = async (): Promise<string[]> =>
        await page.evaluate(async () => {
          const line = document.createElement('p');
          line.textContent = 'Ğğ İı Şş Çç Öö Üü Ââ Îî Ûû ₺';
          document.body.append(line);
          // Laid out, so the letters' faces are asked for before the page is asked whether they have come.
          line.getBoundingClientRect();
          await document.fonts.ready;
          return performance
            .getEntriesByType('resource')
            .map((entry) => new URL(entry.name).pathname)
            .filter((path) => path.startsWith('/fonts/inter-'))
            .toSorted();
        });
      await expect
        .poll(inter)
        .toEqual(['/fonts/inter-variable-latin.woff2', '/fonts/inter-variable-turkish.woff2']);
    } finally {
      await context.close();
    }
  });
});
