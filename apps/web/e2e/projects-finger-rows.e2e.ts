/**
 * The rows of an item's menu and of the pickers it opens, for a finger and for a mouse (#2535): 44px where the pointer is a
 * finger, at every width, and the desk's 32px under a mouse in the same window. Measured at a tablet's width and a desk's.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { addCondition, addItem, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName, wallClock } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const WIDTHS = [1024, 1440] as const;

/** The heights and widths that are laid out, whatever a popover's arrival scales them to. */
const sizes = (
  controls: Locator,
): Promise<readonly { readonly name: string; readonly w: number; readonly h: number }[]> =>
  controls.evaluateAll((all) =>
    all.map((each) => {
      const box = each as HTMLElement;
      return {
        name: (box.getAttribute('aria-label') ?? box.textContent).trim(),
        w: box.offsetWidth,
        h: box.offsetHeight,
      };
    }),
  );

/** Every control of one kind is as high as the pointer asks; `square` ones are as wide too. */
const expectSize = async (
  controls: Locator,
  side: 32 | 36 | 44,
  what: string,
  square = false,
): Promise<void> => {
  await expect(controls.first(), what).toBeVisible();
  const wrong = (await sizes(controls)).filter(
    (size) => size.h !== side || (square && size.w !== side),
  );
  expect(wrong, `${what}: every one ${String(side)}px`).toEqual([]);
};

const measure = async (page: Page, title: string, side: 32 | 44): Promise<void> => {
  // A finger's long press and a mouse's second button both ask for the row's menu.
  const openMenu = async (): Promise<Locator> => {
    await itemRow(page, title).getByText(title).click({ button: 'right' });
    return page.getByRole('menu');
  };

  let menu = await openMenu();
  await expectSize(menu.getByRole('menuitem'), side, 'the item menu’s rows');
  await menu.getByRole('menuitem', { name: 'Move to stage…' }).click();
  const places = page.getByRole('listbox', { name: 'Move to stage…' });
  await expectSize(places.getByRole('option'), side, 'the place picker’s rows');
  const find = page.getByRole('combobox', { name: 'Move to stage…' });
  await expectSize(find, side, 'the place picker’s field');
  await page.keyboard.press('Escape');
  await expect(places).toBeHidden();

  menu = await openMenu();
  await menu.getByRole('menuitem', { name: /^Change due date/ }).click();
  const picker = page.getByRole('dialog').filter({ has: page.locator('[data-day]') });
  // The field is a form's own 36 under a mouse, and a finger's 44 as the rows are.
  await expectSize(picker.locator('input'), side === 32 ? 36 : side, 'the date picker’s field');
  await expectSize(
    picker.locator('button:not([data-day]):not([aria-label])'),
    side,
    'the date picker’s quick rows',
  );
  await expectSize(
    picker.locator('button[aria-label]:not([data-day])'),
    side,
    'the date picker’s month buttons',
    true,
  );
  await expectSize(picker.locator('button[data-day]'), side, 'the date picker’s days', true);
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  // "Change due date" opened the item's panel for its picker: the next Escape closes it.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-item-panel]')).toBeHidden();

  await page.getByRole('main').getByRole('button', { name: 'Filter', exact: true }).click();
  menu = page.getByRole('menu');
  await expectSize(menu.getByRole('menuitem'), side, 'the filter menu’s rows');
  await menu.getByRole('menuitem', { name: 'More filters…' }).click();
  const card = page.getByRole('dialog', { name: 'Filter', exact: true });
  const statuses = await addCondition(page, card, 'Status');
  await expectSize(statuses.getByRole('checkbox'), side, 'a condition’s values');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
};

/** The fields that search, and the rows of what a search or an "@" finds. */
const measureSearches = async (page: Page, title: string, side: 32 | 44): Promise<void> => {
  const searched = async (within: Locator, what: string): Promise<void> => {
    await expectSize(within.getByRole('combobox'), side, `${what}’s field`);
    await expectSize(within.getByRole('option'), side, `${what}’s rows`);
    await page.keyboard.press('Escape');
    await expect(within).toBeHidden();
  };

  await itemRow(page, title).locator('[data-cell="labels"]').click();
  await searched(page.getByRole('dialog', { name: /^Labels of / }), 'the label picker');

  await itemRow(page, title).getByText(title).click();
  const panel = page.locator('[data-item-panel]');
  await panel.getByRole('button', { name: 'Nobody', exact: true }).click();
  await searched(
    page.getByRole('dialog').filter({ has: page.getByRole('combobox') }),
    'the person picker',
  );

  await panel.getByRole('button', { name: 'Add link' }).click();
  const link = page.getByRole('dialog', { name: 'Add link' });
  await link.getByRole('combobox', { name: /Find an item/ }).fill('Belediye');
  await searched(link, 'the link search');

  await panel.getByPlaceholder(/type @ to mention/).pressSequentially('@');
  const mentions = page.getByRole('listbox');
  await expectSize(mentions.getByRole('option'), side, 'the mention list’s rows');
};

for (const [pointer, hasTouch, side] of [
  ['a finger', true, 44],
  ['a mouse', false, 32],
] as const)
  test.describe(`an item’s menu and pickers under ${pointer}`, () => {
    test.use({ hasTouch, reducedMotion: 'reduce' });

    test(`have rows of ${String(side)}px in a tablet’s window and a desk’s`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.skip(isNarrow(page), 'the phone’s rows are the narrow window’s, measured with it');
      const owner = api('dogancan');
      const name = uniqueName('Parmak');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
      const [plan] = made.stages;
      if (plan === undefined) throw new Error('no stages');
      const title = 'Iğdır şubesi ölçüsü';
      await addItem(owner, tenant.workspaceId, made.detail.id, title, { parentId: plan.id });
      await signIn();
      await page.goto(made.path);
      await projectReady(page, name);
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      test.skip(hasTouch && !coarse, 'this engine draws a touch screen as a mouse’s');
      expect(coarse).toBe(hasTouch);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await measure(page, title, side);
      }
    });

    test(`have search fields, and link and mention rows, of ${String(side)}px`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.skip(isNarrow(page), 'the phone’s rows are the narrow window’s, measured with it');
      const owner = api('dogancan');
      const name = uniqueName('Arama');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
      const [plan] = made.stages;
      if (plan === undefined) throw new Error('no stages');
      const title = 'Iğdır şubesi ölçüsü';
      const under = { parentId: plan.id };
      await addItem(owner, tenant.workspaceId, made.detail.id, title, under);
      await addItem(owner, tenant.workspaceId, made.detail.id, 'Belediye izni', under);
      await owner.post(`/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/labels`, {
        id: messageId(wallClock()),
        name: 'İzmir',
        tone: 'neutral',
      });
      await signIn();
      await page.setViewportSize({ width: 1024, height: 900 });
      // The Labels column, whose cell opens the label picker.
      await page.goto(`${made.path}?cols=status,labels`);
      await projectReady(page, name);
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      test.skip(hasTouch && !coarse, 'this engine draws a touch screen as a mouse’s');
      expect(coarse).toBe(hasTouch);
      await measureSearches(page, title, side);
    });
  });
