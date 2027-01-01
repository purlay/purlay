/**
 * What forced colours (a Windows contrast theme) would leave untold (#2785), as a browser computes it: the row the keys or
 * the pointer stand on in a list whose field keeps the focus, a chosen radio, filter and emoji. Each is a fill otherwise,
 * which forced colours drop, so each takes an edge or a mark in the system's highlight.
 *
 * Chromium alone: Playwright's WebKit answers `(forced-colors: active)` when it is emulated but does not force the palette.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { makeProject, populate, projectReady } from './projects-world';
import { isNarrow, onEngine, shellReady, uniqueName } from './support';

test.use({ ownPeople: { others: ['alice', 'bob', 'carol'], per: 'file' } });

const forced = (page: Page): Promise<void> => page.emulateMedia({ forcedColors: 'active' });

/** The ids of the rows drawn with an edge, and of the one the field that walks them names. */
const edgesOf = (options: Locator): Promise<{ edged: string[]; named: string }> =>
  options.evaluateAll((rows) => ({
    edged: rows.filter((row) => getComputedStyle(row).outlineStyle !== 'none').map((row) => row.id),
    named: document.activeElement?.getAttribute('aria-activedescendant') ?? '',
  }));

/** The edge is on the row reached and on no other, as it opens and after the keys have moved. */
const keepsTheEdge = async (page: Page, options: Locator, what: string): Promise<void> => {
  await expect(options.nth(1), `${what}: two to walk`).toBeVisible();
  const reached = async (): Promise<string> => {
    await expect
      .poll(
        async () => {
          const { edged, named } = await edgesOf(options);
          return named !== '' && edged.join() === named;
        },
        { message: `${what}: the row reached alone has the edge` },
      )
      .toBe(true);
    return (await edgesOf(options)).named;
  };
  const before = await reached();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await edgesOf(options)).named, { message: what }).not.toBe(before);
  await reached();
};

test.describe('forced colours keep what a fill alone would tell (#2785)', () => {
  test.beforeEach(({ page }) => {
    test.skip(!onEngine(test.info(), 'chromium'), 'only Chromium forces the palette');
    test.skip(isNarrow(page), 'the keys walk these at a desk');
  });

  test('the palette and what the composer suggests show the row the keys are on @look', async ({
    page,
    signIn,
    api,
    tenant,
    room,
  }) => {
    const owner = api('dogancan');
    const made = await makeProject(
      owner,
      { id: tenant.workspaceId, slug: tenant.slug },
      uniqueName('Karşıtlık'),
      { leadId: tenant.userIds.dogancan },
    );
    await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    // Two people to mention whose names begin alike, and the viewer's own.
    const channel = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    await forced(page);
    await page.goto(channel.path);
    await shellReady(page);

    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await keepsTheEdge(page, palette.getByRole('option'), 'the palette');
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);

    const box = page.locator('[data-composer]').first();
    for (const [what, typed, list] of [
      ['the emoji by name', ':sm', 'Emoji'],
      ['the commands', '/', 'Commands'],
      ['the people to mention', '@a', 'People to mention'],
      ['the items to refer to', `#${made.detail.key}-`, 'Items to refer to'],
    ] as const) {
      await box.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      await box.pressSequentially(typed);
      const listed = page.getByRole('listbox', { name: list });
      await expect(listed, what).toBeVisible();
      await expect(listed).not.toHaveAttribute('aria-busy', 'true');
      await keepsTheEdge(page, listed.getByRole('option'), what);
      await page.keyboard.press('Escape');
      await expect(listed).toHaveCount(0);
    }
  });

  test('a picker, the find of Add link and a comment’s mention show the row the keys are on @look', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    const owner = api('dogancan');
    const name = uniqueName('Seçim');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
      leadId: tenant.userIds.dogancan,
    });
    const { busy } = await populate(owner, tenant.workspaceId, made, tenant.userIds.dogancan);
    await signIn();
    await forced(page);
    await page.goto(`${made.path}?item=${busy.id}`);
    await projectReady(page, name);
    const panel = page.locator('[data-item-panel]');

    // The pickers drawn as the menu is (person, stage, label, field) share one row; the stage's stands for them.
    await panel.getByRole('button', { name: /^Stage:/ }).click();
    const stages = page.getByRole('listbox');
    await expect(stages).toBeVisible();
    // It opens on the stage the item is in, its first.
    await keepsTheEdge(page, stages.getByRole('option'), 'the stage picker');
    await page.keyboard.press('Escape');
    await expect(stages).toHaveCount(0);

    await panel.getByRole('button', { name: 'Add link' }).click();
    const popover = page.getByRole('dialog', { name: 'Add link' });
    await popover.getByRole('combobox', { name: /Find an item/ }).fill('a');
    await keepsTheEdge(page, popover.getByRole('option'), 'the find of Add link');
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);

    await panel.getByRole('button', { name: 'Mention' }).click();
    const people = page.getByRole('listbox');
    await keepsTheEdge(page, people.getByRole('option'), 'a comment’s mention');
  });

  test('a chosen radio, filter and emoji are told from the rest @look', async ({
    page,
    signIn,
    tenant,
    room,
  }) => {
    await signIn();
    await forced(page);
    await page.goto(`/w/${tenant.slug}/settings/preferences`);
    await shellReady(page);
    // The dot is what a chosen radio draws: in the highlight, not in the ground's own colour.
    const radio = page.getByRole('radio', { name: /English/ });
    await expect(radio).toBeChecked();
    // The box's own fill is the system's ground there: a dot painted as it is, is not seen.
    await expect(radio.locator('xpath=following-sibling::*')).not.toHaveCSS(
      'background-color',
      await radio.evaluate((element) => getComputedStyle(element).backgroundColor),
    );

    await page.goto(`/w/${tenant.slug}/settings/members`);
    const filter = page.getByRole('group', { name: 'Membership access' });
    await expect(filter.getByRole('button', { name: 'Members' })).toHaveCSS(
      'outline-style',
      'solid',
    );
    await expect(filter.getByRole('button', { name: 'Guests' })).toHaveCSS('outline-style', 'none');

    // A message of the test's own, so the second emoji is the viewer's choice and no other test's.
    const own = await room({ messages: [{ by: 'alice', text: 'Tepki bekliyor' }] });
    await page.goto(own.path);
    await shellReady(page);
    const message = page.locator('[data-message-list] [data-message-id]').last();
    const open = async (): Promise<void> => {
      await message.focus();
      await message.getByRole('button', { name: 'Add reaction' }).press('Enter');
    };
    const tiles = page.getByRole('menu').getByRole('menuitemcheckbox');
    await open();
    await expect(tiles.nth(0)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(tiles.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(message.getByRole('button', { name: /1 reaction$/ })).toBeVisible();
    await open();
    await expect(tiles.nth(1)).toHaveAttribute('aria-checked', 'true');
    // The focus is on the first, so the edge of the second is the choice's and not the focus ring's.
    await expect(tiles.nth(0)).toBeFocused();
    await expect(tiles.nth(1)).toHaveCSS('outline-style', 'solid');
    await expect(tiles.nth(2)).toHaveCSS('outline-style', 'none');
  });
});
