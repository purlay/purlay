/**
 * The List's column heads under a coarse pointer that can hover, a touch screen with a trackpad: the chevron is always
 * there, so an end-aligned head's words stay clear of it, hovered and focused too (D-440). Which rule wins is the
 * browser's to say.
 */
import { expect, test } from './fixtures';
import { makeProject, populate, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

/** Blink's own settings for a primary pointer that is coarse (2) and can hover (2). */
const COARSE_HOVER =
  '--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=2,availableHoverTypes=2';

test.use({ launchOptions: { args: [COARSE_HOVER] } });

test('an end-aligned head keeps its words clear of the chevron, hovered and focused', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  // A phone's List has no column heads.
  test.skip(isNarrow(page), 'column heads are a desk’s');
  const owner = api('dogancan');
  const name = uniqueName('Dokunmatik');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    leadId: tenant.userIds.dogancan,
  });
  await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
  await signIn();
  await page.goto(made.path);
  await projectReady(page, name);

  const head = page.locator('[data-head-col="estimate"]');
  /** The room the head's words leave at their start, where the chevron stands. */
  const room = (): Promise<number> =>
    head.evaluate((element) => {
      const words = element.querySelector('[data-sort-zone]') ?? element;
      const chevron = element.querySelector('[data-head-menu]');
      if (chevron === null) throw new Error('the head has no chevron');
      return (
        words.getBoundingClientRect().left +
        parseFloat(getComputedStyle(words).paddingLeft) -
        chevron.getBoundingClientRect().right
      );
    });

  await expect(head.locator('[data-head-menu]')).toHaveCSS('opacity', '1');
  expect(await room()).toBeGreaterThanOrEqual(0);
  await head.hover();
  await expect.poll(room).toBeGreaterThanOrEqual(0);
  await page.mouse.move(0, 0);
  await head.focus();
  await expect.poll(room).toBeGreaterThanOrEqual(0);
});
