/**
 * Saved items, the whole way (#484, D-128): Save beside React on a message in a real browser, the
 * Saved view from the rail, moved to Completed, and found in that tab — the server keeping it all.
 *
 * In a workspace of the test's own — Bob makes it and invites Alice — so the seeded workspace, which
 * the screenshots draw, gets no saves.
 */
import { expect, test } from './fixtures';
import { apiAs, openNav, shellReady } from './support';

test.use({ ownPeople: { others: ['alice', 'bob', 'carol'], per: 'file' } });

test.describe('saved items', () => {
  test('a message saved from the feed is found in Saved, completed, and kept there', async ({
    page,
    signIn,
    tenant,
  }) => {
    const bob = apiAs(tenant, 'bob');
    const alice = apiAs(tenant, 'alice');
    const slug = `saved-${crypto.randomUUID().slice(0, 8)}`;
    const workspace = await bob.post<{ id: string }>('/api/workspaces', { name: 'Saved', slug });
    const { token } = await bob.post<{ token: string }>(
      `/api/workspaces/${workspace.id}/invitations`,
    );
    await alice.post('/api/invitations/accept', { token });
    const channel = await bob.post<{ id: string }>(`/api/workspaces/${workspace.id}/channels`, {
      name: 'ops',
    });
    await alice.post(`/api/channels/${channel.id}/join`);
    const words = `come back to this ${crypto.randomUUID().slice(0, 6)}`;
    const message = await bob.say(channel.id, words);

    await signIn('alice');
    await page.goto(`/w/${slug}/c/${channel.id}`);
    await shellReady(page);
    const row = page.locator(`[data-message-id="${message.id}"]`);
    await row.hover();
    await row.getByRole('button', { name: 'Save for later' }).click();
    await expect(row.getByRole('button', { name: 'Save for later' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await openNav(page);
    await page.getByRole('link', { name: 'Saved' }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/saved`));
    const main = page.getByRole('main');
    await expect(main.getByText(words)).toBeVisible();
    await main.getByRole('button', { name: 'Complete', exact: true }).click();
    await expect(main.getByText(words)).toBeHidden();
    await page.getByRole('tab', { name: 'Completed', exact: true }).click();
    await expect(page).toHaveURL(/\?state=completed$/);
    await expect(main.getByText(words)).toBeVisible();

    const kept = await alice.get<{ messageId: string; state: string }[]>(
      `/api/workspaces/${workspace.id}/saved/ids`,
    );
    expect(kept).toEqual([expect.objectContaining({ messageId: message.id, state: 'completed' })]);
  });

  for (const locale of ['tr', 'en'] as const)
    test(`on a phone a saved message's three actions stand on one line, whole and a finger's size (${locale}) @look`, async ({
      page,
      signIn,
      api,
      room,
      tenant,
    }) => {
      const alice = api('alice');
      const made = await room({ members: ['alice', 'bob'] });
      const states = ['in_progress', 'archived', 'completed'] as const;
      for (const state of states) {
        const message = await api('bob').say(made.id, `${state} ${made.name}`);
        await alice.put(`/api/messages/${message.id}/saved`, { state });
      }
      if (locale === 'tr')
        await page.addInitScript(() => {
          localStorage.setItem('purlay.locale', 'tr');
        });
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn('alice');
      for (const state of states) {
        await page.goto(`/w/${tenant.slug}/saved?state=${state}`);
        const row = page
          .getByRole('main')
          .getByRole('listitem')
          .filter({ hasText: `${state} ${made.name}` });
        await expect(row).toBeVisible();
        for (const width of [320, 360, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const seen = await row.evaluate((item) => {
            const [open, ...actions] = item.querySelectorAll('button');
            const words = (part: Element): DOMRect => {
              const range = document.createRange();
              range.selectNodeContents(part);
              return range.getBoundingClientRect();
            };
            const card = item.getBoundingClientRect();
            const line = actions[0]?.parentElement;
            return {
              lines: new Set(actions.map((action) => action.getBoundingClientRect().top)).size,
              count: actions.length,
              small: actions.filter((action) => {
                const box = action.getBoundingClientRect();
                return box.width < 44 || box.height < 44;
              }).length,
              outside: actions.filter((action) => {
                const box = words(action);
                return (
                  box.left < card.left ||
                  box.right > card.right ||
                  action.scrollWidth > action.clientWidth
                );
              }).length,
              // What the line has left after the last action, inside its own padding.
              spare: Math.round(
                (line?.getBoundingClientRect().right ?? 0) -
                  Number.parseFloat(
                    line === null || line === undefined ? '0' : getComputedStyle(line).paddingRight,
                  ) -
                  (actions.at(-1)?.getBoundingClientRect().right ?? 0),
              ),
              // Where the first action's word starts, from where the message's words do: its button's edge is a pixel.
              indent: Math.round(
                words(actions[0] as Element).left -
                  (open?.lastElementChild?.getBoundingClientRect().left ?? 0),
              ),
            };
          });
          const at = `${state} at ${String(width)}`;
          expect(seen, at).toMatchObject({ lines: 1, count: 3, small: 0, outside: 0 });
          // They start where the message's words do; longer ones start before, and only as far as a full line needs.
          expect(seen.indent, at).toBeLessThanOrEqual(1);
          if (seen.indent < -1) expect(seen.spare, at).toBeLessThanOrEqual(1);
        }
      }
    });
});
