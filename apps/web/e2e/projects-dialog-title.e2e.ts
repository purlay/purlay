/**
 * The title of Projects' shared window (`work-dialog.tsx`) on a phone (#2843): a name with no space is whole, inside the
 * window and clear of the close button. Asked by closing a stage, whose title carries the stage's whole name.
 */
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady, stageRow } from './projects-world';
import { uniqueName } from './support';

const PHONE_WIDTHS = [390, 320] as const;
/** As long as an item's title may be, with nowhere to break. */
const UNBROKEN = 'Sürümhazırlığı'.repeat(15).slice(0, 200);

test('a long word in a window’s title is whole and beside the close button on a phone', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const name = uniqueName('Uzun başlık');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const [stage] = made.stages;
  if (stage === undefined) throw new Error('Staged delivery made no stage');
  await owner.patch(`/api/workspaces/${tenant.workspaceId}/work-items/${stage.id}`, {
    title: UNBROKEN,
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Açık iş', { parentId: stage.id });
  await signIn();
  // Asked at a desk, where the stage's row has the button; the window stays as the screen narrows.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(made.path);
  await projectReady(page, name);
  const row = stageRow(page, UNBROKEN);
  await row.hover();
  await row.getByRole('button', { name: 'Close stage' }).click();
  const dialog = page.getByRole('dialog', { name: `Close “${UNBROKEN}”?` });
  await expect(dialog).toBeVisible();

  for (const width of PHONE_WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          dialog.evaluate((window) => {
            const title = window.querySelector('h2');
            const close = window.querySelector('button[aria-label="Close"]');
            const words = title?.parentElement?.nextElementSibling;
            if (title === null || close === null || words === null || words === undefined)
              return null;
            const head = title.getBoundingClientRect();
            const frame = window.getBoundingClientRect();
            return {
              cutAbove: head.top < frame.top,
              cutAcross: title.scrollWidth > title.clientWidth,
              underClose: head.right > close.getBoundingClientRect().left,
              overWhatFollows: head.bottom > words.getBoundingClientRect().top,
            };
          }),
        { message: `the title at ${String(width)}px` },
      )
      .toEqual({ cutAbove: false, cutAcross: false, underClose: false, overWhatFollows: false });
  }

  // A title taller than what a short screen leaves: the window scrolls, and its buttons stay at its foot.
  await page.setViewportSize({ width: 320, height: 420 });
  for (const button of await dialog.locator('[data-sheet-buttons] button').all())
    await expect(button).toBeInViewport({ ratio: 1 });
});
