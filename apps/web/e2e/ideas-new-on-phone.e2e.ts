/**
 * New idea from anywhere on a phone, through the real server (D-450): chat's header offers it as a filled glyph at a phone's
 * width and not at a desk's; its sheet saves over chat, which stays, and its toast's Open goes to the idea. The drawer offers
 * New idea under its band, which closes it and opens the sheet, with the motion on, so the drawer's going does not take the focus from the
 * sheet; on a Projects screen the Projects toast says the saved idea. A guest is offered neither and loads none of it.
 *
 * Each test is a newcomer in a workspace of their own (`workspaceFor`), so the ideas it counts are its own.
 */
import type { Page } from '@playwright/test';
import type { Idea } from '@purlay/types';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { admitGuest } from './guest-fixture';
import { shellReady, skipReleaseNotes } from './support';

const PHONE = { width: 390, height: 844 };

interface Place {
  readonly owner: Newcomer;
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly channelId: string;
}

const aPlace = async (newcomer: (label: string) => Promise<Newcomer>): Promise<Place> => {
  const owner = await newcomer('new-idea-owner');
  const workspace = await workspaceFor(owner);
  const channel = await owner.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
    name: `yeni-${crypto.randomUUID().slice(0, 8)}`,
    type: 'public',
  });
  return { owner, workspace, channelId: channel.id };
};

/** The ideas awaiting a decision, where a new one lands, as the server says. */
const ideasOf = async (place: Place): Promise<readonly Idea[]> =>
  (
    await place.owner.api.get<{ data: Idea[] }>(
      `/api/workspaces/${place.workspace.id}/ideas?view=awaiting`,
    )
  ).data;

const openAt = async (page: Page, path: string): Promise<void> => {
  await skipReleaseNotes(page.context());
  await page.goto(path);
  await shellReady(page);
};

/** The channel's header: the screen's own `header`, inside its main region, so not the page's banner. */
const header = (page: Page): ReturnType<Page['locator']> =>
  page.getByRole('main').locator('header').first();

test.describe('New idea from anywhere on a phone', () => {
  test('chat’s header offers it on a phone; its sheet saves over chat, and Open goes to the idea @look', async ({
    newcomer,
    expectNoAxe,
  }) => {
    test.setTimeout(120_000);
    const place = await aPlace(newcomer);
    const page = await place.owner.page();
    const channel = `/w/${place.workspace.slug}/c/${place.channelId}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAt(page, channel);
    // A desk's header has the module's own screen for it, not this button.
    await expect(header(page).getByRole('button', { name: 'New idea' })).toBeHidden();

    await page.setViewportSize(PHONE);
    const button = header(page).getByRole('button', { name: 'New idea' });
    await expect(button).toBeVisible();
    await button.click();
    const sheet = page.getByRole('dialog', { name: 'New idea' });
    const title = sheet.getByRole('textbox', { name: 'Title' });
    await expect(title).toBeFocused();
    await expectNoAxe(page.locator('html'));
    await title.fill('Kanal başlığında arama');
    await title.press('Enter');
    await expect(sheet).toBeHidden();
    const toast = page.getByRole('status').filter({ hasText: 'F-1 added to Ideas' });
    await expect(toast).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/c/${place.channelId}$`));
    const saved = await ideasOf(place);
    expect(saved.map((idea) => [idea.title, idea.origin.source])).toEqual([
      ['Kanal başlığında arama', 'phone'],
    ]);

    await toast.getByRole('button', { name: 'Open' }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/ideas\\?idea=${saved[0]?.id ?? ''}`));
  });

  test('the drawer offers it; with the motion on, the sheet keeps the focus as the drawer goes', async ({
    newcomer,
  }) => {
    test.setTimeout(120_000);
    const place = await aPlace(newcomer);
    const page = await place.owner.page();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize(PHONE);
    await openAt(page, `/w/${place.workspace.slug}/c/${place.channelId}`);
    // The sheet's chunk is here before the drawer's press: one that comes after the drawer has gone finds the focus on the toggle,
    // where it belongs until then, and what is held below is the sheet and the drawer crossing.
    await header(page).getByRole('button', { name: 'New idea' }).click();
    const sheet = page.getByRole('dialog', { name: 'New idea' });
    await sheet.getByRole('textbox', { name: 'Title' }).press('Escape');
    await expect(sheet).toBeHidden();
    const toggle = page.getByRole('button', { name: 'Open navigation' });
    // Each time the toggle takes the focus: a bounce through it would blur the sheet's title, and a phone's keyboard with it.
    // Held by its element, as the page behind the open drawer is hidden from the roles.
    const toggleElement = await toggle.elementHandle();
    await toggleElement.evaluate((element) => {
      element.addEventListener('focus', () => {
        element.dataset['focused'] = String(Number(element.dataset['focused'] ?? '0') + 1);
      });
    });
    const timesFocused = async (): Promise<string> =>
      await toggleElement.evaluate((element) => element.dataset['focused'] ?? '0');
    await toggle.click();
    const drawer = page.getByRole('dialog', { name: 'Workspace' });
    const newIdea = drawer.getByRole('button', { name: 'New idea' });
    await expect(newIdea).toBeVisible();
    const beforeTheSheet = await timesFocused();
    await newIdea.click();
    const title = sheet.getByRole('textbox', { name: 'Title' });
    await expect(title).toBeFocused();
    // The drawer's leaving has ended once its panel is out of the page (by selector: behind the sheet the roles do not see it);
    // it gives the focus back in a task of its own after that, and that did not move it.
    await expect(page.locator('[role="dialog"]')).toHaveCount(1);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await expect(title).toBeFocused();
    expect(await timesFocused()).toBe(beforeTheSheet);
    await title.press('Escape');
    await expect(toggle).toBeFocused();
    expect(await ideasOf(place)).toEqual([]);
  });

  test('the header’s leaves the channel’s name its room: drawn from 360px, the drawer’s alone under it', async ({
    page,
    signIn,
    world,
  }) => {
    await signIn('bob');
    await skipReleaseNotes(page.context());
    // The channel whose header is fullest: its open questions are counted beside the views' glyph (#624).
    await page.goto(`/w/${world.workspace.slug}/c/${world.channels.api}`);
    await shellReady(page);
    const button = header(page).getByRole('button', { name: 'New idea' });
    const name = header(page).getByRole('heading', { level: 1 }).getByRole('button');
    for (const [width, drawn] of [
      [390, true],
      [360, true],
      [359, false],
      [320, false],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await expect(button).toBeVisible({ visible: drawn });
      // Polled: the stylesheet shows the button before the script has taken the sidebar out, and until then the name has no room.
      await expect
        .poll(
          () =>
            name.evaluate((element) => ({
              shown: element.clientWidth > 0,
              cut: element.scrollWidth > element.clientWidth,
            })),
          { message: `the name at ${String(width)}px` },
        )
        .toEqual({ shown: true, cut: false });
    }
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Workspace' }).getByRole('button', { name: 'New idea' }),
    ).toBeVisible();
  });

  test('on a Projects screen, the Projects toast says the saved idea @look', async ({
    newcomer,
  }) => {
    test.setTimeout(120_000);
    const place = await aPlace(newcomer);
    const page = await place.owner.page();
    await page.setViewportSize(PHONE);
    await openAt(page, `/w/${place.workspace.slug}/projects`);
    await page.getByRole('button', { name: 'Open navigation' }).press('Enter');
    const newIdea = page
      .getByRole('dialog', { name: 'Workspace' })
      .getByRole('button', { name: 'New idea' });
    await newIdea.focus();
    // The keyboard's ring sits on the filled button with no gap, in the ink that shows on its fill: blue on blue is unseen.
    await expect(newIdea).toHaveCSS('outline-style', 'solid');
    await expect(newIdea).toHaveCSS('outline-offset', '0px');
    expect(
      await newIdea.evaluate((element) => {
        const style = getComputedStyle(element);
        const swatch = document.createElement('span');
        swatch.style.color = 'var(--focus-on-fill)';
        element.append(swatch);
        const onFill = getComputedStyle(swatch).color;
        swatch.remove();
        return style.outlineColor === onFill;
      }),
    ).toBe(true);
    await newIdea.press('Enter');
    const title = page.getByRole('dialog', { name: 'New idea' }).getByRole('textbox', {
      name: 'Title',
    });
    await title.fill('Pano sütun genişliği');
    await title.press('Enter');
    await expect(page.getByText('F-1 added to Ideas')).toBeVisible();
    await expect(page).toHaveURL(/\/projects$/);
    expect((await ideasOf(place)).map((idea) => idea.title)).toEqual(['Pano sütun genişliği']);
  });

  test('a guest is offered neither, and loads none of it', async ({ newcomer, world }) => {
    test.setTimeout(120_000);
    const place = await aPlace(newcomer);
    const guest = await newcomer('new-idea-guest');
    await admitGuest(
      world.database,
      place.workspace.id,
      place.owner.userId,
      guest.userId,
      [place.channelId],
      ['projects'],
    );
    const page = await guest.page();
    const loaded: string[] = [];
    page.on('request', (request) => {
      loaded.push(request.url());
    });
    await page.setViewportSize(PHONE);
    await openAt(page, `/w/${place.workspace.slug}/c/${place.channelId}`);
    await expect(header(page).getByRole('button', { name: 'Open navigation' })).toBeVisible();
    await expect(header(page).getByRole('button', { name: 'New idea' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    const drawer = page.getByRole('dialog', { name: 'Workspace' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'New idea' })).toHaveCount(0);
    expect(loaded.filter((url) => url.includes('new-idea-anywhere'))).toEqual([]);
  });
});
