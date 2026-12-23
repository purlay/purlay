import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { wallClock } from './support';

/**
 * A description written behind a change of the person's still on its way, somebody else's description landing between (#2486):
 * their words are not written over, and the person is asked. In no project, where a change once went unguarded.
 */
test('in no project, theirs written between the person’s own changes is kept and said', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const items = `/api/workspaces/${tenant.workspaceId}/work-items`;
  const owner = api('dogancan');
  const made = await owner.post<{ id: string }>(items, {
    title: `Projesiz ${messageId(wallClock()).slice(-6)}`,
    body: 'eski',
    bodyFormat: 'markdown',
  });
  let arrive: () => void = () => undefined;
  const onItsWay = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  await page.route(`**${items}/${made.id}`, async (route) => {
    const request = route.request();
    if (request.method() === 'PATCH' && request.postData()?.includes('"priority"') === true)
      await onItsWay;
    await route.fallback();
  });
  await signIn();
  await page.goto(`/w/${tenant.slug}/projects/none?item=${made.id}`);
  const panel = page.locator('[data-item-panel]');
  const description = panel.getByRole('textbox', { name: 'Description' });
  await expect(description).toBeVisible();
  await panel.getByRole('button', { name: /No priority/ }).click();
  await page.getByRole('menuitemradio', { name: 'High' }).click();
  await description.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' benim');
  await api('carol').patch(`${items}/${made.id}`, { body: 'onların', bodyFormat: 'markdown' });
  await panel.getByRole('heading', { name: 'Description' }).click();
  arrive();
  await expect(page.getByRole('button', { name: 'Use mine' }).first()).toBeVisible();
  await expect
    .poll(async () => (await owner.get<{ body: string }>(`${items}/${made.id}`)).body)
    .toBe('onların');
});
