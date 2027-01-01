/**
 * A menu under a finger (#2747): it opens on the tap's click, never at the press, so the same tap cannot choose what is then
 * drawn under the finger. While List rows are chosen on a phone a tap on a status pill is the row's (D-415).
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, itemRow, makeProject, projectReady, snapshotOf } from './projects-world';
import { uniqueName, wallClock } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

/** Enough rows that one can stand at the foot of a phone, where its pill's menu has room only above it. */
const ROWS = 16;
/** Above the drawn pill and still on it: a 24px pill takes a finger's 44 (`row-parts.tsx`). */
const ABOVE_PX = 9;
/** Longer than the app's long press (`ui/long-press.ts`), in seconds. */
const HELD_S = 0.9;

const written = (page: Page): string[] => {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/work-items'))
      sent.push(`${request.method()} ${request.url()}`);
  });
  return sent;
};

const pointOn = async (target: Locator, above = 0): Promise<{ x: number; y: number }> => {
  const box = await target.boundingBox();
  if (box === null) throw new Error('not drawn');
  return { x: box.x + box.width / 2, y: above === 0 ? box.y + box.height / 2 : box.y - above };
};

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

test('one tap on a status pill opens its menu and chooses nothing; while rows are chosen it chooses the row', async ({
  page,
  signIn,
  api,
  tenant,
  browserName,
}) => {
  const owner = api('dogancan');
  const name = uniqueName('Dokunuş');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name);
  const [plan] = made.stages;
  if (plan === undefined) throw new Error('no stages');
  const titles = Array.from({ length: ROWS }, (_, at) => `Ölçü ${String(at + 1).padStart(2, '0')}`);
  for (const title of titles)
    await addItem(owner, tenant.workspaceId, made.detail.id, title, { parentId: plan.id });
  const statuses = async (): Promise<readonly string[]> =>
    (await snapshotOf(owner, tenant.workspaceId, made.detail.id)).map((item) => item.statusId);
  const before = await statuses();
  await signIn();
  await page.goto(made.path);
  await projectReady(page, name);

  const row = itemRow(page, titles[ROWS - 3] ?? '');
  const pill = row.locator('button[data-status-pill]');
  const menu = page.getByRole('menu');
  await row.evaluate((element) => {
    element.scrollIntoView({ block: 'end' });
  });
  const sent = written(page);

  const at = await pointOn(pill, ABOVE_PX);
  await page.touchscreen.tap(at.x, at.y);
  // Chosen by its own tap, the menu is gone again by now and a status has been sent.
  await expect(menu, `the tap left its menu open; sent: ${sent.join(', ')}`).toBeVisible();
  expect(sent, 'the tap that opened the menu sent nothing').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // A held finger and a scrolling one open nothing. The engine's own gestures, which only Chromium is driven through.
  if (browserName === 'chromium') {
    const finger = await page.context().newCDPSession(page);
    const middle = await pointOn(pill);
    // The press is dated, not waited for: it goes down now and is lifted a while on by its own stamp. Dated back, a press from
    // before the page was opened is cut to the page's own beginning, and is a short one on a page just opened (#3116).
    const now = wallClock().getTime() / 1000;
    await finger.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [middle],
      timestamp: now,
    });
    await finger.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
      timestamp: now + HELD_S,
    });
    await expect(menu).toBeHidden();
    await finger.send('Input.synthesizeScrollGesture', {
      ...(await pointOn(pill)),
      yDistance: 120,
      gestureSourceType: 'touch',
    });
    await expect(menu).toBeHidden();
  }

  // A held row is chosen; a tap on another's pill then chooses that one too.
  const first = itemRow(page, titles[0] ?? '');
  await first.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
  });
  const hold = await pointOn(first.getByText(titles[0] ?? '', { exact: true }));
  await page.mouse.move(hold.x, hold.y);
  await page.mouse.down();
  await expect(page.getByRole('toolbar', { name: 'Selected items' })).toBeVisible();
  await page.mouse.up();
  const second = itemRow(page, titles[1] ?? '');
  const other = await pointOn(second.locator('button[data-status-pill]'));
  await page.touchscreen.tap(other.x, other.y);
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await expect(menu).toBeHidden();

  expect(sent).toEqual([]);
  expect(await statuses()).toEqual(before);
});
