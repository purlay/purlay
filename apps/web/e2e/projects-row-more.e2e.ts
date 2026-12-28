/**
 * A List row's menu button on a wide touch screen: with no pointer to hover, it is drawn on every row and pressed as it
 * stands, without covering the title's words. Under a mouse the row's buttons wait for the pointer, as they did.
 */
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

/** A title long enough to run to the cell's end at a tablet's width. */
const LONG = 'Iğdır şubesi için belediyeden alınacak izinlerin ve ölçülerin tamamlanması';

for (const [pointer, hasTouch] of [
  ['a finger', true],
  ['a mouse', false],
] as const)
  test.describe(`a List row’s menu under ${pointer}`, () => {
    test.use({ hasTouch, reducedMotion: 'reduce' });

    test(`is ${hasTouch ? 'there to press' : 'shown under the pointer'} at a tablet’s width @look`, async ({
      page,
      signIn,
      api,
      tenant,
    }) => {
      test.skip(isNarrow(page), 'a phone’s row has its own way to the menu');
      const owner = api('dogancan');
      const name = uniqueName('Menü');
      const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
      const [plan] = made.stages;
      if (plan === undefined) throw new Error('no stages');
      await addItem(owner, tenant.workspaceId, made.detail.id, LONG, { parentId: plan.id });
      await signIn();
      await page.setViewportSize({ width: 1024, height: 900 });
      await page.goto(made.path);
      await projectReady(page, name);
      const touchOnly = await page.evaluate(
        () => matchMedia('(pointer: coarse) and (hover: none)').matches,
      );
      test.skip(hasTouch && !touchOnly, 'this engine draws a touch screen as a mouse’s');

      const row = itemRow(page, LONG);
      const quick = row.locator('[data-row-ground="quick"]');
      const more = quick.getByRole('button', { name: /^More for / });
      if (!hasTouch) {
        await expect(quick).toHaveCSS('opacity', '0');
        await row.hover();
        await expect(quick).toHaveCSS('opacity', '1');
        await expect(quick.getByRole('button')).toHaveCount(4);
        return;
      }
      await expect(quick).toHaveCSS('opacity', '1');
      // The others are what a press on the row and its menu already do: the row's room is the title's.
      await expect(quick.getByRole('button')).toHaveCount(1);
      const words = await row.getByText(LONG).boundingBox();
      const button = await more.boundingBox();
      if (words === null || button === null) throw new Error('not laid out');
      expect(words.x + words.width, 'the title ends before the button').toBeLessThanOrEqual(
        button.x,
      );
      // A finger's 44 is pressed across the drawn 28, within the row's own height.
      const pressed = await more.evaluate((each) => {
        const box = each.getBoundingClientRect();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        return [
          [x - 21, y],
          [x + 21, y],
          [x, y - 15],
          [x, y + 15],
        ].filter(([px = 0, py = 0]) => each.contains(document.elementFromPoint(px, py))).length;
      });
      expect(pressed, 'sides of a 44 by 32 box that press the button').toBe(4);
      await more.tap();
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page.locator('[data-item-panel]')).toBeHidden();
    });
  });
