/**
 * A change of the caller's own address over HTTP (D-565): validated, handed to `modules/users/email-change.ts`, and answered.
 * Asking is `202` whatever the address. The link's two routes work only with an open session of the account itself. They ask
 * for it themselves and not as the other routes do, since only the link says which account that is, and nobody signed in and
 * somebody else are to be answered alike.
 */
import { EmailChangeRequest, EmailChangeToken, type EmailChangePreview } from '@purlay/types';
import { sessionFromHeaders } from '../../modules/auth/sessions';
import {
  askEmailChange,
  confirmEmailChange,
  giveUpEmailChange,
  previewEmailChange,
  type EmailChangeAskDependencies,
  type EmailChangeServer,
  type OpenedIn,
} from '../../modules/users/email-change';
import type { Network } from '../../platform/client-key';
import type { AuthDependencies } from './auth';
import { requireIndependentSession } from './session';
import { signInServerOf } from './sign-in-server';
import { validated } from './validate';

type EmailChangeRoute = Pick<AuthDependencies, 'auth' | 'database' | 'clock' | 'config' | 'log'>;

export const emailChangeServer = ({
  auth,
  database,
  clock,
  config,
  log,
}: EmailChangeRoute): EmailChangeServer => ({
  database,
  clock,
  log,
  appUrl: config.APP_URL,
  resets: auth.passwordReset,
  server: signInServerOf(auth),
});

/** `POST /api/me/email-change` — a link to the address asked for, and word to the one the account has. */
export const askForEmailChange = async (
  dependencies: EmailChangeRoute & Pick<EmailChangeAskDependencies, 'later'>,
  request: Request,
  body: unknown,
  network: Network,
): Promise<void> => {
  const { auth, later } = dependencies;
  const { userId, sessionId } = await requireIndependentSession(auth, request);
  await askEmailChange(
    {
      ...emailChangeServer(dependencies),
      secret: auth.librarySecret,
      turns: auth.passwordTurns,
      later,
    },
    { userId, sessionId, network, signal: request.signal },
    validated(EmailChangeRequest, body),
  );
};

/** `DELETE /api/me/email-change` — the change that waits, given up. */
export const giveUpMyEmailChange = async (
  dependencies: EmailChangeRoute,
  request: Request,
): Promise<void> => {
  await giveUpEmailChange(
    dependencies,
    await requireIndependentSession(dependencies.auth, request),
  );
};

/** Who is signed in where the link was opened. A company's session is not the person's own, as on every route of theirs. */
const openedIn = async (
  { auth }: Pick<EmailChangeRoute, 'auth'>,
  request: Request,
): Promise<OpenedIn> => {
  const owner = await sessionFromHeaders(auth, request.headers);
  return owner === undefined || owner.companyWorkspaceId !== undefined ? undefined : owner;
};

/** `POST /api/auth/email-change/preview` — what the link is about, shown before anything is done. */
export const previewMyEmailChange = async (
  dependencies: EmailChangeRoute,
  request: Request,
  body: unknown,
  network: Network,
): Promise<EmailChangePreview> => {
  const { token } = validated(EmailChangeToken, body);
  return await previewEmailChange(
    emailChangeServer(dependencies),
    token,
    await openedIn(dependencies, request),
    network,
  );
};

/** `POST /api/auth/email-change/confirm` — the link used: the address is changed. */
export const confirmMyEmailChange = async (
  dependencies: EmailChangeRoute,
  request: Request,
  body: unknown,
  network: Network,
): Promise<void> => {
  const { token } = validated(EmailChangeToken, body);
  await confirmEmailChange(
    emailChangeServer(dependencies),
    token,
    await openedIn(dependencies, request),
    network,
  );
};
