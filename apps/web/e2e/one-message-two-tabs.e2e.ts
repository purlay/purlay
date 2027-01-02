/**
 * One unsent message held by two tabs of one browser, whose id the server finds too old (#2660), over a real server: it is stored once,
 * whichever tab sends it and whichever is closed. The tabs stand as a reload leaves them after an outage longer than an id's age.
 */
import type { BrowserContext, Page } from '@playwright/test';
import { messageId, type MeResponse, type MessagePage } from '@purlay/types';
import { expect, test } from './fixtures';
import { rowWith } from './support';

test.use({ ownPeople: { others: ['alice', 'carol'], per: 'file' } });

const TEXT = 'Köprü kapandı, çıkışı değiştirin';
/** Long past the age an id may have, and the time in which a copy sent before may still be stored. */
const LONG_AGO = new Date('2026-09-01T09:00:00.000Z');

interface Held {
  readonly path: string;
  readonly userId: string;
  readonly channelId: string;
}

/** Leaves the message in the browser's storage as an outage does, and opens so many tabs that each hold it. */
const tabsHolding = async (
  context: BrowserContext,
  { path, userId, channelId }: Held,
  count: number,
): Promise<readonly Page[]> => {
  const kept = [
    {
      id: messageId(LONG_AGO),
      channelId,
      parentId: null,
      content: TEXT,
      createdAt: LONG_AGO.toISOString(),
    },
  ];
  // The browser is the person's once their page has stood in it: what is kept there before that is thrown away.
  const claiming = await context.newPage();
  await claiming.goto(path);
  await expect(claiming.getByRole('textbox', { name: /^Message / })).toBeEnabled();
  await claiming.close();
  // Before the tab's own code runs, and once in each: a page that stands already writes what it holds itself over it.
  const tabs = await Promise.all(
    Array.from({ length: count }, async () => {
      const page = await context.newPage();
      await page.addInitScript(
        ([key, value]) => {
          if (sessionStorage.getItem('kept') !== null) return;
          sessionStorage.setItem('kept', 'yes');
          localStorage.setItem(key, value);
        },
        [`purlay.pending.${userId}`, JSON.stringify(kept)] as const,
      );
      await page.goto(path);
      return page;
    }),
  );
  for (const tab of tabs)
    await expect(rowWith(tab, TEXT).getByRole('button', { name: 'Retry' })).toBeVisible();
  return tabs;
};
const retry = async (page: Page): Promise<void> => {
  await rowWith(page, TEXT).getByRole('button', { name: 'Retry' }).click();
};
/** The message is in the tab once, and is no longer on its way. */
const expectDelivered = async (page: Page): Promise<void> => {
  const row = rowWith(page, TEXT);
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Failed to send')).toHaveCount(0);
  await expect(row.getByRole('img', { name: 'Sending' })).toHaveCount(0);
};

test.describe('a message two tabs hold, sent after a long outage', () => {
  test('sent by both at once it is stored once, and stands once in each', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const { user } = await api('dogancan').get<MeResponse>('/api/me');
    const held = { path: made.path, userId: user.id, channelId: made.id };
    const tabs = await tabsHolding(page.context(), held, 2);
    await Promise.all(tabs.map(retry));
    for (const tab of tabs) await expectDelivered(tab);
    const { data } = await api('dogancan').get<MessagePage>(`/api/channels/${made.id}/messages`);
    expect(data.map(({ content }) => content)).toEqual([TEXT]);
    // Nothing waits for a reload to send it again.
    for (const tab of tabs) {
      await tab.reload();
      await expectDelivered(tab);
    }
  });

  test('a tab closed after it took the new id and before it could send leaves nothing unsent', async ({
    page,
    signIn,
    room,
    api,
  }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const { user } = await api('dogancan').get<MeResponse>('/api/me');
    const held = { path: made.path, userId: user.id, channelId: made.id };
    // What the first tab says after its refusal never leaves: the network goes again as it is told.
    const [closing, staying] = await tabsHolding(page.context(), held, 2);
    if (closing === undefined || staying === undefined) throw new Error('two tabs were to open');
    let refused = false;
    await closing.route(`**/api/channels/${made.id}/messages`, async (route) => {
      if (route.request().method() === 'POST') await route.abort('connectionrefused');
      else await route.fallback();
    });
    await closing.routeWebSocket(/\/ws\?/, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((frame) => {
        if (!refused || !String(frame).includes('MESSAGE_SEND')) server.send(frame);
      });
      server.onMessage((frame) => {
        if (String(frame).includes('INVALID_MESSAGE_ID')) refused = true;
        socket.send(frame);
      });
    });
    await closing.reload();
    await retry(closing);
    const taken = async (): Promise<string | undefined> => {
      const text = await staying.evaluate(
        (key) => localStorage.getItem(key),
        `purlay.fresh.${user.id}`,
      );
      return (JSON.parse(text ?? '[]') as [string, string][])[0]?.[1];
    };
    await expect.poll(taken).toBeDefined();
    const id = await taken();
    await closing.close();

    await retry(staying);
    await expectDelivered(staying);
    const { data } = await api('dogancan').get<MessagePage>(`/api/channels/${made.id}/messages`);
    expect(data.map((message) => [message.id, message.content])).toEqual([[id, TEXT]]);
  });

  test('a browser without the lock API still sends it', async ({ page, signIn, room, api }) => {
    const made = await room({ members: ['dogancan', 'alice'] });
    await signIn();
    const { user } = await api('dogancan').get<MeResponse>('/api/me');
    await page.context().addInitScript(() => {
      Reflect.deleteProperty(Navigator.prototype, 'locks');
    });
    const held = { path: made.path, userId: user.id, channelId: made.id };
    const [tab] = await tabsHolding(page.context(), held, 1);
    if (tab === undefined) throw new Error('a tab was to open');
    expect(await tab.evaluate(() => 'locks' in navigator)).toBe(false);
    await retry(tab);
    await expectDelivered(tab);
    const { data } = await api('dogancan').get<MessagePage>(`/api/channels/${made.id}/messages`);
    expect(data.map(({ content }) => content)).toEqual([TEXT]);
  });
});
