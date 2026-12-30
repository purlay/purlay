/**
 * Single-key shortcuts turned off and on again, end to end (D-453, WCAG 2.1.4): off from the Keyboard shortcuts settings page, a
 * letter or a digit does nothing where it was a shortcut — Projects' C, I, D, 1…9 and J, Fikirler's C and its digits, the review
 * session's digits, Y, S, H, J and K — while ⌘K, the arrows,
 * Enter and Escape work and a letter typed in a field is still a letter; the choice outlives a reload; on again from the shortcut
 * list (⌘/), the same keys act.
 *
 * "Does nothing" is read after a key that does something (⌘K), so the press before it was handled when the page is looked at; and
 * every claim about an item is held against the server's snapshot.
 */
import type { Locator, Page } from '@playwright/test';
import { messageId, type Idea } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, snapshotOf } from './projects-world';
import { isNarrow, shellReady, skipReleaseNotes, uniqueName, wallClock } from './support';

const SWITCH = 'Single-key shortcuts';

/** ⌘K opens the palette and Escape closes it: the keys before it have been handled, and chords still work. */
const chordsStillWork = async (page: Page): Promise<void> => {
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
};

const panelOf = (page: Page): Locator => page.locator('[data-item-panel]');

test.describe('single-key shortcuts', () => {
  test.beforeEach(({ page }) => {
    test.skip(isNarrow(page), 'a keyboard’s keys are the same at every width');
  });

  test('off, Projects’ single keys do nothing and ⌘K still works; kept across a reload; on again, they act @look', async ({
    page,
    signIn,
    api,
    tenant,
    expectNoAxe,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const name = uniqueName('Tek tuş kapalı');
    const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
    const [plan] = made.stages;
    if (plan === undefined) throw new Error('no stages');
    const first = await addItem(owner, tenant.workspaceId, made.detail.id, 'Birinci iş', {
      parentId: plan.id,
    });
    const second = await addItem(owner, tenant.workspaceId, made.detail.id, 'İkinci iş', {
      parentId: plan.id,
    });
    const itemNow = async (
      id: string,
    ): Promise<{ assigneeId: string | null; statusId: string }> => {
      const found = (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).find(
        (item) => item.id === id,
      );
      return { assigneeId: found?.assigneeId ?? null, statusId: found?.statusId ?? '' };
    };
    await skipReleaseNotes(page.context());
    await signIn();

    // Off, on the settings page: a check box with its name and what it turns off.
    await page.goto(`/w/${tenant.slug}/settings/shortcuts`);
    await shellReady(page);
    const setting = page.getByRole('main').getByRole('checkbox', { name: SWITCH });
    await expect(setting).toBeChecked();
    await setting.uncheck();
    await expect(setting).not.toBeChecked();
    await expectNoAxe(page.getByRole('main'));

    await page.goto(made.path);
    await projectReady(page, name);
    const row = itemRow(page, first.title);
    await row.focus();
    for (const key of ['i', '2', 'd']) await page.keyboard.press(key);
    await chordsStillWork(page);
    await expect(page.locator('[data-cell-editor]')).toHaveCount(0);
    expect(await itemNow(first.id)).toEqual({ assigneeId: null, statusId: first.statusId });
    // C anywhere on the screen: no add line opens to take the focus, which ⌘K's palette gives back to the row.
    await row.focus();
    await page.keyboard.press('c');
    await chordsStillWork(page);
    await expect(row).toBeFocused();
    // Enter still opens the item; J does not walk to the next one, the panel's Next button draws no key.
    await row.focus();
    await page.keyboard.press('Enter');
    const title = panelOf(page).getByRole('textbox', { name: 'Title' });
    await expect(title).toHaveValue(first.title);
    await title.focus();
    await title.blur();
    await page.keyboard.press('j');
    await chordsStillWork(page);
    await expect(title).toHaveValue(first.title);
    // The palette gave the focus back to the page: Escape is the panel's from inside it.
    await panelOf(page).getByRole('button', { name: 'Close' }).focus();
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);

    // Kept across a reload: the shortcut list opens with its switch off, focused, and the single-key rows say Off.
    await page.reload();
    await projectReady(page, name);
    await page.keyboard.press('ControlOrMeta+/');
    const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const sheetSwitch = sheet.getByRole('checkbox', { name: SWITCH });
    await expect(sheetSwitch).toBeFocused();
    await expect(sheetSwitch).not.toBeChecked();
    await expect(
      sheet.locator('li', { hasText: 'Assign the focused item, or the chosen ones, to me' }),
    ).toContainText('Off');
    await expectNoAxe(sheet);

    // On again from the list: the same keys act.
    await page.keyboard.press('Space');
    await expect(sheetSwitch).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await row.focus();
    await page.keyboard.press('i');
    await expect.poll(async () => (await itemNow(first.id)).assigneeId).not.toBeNull();
    await row.focus();
    await page.keyboard.press('Enter');
    await title.focus();
    await title.blur();
    await page.keyboard.press('j');
    await expect(title).toHaveValue(second.title);
  });

  test('off, Fikirler’s C and digits do nothing, a letter typed in a field is still a letter', async ({
    page,
    signIn,
    api,
    tenant,
  }) => {
    test.setTimeout(90_000);
    const owner = api('dogancan');
    const title = uniqueName('Tek tuşla puanlanmayan fikir');
    await owner.post<Idea>(`/api/workspaces/${tenant.workspaceId}/ideas`, {
      id: messageId(wallClock()),
      title,
      detail: { kind: 'idea' },
      source: 'web',
    });
    await skipReleaseNotes(page.context());
    await signIn();
    await page.goto(`/w/${tenant.slug}/settings/shortcuts`);
    await shellReady(page);
    await page.getByRole('main').getByRole('checkbox', { name: SWITCH }).uncheck();

    await page.goto(`/w/${tenant.slug}/projects/ideas`);
    await shellReady(page);
    const row = page.locator('[data-idea-row]', { hasText: title });
    await expect(row).toBeVisible();
    await row.focus();
    await page.keyboard.press('3');
    await page.keyboard.press('c');
    await chordsStillWork(page);
    await expect(page.getByRole('dialog', { name: 'New idea' })).toHaveCount(0);
    await expect(page.locator('[data-idea-panel]')).toHaveCount(0);
    // The button still captures, and a field takes a letter and a digit in either state.
    await page.getByRole('main').getByRole('button', { name: 'New idea' }).click();
    const field = page
      .getByRole('dialog', { name: 'New idea' })
      .getByRole('textbox', { name: 'Title' });
    await expect(field).toBeFocused();
    await page.keyboard.type('c3');
    await expect(field).toHaveValue('c3');
  });

  test('off, the review session’s digits, Y, S, H, J and K do nothing; the arrows still move @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const owner = await newcomer('single-keys-review');
    const workspace = await workspaceFor(owner);
    const capture = async (title: string): Promise<Idea> =>
      await owner.api.post<Idea>(`/api/workspaces/${workspace.id}/ideas`, {
        id: messageId(wallClock()),
        title,
        detail: { kind: 'idea' },
        source: 'web',
      });
    const first = await capture('Kısayolsuz incelenen fikir');
    const second = await capture('Ok tuşuyla gelinen fikir');
    const page = await owner.page();
    await skipReleaseNotes(page.context());
    await page.goto(`/w/${workspace.slug}/settings/shortcuts`);
    await shellReady(page);
    await page.getByRole('main').getByRole('checkbox', { name: SWITCH }).uncheck();

    await page.goto(`/w/${workspace.slug}/projects/ideas?review=1`);
    await shellReady(page);
    const session = page.locator('[data-idea-review]');
    const heading = (title: string): Locator =>
      session.getByRole('heading', { level: 2, name: title });
    await expect(heading(first.title)).toBeFocused();
    // Neither drawn nor said: Skip and Previous keep only their arrows, a decision its name.
    const skip = session.getByRole('button', { name: 'Skip' });
    await expect(skip).toHaveAttribute('aria-keyshortcuts', 'ArrowRight');
    await expect(skip.locator('kbd')).toHaveCount(0);
    await expect(session.getByRole('button', { name: 'Do' })).not.toHaveAttribute(
      'aria-keyshortcuts',
    );
    await expectNoAxe(session);

    for (const key of ['3', '5', '8', 'y', 's', 'h', 'j', 'k']) await page.keyboard.press(key);
    // → after them: had J skipped, it would have reached the summary, not the second idea.
    await page.keyboard.press('ArrowRight');
    await expect(heading(second.title)).toBeFocused();
    await expect(session.getByRole('textbox', { name: 'Reason' })).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(heading(first.title)).toBeFocused();
    const read = await owner.api.get<{ idea: Idea }>(
      `/api/workspaces/${workspace.id}/ideas/${first.id}`,
    );
    expect(read.idea.score).toBeNull();
    expect(read.idea.state.status).toBe('new');
  });
});
