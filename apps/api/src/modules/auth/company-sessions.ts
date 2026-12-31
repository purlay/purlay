/** Native sessions with an independently retained company origin and a credential old readers cannot accept (D-309). */
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { makeSignature } from 'better-auth/crypto';
import { sql, sessionTokenDigest, type Executor } from '@purlay/db';
import { capturedCompanySessionProof } from '../../platform/company-session';
import {
  COMPANY_SESSION_COOKIE,
  SESSION_COOKIE,
  readCookie,
  withoutCookies,
} from '../../platform/cookies';
import { systemClock } from '../../platform/clock';

export interface SessionAuthority {
  readonly companyWorkspaceId?: string;
  /** Of a company's session: the directory it came through, or none. */
  readonly companyDirectoryId?: string | null;
}

/** Missing provenance after a purge invalidates the retained origin; it never restores independent authority. */
export const readSessionAuthority = async (
  database: Executor,
  sessionId: string,
  userId: string,
): Promise<SessionAuthority | undefined> => {
  const row = await database
    .selectFrom('sessions')
    .select(['company_workspace_id', 'directory_id'])
    .where('id', '=', sessionId)
    .where('user_id', '=', userId)
    .where('expires_at', '>', systemClock.now())
    .executeTakeFirst();
  if (row === undefined) return undefined;
  // Origin is immutable after creation. Do not plan seven company joins for an independent session.
  if (row.company_workspace_id === null) return {};
  const current = await database
    .selectFrom('sessions')
    .select('id')
    .where('id', '=', sessionId)
    .where('user_id', '=', userId)
    .where('company_workspace_id', '=', row.company_workspace_id)
    .where('expires_at', '>', systemClock.now())
    .where(
      capturedCompanySessionProof(
        sessionId,
        sql<string>`sessions.company_workspace_id`,
        userId,
        row.directory_id,
      ),
    )
    .executeTakeFirst();
  return current === undefined
    ? undefined
    : { companyWorkspaceId: row.company_workspace_id, companyDirectoryId: row.directory_id };
};

interface SignedValue {
  readonly token: string;
  readonly signature: string;
}

const valueOf = (encoded: string): SignedValue | undefined => {
  if (encoded.length > 1024) return undefined;
  let value: string;
  try {
    value = decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
  const dot = value.lastIndexOf('.');
  if (dot < 1 || dot === value.length - 1) return undefined;
  return { token: value.slice(0, dot), signature: value.slice(dot + 1) };
};

/** The keys a company's session is signed under, and one that came through a directory: never the library's own. */
const companyKeys = (secret: string): { readonly company: string; readonly directory: string } => {
  const derived = (label: string): string =>
    Buffer.from(hkdfSync('sha256', secret, '', label, 32)).toString('base64url');
  return {
    company: derived('company-session-cookie@purlay/v1'),
    directory: derived('directory-session-cookie@purlay/v1'),
  };
};

const signedUnder = ({ token, signature }: SignedValue, key: string): boolean => {
  const expected = Buffer.from(createHmac('sha256', key).update(token).digest('base64'));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

/**
 * The token of the session cookie a request presents, where this server signed it: whatever became of the session, so it says
 * nothing about who is calling. `sessionFromHeaders` alone does.
 */
export const presentedSessionToken = (headers: Headers, secret: string): string | undefined => {
  const presented =
    readCookie(headers.get('cookie'), COMPANY_SESSION_COOKIE) ??
    readCookie(headers.get('cookie'), SESSION_COOKIE);
  const value = presented === undefined ? undefined : valueOf(presented);
  if (value === undefined) return undefined;
  const { company, directory } = companyKeys(secret);
  return [secret, company, directory].some((key) => signedUnder(value, key))
    ? value.token
    : undefined;
};

/** Cookie names and their MACs are separate boundaries: renaming alone cannot bypass an older reader. */
export const companySessionCookies = (
  database: Executor,
  secret: string,
): {
  readonly nativeHeaders: (headers: Headers) => Promise<Headers | undefined>;
  readonly independentHeaders: (headers: Headers) => Headers;
  readonly nativeCookieValue: (encoded: string) => Promise<string>;
  readonly publicResponse: (
    response: Response,
    companyPresented: boolean,
    independent?: boolean,
  ) => Promise<Response>;
} => {
  const { company: companySecret, directory: directorySecret } = companyKeys(secret);
  const sign = async (token: string, key: string): Promise<string> =>
    encodeURIComponent(`${token}.${await makeSignature(token, key)}`);
  const clear = (name: string): string =>
    `${name}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
  const independentHeaders = (headers: Headers): Headers => {
    if (readCookie(headers.get('cookie'), COMPANY_SESSION_COOKIE) === undefined) return headers;
    const next = new Headers(headers);
    next.set(
      'cookie',
      withoutCookies(headers.get('cookie'), [SESSION_COOKIE, COMPANY_SESSION_COOKIE]),
    );
    return next;
  };
  const nativeHeaders = async (headers: Headers): Promise<Headers | undefined> => {
    const explicit = readCookie(headers.get('cookie'), COMPANY_SESSION_COOKIE);
    // Native clients persist the original cookie name; its separate MAC still rejects older readers.
    const presented = explicit ?? readCookie(headers.get('cookie'), SESSION_COOKIE);
    if (presented === undefined) return headers;
    const decoded = valueOf(presented);
    if (decoded === undefined) return explicit === undefined ? headers : undefined;
    const companyValid = signedUnder(decoded, companySecret);
    const directoryValid = signedUnder(decoded, directorySecret);
    if (!companyValid && !directoryValid) return explicit === undefined ? headers : undefined;
    const row = await database
      .selectFrom('sessions')
      .select(['id', 'directory_id'])
      .where('token_hash', '=', sessionTokenDigest(decoded.token))
      .where('company_workspace_id', 'is not', null)
      .executeTakeFirst();
    if (row === undefined || (row.directory_id === null ? !companyValid : !directoryValid))
      return undefined;
    const next = new Headers(headers);
    const others = withoutCookies(headers.get('cookie'), [SESSION_COOKIE, COMPANY_SESSION_COOKIE]);
    // The two names are this bridge's alone: the session under the library's MAC, and beside it the company
    // marker its credential guards require, whichever of the two the client sent it under.
    const bridged = [
      `${COMPANY_SESSION_COOKIE}=${presented}`,
      `${SESSION_COOKIE}=${await sign(decoded.token, secret)}`,
    ];
    next.set('cookie', (others === '' ? bridged : [others, ...bridged]).join('; '));
    return next;
  };
  const publicResponse = async (
    response: Response,
    companyPresented: boolean,
    independent = false,
  ): Promise<Response> => {
    const original = response.headers.getSetCookie();
    if (!original.some((line) => line.startsWith(`${SESSION_COOKIE}=`))) return response;
    const headers = new Headers(response.headers);
    headers.delete('set-cookie');
    for (const line of original) {
      if (!line.startsWith(`${SESSION_COOKIE}=`)) {
        headers.append('set-cookie', line);
        continue;
      }
      const first = line.split(';')[0] ?? '';
      const encoded = first.slice(SESSION_COOKIE.length + 1);
      const decoded = valueOf(encoded);
      if (decoded === undefined) {
        headers.append('set-cookie', line);
        // A password's second-step challenge clears the ordinary cookie before proof is complete.
        if (companyPresented && !independent)
          headers.append('set-cookie', clear(COMPANY_SESSION_COOKIE));
        continue;
      }
      const row = await database
        .selectFrom('sessions')
        .select(['company_workspace_id', 'directory_id'])
        .where('token_hash', '=', sessionTokenDigest(decoded.token))
        .executeTakeFirst();
      if (row !== undefined && row.company_workspace_id !== null) {
        headers.append(
          'set-cookie',
          `${COMPANY_SESSION_COOKIE}=${await sign(decoded.token, row.directory_id === null ? companySecret : directorySecret)}${line.slice(first.length)}`,
        );
        headers.append('set-cookie', clear(SESSION_COOKIE));
      } else {
        headers.append('set-cookie', line);
        if (companyPresented) headers.append('set-cookie', clear(COMPANY_SESSION_COOKIE));
      }
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Bun 1.5.0 types `Headers` apart from undici's class (#2306)
      headers,
    });
  };
  const nativeCookieValue = async (encoded: string): Promise<string> => {
    const decoded = valueOf(encoded);
    if (decoded === undefined) throw new Error('Expected a signed native session value');
    const row = await database
      .selectFrom('sessions')
      .select(['company_workspace_id', 'directory_id'])
      .where('token_hash', '=', sessionTokenDigest(decoded.token))
      .executeTakeFirst();
    if (row?.company_workspace_id == null)
      throw new Error('Expected a retained native company origin');
    return await sign(decoded.token, row.directory_id === null ? companySecret : directorySecret);
  };
  return { nativeHeaders, independentHeaders, publicResponse, nativeCookieValue };
};
