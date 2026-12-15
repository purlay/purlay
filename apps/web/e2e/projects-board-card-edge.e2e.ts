/**
 * A Board card's edge is drawn beside its shadow (#1805, D-419): the resting hairline, and the blue ring of the card open in
 * the panel. Both are rings, and a ring is a box shadow; the card's token shadow used to write `box-shadow` whole and erase
 * them, so a card stood apart from its column by its shadow alone. Held in the browser's own cascade, in each
 * project's theme and width.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addItem, makeProject, projectReady } from './projects-world';
import { uniqueName } from './support';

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

test('a resting card draws its hairline and the open card its blue ring, beside the shadow', async ({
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
