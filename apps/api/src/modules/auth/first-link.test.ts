import { describe, expect, test } from 'bun:test';
import { challenged } from './first-link';

/** The library's own records, of which `missing` (0, 1) answers that it wrote nothing. */
const callback = (
  missing: number | null,
): { ctx: Parameters<typeof challenged>[0]; cookies: string[]; rolledBack: () => boolean } => {
  const cookies: string[] = [];
  let written = 0;
  let rolledBack = false;
  const cookie = (name: string): { name: string; attributes: object } => ({ name, attributes: {} });
  const adapter = {
    transaction: async (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => {
      try {
        return await work(adapter);
      } catch (error) {
        rolledBack = true;
        throw error;
      }
    },
  };
  const ctx = {
    context: {
      adapter,
      secret: 'a secret of this test alone',
      createAuthCookie: cookie,
      authCookies: {
        sessionToken: cookie('session'),
        sessionData: cookie('data'),
        accountData: cookie('account'),
        dontRememberToken: cookie('remember'),
      },
      options: {},
      oauthConfig: {},
      internalAdapter: {
        createVerificationValue: (row: object): Promise<object | null> =>
          Promise.resolve(written++ === missing ? null : row),
      },
    },
    setCookie: () => undefined,
    setSignedCookie: (name: string): Promise<void> => {
      cookies.push(name);
      return Promise.resolve();
    },
  } as unknown as Parameters<typeof challenged>[0];
  return { ctx, cookies, rolledBack: () => rolledBack };
};

describe('the challenge of a first link', () => {
  test('is given to the browser once both of its records are written', async () => {
    const { ctx, cookies } = callback(null);
    await challenged(ctx);
    expect(cookies).toEqual(['two_factor']);
  });

  test.each([0, 1])(
    'is refused when the library wrote no record %i, and keeps neither',
    async (missing) => {
      const { ctx, cookies, rolledBack } = callback(missing);
      const refusal: unknown = await challenged(ctx).catch((error: unknown) => error);
      expect(refusal).toMatchObject({ body: { code: 'INVALID_TWO_FACTOR_COOKIE' } });
      expect(rolledBack()).toBe(true);
      expect(cookies).toEqual([]);
    },
  );
});
