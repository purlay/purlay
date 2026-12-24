/** A wide window's channel head: the name is read whole, and the views give way by the head's own width (D-500). */
import { expect, test, workspaceFor } from './fixtures';
import { shellReady, skipReleaseNotes } from './support';

test('a name of fourteen letters is whole from 900 up, and a focus survives the views changing', async ({
  newcomer,
}) => {
  const viewer = await newcomer('wide-head');
  const workspace = await workspaceFor(viewer);
  const channel = await viewer.api.post<{ id: string }>(
    `/api/workspaces/${workspace.id}/channels`,
    { name: 'mobil-uygulama', type: 'public' },
  );
  const asked = await viewer.api.say(channel.id, 'Yayın tarihi belli mi?');
  await viewer.api.put(`/api/messages/${asked.id}/knowledge`, {
    version: 0,
    isQuestion: true,
    assigneeId: null,
    acceptedAnswerId: null,
    decisionNote: '',
    decisionUrl: null,
  });
  const page = await viewer.page();
  await skipReleaseNotes(page.context());
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(`/w/${workspace.slug}/c/${channel.id}`);
  await shellReady(page);

  const head = page.getByRole('main').locator('header');
  const views = head.getByRole('navigation', { name: 'Channel views' });
  const feed = views.getByRole('link', { name: 'Feed' });
  const questions = views.getByRole('link', { name: /^Open questions/ });
  const name = head.getByRole('button', { name: 'mobil-uygulama' });
  const cut = (): Promise<boolean> => name.evaluate((node) => node.scrollWidth > node.clientWidth);

  // The box takes the focus once the conversation is drawn: only then is one put on Feed left there.
  await expect(page.getByRole('main').getByRole('textbox')).toBeFocused();
  await expect(questions).toContainText('1');
  await feed.focus();
  await expect(feed).toBeFocused();
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(feed).toHaveCount(0);
  await expect(questions).toBeFocused();
  await expect(questions).toHaveText('1');
  await questions.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Open questions 1');
  expect(await cut()).toBe(false);

  for (const width of [1000, 1200, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(feed).toHaveCount(width < 1200 ? 0 : 1);
    await expect(questions).toBeFocused();
    expect(await cut(), `at ${String(width)}`).toBe(false);
  }
});
