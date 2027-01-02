/**
 * What waits unsent in one tab, beside another tab of the same browser (#3080), over a real server: whatever the other tab does or
 * hears, a message that was kept is there after a reload, until it is sent, deleted, or the person signs out.
 */
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { messageId } from '@purlay/types';
import { expect, test, workspaceFor } from './fixtures';
import { openNav, rowWith, wallClock } from './support';

test.use({ ownPeople: { others: ['alice', 'carol'], per: 'file' } });

const boxOf = (page: Page): Locator => page.getByRole('textbox', { name: /^Message / });
const waiting = (page: Page, text: string): Locator =>
  rowWith(page, text).getByRole('button', { name: 'Retry' });

/** A tab of the browser with the room open. `cut`: it hears everything, and what it sends does not get out. */
const aTab = async (context: BrowserContext, path: string, { cut = false } = {}): Promise<Page> => {
  const page = await context.newPage();
  if (cut) {
    await page.route(
      (url) => /\/api\/channels\/[^/]+\/messages$/.test(url.pathname),
      async (route) => {
        if (route.request().method() === 'POST') await route.abort('connectionrefused');
        else await route.fallback();
      },
    );
    await page.routeWebSocket(/\/ws\?/, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((frame) => {
        if (!String(frame).includes('"MESSAGE_SEND"')) server.send(frame);
      });
    });
  }
  await page.goto(path);
  await expect(boxOf(page)).toBeEnabled();
  return page;
};
const failToSend = async (page: Page, text: string): Promise<void> => {
  await boxOf(page).fill(text);
  await boxOf(page).press('Enter');
  await expect(waiting(page, text)).toBeVisible();
};
/** What the browser keeps of the messages that wait, whatever the entries are called. */
const kept = async (page: Page): Promise<string> =>
  await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('purlay.pending.'))
      .map((key) => localStorage.getItem(key))
      .join('\n'),
  );

test.describe('a message that waits in one tab, with another tab open', () => {
  test('is there when its tab is closed and opened again, although a message arrived meanwhile in the other, which holds nothing', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const idle = await aTab(page.context(), made.path);
    const writer = await aTab(page.context(), made.path, { cut: true });
    await failToSend(writer, 'Sayım bitti, 312 koli');
    // Open, it would hear the message as well, and might write its own back.
    await writer.close();
    await api('alice').post(`/api/channels/${made.id}/messages`, {
      id: messageId(wallClock()),
      content: 'Teşekkürler',
    });
    await expect(rowWith(idle, 'Teşekkürler')).toBeVisible();
    const again = await aTab(page.context(), made.path, { cut: true });
    await expect(waiting(again, 'Sayım bitti, 312 koli')).toBeVisible();
    await idle.reload();
    await expect(waiting(idle, 'Sayım bitti, 312 koli')).toBeVisible();
  });

  test('two tabs that each keep one lose neither, and one deleted in its tab is gone', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const one = await aTab(page.context(), made.path, { cut: true });
    const other = await aTab(page.context(), made.path, { cut: true });
    await failToSend(one, 'from the first tab');
    await failToSend(other, 'from the second tab');
    await one.reload();
    await expect(waiting(one, 'from the first tab')).toBeVisible();
    await expect(waiting(one, 'from the second tab')).toBeVisible();

    await rowWith(other, 'from the second tab').getByRole('button', { name: 'Delete' }).click();
    await expect(rowWith(other, 'from the second tab')).toHaveCount(0);
    await one.reload();
    await expect(waiting(one, 'from the first tab')).toBeVisible();
    await expect(rowWith(one, 'from the second tab')).toHaveCount(0);
  });

  test('in a storage that is full, what was kept before stays, and the one that did not fit still stands to be sent', async ({
    page,
    signIn,
    room,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const one = await aTab(page.context(), made.path, { cut: true });
    const other = await aTab(page.context(), made.path, { cut: true });
    await failToSend(one, 'kept in time');
    await other.evaluate(() => {
      for (let size = 1_000_000; size >= 1; size = Math.floor(size / 2))
        for (let n = 0; ; n += 1)
          try {
            localStorage.setItem(`filler.${String(size)}.${String(n)}`, 'x'.repeat(size));
          } catch {
            break;
          }
    });
    await failToSend(other, 'found no place');
    await one.reload();
    await expect(waiting(one, 'kept in time')).toBeVisible();
    await expect(waiting(other, 'found no place')).toBeVisible();
  });

  test('goes at a sign-out, whichever tab it waited in, and the next person who signs in finds nothing of it', async ({
    newcomer,
  }) => {
    // People of this test alone: signing out ends their sessions, which no other test may lose.
    const first = await newcomer('unsent-first');
    const next = await newcomer('unsent-next');
    const workspace = await workspaceFor(first, next);
    const { id } = await first.api.post<{ id: string }>(
      `/api/workspaces/${workspace.id}/channels`,
      {
        name: 'depo',
      },
    );
    const path = `/w/${workspace.slug}/c/${id}`;
    const context = (await first.page()).context();
    const writer = await aTab(context, path, { cut: true });
    const other = await aTab(context, path, { cut: true });
    await failToSend(writer, 'for nobody else');
    await failToSend(other, 'nor this');
    expect(await kept(writer)).toContain('for nobody else');
    expect(await kept(writer)).toContain('nor this');
    await openNav(writer);
    await writer.getByRole('button', { name: /^Account: / }).click();
    await writer.getByRole('menuitem', { name: 'Sign out' }).click();
    for (const tab of [writer, other]) await expect(tab).toHaveURL(/\/sign-in/);
    expect(await kept(writer)).toBe('');

    await context.addCookies(await (await next.page()).context().cookies());
    await writer.goto(`/w/${workspace.slug}`);
    await openNav(writer);
    await expect(writer.getByRole('button', { name: /^Account: / })).toBeVisible();
    expect(await kept(writer)).toBe('');
  });
});
