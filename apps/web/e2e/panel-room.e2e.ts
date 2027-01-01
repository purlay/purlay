/**
 * The room a conversation shares with a thread or a panel (`UX.md` §2, D-122 §3, #3166): Send is pressed at every width, by
 * the row's own width and not the window's; crossing the line loses nothing; the topic is read or is not drawn. In a browser,
 * for it is layout: what lies over what.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { history, isNarrow, say, shellReady, uniqueName, writeInParallel } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { others: ['alice', 'carol'] } });

const HEIGHT = 800;
const ROOT = 'who owns the release of the mobile app?';

const roomWidth = (page: Page): Promise<number> =>
  page.locator('[data-panel-room]').evaluate((node) => node.clientWidth);

/** How many of three points along a button a pointer presses it at. */
const pressable = (button: Locator): Promise<number> =>
  button.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return [0.15, 0.5, 0.85].filter((at) =>
      node.contains(
        document.elementFromPoint(box.x + box.width * at, box.y + box.height / 2) ?? null,
      ),
    ).length;
  });

const feedRow = (page: Page, text: string): Locator =>
  page.getByRole('feed').locator('[data-message-row]', { hasText: text });
const openThread = async (page: Page): Promise<void> => {
  await feedRow(page, ROOT)
    .getByRole('button', { name: /Open · 1 reply/ })
    .click();
  await expect(page.locator('[data-thread-root] [data-composer]')).toBeVisible();
};

test('Send is pressed with a thread open at every width, the sidebar shown or hidden', async ({
  page,
  signIn,
  room,
  api,
}, info) => {
  test.skip(isNarrow(page), 'a narrow window’s panel always lies over the conversation');
  const made = await room({ members: ['dogancan', 'alice'] });
  const root = await api('alice').say(made.id, ROOT);
  await api('alice').say(made.id, 'an answer', { parentId: root.id });
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  await signIn();
  await page.goto(made.path);
  await shellReady(page);
  await openThread(page);

  const measured: Record<string, unknown>[] = [];
  for (const sidebar of ['shown', 'hidden'] as const) {
    if (sidebar === 'hidden') await page.keyboard.press('ControlOrMeta+Backslash');
    for (const width of [900, 960, 1024, 1100, 1440]) {
      await page.setViewportSize({ width, height: HEIGHT });
      const at = `${String(width)}, sidebar ${sidebar}`;
      // The sidebar slides; the row's width is read once the panel's place agrees with it.
      const sends = page.getByRole('main').getByRole('button', { name: 'Send', exact: true });
      await expect
        .poll(async () => (await sends.count()) === ((await roomWidth(page)) >= 800 ? 2 : 1), {
          message: at,
        })
        .toBe(true);
      const pressed = await Promise.all((await sends.all()).map(pressable));
      measured.push({ at, room: await roomWidth(page), pressed });
      for (const points of pressed) expect(points, at).toBe(3);
    }
  }
  say('panel-room', info, measured);
});

test('crossing the line keeps the draft, the focus and the place, and the covering thread closes as on a phone', async ({
  page,
  signIn,
  room,
  api,
  tenant,
}) => {
  test.skip(isNarrow(page), 'the line is crossed on a wide window');
  const made = await room({ members: ['dogancan', 'alice'] });
  await writeInParallel(tenant, made.id, history(30, ['alice']));
  const root = await api('alice').say(made.id, ROOT);
  await api('alice').say(made.id, 'an answer', { parentId: root.id });
  await writeInParallel(tenant, made.id, history(6, ['alice']));
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  await signIn();
  await page.goto(made.path);
  await shellReady(page);
  await openThread(page);

  const box = page.locator('[data-composer]').first();
  await box.click();
  await box.pressSequentially('a draft of mine');
  await expect(box).toBeFocused();
  const heading = page.getByRole('heading', { level: 2, name: /^Thread · / });

  // The window drawn narrower, then wider: the focus goes to the thread and comes back with the draft.
  await page.setViewportSize({ width: 1000, height: HEIGHT });
  await expect(heading).toBeFocused();
  await expect(box).toBeHidden();
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  await expect(box).toBeFocused();
  await expect(box).toHaveText('a draft of mine');
  await expect(feedRow(page, ROOT)).toBeInViewport();

  // The sidebar alone moves the line: 1100 is room for both only without it.
  await page.setViewportSize({ width: 1100, height: HEIGHT });
  await expect(box).toBeHidden();
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect(box).toBeVisible();
  await expect(box).toHaveText('a draft of mine');
  await expect(feedRow(page, ROOT)).toBeInViewport();
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect(box).toBeHidden();

  // Covering, the thread is a step in the history: Back closes it, as Esc does, onto its message.
  await page.goBack();
  await expect(page.locator('[data-thread-root]')).toHaveCount(0);
  await expect(feedRow(page, ROOT)).toBeFocused();
  await openThread(page);
  await heading.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-thread-root]')).toHaveCount(0);
  await expect(feedRow(page, ROOT)).toBeFocused();
  await expect(box).toHaveText('a draft of mine');
});

test('the topic is read or is not drawn, its rule with it', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.skip(isNarrow(page), 'a narrow window’s head has no topic');
  const name = uniqueName('mobil-uygulama-yayin-hazirligi');
  const topic = 'Mobil uygulamanın yayın hazırlığı, mağaza incelemesi ve sürüm notları';
  const made = await api('dogancan').post<{ id: string }>(
    `/api/workspaces/${tenant.workspaceId}/channels`,
    { name, type: 'public', topic },
  );
  await page.setViewportSize({ width: 1440, height: HEIGHT });
  await signIn();
  await page.goto(`/w/${tenant.slug}/c/${made.id}`);
  await shellReady(page);
  const words = page.getByRole('main').locator('header').getByText(topic);
  const drawn = new Set<boolean>();
  for (let width = 1060; width <= 1700; width += 16) {
    await page.setViewportSize({ width, height: HEIGHT });
    const box = await words.boundingBox();
    drawn.add(box !== null);
    if (box !== null) expect(box.width, `topic at ${String(width)}`).toBeGreaterThanOrEqual(96);
  }
  expect([...drawn].sort()).toEqual([false, true]);
});
