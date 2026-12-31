/**
 * What `GET /api/me` says about where the caller stands with the server: whether they still owe their second step
 * (D-239), and, only where the console itself would let the session in (`requireServerAdmin`), how many accounts wait
 * for approval (D-560). Global metadata, so never for a company session.
 */
import type { Executor } from '@purlay/db';
import type { MeResponse } from '@purlay/types';
import { isServerAdmin } from '../../platform/tenancy';
import type { Auth } from '../auth/better-auth';

/** What the console's list shows under the status *pending*. */
export const waitingAccounts = async (executor: Executor): Promise<number> => {
  const { waiting } = await executor
    .selectFrom('users')
    .select((eb) => eb.fn.countAll<string>().as('waiting'))
    .where('admission_state', '=', 'pending')
    .where('deleted_at', 'is', null)
    .executeTakeFirstOrThrow();
  return Number(waiting);
};

export const standingOf = async (
  executor: Executor,
  auth: Pick<Auth, 'owesTwoFactor'>,
  { userId, companyWorkspaceId }: { userId: string; companyWorkspaceId?: string | undefined },
): Promise<Pick<MeResponse, 'mustEnrolTwoFactor' | 'waitingAccounts'>> => {
  const mustEnrolTwoFactor = await auth.owesTwoFactor(userId);
  const administers =
    !mustEnrolTwoFactor &&
    companyWorkspaceId === undefined &&
    (await isServerAdmin(executor, { userId }));
  return {
    mustEnrolTwoFactor,
    ...(administers ? { waitingAccounts: await waitingAccounts(executor) } : {}),
  };
};
