/** The cookies the server writes, and one reading of a `Cookie` header, the sign-in library's own: each finds the same under a name. */
import { describe, expect, test } from 'bun:test';
import { createAuthEndpoint } from 'better-auth/api';
import {
  clearedCompanySessionCookie,
  clearedPasskeyCookie,
  clearedRetryCookie,
  clearedSessionCookie,
  clearedSetupCookie,
  clearedStateCookie,
  inviteCookie,
  passkeyCookie,
  readCookie,
  retryCookie,
  sessionCookie,
  setupCookie,
  withoutCookies,
} from './cookies';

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

describe('the cookies the server writes', () => {
  const LAX = 'HttpOnly; Secure; SameSite=Lax; Path=/';
  const STRICT = 'HttpOnly; Secure; SameSite=Strict; Path=/';

  // `__Host-`, `Secure`, `Path=/` and no `Domain`: no other host sets or reads one. `HttpOnly`: no script does.
  test.each([
    ['a session', sessionCookie('a1', 60), `__Host-purlay_session=a1; ${LAX}; Max-Age=60`],
    [
      'a session that ended',
      clearedSessionCookie(),
      `__Host-purlay_session=; ${LAX}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
    ],
    [
      'a company’s session that ended',
      clearedCompanySessionCookie(),
      `__Host-purlay_company_session=; ${LAX}; Max-Age=0`,
    ],
    [
      'a round trip that ended',
      clearedStateCookie(),
      `__Host-purlay_oauth_state=; ${LAX}; Max-Age=0`,
    ],
    ['a sign-in tried again', retryCookie(), `__Host-purlay_signin_retry=1; ${LAX}; Max-Age=600`],
    [
      'one tried again that ended',
      clearedRetryCookie(),
      `__Host-purlay_signin_retry=; ${LAX}; Max-Age=0`,
    ],
    [
      'a passkey’s challenge',
      passkeyCookie('a1', 300),
      `__Host-purlay_passkey=a1; ${LAX}; Max-Age=300`,
    ],
    ['one that was answered', clearedPasskeyCookie(), `__Host-purlay_passkey=; ${LAX}; Max-Age=0`],
    ['an invitation', inviteCookie('a1', 60), `__Host-purlay_invite=a1; ${LAX}; Max-Age=60`],
    ['the setup', setupCookie('a1', 60), `__Host-purlay_setup=a1; ${STRICT}; Max-Age=60`],
    ['a setup that ended', clearedSetupCookie(), `__Host-purlay_setup=; ${STRICT}; Max-Age=0`],
  ])('%s', (_which, written, expected) => {
    expect(written).toBe(expected);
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
