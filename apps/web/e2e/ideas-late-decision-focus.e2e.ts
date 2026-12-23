/**
 * Where the focus is after a notice of a decision answered late (#2367): the person is writing in Chat; Undo leaves them in
 * the composer they came from, and Open lands on the idea it opened, in a wide window and in a narrow one. Through the real
 * server, its answer held back until the person has left Ideas.
 */
import { messageId } from '@purlay/types';
import type { Page, Route } from '@playwright/test';
import { expect, test, workspaceFor, type Newcomer } from './fixtures';
import { shellReady, skipReleaseNotes, wallClock } from './support';

const TITLE = 'Arşivlenen kanallar aramada kalsın';

/** An owner writing in a channel, with a Hayır on an idea sent and not yet answered. */
const writingWhileAsked = async (
  newcomer: (label: string) => Promise<Newcomer>,
): Promise<{ page: Page; composer: ReturnType<Page['getByRole']>; held: Route }> => {
  const owner = await newcomer('late-focus-owner');
  const workspace = await workspaceFor(owner);
  const channel = await owner.api.post<{ id: string; name: string }>(
    `/api/workspaces/${workspace.id}/channels`,
    { name: `gec-${crypto.randomUUID().slice(0, 8)}`, type: 'public' },
  );
  const idea = await owner.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/ideas`, {
    id: messageId(wallClock()),
    title: TITLE,
    detail: { kind: 'idea' },
    source: 'web',
  });
  const page = await owner.page();
  await skipReleaseNotes(page.context());
  await page.goto(`/w/${workspace.slug}/projects/ideas`);
  await shellReady(page);
  await page.locator(`[data-idea-row="${idea.id}"]`).click();
  const asked = Promise.withResolvers<Route>();
  await page.route('**/ideas/*/decision', (route) => {
    asked.resolve(route);
  });
  const panel = page.locator('[data-idea-panel]');
  await panel.getByRole('button', { name: /^No/ }).click();
  await panel.getByRole('textbox', { name: 'Reason' }).fill('Aramada zaten çıkıyor');
  await panel.getByRole('button', { name: 'Save decision' }).click();
  const held = await asked.promise;
  // To Chat inside the app, as the router reads it: the request in the air stays.
  await page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, `/w/${workspace.slug}/c/${channel.id}`);
  const composer = page.getByRole('textbox', { name: `Message ${channel.name}` });
  await composer.click();
  return { page, composer, held };
};

test('a decision refused by an ended session brings the sign-in screen, and its words are there after it', async ({
  newcomer,
}) => {
  const owner = await newcomer('ended-session-owner');
  const workspace = await workspaceFor(owner);
  const idea = await owner.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/ideas`, {
    id: messageId(wallClock()),
    title: TITLE,
    detail: { kind: 'idea' },
    source: 'web',
  });
  const page = await owner.page();
  await skipReleaseNotes(page.context());
  const address = `/w/${workspace.slug}/projects/ideas?idea=${idea.id}`;
  await page.goto(address);
  const panel = page.locator('[data-idea-panel]');
  await panel.getByRole('button', { name: /^No/ }).click();
  await panel.getByRole('textbox', { name: 'Reason' }).fill('Aramada zaten çıkıyor');
  const session = await page.context().cookies();
  await page.context().clearCookies();
  await panel.getByRole('button', { name: 'Save decision' }).click();
  await expect(page).toHaveURL(/sign-in\?reason=ended/);
  // Back by a page load, as a sign-in through another service comes back.
  await page.context().addCookies(session);
  await page.goto(address);
  await panel.getByRole('button', { name: /^No/ }).click();
  await expect(panel.getByRole('textbox', { name: 'Reason' })).toHaveValue('Aramada zaten çıkıyor');
});

test.describe('the focus after a late decision’s notice', () => {
  test('Undo leaves it in the composer it was in', async ({ newcomer }) => {
    const { page, composer, held } = await writingWhileAsked(newcomer);
    await held.continue();
    const undo = page.getByRole('status').getByRole('button', { name: 'Undo' });
    await undo.click();
    await expect(undo).toBeHidden();
    await expect(composer).toBeFocused();
  });

  test('Open lands on the idea it opened', async ({ newcomer }) => {
    const { page, held } = await writingWhileAsked(newcomer);
    await held.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    await page.getByRole('status').getByRole('button', { name: 'Open' }).click();
    await expect(
      page.locator('[data-idea-panel]').getByRole('heading', { name: TITLE }),
    ).toBeFocused();
  });
});
