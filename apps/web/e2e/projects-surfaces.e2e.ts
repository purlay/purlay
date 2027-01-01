/**
 * The projects' screens against the approved design's colour rules (2026-11-30), as a browser computes them, in the light
 * and the dark theme (midnight takes dark's values for these screens, D-368, and is not checked here):
 *
 * - the page takes a tint, #f2f4f8 in light and #0e0e10 in dark (D-390); what is raised on it (the item's panel, a card) is
 *   white and #1b1b1e;
 * - every word holds AA (4.5:1, 3:1 when large): names, the secondary and tertiary ink, the column labels, the health and
 *   status pills' words on their own tints, and the overdue red on the page, under the pointer and on a chosen row;
 * - what is not a word but must be seen holds 3:1: the focus ring and a checkbox's edge;
 * - and, past the named pairs, every visible text node of the Overview, the List, the Board and the panel is read against
 *   the ground it is drawn on, and the lowest ratio in each theme is reported.
 *
 * `pairs.ts` holds the tokens' numbers; this holds that the screens draw with them.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { itemRow, makeProject, populate, projectReady } from './projects-world';
import { isNarrow, onEngine, shellReady, uniqueName } from './support';

test.use({ ownPeople: { per: 'file' } });

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
/** In light the page is white, as its containers are (D-400): they stand off it by their hairline and shadow. */
const PAGE: Readonly<Record<Theme, string>> = {
  light: 'rgb(255, 255, 255)',
  dark: 'rgb(14, 14, 16)',
};
const RAISED: Readonly<Record<Theme, string>> = {
  light: 'rgb(255, 255, 255)',
  dark: 'rgb(27, 27, 30)',
};
/** The left menu's ground, one navigation family in chat and in Projects (D-437). */
const MENU: Readonly<Record<Theme, string>> = {
  light: 'rgb(243, 245, 250)',
  dark: 'rgb(13, 13, 16)',
};
/** The band a table's column names sit on. */
const HEAD: Readonly<Record<Theme, string>> = {
  light: 'rgb(247, 248, 251)',
  dark: 'rgb(22, 22, 25)',
};
const TEXT = 4.5;
const NON_TEXT = 3;

/** What one word, or one edge, is drawn in, on what, and how far apart the two are. */
interface Read {
  readonly what: string;
  readonly fg: string;
  readonly bg: string;
  readonly ratio: number;
  /** 4.5, or 3 for large text. */
  readonly required: number;
  /** Letters or digits in it: a dash alone is not read as a word. */
  readonly words: boolean;
  /** Drawn in the screen's own column (`main`), not in the rail or the sidebar around it. */
  readonly inMain: boolean;
}

declare global {
  interface Window {
    /** The page's own reading of colours, installed by `installReader`. */
    __contrast?: {
      readonly text: (selector: string, label: string) => Read[];
      readonly edge: (selector: string, property: string, label: string) => Read[];
      readonly scan: () => Read[];
    };
  }
}

/**
 * Teaches the page to read contrast as it is drawn: a colour composited over every ground beneath it (a tint is a
 * translucent colour over the panel, the panel over the page), an element's own opacity and its ancestors' taken in.
 */
const installReader = async (page: Page): Promise<void> => {
  await page.evaluate(
    (lines) => {
      interface Rgba {
        r: number;
        g: number;
        b: number;
        a: number;
      }
      const parse = (value: string): Rgba => {
        const parts = (/rgba?\(([^)]+)\)/.exec(value)?.[1] ?? '0 0 0 0')
          .split(/[\s,/]+/)
          .filter((part) => part !== '')
          .map(Number);
        return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts[3] ?? 1 };
      };
      const over = (top: Rgba, bottom: Rgba): Rgba => ({
        r: top.r * top.a + bottom.r * (1 - top.a),
        g: top.g * top.a + bottom.g * (1 - top.a),
        b: top.b * top.a + bottom.b * (1 - top.a),
        a: 1,
      });
      const text = (colour: Rgba): string =>
        `rgb(${String(Math.round(colour.r))}, ${String(Math.round(colour.g))}, ${String(Math.round(colour.b))})`;
      const luminance = (colour: Rgba): number => {
        const channel = (value: number): number => {
          const c = value / 255;
          return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
      };
      const ratio = (a: Rgba, b: Rgba): number => {
        const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
          number,
          number,
        ];
        return (light + 0.05) / (dark + 0.05);
      };
      /** The ground an element is drawn on: every background from the page down to it, composited. */
      const groundOf = (element: Element): Rgba => {
        const chain: Element[] = [];
        for (let node: Element | null = element; node !== null; node = node.parentElement)
          chain.push(node);
        let ground: Rgba = { r: 255, g: 255, b: 255, a: 1 };
        for (const node of chain.reverse()) {
          const background = parse(getComputedStyle(node).backgroundColor);
          if (background.a > 0) ground = over(background, ground);
        }
        return ground;
      };
      const opacityOf = (element: Element): number => {
        let opacity = 1;
        for (let node: Element | null = element; node !== null; node = node.parentElement)
          opacity *= Number(getComputedStyle(node).opacity);
        return opacity;
      };
      const describe = (element: Element): string => {
        const classes = (element.getAttribute('class') ?? '')
          .split(' ')
          .filter((one) => one !== '');
        return [element.tagName.toLowerCase(), ...classes.slice(0, 3)].join('.');
      };
      const largeText = (style: CSSStyleDeclaration): boolean => {
        const size = Number.parseFloat(style.fontSize);
        return size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      };
      const readText = (element: Element, words: string, label: string): Read | null => {
        const opacity = opacityOf(element);
        if (opacity === 0) return null;
        const style = getComputedStyle(element);
        const ground = groundOf(element);
        const colour = parse(style.color);
        const drawn = over({ ...colour, a: colour.a * opacity }, ground);
        return {
          what: `${label}: “${words.slice(0, 40)}” (${describe(element)})`,
          fg: text(drawn),
          bg: text(ground),
          ratio: ratio(drawn, ground),
          required: largeText(style) ? lines.nonText : lines.text,
          words: /[\p{L}\p{N}]/u.test(words),
          inMain: element.closest('main') !== null,
        };
      };
      window.__contrast = {
        text: (selector: string, label: string): Read[] =>
          [...document.querySelectorAll(selector)]
            .map((element) => readText(element, element.textContent.trim(), label))
            .filter((read): read is Read => read !== null),
        edge: (selector: string, property: string, label: string): Read[] =>
          [...document.querySelectorAll(selector)].map((element) => {
            const ground = groundOf(element.parentElement ?? element);
            const colour = parse(getComputedStyle(element).getPropertyValue(property));
            const drawn = over({ ...colour, a: colour.a * opacityOf(element) }, ground);
            return {
              what: `${label} (${describe(element)})`,
              fg: text(drawn),
              bg: text(ground),
              ratio: ratio(drawn, ground),
              required: lines.nonText,
              words: false,
              inMain: element.closest('main') !== null,
            };
          }),
        // Every text node a person can see: drawn, in the window, not under something else, not a disabled control's.
        scan: (): Read[] => {
          const reads: Read[] = [];
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const words = node.textContent?.trim() ?? '';
            const parent = node.parentElement;
            if (words === '' || parent === null) continue;
            if (parent.closest(':disabled, [aria-disabled="true"], script, style') !== null)
              continue;
            if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
              continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const box = range.getBoundingClientRect();
            // A screen reader's words are a pixel wide, clipped: not seen.
            if (box.width <= 1 || box.height <= 1) continue;
            if (box.bottom <= 0 || box.right <= 0) continue;
            if (box.top >= innerHeight || box.left >= innerWidth) continue;
            const x = Math.min(innerWidth - 1, Math.max(0, box.left + box.width / 2));
            const y = Math.min(innerHeight - 1, Math.max(0, box.top + box.height / 2));
            const hit = document.elementFromPoint(x, y);
            if (hit === null || !(hit === parent || parent.contains(hit) || hit.contains(parent)))
              continue;
            const read = readText(parent, words, 'text');
            if (read !== null) reads.push(read);
          }
          return reads;
        },
      };
    },
    { text: TEXT, nonText: NON_TEXT },
  );
};

const setTheme = async (page: Page, theme: Theme): Promise<void> => {
  await page.evaluate((chosen) => {
    document.documentElement.dataset['theme'] = chosen;
  }, theme);
  // The transition of colours, if any, settled.
  await page.waitForTimeout(250);
};

const backgroundOf = (page: Page, selector: string): Promise<string> =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).backgroundColor);

const read = (page: Page, selector: string, label: string): Promise<Read[]> =>
  page.evaluate(
    ({ selector: wanted, label: named }) => window.__contrast?.text(wanted, named) ?? [],
    { selector, label },
  );

const edges = (page: Page, selector: string, property: string, label: string): Promise<Read[]> =>
  page.evaluate(
    ({ selector: wanted, property: drawn, label: named }) =>
      window.__contrast?.edge(wanted, drawn, named) ?? [],
    { selector, property, label },
  );

/** Every read that falls short of what it needs, said with its colours. */
const shortOf = (reads: readonly Read[]): string[] =>
  reads
    .filter((one) => one.ratio < one.required)
    .map(
      (one) =>
        `${one.what} ${one.fg} on ${one.bg}: ${one.ratio.toFixed(2)} < ${String(one.required)}`,
    );

test.describe('the projects’ screens hold the approved design’s colours', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the colours do not depend on the width');
  });

  test('the page and what is raised on it, the named words and pills, the overdue red, the focus ring and the checkbox @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Renkli depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const { busy } = await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();

    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      // The Overview: its page, its names, its health pills, its column labels.
      // The grouped table: the Overview opens as the dashboard, the table one switch away.
      await page.goto(`/w/${tenant.slug}/projects?view=table`);
      await shellReady(page);
      await expect(page.locator('[data-project-row]', { hasText: name })).toBeVisible();
      await setTheme(page, theme);
      await installReader(page);
      expect(await backgroundOf(page, '.bg-table-page'), say('the page')).toBe(PAGE[theme]);
      const overview = [
        ...(await read(page, '[data-project-name]', 'project name')),
        ...(await read(page, 'thead th', 'column label')),
        ...(await read(page, '[data-project-row] [class*="bg-pill-"]', 'health pill')),
        ...(await read(page, 'main [class*="text-ink-secondary"]', 'secondary ink')),
        ...(await read(page, 'main [class*="text-ink-tertiary"]', 'tertiary ink')),
      ].filter((one) => one.words);
      expect(overview.length, say('the Overview’s words were found')).toBeGreaterThan(5);
      expect(shortOf(overview), say('the Overview')).toEqual([]);

      // The List: its words, its status pills, the overdue red on the page, under the pointer and chosen.
      await page.goto(made.path);
      await projectReady(page, name);
      await setTheme(page, theme);
      await installReader(page);
      expect(await backgroundOf(page, '.bg-table-page'), say('the page')).toBe(PAGE[theme]);
      const list = [
        ...(await read(page, '[data-item-row] span[title]', 'item name')),
        ...(await read(page, 'main [aria-hidden="true"] > div', 'column label')),
        ...(await read(
          page,
          '[data-item-row] button[aria-label^="Status of"] > span',
          'status pill',
        )),
        ...(await read(page, 'main [class*="text-ink-secondary"]', 'secondary ink')),
        ...(await read(page, 'main [class*="text-ink-tertiary"]', 'tertiary ink')),
      ].filter((one) => one.words);
      expect(shortOf(list), say('the List')).toEqual([]);
      const late = itemRow(page, 'Yangın tüpü denetimi');
      // The late row's own red: its due day (the List's other reds, an urgent priority, are another row's).
      await late.evaluate((row) => {
        row.setAttribute('data-probe', 'late');
      });
      const overdue = '[data-probe="late"] [class*="text-pill-red-ink"]';
      const onPage = await read(page, overdue, 'overdue on the page');
      // Its checkbox is drawn at rest, not only under the pointer (owner, after v0.10.0).
      await page.mouse.move(0, 0);
      expect(
        await late.getByRole('checkbox').evaluate((element) => getComputedStyle(element).opacity),
        say('the checkbox shows at rest'),
      ).toBe('1');
      await late.hover();
      const hovered = await read(page, overdue, 'overdue under the pointer');
      // The checkbox's edge, drawn while the row is under the pointer, against the row's ground.
      const box = await edges(
        page,
        '[data-item-row]:hover [role="checkbox"]',
        'border-top-color',
        'checkbox edge under the pointer',
      );
      await late.getByRole('checkbox').click();
      await page.mouse.move(0, 0);
      const chosen = await read(page, overdue, 'overdue on a chosen row');
      const chosenGround = await late
        .locator(':scope > div')
        .evaluate((element) => getComputedStyle(element).backgroundColor);
      for (const [where, found] of [
        ['on the page', onPage],
        ['under the pointer', hovered],
        ['chosen', chosen],
      ] as const) {
        expect(found.length, say(`the overdue red was found ${where}`)).toBeGreaterThan(0);
      }
      expect(chosen[0]?.bg, say('the chosen row is not the page')).not.toBe(onPage[0]?.bg);
      expect(chosenGround, say('the chosen row is drawn chosen')).not.toBe('rgba(0, 0, 0, 0)');
      expect(hovered[0]?.bg, say('the row under the pointer is not the page')).not.toBe(
        onPage[0]?.bg,
      );
      expect(box.length, say('the checkbox was found')).toBeGreaterThan(0);
      // Every checkbox, chosen or not, while anything is chosen: the edge of the ones not chosen.
      const boxes = await edges(
        page,
        '[data-item-row] [role="checkbox"][aria-checked="false"]',
        'border-top-color',
        'checkbox edge',
      );
      expect(
        shortOf([...onPage, ...hovered, ...chosen, ...box, ...boxes]),
        say('the overdue red and the checkbox'),
      ).toEqual([]);
      // The focus ring, on a row reached from the keyboard.
      await page
        .getByRole('main')
        .getByRole('treegrid')
        .locator('[data-stage-row]')
        .first()
        .focus();
      await page.keyboard.press('ArrowDown');
      const ring = await edges(
        page,
        '[data-item-row]:focus-visible',
        'outline-color',
        'focus ring',
      );
      const ringOnPage = await page.evaluate(() => {
        const element = document.activeElement;
        return element === null ? '' : getComputedStyle(element).outlineStyle;
      });
      expect(ringOnPage, say('the focused row draws a ring')).not.toBe('none');
      expect(ring.length, say('the focused row was found')).toBe(1);
      expect(shortOf(ring), say('the focus ring')).toEqual([]);

      // What is raised: the item's panel, and on the Board a card.
      await page.goto(`${made.path}?item=${busy.id}`);
      await expect(page.locator('[data-item-panel]')).toBeVisible();
      await setTheme(page, theme);
      expect(await backgroundOf(page, '[data-item-panel]'), say('the panel')).toBe(RAISED[theme]);
      await page.goto(`${made.path}?view=board`);
      await expect(page.getByRole('listitem', { name: /Raf sistemi kurulumu/ })).toBeVisible();
      await setTheme(page, theme);
      await installReader(page);
      expect(await backgroundOf(page, '[data-board-column] [role="listitem"]'), say('a card')).toBe(
        RAISED[theme],
      );
      const board = [
        // A column's head is its status's tonal band (D-392): its name, its count and what needs an eye are read on it.
        ...(await read(
          page,
          '[data-board-column] header [class*="text-pill-"], [data-board-column] header [class*="text-ink-secondary"]',
          'column head',
        )),
      ].filter((one) => one.words);
      expect(board.length, say('the Board’s column heads were found')).toBeGreaterThan(0);
      // A card reached from the keyboard draws the ring too.
      await page.locator('[data-board-column] [role="listitem"]').first().focus();
      await page.keyboard.press('ArrowRight');
      const cardRing = await edges(
        page,
        '[data-board-column] [role="listitem"]:focus-visible',
        'outline-color',
        'focus ring on a card',
      );
      expect(cardRing.length, say('the focused card was found')).toBe(1);
      expect(
        await page.evaluate(() =>
          document.activeElement === null
            ? ''
            : getComputedStyle(document.activeElement).outlineStyle,
        ),
        say('the focused card draws a ring'),
      ).not.toBe('none');
      expect(shortOf([...board, ...cardRing]), say('the Board')).toEqual([]);
    }
  });

  test('the menu, the table’s frame and its head band each stand on their own ground, the menu on chat’s (D-390, D-437) @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Zemin');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await page.goto(made.path);
      await projectReady(page, name);
      await setTheme(page, theme);
      expect(await backgroundOf(page, '[data-shell="sidebar"]'), say('the projects’ menu')).toBe(
        MENU[theme],
      );
      const frame = await page
        .locator('[data-item-row]')
        .first()
        .evaluate((row) => {
          let at: Element | null = row;
          while (at !== null && !at.classList.contains('overflow-clip')) at = at.parentElement;
          return at === null ? '' : getComputedStyle(at).backgroundColor;
        });
      expect(frame, say('the List’s frame')).toBe(RAISED[theme]);
      expect(await backgroundOf(page, '.bg-table-head'), say('the head band')).toBe(HEAD[theme]);

      // Saved is chat's own place and opens no conversation, so the seeded viewer's unread state is left as it was.
      await page.goto(`/w/${tenant.slug}/saved`);
      await shellReady(page);
      await setTheme(page, theme);
      expect(await backgroundOf(page, '[data-shell="sidebar"]'), say('chat’s sidebar')).toBe(
        MENU[theme],
      );
    }
  });

  test('under forced colours a floating card, a dialog and a toast each keep an edge (#2031) @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the view bar’s form is a desk’s');
    const owner = api('dogancan');
    const name = uniqueName('Kenar');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    // Forced colours drop every shadow: what is drawn by its shadow alone has no edge there.
    await page.emulateMedia({ forcedColors: 'active' });
    const edgeOf = (card: Locator): Promise<string> =>
      card.evaluate((element) => getComputedStyle(element).borderTopWidth);

    await page.getByRole('main').getByRole('button', { name: 'Add view' }).click();
    await page.getByRole('menuitem', { name: 'New view…' }).click();
    const form = page.getByRole('dialog', { name: 'New view' });
    await expect(form).toBeVisible();
    expect(await edgeOf(form)).not.toBe('0px');
    await page.keyboard.press('Escape');
    await expect(form).toHaveCount(0);

    await page.locator('[data-item-row]').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    const toast = page.locator('[data-work-toasts] [data-toast]').first();
    await expect(toast).toBeVisible();
    expect(await edgeOf(toast)).not.toBe('0px');

    await page.goto(`/w/${tenant.slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();
    expect(await edgeOf(dialog)).not.toBe('0px');
  });

  test('under forced colours what is chosen keeps an edge its unchosen neighbour has not (#2031) @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the view bar’s form and the rail are a desk’s');
    const owner = api('dogancan');
    const name = uniqueName('Secili');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    await page.emulateMedia({ forcedColors: 'active' });
    const edgeOf = (control: Locator): Promise<string> =>
      control.evaluate((element) => getComputedStyle(element).outlineStyle);
    const onlyTheChosen = async (chosen: Locator, other: Locator): Promise<void> => {
      expect(await edgeOf(chosen)).not.toBe('none');
      expect(await edgeOf(other)).toBe('none');
    };

    // A segment of a track, and a place in the rail.
    const main = page.getByRole('main');
    await onlyTheChosen(
      main.getByRole('button', { name: 'Comfortable rows' }),
      main.getByRole('button', { name: 'Compact rows' }),
    );
    await onlyTheChosen(
      page.locator('[data-door-current]'),
      page.locator('a').filter({ hasText: 'Chat' }).first(),
    );

    await main.getByRole('button', { name: 'Add view' }).click();
    await page.getByRole('menuitem', { name: 'New view…' }).click();
    const form = page.getByRole('dialog', { name: 'New view' });
    await onlyTheChosen(
      form.getByRole('radio', { name: 'List' }),
      form.getByRole('radio', { name: 'Board' }),
    );
    await onlyTheChosen(
      form.getByRole('radio', { name: /^Only me/ }),
      form.getByRole('radio', { name: /^Everyone/ }),
    );
  });

  test('every visible word of the Overview, the List, the Board and the panel holds AA, in both themes @look', async ({
    page,
    signIn,
    api,
    tenant,
  }, info) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Taranan depo');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const { busy } = await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    const screens = [
      {
        name: 'Overview',
        path: `/w/${tenant.slug}/projects?view=table`,
        ready: '[data-project-row]',
      },
      {
        name: 'Dashboard',
        path: `/w/${tenant.slug}/projects`,
        // The burn-up draws once two weeks have finished work; a fresh world says so instead: the card is the sign.
        ready: '#w-burn',
      },
      { name: 'List', path: made.path, ready: '[data-item-row]' },
      {
        name: 'Board',
        path: `${made.path}?view=board`,
        ready: '[data-board-column] [role="listitem"]',
      },
      {
        name: 'panel',
        path: `${made.path}?item=${busy.id}`,
        ready: '[data-item-panel] [data-sub-item]',
      },
    ];
    const lowest: Record<string, { words: number; ratio: number; what: string }> = {};
    const short: string[] = [];
    for (const theme of THEMES) {
      for (const screen of screens) {
        await page.goto(screen.path);
        await expect(page.locator(screen.ready).first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await setTheme(page, theme);
        await page.mouse.move(0, 0);
        await installReader(page);
        const reads = await page.evaluate(() => window.__contrast?.scan() ?? []);
        const words = reads.filter((one) => one.words);
        expect(words.length, `${theme} ${screen.name}: words were found`).toBeGreaterThan(10);
        const key = `${theme} ${screen.name}`;
        short.push(...shortOf(words).map((line) => `${key}: ${line}`));
        // The screen's own words apart from the rail's and the sidebar's, and a dash alone (not a word, so said and not
        // held to AA) apart from both.
        for (const [part, found] of [
          ['screen', words.filter((one) => one.inMain)],
          ['rail and sidebar', words.filter((one) => !one.inMain)],
          ['marks', reads.filter((one) => !one.words)],
        ] as const) {
          if (found.length === 0) continue;
          const least = found.reduce((min, one) => (one.ratio < min.ratio ? one : min));
          lowest[`${key}, ${part}`] = {
            words: found.length,
            ratio: Number(least.ratio.toFixed(2)),
            what: least.what,
          };
        }
      }
    }
    info.annotations.push({ type: 'lowest contrast', description: JSON.stringify(lowest) });
    process.stdout.write(`projects contrast ${info.project.name} ${JSON.stringify(lowest)}\n`);
    expect(short, 'words under AA').toEqual([]);
  });
});

test.describe('the Overview’s dashboard on paper', () => {
  test('prints every page of its content, not the first screen, and none of the app around it', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the paper is the same at every width');
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Basılan depo'),
      { leadId: tenant.userIds.dogancan },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-burn')).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    // The page's own content runs on, so it is taller than the window it was scrolled in (G0b fix: one page was printed).
    const printed = await page.evaluate(() => ({
      main: document.querySelector('main')?.scrollHeight ?? 0,
      window: window.innerHeight,
      nav: [...document.querySelectorAll('nav')].filter((each) => each.getClientRects().length > 0)
        .length,
    }));
    expect(printed.main).toBeGreaterThan(printed.window);
    expect(printed.nav).toBe(0);
    // The print media above is every engine's; only headless Chromium makes a PDF (`page.pdf`) to count the pages of.
    if (!onEngine(test.info(), 'chromium')) return;
    const pdf = await page.pdf({ format: 'A4' });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages).toBeGreaterThan(1);
  });

  test('on paper no control is printed, the page is light whatever the theme, and the screen comes back as it was', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.skip(isNarrow(page), 'the paper is the same at every width');
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Kâğıt depo'),
      { leadId: tenant.userIds.dogancan },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-burn')).toBeVisible();
    const screenTheme = await page.evaluate(() => document.documentElement.dataset['theme']);
    // The browser fires beforeprint for the menu's Print and its own alike.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    expect(await page.evaluate(() => document.documentElement.dataset['theme'])).toBe('light');
    for (const control of [
      page.getByRole('button', { name: 'See all in the table' }),
      page.getByRole('button', { name: 'Start the weekly review' }),
      page.getByRole('button', { name: 'What each needs' }),
    ])
      await expect(control, 'no app control on paper').toBeHidden();
    // A chart, when drawn, scales inside its card on paper: its view box is its own box.
    const chart = page.locator('#w-burn [data-d~="burn-fig"] svg');
    if ((await chart.count()) > 0) expect(await chart.getAttribute('viewBox')).toMatch(/^0 0 \d/);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    expect(await page.evaluate(() => document.documentElement.dataset['theme'])).toBe(screenTheme);
    await expect(page.getByRole('button', { name: 'See all in the table' })).toBeVisible();
  });
});
