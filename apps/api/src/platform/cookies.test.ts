/** One reading of a `Cookie` header, the sign-in library's own: what each finds under a name is the same. */
import { describe, expect, test } from 'bun:test';
import { createAuthEndpoint } from 'better-auth/api';
import { readCookie, withoutCookies } from './cookies';

const NAME = '__Host-purlay_session';

/** What the library reads, through an endpoint of its own. */
const theLibrarys = async (cookie: string): Promise<string | undefined> => {
  const read = createAuthEndpoint(
    '/read',
    { method: 'GET' },
    async (ctx) => await Promise.resolve(ctx.getCookie(NAME)),
  );
  return (await read({ headers: new Headers({ cookie }) })) ?? undefined;
};

/** Ours is left encoded for whoever keeps it so; the library decodes, and keeps what does not decode. */
const decoded = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

describe('readCookie', () => {
  for (const header of [
    `${NAME}=a.b`,
    `${NAME}="a.b"`,
    `${NAME}="a.b`,
    `${NAME}=a.b"`,
    `${NAME}='a.b'`,
    `${NAME}=""`,
    `${NAME}="`,
    `${NAME}=`,
    NAME,
    `${NAME}=a%2Eb`,
    `${NAME}=%E0%A4%A`,
    `${NAME}=%22a.b%22`,
    `${NAME}=a=b==`,
    ` ${NAME} = a.b `,
    `${NAME}\t=\ta.b`,
    `flag; ${NAME}=a.b`,
    `flag;;=x; ${NAME}=a.b`,
    `${NAME}; ${NAME}=a.b`,
    `${NAME}=a.b; ${NAME}=c.d`,
    `${NAME}=; ${NAME}=c.d`,
    `x="1; ${NAME}=a.b"`,
    `${NAME.toLowerCase()}=a.b`,
    `__Secure-${NAME}=a.b`,
    `${NAME}.0=a; ${NAME}.1=b`,
    `"${NAME}"=a.b`,
    `${NAME.replaceAll('_', '%5F')}=a.b`,
    `${NAME.replaceAll('_', '%5F')}=a.b; ${NAME}=c.d`,
    `${NAME}=a.b, ${NAME}=c.d`,
  ]) {
    test(`reads ${JSON.stringify(header)} as the library does`, async () => {
      expect(decoded(readCookie(header, NAME))).toBe(await theLibrarys(header));
    });
  }

  test('no header is no cookie', () => {
    expect(readCookie(null, NAME)).toBeUndefined();
  });
});

describe('withoutCookies', () => {
  test('leaves the others as they were, and none of the named', () => {
    const left = withoutCookies(
      `a=1; ${NAME}=x; ${NAME} = "y"; flag;${NAME}\t=z; ${NAME}2=kept; b="2"`,
      [NAME],
    );
    expect(left).toBe(`a=1; flag; ${NAME}2=kept; b="2"`);
    expect(readCookie(left, NAME)).toBeUndefined();
  });

  test('no header is an empty one', () => {
    expect(withoutCookies(null, [NAME])).toBe('');
  });
});
