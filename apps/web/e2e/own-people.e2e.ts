/**
 * The fixtures' people of a test's own (`OwnPeople`): what a spec is told of them is what the server holds, so a handle a
 * test types mentions the person it means.
 */
import type { MeResponse } from '@purlay/types';
import { expect, keptForFile, test } from './fixtures';

test.use({ ownPeople: { others: ['alice'] } });

test('a person of the test’s own is named by the handle the server gave them', async ({
  api,
  tenant,
}) => {
  for (const persona of ['dogancan', 'alice'] as const) {
    const me = await api(persona).get<MeResponse>('/api/me');
    expect(me.user.username).toBe(tenant.usernames[persona]);
    expect(me.user.id).toBe(tenant.userIds[persona]);
  }
});

test.describe('one set for a file', () => {
  // In one worker, one after another: what the first was given is there to compare with.
  test.describe.configure({ mode: 'serial' });
  test.use({ ownPeople: { others: ['alice'], per: 'file' } });

  let first = '';
  test('is made for its first test', ({ tenant }) => {
    first = tenant.workspaceId;
  });

  test('is the next test’s too', ({ tenant }) => {
    expect(tenant.workspaceId).toBe(first);
  });

  test('is not another file’s, a retry’s or that of other people', async ({ browserName }) => {
    let made = 0;
    const ask = async (file: string, retry = 0, people: readonly string[] = []): Promise<number> =>
      await keptForFile({ file: `${browserName}/${file}`, retry, repeatEachIndex: 0 }, people, () =>
        Promise.resolve((made += 1)),
      );
    expect(await ask('one')).toBe(1);
    expect(await ask('one')).toBe(1);
    expect(await ask('next')).toBe(2);
    expect(await ask('one', 1)).toBe(3);
    expect(await ask('one', 0, ['bob'])).toBe(4);
  });
});
