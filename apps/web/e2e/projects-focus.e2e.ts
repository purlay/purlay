/**
 * Projects' focus (owner, 2026-12-01; `UX.md` §7), as a browser computes it, in the light and the dark theme:
 *
 * - a button reached from the keyboard draws a crisp solid 2px outline sitting on it (no gap) and adds no shadow, and a
 *   button pressed with the mouse draws none (a menu item draws it inward, and none under the mouse);
 * - a place to type draws no outline at all: its border turns the focus colour and an inset of one more pixel thickens it,
 *   a shadow with no blur and no spread outward;
 * - both hold 3:1 against the ground they are drawn on;
 * - a filled button (the primary) keeps one pixel of the page between it and its outline, and the toolbar's buttons, its
 *   primary too, are the toolbar's height; a target drawn smaller than 24 takes a press of at least 24 (polish v5.2);
 * - a date field's calendar button, reached from the keyboard, is said by the field's own edge, not by the browser's ring; and
 *   the List's View options, a phone's 40px button, is not drawn at a desk (G0a).
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, shellReady, uniqueName } from './support';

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

/** Every layer of a computed `box-shadow`: inset or not, and its four lengths. */
const shadowLayers = (shadow: string): readonly { inset: boolean; lengths: readonly number[] }[] =>
  shadow === 'none'
    ? []
    : shadow.split(/,(?![^(]*\))/).map((layer) => ({
        inset: layer.includes('inset'),
        lengths: [...layer.replace(/rgba?\([^)]*\)/, '').matchAll(/(-?[\d.]+)px/g)].map((match) =>
          Number.parseFloat(match[1] ?? '0'),
        ),
      }));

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
      const tab = page.getByRole('main').getByRole('tab').first();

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
      // The view tabs sit in a well that scrolls sideways: outside, the line would be cut there, so it is drawn inward.
      expect(keyed.outlineOffset, say('the outline is drawn inside the tab, in its scroller')).toBe(
        '-2px',
      );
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

  test('a secondary’s outline sits on it and a filled primary keeps a pixel of the page; the toolbar is one height; a small target takes a full press', async ({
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
        [filter, '2px', 'Filter, a secondary'],
        [newItem, '2px', 'New item, the primary'],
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
      await close.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(more, say('the keyboard reached the panel’s More')).toBeFocused();
      const drawn = await drawnByFocused(page);
      expect(drawn?.outlineStyle, say('its outline')).toBe('solid');
      expect(drawn?.outlineOffset, say('the outline is 2px outside it')).toBe('2px');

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
    await main.getByRole('tab', { name: 'Board' }).click();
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
    const options = page.getByRole('main').getByRole('button', { name: 'View options' });
    await expect(options).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(options).toBeVisible();
    const box = await options.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(40);
    expect(box?.height).toBeGreaterThanOrEqual(40);
  });

  test('a date field’s calendar button reached by the keyboard turns the field’s edge the focus colour, with no ring of the browser’s (G0a)', async ({
    page,
    signIn,
    tenant,
  }) => {
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/new`);
    await shellReady(page);
    const start = page.getByRole('dialog').locator('input[type="date"]').first();
    await expect(start).toBeVisible();
    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      await start.focus();
      // Day, month and year, then the calendar button inside the field.
      for (let segment = 0; segment < 3; segment++) await page.keyboard.press('Tab');
      const drawn = await start.evaluate((field) => {
        const style = getComputedStyle(field);
        return {
          inside: field.matches(':focus-within'),
          border: style.borderTopColor,
          shadow: style.boxShadow,
          focus: getComputedStyle(document.documentElement).getPropertyValue('--work-focus').trim(),
        };
      });
      expect(drawn.inside, say('the calendar button holds the focus inside the field')).toBe(true);
      expect(drawn.shadow, say('the field draws its focus inset')).toContain('inset');
      expect(drawn.shadow, say('in the border’s colour')).toContain(drawn.border);
      expect(drawn.border, say('the border is not the resting edge')).not.toMatch(/^rgba/);
    }
  });
});
