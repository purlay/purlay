/**
 * Passkeys on the account page (#2517, D-566), against the real server, signed by Playwright's virtual authenticator: one added,
 * named and removed, and one the server kept and then refused when the request came again. What that authenticator cannot do (it takes no notice of an `AbortSignal`, `docs/spikes/webauthn.md`) is
 * the component tests' to show.
 */
import { expect, test } from './fixtures';

const NAME = 'İş bilgisayarım';
const SECOND = 'Yedek anahtarım';

// A person of the test's own: adding a key changes what signs them in, and removing one ends their other sessions.
test.use({ ownPeople: {} });

test('a key whose first answer was lost is added, though the request sent again is refused', async ({
  context,
  page,
  signIn,
  tenant,
}) => {
  await context.credentials.install();
  await signIn();
  await page.goto(`/w/${tenant.slug}/settings/account`);
  const statuses: number[] = [];
  await page.route('**/api/me/passkeys', async (route) => {
    const first = await route.fetch();
    const second = await route.fetch();
    statuses.push(first.status(), second.status());
    await route.fulfill({ response: second });
  });
  const ways = page.getByRole('region', { name: 'How you sign in' });
  const dialog = page.getByRole('dialog');
  await ways.getByRole('button', { name: 'Add a passkey…' }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByLabel('Passkey name').fill(NAME);
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await expect(dialog).toBeHidden();
  expect(statuses).toEqual([201, 400]);
  await expect(
    ways.getByRole('list', { name: 'Your passkeys' }).getByRole('listitem'),
  ).toContainText([NAME]);
});

test('a passkey is added, named and removed from the account page @look', async ({
  context,
  expectNoAxe,
  page,
  signIn,
  tenant,
}) => {
  await context.credentials.install();
  await signIn();
  await page.goto(`/w/${tenant.slug}/settings/account`);
  const ways = page.getByRole('region', { name: 'How you sign in' });
  const add = ways.getByRole('button', { name: 'Add a passkey…' });
  const dialog = page.getByRole('dialog');
  const keys = ways.getByRole('list', { name: 'Your passkeys' });
  const addNamed = async (typed: string): Promise<void> => {
    await add.click();
    // A newcomer has no password and no second step: the fresh sign-in is the proof.
    const proceed = dialog.getByRole('button', { name: 'Continue' });
    await expectNoAxe(dialog);
    await proceed.click();
    const name = dialog.getByLabel('Passkey name');
    await expect(name).toBeFocused();
    await expectNoAxe(dialog);
    await name.fill(typed);
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog).toBeHidden();
    await expect(add).toBeFocused();
  };

  await addNamed(NAME);
  // As the server has it, and not as this page remembers it.
  await page.reload();
  await expect(keys.getByRole('listitem')).toContainText([`${NAME}Added on `]);
  // It is the only thing that signs this person in, so there is nothing to remove it with.
  await keys.getByRole('button', { name: `Options for ${NAME}` }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Rename…']);
  await page.keyboard.press('Escape');

  // The authenticator holds one key of an account; without the first it makes the second.
  for (const held of await context.credentials.get()) await context.credentials.delete(held.id);
  await addNamed(SECOND);
  await expect(keys.getByRole('listitem')).toHaveCount(2);
  await expectNoAxe(page.getByRole('main'));

  await keys.getByRole('button', { name: `Options for ${NAME}` }).click();
  await page.getByRole('menuitem', { name: 'Remove…' }).click();
  await expect(dialog).toContainText(`Remove ${NAME}?`);
  await expectNoAxe(dialog);
  await dialog.getByRole('button', { name: 'Remove passkey' }).click();
  await expect(dialog).toBeHidden();
  await expect(keys.getByRole('listitem')).toHaveCount(1);
  await expect(ways.getByRole('list', { name: 'How you sign in' })).toBeFocused();
  await page.reload();
  await expect(keys.getByRole('listitem')).toContainText([SECOND]);
  await expect(keys.getByRole('listitem')).toHaveCount(1);
});
