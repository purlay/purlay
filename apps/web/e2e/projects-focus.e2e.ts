/**
 * Projects' focus (owner, 2026-12-01; `UX.md` §7), as a browser computes it, in the light and the dark theme:
 *
 * - a button reached from the keyboard draws a crisp solid 2px outline sitting on it (no gap) and adds no shadow, and a
 *   button pressed with the mouse draws none (a menu item draws it inward, and none under the mouse);
 * - a place to type draws no outline at all: its border turns the focus colour and an inset of one more pixel thickens it,
 *   a shadow with no blur and no spread outward;
 * - both hold 3:1 against the ground they are drawn on;
 * - a filled button (the primary) takes its outline on it too, with no gap (owner, 2026-12-03), and the toolbar's buttons,
 *   its primary too, are the toolbar's height; a target drawn smaller than 24 takes a press of at least 24 (polish v5.2);
 * - a date field's calendar button, reached from the keyboard, is said by the field's own edge, not by the browser's ring; and
 *   the List's View options, a phone's 40px button, is not drawn at a desk (G0a).
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test, type Newcomer } from './fixtures';
import { movesVisibly, recordMotion, startedMotion } from './motion';
import {
  addItem,
  deliveriesWorld,
  pinToday,
  itemRow,
  makeProject,
  populate,
  projectReady,
  saveViews,
} from './projects-world';
import { isNarrow, shellReady, uniqueName, wallClock } from './support';

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
const NON_TEXT = 3;

const setTheme = async (page: Page, theme: Theme): Promise<void> => {
  await page.evaluate((chosen) => {
    document.documentElement.dataset['theme'] = chosen;
  }, theme);
  await page.waitForTimeout(250);
};

interface Drawn {
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  readonly outlineOffset: string;
  readonly outlineColor: string;
  readonly boxShadow: string;
  readonly borderColor: string;
  readonly ground: string;
}

/** What the focused element draws, and the first opaque ground behind it. */
const drawnByFocused = (page: Page): Promise<Drawn | null> =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) return null;
    const style = getComputedStyle(element);
    let ground = 'rgb(255, 255, 255)';
    for (let at: Element | null = element.parentElement; at !== null; at = at.parentElement) {
      const fill = getComputedStyle(at).backgroundColor;
      if (fill !== 'transparent' && !fill.startsWith('rgba(0, 0, 0, 0)')) {
        ground = fill;
        break;
      }
    }
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineOffset: style.outlineOffset,
      outlineColor: style.outlineColor,
      boxShadow: style.boxShadow,
      borderColor: style.borderTopColor,
      ground,
    };
  });

const channels = (colour: string): readonly number[] => {
  const found = /rgba?\(([^)]+)\)/.exec(colour);
  if (found === null) throw new Error(`not a colour: ${colour}`);
  return (found[1] ?? '').split(',').map((part) => Number.parseFloat(part));
};
const luminance = (colour: string): number => {
  const [r = 0, g = 0, b = 0] = channels(colour).map((value) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (one: string, two: string): number => {
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

/**
 * Every drawn layer of a computed `box-shadow`: inset or not, and its four lengths. A token shadow writes Tailwind's ring
 * layers beside its own (D-419); one that is unused computes as a transparent `0 0 0 0` and draws nothing, so it is left out.
 */
const shadowLayers = (shadow: string): readonly { inset: boolean; lengths: readonly number[] }[] =>
  shadow === 'none'
    ? []
    : shadow
        .split(/,(?![^(]*\))/)
        .filter((layer) => !/^\s*rgba\(0, 0, 0, 0\) 0px 0px 0px 0px\s*$/.test(layer))
        .map((layer) => ({
          inset: layer.includes('inset'),
          lengths: [...layer.replace(/rgba?\([^)]*\)/, '').matchAll(/(-?[\d.]+)px/g)].map((match) =>
            Number.parseFloat(match[1] ?? '0'),
          ),
        }));

const RING_SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
] as const;
/** Boxes are fractional: a ring is cut when a clipping edge takes more than this off it. */
const CUT_SLACK = 0.5;
/** More stops than any Overview screen has: a walk ends where it began, this only bounds a walk that never does. */
const MOST_STOPS = 200;

/**
 * A workspace of the test's own, as the Overview is drawn for a team: a staged project with work and dates, and stage-less
 * projects with long Turkish names, so Stage progress lists them and Needs attention has its "Start with" lines.
 */
const overviewWorld = async (
  newcomer: (label: string) => Promise<Newcomer>,
): Promise<Newcomer & { readonly slug: string; readonly workspaceId: string }> => {
  const person = await newcomer('rings');
  const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
    name: 'Halka Atölyesi',
    slug: `halka-${crypto.randomUUID().slice(0, 8)}`,
  });
  const made = await makeProject(person.api, workspace, 'Depo açılışı — İzmir', {
    leadId: person.userId,
  });
  await populate(person.api, workspace.id, made, person.userId);
  for (const name of ['Ofis taşıma', 'Çağrı merkezi yazılımının yenilenmesi ve eğitimi'])
    await makeProject(person.api, workspace, name, {
      templateId: 'simple-list',
      leadId: person.userId,
    });
  return { ...person, slug: workspace.slug, workspaceId: workspace.id };
};

/**
 * Tabs through the page from its start until the focus comes back to where it began, and names every stop whose keyboard ring
 * a box cuts: the ring is the focused box grown by its outline (width plus offset, nothing when drawn inward), and a box cuts
 * it when it clips its overflow (or paints only inside itself) and an edge of the ring lies past its padding edge, or past the
 * window's. Only boxes the focused element is laid out in can clip it: an absolutely placed element escapes every static
 * box up to its containing block, a fixed one every box up to a transformed one.
 */
const ringWalk = async (
  page: Page,
  where: string,
  most = MOST_STOPS,
): Promise<{ readonly cut: string[]; readonly unscrolled: string[] }> => {
  await page.evaluate(() => {
    // Where the walk begins is where it ends: a dialog opens with its first control focused.
    const seen = new WeakSet<Element>();
    if (document.activeElement !== null && document.activeElement !== document.body)
      seen.add(document.activeElement);
    Reflect.set(window, '__ringSeen', seen);
  });
  const cut: string[] = [];
  const unscrolled: string[] = [];
  for (let stop = 0; stop < most; stop++) {
    await page.keyboard.press('Tab');
    const found = await page.evaluate(async (slack) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const seen = Reflect.get(window, '__ringSeen') as WeakSet<Element>;
      const element = document.activeElement;
      if (!(element instanceof HTMLElement) || element === document.body) return { again: false };
      if (seen.has(element)) return { again: true };
      seen.add(element);
      // A control drawn by its frame (a radio hidden in its tile, `:has(input:focus-visible)`): the frame carries the ring.
      let ringed: HTMLElement | null = element;
      if (getComputedStyle(element).opacity === '0') {
        ringed = element.parentElement;
        while (ringed !== null && getComputedStyle(ringed).outlineStyle === 'none')
          ringed = ringed.parentElement;
      }
      if (ringed === null) return { again: false };
      const style = getComputedStyle(ringed);
      const box = ringed.getBoundingClientRect();
      // Nothing drawn, or a box kept off the screen for a reader (a skip link at rest).
      if (style.outlineStyle === 'none' || box.width <= 1 || box.height <= 1)
        return { again: false };
      const reach = Math.max(
        0,
        Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset),
      );
      const ring = {
        left: box.left - reach,
        top: box.top - reach,
        right: box.right + reach,
        bottom: box.bottom + reach,
      };
      const name = (each: Element): string =>
        `${each.tagName.toLowerCase()}${each instanceof HTMLElement && each.dataset['d'] !== undefined ? `[${each.dataset['d']}]` : ''}${typeof each.className === 'string' && each.className !== '' ? `.${each.className.split(' ').slice(0, 3).join('.')}` : ''}`;
      const label = `${name(ringed)} “${(element.getAttribute('aria-label') ?? ringed.textContent).trim().slice(0, 32)}”`;
      const cuts: string[] = [];
      const outside: string[] = [];
      const against = (
        edge: { left: number; top: number; right: number; bottom: number },
        by: string,
        axes: { x: boolean; y: boolean },
      ): void => {
        const past = (drawn: typeof ring): string[] =>
          Object.entries({
            left: axes.x ? edge.left - drawn.left : 0,
            right: axes.x ? drawn.right - edge.right : 0,
            top: axes.y ? edge.top - drawn.top : 0,
            bottom: axes.y ? drawn.bottom - edge.bottom : 0,
          })
            .filter(([, amount]) => amount > slack)
            .map(([side, amount]) => `${side} ${amount.toFixed(1)}`);
        // The control itself past the edge is not a ring with too little room: the focus left it out of view.
        const control = past({
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom,
        });
        if (control.length > 0) outside.push(`${control.join(', ')} by ${by}`);
        else {
          const sides = past(ring);
          if (sides.length > 0) cuts.push(`${sides.join(', ')} by ${by}`);
        }
      };
      let escape =
        style.position === 'absolute' || style.position === 'fixed' ? style.position : '';
      for (
        let at = ringed.parentElement;
        at !== null && at !== document.body && at !== document.documentElement;
        at = at.parentElement
      ) {
        const own = getComputedStyle(at);
        const holdsFixed = own.transform !== 'none' || own.filter !== 'none';
        if (escape === 'fixed' && !holdsFixed) continue;
        if (escape === 'absolute' && own.position === 'static' && !holdsFixed) continue;
        escape = own.position === 'absolute' || own.position === 'fixed' ? own.position : '';
        const paints = /paint|strict|content/.test(own.contain);
        const axes = {
          x: paints || own.overflowX !== 'visible',
          y: paints || own.overflowY !== 'visible',
        };
        if (!axes.x && !axes.y) continue;
        const frame = at.getBoundingClientRect();
        const left = frame.left + at.clientLeft;
        const top = frame.top + at.clientTop;
        against(
          { left, top, right: left + at.clientWidth, bottom: top + at.clientHeight },
          name(at),
          axes,
        );
      }
      against(
        {
          left: 0,
          top: 0,
          right: document.documentElement.clientWidth,
          bottom: document.documentElement.clientHeight,
        },
        'the window',
        { x: true, y: true },
      );
      return {
        again: false,
        cut: cuts.length === 0 ? null : `${label}: ${cuts.join('; ')}`,
        outside: outside.length === 0 ? null : `${label}: ${outside.join('; ')}`,
      };
    }, CUT_SLACK);
    if (found.again) break;
    if (found.cut !== undefined && found.cut !== null) cut.push(`${where}: ${found.cut}`);
    if (found.outside !== undefined && found.outside !== null)
      unscrolled.push(`${where}: ${found.outside}`);
  }
  return { cut, unscrolled };
};

test.describe('projects focus', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the focus does not depend on the width');
  });

  test('keyboard focus is a crisp outline, a click draws none, and a field thickens its own border', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const name = uniqueName('Odak deposu');
    const made = await makeProject(
      api('dogancan'),
      { id: tenant.workspaceId, slug: tenant.slug },
      name,
      { leadId: tenant.userIds.dogancan },
    );
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);

    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      // A pressed control of the page: the views bar's tab, drawn at every width (D-379).
      const tab = page
        .getByRole('main')
        .getByRole('navigation', { name: 'Views' })
        .getByRole('link')
        .first();

      // From the keyboard: the outline, crisp, outside, no glow.
      await page.keyboard.press('Escape');
      await tab.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(300);
      const keyed = await drawnByFocused(page);
      expect(keyed, say('a tab took the keyboard’s focus')).not.toBeNull();
      if (keyed === null) return;
      expect(keyed.outlineStyle, say('the tab’s outline')).toBe('solid');
      expect(keyed.outlineWidth, say('the outline’s width')).toBe('2px');
      expect(keyed.outlineOffset, say('the outline sits on the tab, with no gap')).toBe('0px');
      expect(
        ratio(keyed.outlineColor, keyed.ground),
        say('the outline against its ground'),
      ).toBeGreaterThanOrEqual(NON_TEXT);

      // With the mouse: nothing.
      await tab.click();
      const clicked = await drawnByFocused(page);
      expect(clicked?.outlineStyle, say('no outline after a click')).toBe('none');
      // The keyboard's focus adds no shadow: the tab draws the same one (its chosen state's) either way.
      expect(keyed.boxShadow, say('no glow beside the outline')).toBe(clicked?.boxShadow);

      // A place to type: no outline, its own border in the focus colour, one more pixel inside, no blur.
      const search = page.getByRole('main').getByRole('searchbox').first();
      await search.click();
      // The border's colour and the inset ease in over the hover duration.
      await page.waitForTimeout(300);
      const field = await drawnByFocused(page);
      expect(field, say('the search took the focus')).not.toBeNull();
      if (field === null) return;
      expect(field.outlineStyle, say('no outline on a field')).toBe('none');
      const layers = shadowLayers(field.boxShadow);
      expect(layers.length, say('the field’s focus edge')).toBeGreaterThan(0);
      for (const layer of layers) {
        expect(layer.inset, say('the edge is drawn inside')).toBe(true);
        const [x = 0, y = 0, blur = 0, spread = 0] = layer.lengths;
        expect([x, y, blur], say('no offset and no blur')).toEqual([0, 0, 0]);
        expect(spread, say('one pixel more')).toBe(1);
      }
      expect(field.borderColor, say('the border is the focus colour')).toBe(field.outlineColor);
      expect(
        ratio(field.borderColor, field.ground),
        say('the focused border against its ground'),
      ).toBeGreaterThanOrEqual(NON_TEXT);
      await page.keyboard.press('Escape');
      await page.locator('body').click({ position: { x: 1, y: 1 } });
    }
  });

  test('a secondary’s outline sits on it and a filled primary’s too, with no gap; the toolbar is one height; a small target takes a full press', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const name = uniqueName('Odak hizası');
    const made = await makeProject(
      api('dogancan'),
      { id: tenant.workspaceId, slug: tenant.slug },
      name,
      { leadId: tenant.userIds.dogancan },
    );
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);
    // A staged project holds its stages, so its toolbar offers every control and its one New item.
    const main = page.getByRole('main');
    const search = main.getByRole('searchbox').first();
    const filter = main.getByRole('button', { name: /^Filter/ });
    const newItem = main.getByRole('button', { name: 'New item' });
    await expect(filter).toBeVisible();
    await expect(newItem).toHaveCount(1);

    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      for (const [button, offset, what] of [
        [filter, '0px', 'Filter, a secondary'],
        [newItem, '0px', 'New item, the primary'],
      ] as const) {
        await search.focus();
        await button.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const drawn = await drawnByFocused(page);
        expect(drawn?.outlineStyle, say(`${what}: its outline`)).toBe('solid');
        expect(drawn?.outlineOffset, say(`${what}: its gap`)).toBe(offset);
        expect((await button.boundingBox())?.height, say(`${what}: the toolbar’s height`)).toBe(32);
      }
    }

    // The crumb's link is 20 tall as words; its press reaches 4 above and below it.
    const crumb = main.getByRole('navigation').getByRole('link').first();
    const reach = await crumb.evaluate((link) => {
      const after = getComputedStyle(link, '::after');
      return {
        height: link.getBoundingClientRect().height,
        top: Number.parseFloat(after.top),
        bottom: Number.parseFloat(after.bottom),
        position: after.position,
      };
    });
    expect(reach.position).toBe('absolute');
    expect(reach.height - reach.top - reach.bottom).toBeGreaterThanOrEqual(24);
  });

  test('in the item panel a button reached by the keyboard takes the outline on it, and a sub-item row draws it inward', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const owner = api('dogancan');
    const name = uniqueName('Odak paneli');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('Staged delivery made no stage');
    const task = await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı', {
      parentId: plan.id,
    });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Vida sayımı', { parentId: task.id });
    await addItem(owner, tenant.workspaceId, made.detail.id, 'Dübel sayımı', { parentId: task.id });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);
    await itemRow(page, 'Raf montajı').getByText('Raf montajı', { exact: true }).click();
    const panel = page.locator('[data-item-panel]');
    const close = panel.getByRole('button', { name: 'Close' });
    const more = panel.getByRole('button', { name: 'More', exact: true });
    const subItems = panel.locator('[data-sub-item]');
    await expect(close).toBeVisible();
    await expect(subItems).toHaveCount(2);

    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      // Back from Close past the item's ↑ and ↓ (one of them disabled at an end of the List) to More.
      await close.focus();
      for (let stop = 0; stop < 3; stop++) {
        await page.keyboard.press('Shift+Tab');
        if (await more.evaluate((button) => button === document.activeElement)) break;
      }
      await expect(more, say('the keyboard reached the panel’s More')).toBeFocused();
      const drawn = await drawnByFocused(page);
      expect(drawn?.outlineStyle, say('its outline')).toBe('solid');
      expect(drawn?.outlineOffset, say('the outline sits on it, with no gap')).toBe('0px');

      // Sub-items are rows packed edge to edge: outside, the line would land on the next one.
      await subItems.first().focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(subItems.first(), say('the keyboard reached the first sub-item')).toBeFocused();
      const row = await drawnByFocused(page);
      expect(row?.outlineStyle, say('the sub-item row’s outline')).toBe('solid');
      expect(row?.outlineOffset, say('the outline is drawn inside the row')).toBe('-2px');
    }
  });

  test('on a phone a Board column’s Add item is a finger’s 40, as every button there is', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const name = uniqueName('Odak panosu');
    const made = await makeProject(
      api('dogancan'),
      { id: tenant.workspaceId, slug: tenant.slug },
      name,
      { leadId: tenant.userIds.dogancan },
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);
    const main = page.getByRole('main');
    await main
      .getByRole('navigation', { name: 'Views' })
      .getByRole('link', { name: 'Board', exact: true })
      .click();
    const add = main.getByRole('button', { name: 'Add item', exact: true }).first();
    await expect(add).toBeVisible();
    expect((await add.boundingBox())?.height).toBeGreaterThanOrEqual(40);
  });

  test('a menu item reached by the keyboard draws the outline inside it, and one under the mouse draws none', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const name = uniqueName('Odak menüsü');
    const made = await makeProject(
      api('dogancan'),
      { id: tenant.workspaceId, slug: tenant.slug },
      name,
      { leadId: tenant.userIds.dogancan },
    );
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);
    const actions = page.getByRole('main').getByRole('button', { name: 'Project actions' });
    const menu = page.getByRole('menu');

    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);

      // From the keyboard: the hover tint alone barely shows on the card, so the item carries the outline, 2px inward.
      await actions.focus();
      await page.keyboard.press('Enter');
      await expect(menu).toBeVisible();
      await page.keyboard.press('ArrowDown');
      const keyed = await drawnByFocused(page);
      expect(keyed, say('an item took the keyboard’s focus')).not.toBeNull();
      if (keyed === null) return;
      expect(keyed.outlineStyle, say('the item’s outline')).toBe('solid');
      expect(keyed.outlineWidth, say('the outline’s width')).toBe('2px');
      expect(keyed.outlineOffset, say('the outline is drawn inside the item')).toBe('-2px');
      expect(
        ratio(keyed.outlineColor, keyed.ground),
        say('the outline against the menu’s card'),
      ).toBeGreaterThanOrEqual(NON_TEXT);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();

      // With the mouse: the item under it is focused too, and draws nothing.
      await actions.click();
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitem').last().hover();
      const pointed = await drawnByFocused(page);
      expect(pointed?.outlineStyle, say('no outline under the mouse')).toBe('none');
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    }
  });

  test('the List’s View options is a phone’s alone: none at a desk, a finger’s 40 on a phone (G0a)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const name = uniqueName('Görünüm');
    const made = await makeProject(
      api('dogancan'),
      { id: tenant.workspaceId, slug: tenant.slug },
      name,
      { leadId: tenant.userIds.dogancan },
    );
    // Staged delivery makes its five stages: the List has rows, so its tools are drawn.
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    await projectReady(page, name);
    const options = page
      .getByRole('main')
      .getByRole('button', { name: 'Display options', exact: true });
    await expect(options).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(options).toBeVisible();
    const box = await options.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(40);
    expect(box?.height).toBeGreaterThanOrEqual(40);
  });

  test('on the Overview no keyboard ring is cut by a box that clips it, at 1440, 1280 and 390, light and dark', async ({
    newcomer,
  }) => {
    test.setTimeout(300_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await page.goto(`/w/${own.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    const cut: string[] = [];
    const unscrolled: string[] = [];
    for (const size of RING_SIZES)
      for (const theme of THEMES) {
        await page.setViewportSize(size);
        await setTheme(page, theme);
        const where = `${theme}, ${String(size.width)}`;
        const dashboard = await ringWalk(page, `dashboard, ${where}`);
        cut.push(...dashboard.cut);
        unscrolled.push(...dashboard.unscrolled);

        // The export dialog: its tiles, its columns and its preview, which scrolls inside the dialog's body.
        await page.evaluate(() => {
          (document.activeElement as HTMLElement | null)?.blur();
        });
        await page.getByRole('main').getByRole('button', { name: 'Export' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        const exported = await ringWalk(page, `export dialog, ${where}`, 60);
        cut.push(...exported.cut);
        unscrolled.push(...exported.unscrolled);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      }
    expect(cut, 'every ring is drawn whole').toEqual([]);
    // A control the focus leaves partly out of view is a scroll the focus did not make, not a ring short of room: named here,
    // held by the phone filter bar's own test below.
    test.info().annotations.push({ type: 'left out of view', description: unscrolled.join('\n') });
  });

  test('in the sheet of the week’s changes no keyboard ring is cut, at 1440 and 390, light and dark (D-375)', async ({
    newcomer,
  }) => {
    test.setTimeout(120_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    // A week of eight recorded lines, so the card shows four and offers the sheet: the server's own week is too young for it.
    const today = await pinToday(page);
    await page.goto(`/w/${own.slug}/projects?view=table`);
    await page.route('**/project-events?*', async (route) => {
      const real = (await (await route.fetch()).json()) as { projects: { id: string }[] };
      const overview = (await (
        await page.request.get(`/api/workspaces/${own.workspaceId}/project-overview?today=${today}`)
      ).json()) as { rows: { projectId: string; name: string }[] };
      const projects = overview.rows.slice(0, 2).map((row) => ({
        id: row.projectId,
        name: row.name,
        key: 'WK',
        leadId: null,
        templateName: null,
        archived: false,
      }));
      await route.fulfill({
        json: {
          ...real,
          recordedSince: '2026-01-01T00:00:00.000Z',
          projects,
          people: [],
          nextCursor: null,
          events: Array.from({ length: 8 }, (_, index) => ({
            id: `0199155c-e${String(900 - index).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
            projectId: projects[index % projects.length]?.id ?? '',
            occurredAt: `${today}T0${String(index)}:05:00.000Z`,
            kind: 'health_changed',
            fromHealth: index % 2 === 0 ? 'on_track' : 'at_risk',
            toHealth: index % 2 === 0 ? 'at_risk' : 'on_track',
            cause: index % 2 === 0 ? 'project_window' : 'due_moved',
            subject: null,
            fromDate: null,
            toDate: null,
            actorId: null,
          })),
        },
      });
    });
    await page.goto(`/w/${own.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-week')).toBeVisible();
    const cut: string[] = [];
    for (const size of [RING_SIZES[0], RING_SIZES.at(-1)])
      for (const theme of THEMES) {
        if (size === undefined) continue;
        await page.setViewportSize(size);
        await setTheme(page, theme);
        const more = page
          .locator('#w-week')
          .getByRole('button', { name: /^Show all \d+ changes$/ });
        await more.click();
        const sheet = page.locator('[aria-labelledby="changes-title"]');
        await expect(sheet).toHaveAttribute('aria-hidden', 'false');
        cut.push(
          ...(await ringWalk(page, `changes sheet, ${theme}, ${String(size.width)}`, 20)).cut,
        );
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveAttribute('aria-hidden', 'true');
        await expect(more).toBeFocused();
      }
    expect(cut, 'every ring is drawn whole').toEqual([]);
  });

  test('in the lists behind Finished, Done this month and Due in 7 days no keyboard ring is cut, at 1440 and 390, light and dark (v1.7 §2)', async ({
    newcomer,
  }) => {
    test.setTimeout(180_000);
    const person = await newcomer('lists');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Liste Halkası',
      slug: `liste-${crypto.randomUUID().slice(0, 8)}`,
    });
    const page = await person.page();
    await page.goto(`/w/${workspace.slug}/projects`);
    await deliveriesWorld(person.api, workspace, person.userId, await pinToday(page));
    await page.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    const cut: string[] = [];
    for (const size of [RING_SIZES[0], RING_SIZES.at(-1)])
      for (const theme of THEMES) {
        if (size === undefined) continue;
        await page.setViewportSize(size);
        await setTheme(page, theme);
        for (const name of [
          // A phone names a figure by the short label it shows.
          /^Finished, (last )?7 days/,
          /^Done this month/,
          /^Due in (the next )?7 days/,
        ]) {
          const opener = page.locator('#w-health').getByRole('button', { name });
          await opener.click();
          const sheet = page.locator('[data-d~="drill"][data-d~="on"]');
          await expect(sheet).toBeVisible();
          await expect(sheet.locator('[aria-busy="true"]')).toHaveCount(0);
          cut.push(
            ...(await ringWalk(page, `${String(name)}, ${theme}, ${String(size.width)}`, 30)).cut,
          );
          await page.keyboard.press('Escape');
          await expect(sheet).toHaveCount(0);
          await expect(opener).toBeFocused();
        }
      }
    expect(cut, 'every ring is drawn whole').toEqual([]);
  });

  test('the workspace’s day turning under an open list keeps it open, and Escape gives focus back to the figure that opened it (D-422)', async ({
    newcomer,
  }) => {
    test.setTimeout(90_000);
    const person = await newcomer('midnight');
    const workspace = await person.api.post<{ id: string; slug: string }>('/api/workspaces', {
      name: 'Gece Yarısı',
      slug: `gece-${crypto.randomUUID().slice(0, 8)}`,
    });
    // The midnight that ends the run's day (a new workspace's days are UTC's): the page turns from this day to the next, both of
    // which the server takes, even if the run itself crosses it. A task of the world is due two days on, so the list has a row
    // on either side.
    const today = wallClock().toISOString().slice(0, 10);
    const midnight = Date.parse(`${today}T00:00:00.000Z`) + 86_400_000;
    const tomorrow = new Date(midnight).toISOString().slice(0, 10);
    await deliveriesWorld(person.api, workspace, person.userId, today);
    const page = await person.page();
    // Five minutes before it, more than the test's whole time, for the page to load in; then 23:59:55, and the page's own time
    // runs across it.
    await page.clock.install({ time: new Date(midnight - 300_000) });
    await page.goto(`/w/${workspace.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    const opener = page
      .locator('#w-health')
      .getByRole('button', { name: /^Due in (the next )?7 days/ });
    await opener.focus();
    await page.keyboard.press('Enter');
    const sheet = page.locator('[data-d~="drill"][data-d~="on"]');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-d~="drow"]').first()).toBeVisible();

    const newDay = page.waitForRequest((request) => request.url().includes(`today=${tomorrow}`));
    await page.clock.pauseAt(new Date(midnight - 5_000));
    await page.clock.runFor(10_000);
    await newDay;
    await page.clock.resume();
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-d~="drow"]').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('a check box clicked in the export dialog draws no edge of a field; from the keyboard its ring sits on it', async ({
    newcomer,
  }) => {
    test.setTimeout(60_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await page.goto(`/w/${own.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Export' }).click();
    const dialog = page.getByRole('dialog');
    const health = dialog.getByRole('checkbox', { name: 'Health' });
    // Unchecked and never focused: the edge an unchecked box has at rest.
    const resting = dialog.getByRole('checkbox', { name: 'Meeting note' });
    const look = (box: typeof health): Promise<{ shadow: string; edge: string; outline: string }> =>
      box.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          shadow: style.boxShadow,
          edge: style.borderTopColor,
          outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineOffset}`,
        };
      });
    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      // A box the keyboard focused keeps that focus through a click; this one comes to it by the pointer alone.
      await health.evaluate((element) => {
        element.blur();
      });
      await health.click();
      await page.mouse.move(0, 0);
      await expect(health).not.toBeChecked();
      const clicked = await look(health);
      const rest = await look(resting);
      expect(clicked.shadow, say('no inset edge after a click')).toBe('none');
      expect(clicked.edge, say('the edge it has at rest')).toBe(rest.edge);
      expect(clicked.outline.startsWith('none'), say('no ring after a click')).toBe(true);
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      expect((await look(health)).outline, say('the keyboard’s ring, on it')).toBe('solid 2px 0px');
      await health.click();
      await expect(health).toBeChecked();
    }
  });

  test('on a phone the Overview’s filter bar brings the chip the keyboard reaches whole into view', async ({
    newcomer,
  }) => {
    // Chromium does not scroll a sideways row for a control already partly in it ("Dates" stayed 136px past the edge): the
    // dashboard scrolls the focused chip into view itself.
    test.setTimeout(120_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/w/${own.slug}/projects?view=dashboard`);
    await expect(page.locator('#w-health')).toBeVisible();
    const walked = await ringWalk(page, 'dashboard, 390');
    expect(walked.unscrolled, 'every control the keyboard reaches is whole in view').toEqual([]);
  });

  test('on the Overview’s Table no keyboard ring is cut by a box that clips it, at 1440, 1280 and 390, light and dark', async ({
    newcomer,
  }) => {
    test.setTimeout(300_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await page.goto(`/w/${own.slug}/projects?view=table`);
    await expect(page.getByRole('main').getByRole('table')).toBeVisible();
    const cut: string[] = [];
    for (const size of RING_SIZES)
      for (const theme of THEMES) {
        await page.setViewportSize(size);
        await setTheme(page, theme);
        cut.push(...(await ringWalk(page, `table, ${theme}, ${String(size.width)}`)).cut);
      }
    // Filtered and sorted (spec v1.7 §3): the line's chips, Clear filters, Group by health, the sorting headers and the
    // phone's menu are walked too.
    await page.goto(`/w/${own.slug}/projects?view=table&lead=${own.userId}&sort=due&dir=desc`);
    await expect(page.locator('[data-d~="tline"] [data-d~="fchip"]')).toBeVisible();
    for (const size of [RING_SIZES[0], RING_SIZES[2]])
      for (const theme of THEMES) {
        await page.setViewportSize(size);
        await setTheme(page, theme);
        cut.push(...(await ringWalk(page, `table sorted, ${theme}, ${String(size.width)}`)).cut);
      }
    expect(cut, 'every ring is drawn whole').toEqual([]);
  });

  test('a Board card the keyboard comes back to after the board scrolled sideways is whole in view, its ring too, at 1280 (r5 M1)', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Yeni şube açılışı'),
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    // A card in every column, so → walks from the first column to the last, which stands past the board's edge.
    for (const status of made.detail.statuses)
      await addItem(owner, tenant.workspaceId, made.detail.id, `Kart — ${status.name}`, {
        parentId: made.stages[0]?.id,
        statusId: status.id,
      });
    await signIn();
    await page.goto(`${made.path}?view=board`);
    await projectReady(page, made.detail.name);
    // The board scrolled sideways by part of a column, as a Tab through to the last column's Add item leaves it; then the keyboard
    // comes back to the board's one card stop from the control before it. A browser leaves a control partly in view where it is.
    const card = page.locator('[data-board-card][tabindex="0"]');
    await card.focus();
    await page.keyboard.press('Shift+Tab');
    await card.evaluate((element) => {
      const board = element.closest('[role="region"]');
      if (board !== null) board.scrollLeft = element.getBoundingClientRect().width / 2;
    });
    await page.keyboard.press('Tab');
    await expect(card).toBeFocused();
    /** Whether the focused card, its ring grown by its outline, lies inside the board's box; what is cut otherwise. */
    const focusedWhole = (): Promise<string> =>
      page.evaluate(() => {
        const element = document.activeElement;
        if (!(element instanceof HTMLElement)) return 'nothing focused';
        const style = getComputedStyle(element);
        const reach = Math.max(
          0,
          Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset),
        );
        const box = element.getBoundingClientRect();
        const scroller = element.closest('[role="region"]');
        if (scroller === null) return 'no board';
        const frame = scroller.getBoundingClientRect();
        const left = frame.left + scroller.clientLeft;
        const right = left + scroller.clientWidth;
        return box.left - reach >= left - 0.5 && box.right + reach <= right + 0.5
          ? 'whole'
          : `cut: ${element.getAttribute('aria-label') ?? ''} ${box.left.toFixed(0)}–${box.right.toFixed(0)}, board ${left.toFixed(0)}–${right.toFixed(0)}`;
      });
    await expect.poll(focusedWhole).toBe('whole');
    // → steps across the columns: each card it lands on, the last column's past the board's edge too, is brought whole into view.
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press('ArrowRight');
      await expect.poll(focusedWhole).toBe('whole');
    }
  });

  test('every health tab of the Table the keyboard reaches is whole in view, clear of the fade, at 1280 and 390, in English and Turkish (r3 M11)', async ({
    newcomer,
  }) => {
    // Every health has a tab here (late or at risk, on track, done, no work yet), as the preview's portfolio has: at 1280 the
    // tabs do not all fit beside the Table's own controls, and Done once sat wholly past the scroller with the focus on it.
    test.setTimeout(300_000);
    const own = await overviewWorld(newcomer);
    const page = await own.page();
    await deliveriesWorld(
      own.api,
      { id: own.workspaceId, slug: own.slug },
      own.userId,
      await pinToday(page),
    );
    const hidden: string[] = [];
    for (const locale of ['en', 'tr'] as const) {
      await page.goto(`/w/${own.slug}/projects?view=table`);
      await page.evaluate((chosen) => {
        localStorage.setItem('purlay.locale', chosen);
      }, locale);
      for (const size of [RING_SIZES[1], RING_SIZES[2]]) {
        await page.setViewportSize(size);
        await page.goto(`/w/${own.slug}/projects?view=table`);
        const tabs = page.getByRole('group', { name: /^(Show projects|Projeleri göster)$/ });
        await expect(tabs).toBeVisible();
        const count = await tabs.getByRole('button').count();
        expect(
          count,
          `${locale} ${String(size.width)}: a tab for every health`,
        ).toBeGreaterThanOrEqual(5);
        let reached = 0;
        for (let stop = 0; stop < MOST_STOPS && reached < count; stop++) {
          await page.keyboard.press('Tab');
          const seen = await page.evaluate(async () => {
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            // Past a smooth scroll's end, so the box read is where it rests.
            await new Promise((done) => setTimeout(done, 400));
            const tab = document.activeElement;
            const group = tab?.closest('[role="group"][data-more], [role="group"]');
            if (!(tab instanceof HTMLElement) || group === null || group === undefined) return null;
            if (!group.matches('main [role="group"]') || tab.getAttribute('aria-pressed') === null)
              return null;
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
            return { name: tab.textContent.trim(), out };
          });
          if (seen === null) continue;
          reached += 1;
          if (seen.out.length > 0)
            hidden.push(`${locale} ${String(size.width)} “${seen.name}”: ${seen.out.join(', ')}`);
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

  test('the card for a filter that keeps nothing keeps every keyboard ring whole, on the Dashboard, under the hero and in the Table, light and dark', async ({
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
      for (const size of [RING_SIZES[0], RING_SIZES[2]])
        for (const theme of THEMES) {
          await page.setViewportSize(size);
          await setTheme(page, theme);
          cut.push(
            ...(await ringWalk(page, `no match, ${state}, ${theme}, ${String(size.width)}`)).cut,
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

  test('a day field reached by the keyboard turns the field’s edge the focus colour, with no ring of the browser’s (G0a, F9)', async ({
    page,
    signIn,
    tenant,
  }) => {
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/new`);
    // The dialog is the screen here: the Overview behind it is inert once it opens, its title out of the accessibility tree,
    // so the shell's heading is no sign to wait for (WebKit opens the dialog before the first look, Chromium mostly after).
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();
    const key = dialog.getByLabel('Key');
    const start = dialog.getByRole('button', { name: /^Start: / });
    await expect(start).toBeVisible();
    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      // The start is the stop after the key, one stop of its own, as every engine draws it.
      await key.focus();
      await page.keyboard.press('Tab');
      await expect(start).toBeFocused();
      const drawn = (): Promise<{
        inside: boolean;
        border: string;
        shadow: string;
        outline: string;
      }> =>
        start.evaluate((field) => {
          const style = getComputedStyle(field);
          return {
            inside: field.matches(':focus-visible'),
            border: style.borderTopColor,
            shadow: style.boxShadow,
            outline: style.outlineStyle,
          };
        });
      const first = await drawn();
      expect(first.inside, say('the keyboard’s focus is on the field')).toBe(true);
      expect(first.outline, say('no ring of the browser’s')).toBe('none');
      // The edge eases to the focus colour over the hover's duration: read once it has arrived.
      await expect
        .poll(
          async () => {
            const { border, shadow } = await drawn();
            return (
              shadow.includes('inset') && shadow.includes(border) && !border.startsWith('rgba')
            );
          },
          {
            message: say(
              'the field draws its focus inset, in its border’s colour, not the resting edge',
            ),
          },
        )
        .toBe(true);
    }
  });
});

/** Every theme the views bar is drawn in: midnight takes dark's work area (D-368). */
const BAR_THEMES = ['light', 'dark', 'midnight'] as const;

/** What one stop of the views bar draws when the keyboard reaches it: its kind, its ring's style and offset. */
const barStop = (page: Page): Promise<{ kind: string; style: string; offset: string } | null> =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element.closest('[data-view-bar]') === null)
      return null;
    const label = element.getAttribute('aria-label') ?? '';
    const kind =
      element.dataset['tab'] !== undefined
        ? 'tab'
        : // + View opens a menu of the view types now (D-389), so it is known by its name, not by what it opens.
          label === 'Add view'
          ? 'add'
          : label.endsWith('view options')
            ? 'options'
            : element.getAttribute('aria-haspopup') === 'menu'
              ? 'more'
              : 'cluster';
    const style = getComputedStyle(element);
    return { kind, style: style.outlineStyle, offset: style.outlineOffset };
  });

test.describe('the views bar (G1.V)', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the widths are set inside the test');
  });

  test('every stop of the bar draws its ring on itself, offset 0; a menu’s items 2px inward; nothing is cut, at 1440, 1280 and 390, light, dark and midnight', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(400_000);
    const name = uniqueName('Görünüm deposu');
    const workspace = { id: tenant.workspaceId, slug: tenant.slug };
    const made = await makeProject(api('dogancan'), workspace, name, {
      leadId: tenant.userIds.dogancan,
    });
    await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 13);
    await signIn();
    // A changed view: the Modified cluster is drawn beside the tabs, its buttons among the page's stops.
    await page.goto(`${made.path}?sort=due`);
    await shellReady(page);
    await projectReady(page, name);
    const bar = page.getByRole('main').getByRole('navigation', { name: 'Views' });
    const current = bar.locator('[aria-current="page"]');
    const cut: string[] = [];
    for (const size of RING_SIZES)
      for (const theme of BAR_THEMES) {
        await page.setViewportSize(size);
        await page.evaluate((chosen) => {
          document.documentElement.dataset['theme'] = chosen;
        }, theme);
        await page.waitForTimeout(250);
        const where = `${theme}, ${String(size.width)}`;
        // Into the bar on its current view from the keyboard, then along it: each kind of stop, its ring exactly.
        await current.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const seen = new Map<string, { style: string; offset: string }>();
        for (let step = 0; step < 20; step++) {
          const stop = await barStop(page);
          if (stop === null) break;
          if (!seen.has(stop.kind)) seen.set(stop.kind, { style: stop.style, offset: stop.offset });
          const before = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));
          await page.keyboard.press('ArrowRight');
          const after = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));
          if (after === before) break;
        }
        const kinds =
          size.width === 390 ? ['tab', 'options', 'add'] : ['tab', 'options', 'more', 'add'];
        for (const kind of kinds)
          expect(seen.get(kind), `${where}: the ${kind}'s ring`).toEqual({
            style: 'solid',
            offset: '0px',
          });
        // The bar is one Tab stop: Tab from the current view leaves its tabs.
        await current.focus();
        await page.keyboard.press('Tab');
        expect((await barStop(page))?.kind ?? 'out', `${where}: Tab leaves the tabs`).not.toMatch(
          /^(tab|options|more|add)$/,
        );
        // A view's menu from the keyboard: its items take the ring 2px inward, Escape gives the focus back.
        await current.focus();
        await page.keyboard.press('Shift+F10');
        const menu = page.getByRole('menu');
        await expect(menu).toBeVisible();
        await page.keyboard.press('ArrowDown');
        const item = await page.evaluate(() => {
          const element = document.activeElement;
          if (!(element instanceof HTMLElement)) return null;
          const style = getComputedStyle(element);
          return { style: style.outlineStyle, offset: style.outlineOffset };
        });
        expect(item, `${where}: a menu item's ring`).toEqual({ style: 'solid', offset: '-2px' });
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect
          .poll(() => barStop(page), { message: `${where}: back in the bar` })
          .not.toBeNull();
        // Then the whole page, Tab by Tab: no box cuts a ring.
        await page.evaluate(() => {
          (document.activeElement as HTMLElement | null)?.blur();
        });
        const walked = await ringWalk(page, `views bar, ${where}`);
        cut.push(...walked.cut);
      }
    expect(cut, 'every ring is drawn whole').toEqual([]);
  });

  test('labels first: what does not fit goes to N more, the current view stays, and no tab is cut, at 1440 and 1280, in English and Turkish', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(120_000);
    const name = uniqueName('Sığma deposu');
    const workspace = { id: tenant.workspaceId, slug: tenant.slug };
    const made = await makeProject(api('dogancan'), workspace, name, {
      leadId: tenant.userIds.dogancan,
    });
    const views = await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 13);
    const last = views.at(-1);
    if (last === undefined) throw new Error('no view was made');
    await signIn();
    for (const language of ['en', 'tr'] as const)
      for (const width of [1440, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${made.path}?view=${last.id}&sort=title`);
        await page.evaluate((chosen) => {
          localStorage.setItem('purlay.locale', chosen);
        }, language);
        await page.reload();
        await projectReady(page, name);
        const fit = await page.evaluate(() => {
          const bar = document.querySelector('[data-view-bar]');
          if (bar === null) return null;
          const edge = bar.getBoundingClientRect();
          const tabs = [...bar.querySelectorAll<HTMLElement>('a[data-tab]')].filter(
            (tab) => !tab.hidden,
          );
          return {
            current: tabs.some((tab) => tab.getAttribute('aria-current') === 'page'),
            cut: tabs.filter((tab) => {
              const box = tab.getBoundingClientRect();
              return box.left < edge.left - 0.5 || box.right > edge.right + 0.5 || box.width === 0;
            }).length,
            shown: tabs.length,
            more: bar.querySelector(':scope > button[aria-haspopup="menu"]') !== null,
          };
        });
        const where = `${language}, ${String(width)}`;
        expect(fit, where).toMatchObject({ current: true, cut: 0, more: true });
        expect(
          fit?.shown,
          `${where}: List, Board and the current view at least`,
        ).toBeGreaterThanOrEqual(3);
      }
  });

  test('a view change slides the line and moves the content, three quick changes leave nothing behind, and reduced motion only fades', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(120_000);
    const name = uniqueName('Hareket deposu');
    const workspace = { id: tenant.workspaceId, slug: tenant.slug };
    const made = await makeProject(api('dogancan'), workspace, name, {
      leadId: tenant.userIds.dogancan,
    });
    const [first, second] = await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 3);
    if (first === undefined || second === undefined) throw new Error('no views were made');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const bar = page.getByRole('main').getByRole('navigation', { name: 'Views' });
    // What moved after a choice: the line's transform, the leaving copy, the arriving content. Recorded as each starts: the
    // copy is gone in 100 ms, sooner than a busy runner's next read. The copy is a clone of the content, so the content is
    // the one outside the layer.
    const moving = async (): Promise<{ line: boolean; copies: number; arriving: boolean }> => {
      const started = await startedMotion(page);
      return {
        line: started.some(
          (motion) => motion.on.includes('line') && motion.properties.includes('transform'),
        ),
        copies: started.filter((motion) => motion.on.includes('copy')).length,
        arriving: started.some((motion) => motion.on.includes('content')),
      };
    };
    const viewMarks = {
      line: '[data-view-bar] .view-line',
      copy: '[data-view-layer] > *',
      content: '[data-view-content]:not([data-view-layer] *)',
    };
    const still = (): Promise<{ copies: number; style: string }> =>
      page.evaluate(() => ({
        copies: document.querySelector('[data-view-layer]')?.childElementCount ?? -1,
        style: document.querySelector('[data-view-content]')?.getAttribute('style') ?? '',
      }));

    await recordMotion(page, viewMarks);
    await bar.getByRole('link', { name: 'Board', exact: true }).click();
    // Polled because the new view arrives once its route has drawn it, after the click; the record only grows.
    await expect
      .poll(moving, {
        message: 'the line slides, the old view leaves as a copy, the new one arrives',
      })
      .toEqual({
        line: true,
        copies: 1,
        arriving: true,
      });
    await page.waitForTimeout(600);
    expect(await still(), 'nothing is left once the move is over').toEqual({
      copies: 0,
      style: '',
    });

    // Three choices 60 and 40 ms apart: the last one wins, nothing is left faded or shifted, the line is under it.
    await bar.locator(`a[data-tab="${first.id}"]`).click();
    await page.waitForTimeout(60);
    await bar.locator(`a[data-tab="${second.id}"]`).click();
    await page.waitForTimeout(40);
    await bar.getByRole('link', { name: 'List', exact: true }).click();
    await page.waitForTimeout(600);
    expect(await still(), 'an interrupted move ends at rest').toEqual({ copies: 0, style: '' });
    const under = await page.evaluate(() => {
      const list = document.querySelector<HTMLElement>('[data-view-bar] a[data-tab="list"]');
      const line = document.querySelector('[data-view-bar] .view-line');
      const bar = document.querySelector('[data-view-bar]');
      if (list === null || line === null || bar === null) return null;
      const box = line.getBoundingClientRect();
      const tab = list.getBoundingClientRect();
      return {
        left: Math.abs(Math.round(box.left - tab.left)),
        width: Math.abs(Math.round(box.width - tab.width)),
        current: list.getAttribute('aria-current'),
      };
    });
    expect(under, 'the line is under the last choice').toEqual({
      left: 0,
      width: 0,
      current: 'page',
    });

    // Reduced motion: the content fades in place, nothing slides, the line jumps.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await recordMotion(page, viewMarks);
    await bar.getByRole('link', { name: 'Board', exact: true }).click();
    // The new view's own fade, made once its route has drawn it: read before that, a slide it came with would go unseen.
    await expect
      .poll(
        async () =>
          (await startedMotion(page)).some(
            (motion) => motion.on.includes('content') && motion.properties.includes('opacity'),
          ),
        { message: 'the new view fades in' },
      )
      .toBe(true);
    expect((await startedMotion(page)).filter(movesVisibly), 'nothing slides').toEqual([]);
  });

  test('on a phone a tab the arrows bring in stands clear of the strip’s faded edge, its ring whole', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const name = uniqueName('Şerit deposu');
    const workspace = { id: tenant.workspaceId, slug: tenant.slug };
    const made = await makeProject(api('dogancan'), workspace, name, {
      leadId: tenant.userIds.dogancan,
    });
    await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 8);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const strip = page.locator('[data-view-tabs]');
    await page.locator('[data-view-bar] a[aria-current="page"]').focus();
    for (let step = 0; step < 48; step++) {
      // Along to the end and back: each fade, the end's and the start's, is met.
      await page.keyboard.press(step < 24 ? 'ArrowRight' : 'ArrowLeft');
      const where = await page.evaluate(async () => {
        // The strip marks its faded sides on its scroll event, a frame after the scroll.
        for (let frame = 0; frame < 2; frame++)
          await new Promise((resolve) => requestAnimationFrame(resolve));
        const row = document.querySelector<HTMLElement>('[data-view-tabs]');
        const focused = document.activeElement;
        if (row === null || !(focused instanceof HTMLElement) || !row.contains(focused))
          return null;
        // The fade is 20px (`view-strip`), drawn only on a side with more to scroll.
        const fade = 20;
        const box = row.getBoundingClientRect();
        const tab = focused.getBoundingClientRect();
        return {
          tab: focused.getAttribute('aria-label') ?? '',
          underStartFade: row.hasAttribute('data-more-start') && tab.left < box.left + fade - 1,
          underEndFade: row.hasAttribute('data-more-end') && tab.right > box.right - fade + 1,
        };
      });
      if (where === null) continue;
      expect(where, `step ${String(step)}`).toEqual({
        tab: where.tab,
        underStartFade: false,
        underEndFade: false,
      });
    }
    await expect(strip).toBeVisible();
  });

  test('a view dragged along the bar lands where it is dropped, among its part, and Escape puts it back', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const name = uniqueName('Sürükleme deposu');
    const workspace = { id: tenant.workspaceId, slug: tenant.slug };
    const made = await makeProject(api('dogancan'), workspace, name, {
      leadId: tenant.userIds.dogancan,
    });
    // Three personal views and no shared ones: with List, Board and Timeline, the six tabs the bar draws whole; one more and
    // the last goes to "N more", where a tab has no box to drag.
    const personal = await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 3, 0);
    const [a, , c] = personal;
    if (a === undefined || c === undefined) throw new Error('no views were made');
    await signIn();
    await page.goto(made.path);
    await projectReady(page, name);
    const tab = (id: string): Locator => page.locator(`[data-view-bar] a[data-tab="${id}"]`);
    const order = async (): Promise<string[]> =>
      await page
        .locator('[data-view-bar] a[data-part="personal"]')
        .evaluateAll((tabs) => tabs.map((each) => each.getAttribute('data-tab') ?? ''));
    const drag = async (from: string, to: string, cancel: boolean): Promise<void> => {
      const start = await tab(from).boundingBox();
      const end = await tab(to).boundingBox();
      if (start === null || end === null) throw new Error('a tab is not drawn');
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width - 4, end.y + end.height / 2, { steps: 12 });
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
    };
    await drag(a.id, c.id, true);
    expect(await order(), 'Escape: nothing moved').toEqual(personal.map((each) => each.id));
    // The server answers slowly: the dropped tab stays where it was dropped for the whole round trip, never back for a frame.
    await page.route('**/views/order', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fallback();
    });
    const home = (await tab(a.id).boundingBox())?.x ?? 0;
    await page.evaluate((id) => {
      const seen: number[] = [];
      (window as unknown as { dropSeen: number[] }).dropSeen = seen;
      const watch = (): void => {
        const box = document
          .querySelector(`[data-view-bar] a[data-tab="${id}"]`)
          ?.getBoundingClientRect();
        if (box !== undefined) seen.push(box.x);
        if (seen.length < 90) requestAnimationFrame(watch);
      };
      window.addEventListener('pointerup', () => requestAnimationFrame(watch), {
        once: true,
        capture: true,
      });
    }, a.id);
    await drag(a.id, c.id, false);
    const expected = [personal[1]?.id, c.id, a.id];
    await expect
      .poll(order, { message: 'in its new place before the server answers', timeout: 1000 })
      .toEqual(expected);
    await page.waitForFunction(
      () => (window as unknown as { dropSeen: number[] }).dropSeen.length >= 90,
    );
    const frames = await page.evaluate(
      () => (window as unknown as { dropSeen: number[] }).dropSeen,
    );
    expect(
      frames.filter((x) => Math.abs(x - home) < 2),
      'no frame after the drop draws it back at its old place',
    ).toEqual([]);
    await page.unroute('**/views/order');
    await expect.poll(order).toEqual(expected);
    // The server holds it: a reload draws the same order, and the drop opened no view.
    expect(page.url()).not.toContain('view=');
    await page.reload();
    await projectReady(page, name);
    expect(await order()).toEqual(expected);
  });

  test('a changed view with its menu and the New view form open has nothing for axe, light and dark', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const name = uniqueName('Erişim deposu');
    const workspace = { id: tenant.workspaceId, slug: tenant.slug };
    const made = await makeProject(api('dogancan'), workspace, name, {
      leadId: tenant.userIds.dogancan,
    });
    await saveViews(api('dogancan'), tenant.workspaceId, made.detail.id, 13);
    await signIn();
    await page.goto(`${made.path}?sort=due`);
    await projectReady(page, name);
    const bar = page.getByRole('main').getByRole('navigation', { name: 'Views' });
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(page, theme);
      await expectNoAxe();
      await bar.getByRole('button', { name: 'List: view options' }).click();
      // A modal menu hides the page behind it (`aria-hidden`), which axe would read as the page's fault: the menu itself is held.
      await expect(page.getByRole('menu')).toBeVisible();
      await expectNoAxe(page.getByRole('menu'));
      await page.keyboard.press('Escape');
      // + View's menu of the view types (D-389), then New view… for the form.
      await bar.getByRole('button', { name: 'Add view' }).click();
      await expect(page.getByRole('menu', { name: 'Add view' })).toBeVisible();
      await expectNoAxe(page.getByRole('menu', { name: 'Add view' }));
      await page.getByRole('menuitem', { name: 'New view…' }).click();
      await expect(page.getByRole('dialog', { name: 'New view' })).toBeVisible();
      await expectNoAxe(page.getByRole('dialog', { name: 'New view' }));
      await page.keyboard.press('Escape');
    }
  });
});
