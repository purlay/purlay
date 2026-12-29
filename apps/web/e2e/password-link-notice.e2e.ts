/**
 * The notice that an administrator's link chose somebody's password (D-503 §12), against the real server: not for the
 * person who has just made their account by a link, but for the same person once another link chose their password; dismissed
 * by the keyboard, it does not come back. The e2e server sends no mail, so the links are answered and a reset is not offered.
 */
import type { MeResponse, PasswordLinkMade } from '@purlay/types';
import { expect, tabTo, test } from './fixtures';
import { administers } from './server-administrator';

const PASSWORD = 'uzun bir parola cümlesi 7';

test('a link that chose a password is told to its person until they dismiss it @look', async ({
  browserName,
  world,
  newcomer,
  expectNoAxe,
  page,
  baseURL,
}) => {
  const administrator = await newcomer('admin');
  administers(world.database, administrator.userId);
  const email = `bildirim-${browserName}-${crypto.randomUUID().slice(0, 8)}@example.test`;
  const post = async (path: string, data: unknown): Promise<void> => {
    const answer = await page.request.post(path, { data, headers: { origin: baseURL ?? '' } });
    expect(answer.ok(), `${path}: ${String(answer.status())}`).toBe(true);
  };
  const choose = async (path: string, body: object, name?: string): Promise<void> => {
    const made = await administrator.api.post<PasswordLinkMade>(path, { locale: 'en', ...body });
    if (made.delivery !== 'copy') throw new Error('a server without mail answers the link');
    const token = new URL(made.url).hash.slice(1);
    await post('/auth/password-link/consume', { token, password: PASSWORD, name });
    await post('/auth/sign-in/email', { email, password: PASSWORD });
  };
  const notice = page.getByRole('region', { name: 'Password chosen through a link' });

  await choose('/api/server/people', { email }, 'Yeni Kişi');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(notice).toHaveCount(0);

  const { user } = (await (await page.request.get('/api/me')).json()) as MeResponse;
  await choose(`/api/server/users/${user.id}/password-link`, {});
  await page.reload();
  const { user: maker } = await administrator.api.get<MeResponse>('/api/me');
  await expect(notice).toContainText(`a link from ${maker.displayName}`);
  await expect(notice).toContainText('Tell the people who run this server.');
  await expect(notice.getByRole('link')).toHaveCount(0);
  await expectNoAxe();

  await tabTo(page, notice.getByRole('button', { name: 'Got it' }));
  await page.keyboard.press('Enter');
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(notice).toHaveCount(0);
});
