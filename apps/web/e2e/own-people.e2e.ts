/**
 * The fixtures' people of a test's own (`OwnPeople`): what a spec is told of them is what the server holds, so a handle a
 * test types mentions the person it means.
 */
import type { MeResponse } from '@purlay/types';
import { expect, test } from './fixtures';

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
