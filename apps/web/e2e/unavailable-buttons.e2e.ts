/**
 * A button that cannot be pressed does not answer the pointer: hovered and held it looks as it does at rest, in every variant,
 * in Chat, Settings and Projects. A filled one once took its hover's blue under the grey words of a disabled button (1.35:1),
 * because `not-focus-visible:hover:` outranks `disabled:`; which rule wins only the browser says.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { makeProject, projectReady } from './projects-world';
import { shellReady, uniqueName } from './support';

/** Everything a hover or a press changes on a button, once its transition is over. */
const lookOf = (button: Locator): Promise<Readonly<Record<string, string>>> =>
  button.evaluate(async (element) => {
    await Promise.allSettled(element.getAnimations().map((each) => each.finished));
    const style = getComputedStyle(element);
    return {
      fill: style.backgroundColor,
      words: style.color,
      edge: style.borderTopColor,
      shadow: style.boxShadow,
      filter: style.filter,
    };
  });

const expectNoAnswer = async (page: Page, button: Locator, what: string): Promise<void> => {
  await button.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const resting = await lookOf(button);
  // Playwright waits for a button to be enabled before it hovers it, and this one never is.
  await button.hover({ force: true });
  expect(await button.evaluate((element) => element.matches(':hover')), `${what}: hovered`).toBe(
    true,
  );
  expect(await lookOf(button), `${what}: hovered`).toEqual(resting);
  await page.mouse.down();
  expect(await lookOf(button), `${what}: held`).toEqual(resting);
  await page.mouse.move(0, 0);
  await page.mouse.up();
};

/**
 * The page's own button, made unavailable where it stands: its look is all that is asked. React did not disable it, so it
 * would still hand the press to a menu's trigger; one that React disables does not.
 */
const disable = (button: Locator): Promise<void> =>
  button.evaluate((element) => {
    element.setAttribute('disabled', '');
    element.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
    });
  });

test.describe('a button that cannot be pressed', () => {
  test('keeps its resting look under the pointer, in every variant @look', async ({
    page,
    signIn,
    tenant,
  }) => {
    await page.goto('/__gallery');
    const buttons = page
      .locator('section:has(> h2:text-is("Buttons"))')
      .first()
      .getByRole('button');
    await expect(buttons).toHaveCount(7);
    for (const button of await buttons.all()) {
      await disable(button);
      await expectNoAnswer(page, button, (await button.textContent()) ?? '');
    }

    // The quiet danger is not in the gallery: the one that offers to delete the workspace.
    await signIn();
    await page.goto(`/w/${tenant.slug}/settings/general`);
    const quietDanger = page.getByRole('button', { name: 'Delete workspace…' });
    await disable(quietDanger);
    await expectNoAnswer(page, quietDanger, 'the quiet danger');
  });

  test('is Send while there is nothing to send @look', async ({ page, signIn, room }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await page.goto(made.path);
    await shellReady(page);
    const send = page
      .locator('[data-composer-card]')
      .getByRole('button', { name: 'Send', exact: true });
    await expect(send).toHaveAttribute('aria-disabled', 'true');
    await expectNoAnswer(page, send, 'Send');
  });

  test('is a primary of Projects, and each part of its split @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const name = uniqueName('Kapalı düğme');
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
    const main = page.getByRole('main');
    for (const part of ['New item', 'Other kinds of item']) {
      const button = main.getByRole('button', { name: part, exact: true });
      await disable(button);
      await expectNoAnswer(page, button, part);
    }
    await page.goto(`/w/${tenant.slug}/projects/ideas`);
    const newIdea = main.getByRole('button', { name: 'New idea' }).first();
    await disable(newIdea);
    await expectNoAnswer(page, newIdea, 'New idea');
  });
});
