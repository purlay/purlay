/**
 * No edge the screens draw is black (owner, 2026-12-10: "fix the black borders"), in the light, the dark and the midnight
 * theme, as a browser computes it:
 *
 * - an edge given a width and no colour of its own is drawn in the soft separator (`--border-subtle`), not in the text's
 *   colour: Tailwind's preflight sets `border: 0 solid` and leaves the colour to `currentcolor`, the ink;
 * - the Overview's today is outlined in the accent, the dashboard's own colour for today, not in the ink;
 * - and every border, ring and outline at rest on the Overview, the List, the Board and the item's panel is read against
 *   the ground it is drawn on: none is near-black in the light theme, and none is the ink in any.
 *
 * The arithmetic is the tokens' own (`@purlay/tokens/contrast`); the page only says what it drew.
 */
import type { Page } from '@playwright/test';
import type { WorkItem } from '@purlay/types';
import { contrastRatio } from '@purlay/tokens/contrast';
import { expect, test } from './fixtures';
import { addItem, makeProject, populate, projectReady, type MadeProject } from './projects-world';
import { isNarrow, shellReady, uniqueName, wallClock, type ApiClient } from './support';

test.use({ ownPeople: { others: ['alice', 'bob', 'carol'], per: 'file' } });

const THEMES = ['light', 'dark', 'midnight'] as const;
type Theme = (typeof THEMES)[number];

/**
 * Near-black: a relative luminance under 0.08, which is a contrast under 2.6:1 against black ((0.08 + 0.05) / 0.05).
 * The light theme's separators and control edges sit far above it; the ink (#18181b) sits at 1.2.
 */
const NEAR_BLACK = 2.6;

/** One edge as the page drew it: its colour over the ground beneath it, and the ink of the theme it was read in. */
interface Edge {
  readonly what: string;
  /** `#rrggbb`, composited over the ground. */
  readonly drawn: string;
  /** The theme's ink, `#rrggbb`. */
  readonly ink: string;
}

const setTheme = async (page: Page, theme: Theme): Promise<void> => {
  await page.evaluate((chosen) => {
    document.documentElement.dataset['theme'] = chosen;
  }, theme);
  // The transition of colours, if any, settled.
  await page.waitForTimeout(250);
};

/**
 * Every edge drawn inside `scope`: each border side with a width and a style, an outline at rest (a focused element's
 * ring is the focus ring's, held elsewhere), and each ring of a box shadow (no blur: an outline drawn as a shadow).
 * A colour is composited over every background beneath its element, so a translucent edge is read as it lands.
 */
const edgesIn = (page: Page, scope: string): Promise<Edge[]> =>
  page.evaluate((selector) => {
    interface Rgba {
      r: number;
      g: number;
      b: number;
      a: number;
    }
    // A colour in any other notation (oklch, display-p3) throws: an edge left unread would pass unseen.
    const parse = (value: string): Rgba => {
      const srgb = /color\(srgb ([^)]+)\)/.exec(value);
      if (srgb !== null) {
        const [r = 0, g = 0, b = 0, a = 1] = (srgb[1] ?? '')
          .split(/[\s/]+/)
          .filter((part) => part !== '')
          .map(Number);
        return { r: r * 255, g: g * 255, b: b * 255, a };
      }
      const rgb = /rgba?\(([^)]+)\)/.exec(value);
      if (rgb === null)
        throw new Error(`the colour ${value} is in a notation this test does not read`);
      const [r = 0, g = 0, b = 0, a = 1] = (rgb[1] ?? '')
        .split(/[\s,/]+/)
        .filter((part) => part !== '')
        .map(Number);
      return { r, g, b, a };
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => ({
      r: top.r * top.a + bottom.r * (1 - top.a),
      g: top.g * top.a + bottom.g * (1 - top.a),
      b: top.b * top.a + bottom.b * (1 - top.a),
      a: 1,
    });
    const hex = (colour: Rgba): string =>
      `#${[colour.r, colour.g, colour.b]
        .map((channel) => Math.round(channel).toString(16).padStart(2, '0'))
        .join('')}`;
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
    const describe = (element: Element): string => {
      const named =
        element.getAttribute('aria-label') ?? element.getAttribute('data-d') ?? element.id;
      const classes = (element.getAttribute('class') ?? '').split(' ').slice(0, 4).join('.');
      return `${element.tagName.toLowerCase()}${named === '' ? '' : `[${named.slice(0, 40)}]`}.${classes}`;
    };
    const ink = hex(parse(getComputedStyle(document.body).color));
    const found: { what: string; drawn: string; ink: string }[] = [];
    for (const element of document.querySelectorAll(`${selector}, ${selector} *`)) {
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const box = element.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const style = getComputedStyle(element);
      const colours: { where: string; value: string }[] = [];
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
        const borderStyle = style.getPropertyValue(`border-${side.toLowerCase()}-style`);
        const width = Number.parseFloat(
          style.getPropertyValue(`border-${side.toLowerCase()}-width`),
        );
        if (width > 0 && borderStyle !== 'none' && borderStyle !== 'hidden')
          colours.push({
            where: `border-${side.toLowerCase()}`,
            value: style.getPropertyValue(`border-${side.toLowerCase()}-color`),
          });
      }
      if (
        element !== document.activeElement &&
        style.outlineStyle !== 'none' &&
        Number.parseFloat(style.outlineWidth) > 0
      )
        colours.push({ where: 'outline', value: style.outlineColor });
      if (style.boxShadow !== 'none')
        for (const part of style.boxShadow.split(/,(?![^(]*\))/)) {
          const ring =
            /((?:rgba?|color)\([^)]+\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/.exec(
              part,
            );
          if (ring !== null && Number(ring[4]) === 0 && Number(ring[5]) > 0)
            colours.push({ where: 'ring', value: ring[1] ?? '' });
        }
      if (colours.length === 0) continue;
      const ground = groundOf(element.parentElement ?? element);
      for (const { where, value } of colours) {
        const colour = parse(value);
        if (colour.a === 0) continue;
        found.push({
          what: `${where} of ${describe(element)}`,
          drawn: hex(over(colour, ground)),
          ink,
        });
      }
    }
    return found;
  }, scope);

/** What is black about these edges: near-black in the light theme, the ink in any. */
const blackOf = (theme: Theme, edges: readonly Edge[]): string[] =>
  edges
    .filter(
      (edge) =>
        edge.drawn === edge.ink ||
        (theme === 'light' && contrastRatio(edge.drawn, '#000000') < NEAR_BLACK),
    )
    .map((edge) => `${edge.what}: ${edge.drawn} (ink ${edge.ink})`);

/** The days ahead an item falls due on, so the Overview's due heat is drawn (it says "nothing is due" otherwise). */
const DUE_IN_DAYS = 3;
const DAY_MS = 86_400_000;

/** A project with something in each state, and an item due in a few days. */
const world = async (
  owner: ApiClient,
  tenant: {
    readonly workspaceId: string;
    readonly slug: string;
    readonly userIds: { readonly dogancan: string };
  },
): Promise<{ readonly made: MadeProject; readonly name: string; readonly busy: WorkItem }> => {
  const name = uniqueName('Kenar deposu');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    leadId: tenant.userIds.dogancan,
  });
  const { busy } = await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf ölçüsü — Çorlu', {
    dueOn: new Date(wallClock().getTime() + DUE_IN_DAYS * DAY_MS).toISOString().slice(0, 10),
  });
  return { made, name, busy };
};

/** A conversation's every kind of content: a link, code inline and in a block, a quote, a table, a rule, a list. */
const rich = (mentioned: string): readonly [string, ...string[]] => [
  'Plain words with a **bold** claim, then a link: https://example.com/a/path.',
  `Inline \`code\`, a mention of @${mentioned}, and a block:\n\`\`\`ts\nconst yanıt: number = 42;\n\`\`\``,
  '> quoted from the runbook\n\n- one\n- two',
  '| Depo | Durum |\n| --- | --- |\n| Gebze | açık |\n| Iğdır | kapalı |',
  'above the rule\n\n---\n\nbelow the rule',
];

test.describe('no edge the screens draw is black', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the colours do not depend on the width');
  });

  test('an edge given no colour of its own is the soft separator, and today on the Overview is outlined in the accent @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    await world(api('dogancan'), tenant);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects`);
    await shellReady(page);
    const today = page.locator('[data-d~="hc"][data-d~="today"]');
    await expect(today).toBeVisible();
    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      const read = await page.evaluate(() => {
        const probe = (className: string): HTMLElement => {
          const element = document.createElement('div');
          element.className = className;
          document.body.append(element);
          return element;
        };
        const bare = probe('border-hairline');
        const subtle = probe('border-hairline border-border-subtle');
        const accent = probe('border-hairline border-accent');
        const read = {
          bare: getComputedStyle(bare).borderTopColor,
          text: getComputedStyle(bare).color,
          subtle: getComputedStyle(subtle).borderTopColor,
          accent: getComputedStyle(accent).borderTopColor,
          ink: getComputedStyle(document.body).color,
        };
        for (const element of [bare, subtle, accent]) element.remove();
        return read;
      });
      expect(read.bare, say('a bare edge is not the text colour')).not.toBe(read.text);
      expect(read.bare, say('a bare edge is the soft separator')).toBe(read.subtle);
      const shadow = await today.evaluate((cell) => getComputedStyle(cell).boxShadow);
      expect(shadow, say('today is not outlined in the ink')).not.toContain(read.ink);
      expect(shadow, say('today is outlined in the accent')).toContain(read.accent);
    }
  });

  test('the Overview, the List, the Board and the panel draw no black edge @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(120_000);
    const { made, name, busy } = await world(api('dogancan'), tenant);
    await signIn();
    const screens = [
      {
        name: 'the Overview',
        path: `/w/${tenant.slug}/projects`,
        ready: page.locator('[data-d~="hc"][data-d~="today"]'),
        scope: 'main',
      },
      {
        name: 'the List',
        path: made.path,
        ready: page.locator('[data-item-row]').first(),
        scope: 'main',
      },
      {
        name: 'the Board',
        path: `${made.path}?view=board`,
        ready: page.locator('[data-board-column] [role="listitem"]').first(),
        scope: 'main',
      },
      {
        name: 'the item’s panel',
        path: `${made.path}?item=${busy.id}`,
        ready: page.locator('[data-item-panel]'),
        scope: '[data-item-panel]',
      },
    ] as const;
    for (const screen of screens) {
      await page.goto(screen.path);
      if (screen.name === 'the List') await projectReady(page, name);
      await expect(screen.ready).toBeVisible();
      await page.mouse.move(0, 0);
      for (const theme of THEMES) {
        await setTheme(page, theme);
        const edges = await edgesIn(page, screen.scope);
        expect(edges.length, `${theme}: ${screen.name}’s edges were found`).toBeGreaterThan(3);
        expect(blackOf(theme, edges), `${theme}: ${screen.name}`).toEqual([]);
      }
    }
  });

  test('a conversation with every kind of content, reactions and an open thread draws no black edge @look', async ({
    page,
    signIn,
    room,
    api,
    tenant,
  }) => {
    await page.route('**/api/messages/*/link-preview', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
    });
    const made = await room({ members: ['dogancan', 'alice', 'bob'] });
    const [opening, ...rest] = rich(tenant.usernames.alice);
    const first = await api('alice').say(made.id, opening);
    for (const text of rest) await api('bob').say(made.id, text);
    await api('bob').react(first.id, '🚀');
    await api('alice').say(made.id, 'a first answer', { parentId: first.id });
    await signIn();
    await page.goto(`${made.path}?thread=${first.id}`);
    await shellReady(page);
    await expect(page.locator(`[data-thread-root="${first.id}"]`)).toBeVisible();
    await expect(page.locator('[data-message-row] table').first()).toBeVisible();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await page.mouse.move(0, 0);
    for (const theme of THEMES) {
      await setTheme(page, theme);
      const edges = await edgesIn(page, 'body');
      expect(edges.length, `${theme}: the conversation's edges were found`).toBeGreaterThan(3);
      expect(blackOf(theme, edges), `${theme}: the conversation`).toEqual([]);
    }
  });
});
