/** A browser that signs in with a passkey, as far as the two routes see it (#2517, D-566): its cookies and its network. */
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import { PASSKEY_COOKIE, SESSION_COOKIE } from '../platform/cookies';
import { cookiesFrom } from './github-sign-in';
import { aClient, call, type LinkTestServer } from './password-link-server';
import type { HeldPasskey } from './passkeys';
import type { Said } from './software-authenticator';

const OPTIONS = '/auth/sign-in/passkey/options';
const SIGN_IN = '/auth/sign-in/passkey';

/** One cookie of an answer as the browser sends it back; empty where the answer sets none. */
export const cookieOf = (response: Response, name: string): string =>
  cookiesFrom(response)
    .split('; ')
    .find((pair) => pair.startsWith(`${name}=`) && pair !== `${name}=`) ?? '';

export interface Asked {
  readonly options: PublicKeyCredentialRequestOptionsJSON;
  /** The cookie the challenge is tied to. */
  readonly cookie: string;
  readonly client: string;
}

export const askForOptions = async (
  server: LinkTestServer,
  client = aClient(),
  cookie?: string,
): Promise<Response> =>
  await call(server, 'POST', OPTIONS, { client, ...(cookie === undefined ? {} : { cookie }) });

export const ask = async (server: LinkTestServer, client = aClient()): Promise<Asked> => {
  const response = await askForOptions(server, client);
  if (response.status !== 200) throw new Error(`no options: ${await response.text()}`);
  return {
    options: (await response.json()) as PublicKeyCredentialRequestOptionsJSON,
    cookie: cookieOf(response, PASSKEY_COOKIE),
    client,
  };
};

export const send = async (
  server: LinkTestServer,
  { cookie, client }: Pick<Asked, 'cookie' | 'client'>,
  body: unknown,
): Promise<Response> => await call(server, 'POST', SIGN_IN, { body, cookie, client });

/** Asked and answered by the key's own device, which may be made to say otherwise. */
export const signInWith = async (
  server: LinkTestServer,
  { device }: Pick<HeldPasskey, 'device'>,
  said: Said = {},
): Promise<Response> => {
  const asked = await ask(server);
  const answer: AuthenticationResponseJSON = device.answer(asked.options, said);
  return await send(server, asked, answer);
};

export const sessionCookieOf = (response: Response): string => cookieOf(response, SESSION_COOKIE);
