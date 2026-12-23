/**
 * Toasts beside a tall sheet on a phone (#2433, D-490), as only a laid out page can say it: a message that comes while New item is
 * being filled in and the "created" of the item before stand over the sheet's buttons, one above the other, and what is being
 * written in stays in view.
 */
import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, test, workspaceFor } from './fixtures';
import { makeProject } from './projects-world';
import { shellReady, uniqueName } from './support';

const GAP = 8;

const subscribed = (page: Page): Promise<void> =>
  new Promise((resolve) => {
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string' && /"event":"ACK".*"channels"/.test(payload)) resolve();
      });
    });
  });

/** From the window's top, once it has stopped moving. */
const edges = async (part: Locator): Promise<{ readonly top: number; readonly bottom: number }> => {
  const box = await part.boundingBox();
  if (box === null) throw new Error('not drawn');
  return { top: Math.round(box.y), bottom: Math.round(box.y + box.height) };
};

/** The chat's toast. Not by its role: a modal sheet hides what is outside it from the accessibility tree. */
const messageToast = (page: Page): Locator =>
  page.locator('[role="status"] > div > div', { hasText: 'Open conversation' });

/** A step of scrolling by hand, in px: short, so that the sheet is seen at rest at each place its buttons pass. */
const STEP = 40;
/** Enough to take a sheet's row of buttons from its end to under the window's foot, before the toast has had its time. */
const STEPS = 5;

/** Whatever would slide the sheet back does so within a frame or two of its last move. */
const atRest = (sheet: Locator): Promise<number> =>
  sheet.evaluate(
    (part) =>
      new Promise<number>((resolve) => {
        let was = -1;
        let still = 0;
        const next = (): void => {
          still = part.scrollTop === was ? still + 1 : 0;
          was = part.scrollTop;
          if (still === 8) resolve(Math.round(was));
          else requestAnimationFrame(next);
        };
        next();
      }),
  );

/** What a finger moves before the browser takes it for a scroll and not a press: it scrolls nothing. */
const SLOP = 15;

/**
 * A finger put down, drawn down and lifted, sent as the events themselves: `Input.synthesizeScrollGesture` scrolls on a Mac
 * and moved nothing in CI's Chromium on Linux.
 */
const drawnDown = async (
  session: CDPSession,
  sheet: Locator,
  x: number,
  y: number,
  by: number,
): Promise<void> => {
  const finger = (type: 'touchStart' | 'touchMove', to: number): Promise<unknown> =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y: to }] });
  await finger('touchStart', y);
  for (let moved = 0; moved < by; moved += 10) await finger('touchMove', y + SLOP + moved);
  // Held where it is before it is lifted: lifted on the move, it would throw the sheet on.
  await finger('touchMove', y + SLOP + by);
  await atRest(sheet);
  await finger('touchMove', y + SLOP + by);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};

/** Scrolled up by hand, step by step, the sheet stays at each: the toasts move with its buttons, and that moves nothing back. */
const scrollsUpByHand = async (
  page: Page,
  sheet: Locator,
  by: 'wheel' | 'touch',
): Promise<void> => {
  const box = await sheet.boundingBox();
  if (box === null) throw new Error('not drawn');
  const [x, y] = [Math.round(box.x + box.width / 2), Math.round(box.y + 160)];
  const session = by === 'touch' ? await page.context().newCDPSession(page) : null;
  await session?.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await page.mouse.move(x, y);
  let at = await atRest(sheet);
  expect(at, 'the sheet stands scrolled').toBeGreaterThan(STEP);
  for (let step = 0; step < STEPS && at > 0; step += 1) {
    const before = at;
    if (session === null) await page.mouse.wheel(0, -STEP);
    else await drawnDown(session, sheet, x, y, STEP);
    await expect
      .poll(() => sheet.evaluate((part) => part.scrollTop), {
        message: `${by} from ${String(before)}`,
      })
      .toBeLessThan(before);
    at = await atRest(sheet);
    // The whole step, but for a rounded pixel: slid back by a part of it, the sheet is taken from the hand too.
    expect(at, `${by} from ${String(before)}`).toBeLessThanOrEqual(Math.max(0, before - STEP) + 1);
  }
};

test.describe('toasts over a phone’s sheet', () => {
  for (const [width, height] of [
    [390, 844],
    [360, 640],
  ] as const)
    test(`at ${String(width)} by ${String(height)} a sheet with a toast and the focus in its last field is scrolled by hand, and stays`, async ({
      newcomer,
      browserName,
    }) => {
      test.setTimeout(60_000);
      const viewer = await newcomer('scroll-viewer');
      const writer = await newcomer('scroll-writer-of-long-names');
      const workspace = await workspaceFor(viewer, writer);
      const made = await makeProject(viewer.api, workspace, uniqueName('Kaydırılan'));
      const page = await viewer.page();
      await page.setViewportSize({ width, height });
      const listening = subscribed(page);
      await page.goto(made.path);
      await shellReady(page);
      await listening;
      await page.getByRole('button', { name: 'Project actions' }).click();
      await page.getByRole('menuitem', { name: /^Edit/ }).click();
      const sheet = page.getByRole('dialog', { name: 'Edit project' });
      const last = sheet.getByRole('textbox').last();
      const dm = await writer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
        userId: viewer.userId,
      });
      const said = messageToast(page);
      // Touch is Chromium's alone to make; WebKit has the wheel.
      for (const by of browserName === 'chromium'
        ? (['wheel', 'touch'] as const)
        : (['wheel'] as const)) {
        await sheet.getByRole('textbox').first().focus();
        await last.focus();
        await writer.api.say(dm.id, 'Bakar mısın?');
        await expect(said).toBeVisible();
        await expect
          .poll(async () => (await edges(said)).top - (await edges(last)).bottom, {
            message: 'the last field over the toast',
          })
          .toBeGreaterThanOrEqual(0);
        await scrollsUpByHand(page, sheet, by);
        await expect(said).toBeVisible();
        await expect(last).toBeFocused();
      }
    });

  test('a tall sheet whose buttons scroll with it: the toast covers neither the field written in nor, at its end, the buttons', async ({
    newcomer,
  }) => {
    test.setTimeout(60_000);
    const viewer = await newcomer('sheet-viewer');
    const writer = await newcomer('sheet-writer-of-long-names');
    const workspace = await workspaceFor(viewer, writer);
    const made = await makeProject(viewer.api, workspace, uniqueName('Uzun sayfa'));
    const page = await viewer.page();
    await page.setViewportSize({ width: 390, height: 640 });
    const listening = subscribed(page);
    await page.goto(made.path);
    await shellReady(page);
    await listening;
    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: /^Edit/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit project' });
    const name = sheet.getByRole('textbox').first();
    await expect(name).toBeFocused();
    const dm = await writer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
      userId: viewer.userId,
    });
    await writer.api.say(dm.id, 'Bakar mısın?');
    const said = messageToast(page);
    await expect(said).toBeVisible();
    const clearOf = async (part: Locator): Promise<number> => {
      const [toast, box] = [await edges(said), await edges(part)];
      return Math.max(toast.top - box.bottom, box.top - toast.bottom);
    };
    await expect.poll(() => clearOf(name)).toBeGreaterThanOrEqual(0);
    const buttons = sheet.locator('[data-sheet-buttons]');
    await sheet.evaluate((part) => {
      part.scrollTop = part.scrollHeight;
    });
    await expect
      .poll(async () => (await edges(buttons)).top - (await edges(said)).bottom)
      .toBe(GAP);
  });

  for (const [width, height] of [
    [390, 844],
    [360, 640],
  ] as const)
    test(`at ${String(width)} by ${String(height)} both kinds stand over New item’s buttons, apart, and the field written in stays in view`, async ({
      newcomer,
    }) => {
      test.setTimeout(60_000);
      const viewer = await newcomer('toast-viewer');
      const writer = await newcomer('toast-writer-of-long-names');
      const workspace = await workspaceFor(viewer, writer);
      const made = await makeProject(viewer.api, workspace, uniqueName('Bildirimli'));
      const page = await viewer.page();
      await page.setViewportSize({ width, height });
      const listening = subscribed(page);
      await page.goto(made.path);
      await shellReady(page);
      await listening;
      await page.getByRole('main').getByRole('button', { name: 'New item', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'New item' });
      const title = sheet.getByRole('textbox', { name: 'Title' });
      const submit = sheet.getByRole('button', { name: 'Create', exact: true });
      const another = sheet.getByRole('button', { name: 'Create and add another' });
      await expect(title).toBeFocused();
      await title.fill('Vitrin ölçüsü');

      const dm = await writer.api.post<{ id: string }>(`/api/workspaces/${workspace.id}/dms`, {
        userId: viewer.userId,
      });
      await writer.api.say(dm.id, 'Bakar mısın?');
      const said = messageToast(page);
      await expect(said).toBeVisible();
      const buttons = sheet.locator('[data-sheet-buttons]');
      await expect
        .poll(async () => (await edges(another)).top - (await edges(said)).bottom, {
          message: 'the message over the buttons',
        })
        .toBeGreaterThanOrEqual(GAP);
      expect((await edges(said)).top).toBeGreaterThan((await edges(title)).bottom);

      await another.click();
      const created = page.locator('[data-work-toasts] > div');
      await expect(created).toBeVisible();
      await expect(title).toBeFocused();
      await expect
        .poll(async () => (await edges(said)).top - (await edges(created)).bottom, {
          message: 'the work toast over the message',
        })
        .toBe(GAP);
      expect((await edges(created)).top).toBeGreaterThan((await edges(title)).bottom);
      await expect(submit).toBeInViewport({ ratio: 1 });

      // Every other field, first to last and back: the last ones stand where the toasts do until they are reached.
      const fields = sheet
        .locator('[data-sheet-buttons]')
        .locator('xpath=preceding-sibling::*')
        .getByRole('button');
      const count = await fields.count();
      expect(count).toBeGreaterThan(3);
      // From the first straight to the last too, which the browser alone leaves behind the buttons.
      for (const at of [
        ...Array(count).keys(),
        ...[...Array(count).keys()].reverse(),
        count - 1,
        0,
        count - 1,
      ]) {
        const field = fields.nth(at);
        await field.focus();
        const name = (await field.getAttribute('aria-label')) ?? String(at);
        await expect
          .poll(async () => (await edges(created)).top - (await edges(field)).bottom, {
            message: name,
          })
          .toBeGreaterThanOrEqual(0);
        expect((await edges(field)).top, name).toBeGreaterThanOrEqual((await edges(sheet)).top);
      }
      // The buttons are where they were, under the toasts.
      expect((await edges(said)).bottom + GAP).toBeLessThanOrEqual((await edges(buttons)).top + 1);
      if (height < 700) await scrollsUpByHand(page, sheet, 'wheel');
    });
});
