/**
 * The Projects buttons, option A (buttons v1, chosen 2026-12-04), in the browser:
 *
 * - **The ring on a fill**: a primary reached by the keyboard draws its 2px outline on itself (offset 0) in the ink that shows
 *   on the fill (at least 3:1 against the fill and against the page); each part of the split New item draws its own, the
 *   focused part raised above its neighbour so its ring is never under it. Hovered or held, the ringed button keeps the fill the
 *   ring is 3:1 against, and so does the split's other part beside it.
 * - **The split**: one Tab stop, the arrows between its parts, the chevron's menu with its digits, and the kind chosen kept for
 *   that person and project across a reload.
 * - **The cycle**: a slow Create project shows its waiting look after the grace and Try again on a refusal, its width the same
 *   throughout and its focus kept; under reduced motion its faces cross in the calm 100 ms fade and nothing rises.
 * - **axe** on the toolbar with the split, and on its open menu.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { makeProject, projectReady } from './projects-world';
import {
  isNarrow,
  shellReady,
  uniqueName,
  type ApiClient,
  type Persona,
  type Tenant,
} from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const THEMES = ['light', 'dark'] as const;
const NON_TEXT = 3;

const setTheme = async (page: Page, theme: (typeof THEMES)[number]): Promise<void> => {
  await page.evaluate((chosen) => {
    document.documentElement.dataset['theme'] = chosen;
  }, theme);
  await page.waitForTimeout(250);
};

const luminance = (colour: string): number => {
  const found = /rgba?\(([^)]+)\)/.exec(colour);
  if (found === null) throw new Error(`not a colour: ${colour}`);
  const [r = 0, g = 0, b = 0] = (found[1] ?? '')
    .split(',')
    .map((part) => Number.parseFloat(part) / 255)
    .map((unit) => (unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (one: string, two: string): number => {
  const [light = 0, dark = 0] = [luminance(one), luminance(two)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};

/** What the focused element draws, its own fill, its stacking and the first opaque ground behind it. */
const drawnByFocused = (
  page: Page,
): Promise<{
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  readonly outlineOffset: string;
  readonly outlineColor: string;
  readonly fill: string;
  readonly zIndex: string;
  readonly ground: string;
  readonly name: string;
} | null> =>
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
      fill: style.backgroundColor,
      zIndex: style.zIndex,
      ground,
      name: element.getAttribute('aria-label') ?? element.textContent.trim(),
    };
  });

/** A staged project of the test's own, led by the person signed in: an owner may add a stage or a task there. */
const aStagedProject = async (
  page: Page,
  signIn: () => Promise<void>,
  api: (persona: Persona) => ApiClient,
  tenant: Tenant,
  prefix: string,
): Promise<{ readonly main: Locator; readonly path: string }> => {
  const name = uniqueName(prefix);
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
  return { main: page.getByRole('main'), path: made.path };
};

test.describe('the Projects buttons (buttons v1, option A)', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'the toolbar’s split is measured at the wide width');
  });

  test('a primary’s ring is ink on its fill, on it with no gap; each part of the split draws its own, raised above the other @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const { main } = await aStagedProject(page, signIn, api, tenant, 'Halka dolgu');
    const newItem = main.getByRole('button', { name: 'New item' });
    const search = main.getByRole('searchbox').first();
    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      await search.focus();
      await newItem.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      for (const part of ['New item', 'Other kinds of item']) {
        const drawn = await drawnByFocused(page);
        expect(drawn?.name, say('the part focused')).toBe(part);
        if (drawn === null) return;
        expect(drawn.outlineStyle, say(`${part}: its outline`)).toBe('solid');
        expect(drawn.outlineWidth, say(`${part}: 2px`)).toBe('2px');
        expect(drawn.outlineOffset, say(`${part}: on it, no gap`)).toBe('0px');
        expect(
          ratio(drawn.outlineColor, drawn.fill),
          say(`${part}: the ring against its fill`),
        ).toBeGreaterThanOrEqual(NON_TEXT);
        expect(
          ratio(drawn.outlineColor, drawn.ground),
          say(`${part}: the ring against the page`),
        ).toBeGreaterThanOrEqual(NON_TEXT);
        expect(drawn.zIndex, say(`${part}: raised above its neighbour`)).toBe('1');
        await page.keyboard.press('ArrowRight');
      }
    }
  });

  test('a ring on a fill keeps 3:1 against it when hovered or held, and on the split’s neighbour hovered beside it @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const { main } = await aStagedProject(page, signIn, api, tenant, 'Halka üstte');
    const newItem = main.getByRole('button', { name: 'New item' });
    const more = main.getByRole('button', { name: 'Other kinds of item' });
    const fillOf = (button: Locator): Promise<string> =>
      button.evaluate((element) => getComputedStyle(element).backgroundColor);
    for (const theme of THEMES) {
      const say = (what: string): string => `${theme}: ${what}`;
      await setTheme(page, theme);
      // The theme before ended with Escape on the New item dialog, which gives the focus back to New item with its ring, and
      // a ringed fill keeps its resting tone under a hover by design: let the focus go, so the hover below is the pointer's alone.
      await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
      });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(250);
      const resting = await fillOf(newItem);
      // A pointer's hover, with no keyboard ring, still darkens it.
      await newItem.hover();
      await page.waitForTimeout(250);
      expect(await fillOf(newItem), say('hovered by a pointer alone')).not.toBe(resting);
      await page.mouse.move(0, 0);
      await newItem.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      const ring = (await drawnByFocused(page))?.outlineColor ?? '';
      expect(ring, say('the ring drawn')).not.toBe('');
      await newItem.hover();
      // The fill's colour settles after its short transition.
      await page.waitForTimeout(250);
      expect(
        ratio(ring, await fillOf(newItem)),
        say('hovered under its ring'),
      ).toBeGreaterThanOrEqual(NON_TEXT);
      // The ring spills over the line between the parts onto the chevron's edge: that fill keeps it readable too.
      await more.hover();
      await page.waitForTimeout(250);
      await expect(newItem).toBeFocused();
      expect(ratio(ring, await fillOf(more)), say('the neighbour hovered')).toBeGreaterThanOrEqual(
        NON_TEXT,
      );
      await page.mouse.move(0, 0);
      await page.keyboard.down('Space');
      await page.waitForTimeout(250);
      expect(ratio(ring, await fillOf(newItem)), say('held under its ring')).toBeGreaterThanOrEqual(
        NON_TEXT,
      );
      await page.keyboard.up('Space');
      // The press opens New item in full (D-385): closed again, the focus comes back to the button.
      const dialog = page.getByRole('dialog', { name: 'New item' });
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });

  test('the split is one Tab stop; the arrows move between its parts; its menu chooses by digit; the kind chosen is kept across a reload', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(60_000);
    const { main } = await aStagedProject(page, signIn, api, tenant, 'Bölünmüş düğme');
    const split = main.getByRole('group', { name: 'New item' });
    await expect(split.locator('button[tabindex="0"]')).toHaveCount(1);
    const newItem = split.getByRole('button', { name: 'New item' });
    const more = split.getByRole('button', { name: 'Other kinds of item' });
    await newItem.focus();
    await page.keyboard.press('ArrowRight');
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('ArrowLeft');
    await expect(newItem).toBeFocused();
    await page.keyboard.press('Alt+ArrowDown');
    const menu = page.getByRole('menu', { name: 'Other kinds of item' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: /Task/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.press('1');
    await expect(menu).toBeHidden();
    // The kind chosen opens New item in full on it (D-385), the focus in its title.
    const dialog = page.getByRole('dialog', { name: 'New item' });
    await expect(dialog.getByRole('button', { name: 'Type: Stage' })).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(newItem).toBeVisible();
    await newItem.click();
    await expect(dialog.getByRole('button', { name: 'Type: Stage' })).toBeVisible();
  });

  test('a slow Create project waits after the grace and says Try again on a refusal, its width and its focus held; reduced motion fades in 100 ms @look', async ({
    page,
    signIn,
    tenant,
  }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await signIn();
    let refuse = (): void => undefined;
    const refusal = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    await page.route(`**/api/workspaces/${tenant.workspaceId}/projects`, async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }
      await refusal;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'UNAVAILABLE', message: 'Try later' } }),
      });
    });
    await page.goto(`/w/${tenant.slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Name').fill(uniqueName('Yavaş proje'));
    const create = dialog.getByRole('button', { name: 'Create project' });
    // Its laid-out width, not its box on screen: a press sinks the button a little (a transform), which moves nothing around it.
    const widthOf = (): Promise<number> =>
      create.evaluate((button) => Number.parseFloat(getComputedStyle(button).width));
    const width = await widthOf();
    expect(width).toBeGreaterThan(0);
    const phases = await create.evaluateHandle((button) => {
      const seen: string[] = [];
      const observer = new MutationObserver(() => {
        const phase = button.getAttribute('data-phase');
        if (phase) seen.push(phase);
        if (phase === 'pending') observer.disconnect();
      });
      observer.observe(button, { attributes: true, attributeFilter: ['data-phase'] });
      return seen;
    });
    await create.focus();
    await page.keyboard.press('Enter');
    await expect(create).toHaveAttribute('data-phase', 'pending');
    expect(await phases.jsonValue()).toContain('waiting');
    await expect(create).toHaveAttribute('aria-busy', 'true');
    // What a screen reader hears while it waits: the waiting words, once, in the button's polite line.
    await expect(dialog.getByRole('status').filter({ hasText: 'Creating…' })).toHaveCount(1);
    await expect(create).toBeFocused();
    expect(await widthOf(), 'the width while it waits').toBe(width);
    refuse();
    await expect(create).toHaveAttribute('data-phase', 'failed');
    await expect(create).toBeFocused();
    expect(await widthOf(), 'the width once refused').toBe(width);
    await expect(dialog.getByRole('status').filter({ hasText: 'Not created' })).toHaveCount(1);
    const shown = create.locator('[data-face][data-on]');
    await expect(shown).toContainText('Try again');
    const moving = await shown.evaluate((face) => getComputedStyle(face).transitionDuration);
    expect(moving, 'the coming face rises in').toBe('0.2s, 0.2s');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const calm = await shown.evaluate((face) => {
      const style = getComputedStyle(face);
      return { duration: style.transitionDuration, transform: style.transform };
    });
    expect(calm, 'under reduced motion: the calm fade, nothing rises').toEqual({
      duration: '0.1s',
      transform: 'none',
    });
    const ring = create.locator('[data-face] svg.action-spin');
    expect(await ring.evaluate((svg) => getComputedStyle(svg).animationName)).toBe('none');
  });

  test('a made project’s Created is heard once: the toast says it where a screen reader hears it, the button does not repeat it', async ({
    page,
    signIn,
    tenant,
  }) => {
    test.setTimeout(60_000);
    await signIn();
    await page.goto(`/w/${tenant.slug}/projects/new`);
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();
    const name = uniqueName('Duyulan proje');
    await dialog.getByLabel('Name').fill(name);
    // Read in the page on every change while the dialog is open: the dialog goes 600 ms after Created (`closeHoldMs`), and a
    // look taken once the toast is found can come after that on a busy machine, when there is no dialog left to ask about.
    const heard = await page.evaluateHandle((message) => {
      const record = { toastHidden: null as boolean | null, createdSaid: false };
      const look = (): void => {
        if (document.querySelector('[role="dialog"]') === null) return;
        const lines = [...document.querySelectorAll('[role="status"], [aria-live]')];
        if (lines.some((line) => line.textContent.trim() === 'Created')) record.createdSaid = true;
        if (record.toastHidden !== null) return;
        const toast = [...document.querySelectorAll('[data-work-toasts] *')]
          .filter((element) => element.textContent.includes(message))
          .at(-1);
        if (toast !== undefined)
          record.toastHidden = toast.closest('[aria-hidden="true"], [inert]') !== null;
      };
      new MutationObserver(look).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
      return record;
    }, `Created ${name}`);
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(page.locator('[data-work-toasts]').getByText(`Created ${name}`)).toBeVisible();
    // While the dialog still holds Created, the toast is outside everything the dialog hides from a screen reader, and no
    // polite line repeats the button's Created.
    expect(
      await heard.jsonValue(),
      'the toast, while the dialog is open, is not hidden from a screen reader',
    ).toEqual({ toastHidden: false, createdSaid: false });
  });

  test('axe finds nothing on the toolbar with its split, nor on the split’s open menu @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(60_000);
    const { main } = await aStagedProject(page, signIn, api, tenant, 'Düğme erişimi');
    await expectNoAxe(main.getByRole('group', { name: 'New item' }));
    await main.getByRole('button', { name: 'Other kinds of item' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expectNoAxe(page.getByRole('menu'));
  });
});
