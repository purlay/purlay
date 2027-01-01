/**
 * A Board card's edge is drawn beside its shadow (#1805, D-419): the resting hairline, and the blue ring of the card open in
 * the panel. Both are rings, and a ring is a box shadow; the card's token shadow used to write `box-shadow` whole and erase
 * them, so a card stood apart from its column by its shadow alone. A refused move's red ring is held too, and a pill's hover
 * edge, which the pill's own resting ring would now cover if the hover did not clear it. Held in the browser's own cascade, in each
 * project's theme and width.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { isNarrow, uniqueName } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const cardOf = (page: Page, title: string): Locator =>
  page.getByRole('main').locator('[data-board-card]').filter({ hasText: title });

/** A token's colour as the page computes it, in the form `box-shadow` reports. */
const colourOf = (page: Page, token: string): Promise<string> =>
  page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(--${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

const shadowOf = (card: Locator): Promise<string> =>
  card.evaluate((element) => getComputedStyle(element).boxShadow);

test('a resting card draws its hairline and the open card its blue ring, beside the shadow @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const name = uniqueName('Kart kenarı');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  for (const title of ['Tabela tasarımı', 'Kasa kurulumu'])
    await addItem(owner, tenant.workspaceId, made.detail.id, title);
  await signIn();
  await page.goto(`${made.path}?view=board`);
  await projectReady(page, name);

  const resting = cardOf(page, 'Tabela tasarımı');
  const hairline = await colourOf(page, 'edge-container');
  const shadow = await shadowOf(resting);
  expect(shadow).toContain(`${hairline} 0px 0px 0px 1px`);
  // The card's own shadow is still drawn after the ring: a layer with an offset, which a ring never has.
  expect(shadow).toMatch(/ 0px [1-9]\d*px \d+px/);

  await cardOf(page, 'Kasa kurulumu').click();
  const open = cardOf(page, 'Kasa kurulumu');
  const focusRing = await colourOf(page, 'work-focus');
  await expect.poll(() => shadowOf(open)).toContain(`${focusRing} 0px 0px 0px 1px`);
});

test('a card whose move the server refuses draws its red ring beside the shadow @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  const owner = api('dogancan');
  const name = uniqueName('Geri çevrilen kart');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Raf montajı');
  await signIn();
  await page.goto(`${made.path}?view=board`);
  await projectReady(page, name);
  // The server says no to the move; the card slides back and keeps the refusal.
  await page.route(/\/work-items\/[^/?]+(\?.*)?$/, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'CONFLICT', message: 'refused' } }),
        })
      : route.continue(),
  );
  const card = cardOf(page, 'Raf montajı');
  await card.focus();
  await page.keyboard.press('2');
  const red = await colourOf(page, 'pill-red-dot');
  await expect.poll(() => shadowOf(card)).toContain(`${red} 0px 0px 0px 1px`);
});

test('a status pill under the pointer shows its hover edge, not its resting ring over it @look', async ({
  page,
  signIn,
  api,
  tenant,
}) => {
  test.skip(isNarrow(page), 'a hover is a desk’s');
  const owner = api('dogancan');
  const name = uniqueName('Hap kenarı');
  const made = await makeProject(owner, { id: tenant.workspaceId, slug: tenant.slug }, name, {
    templateId: 'blank',
  });
  await addItem(owner, tenant.workspaceId, made.detail.id, 'Tabela tasarımı');
  const status = made.detail.statuses[0]?.name ?? '';
  await signIn();
  await page.goto(`${made.path}?view=list`);
  await projectReady(page, name);
  const pill = page
    .locator('[data-item-row]')
    .getByRole('button', { name: new RegExp(status) })
    .first();
  const rest = await shadowOf(pill);
  // At rest the pill's edge is its inner ring: an opaque colour, inset, one pixel.
  const ring = /(rgb\([^)]+\)) 0px 0px 0px 1px inset/.exec(rest)?.[1];
  expect(ring, 'the resting ring').toBeDefined();
  const box = await pill.boundingBox();
  if (box === null) throw new Error('the pill is not drawn');
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await expect.poll(() => shadowOf(pill)).not.toContain(`${ring ?? ''} 0px 0px 0px 1px inset`);
  expect(await shadowOf(pill), 'the hover edge').toMatch(/color\([^)]+\) 0px 0px 0px 1px inset/);
});
