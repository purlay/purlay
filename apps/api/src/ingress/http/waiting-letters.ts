/** `GET` and `PUT /api/server/waiting-letters`: an administrator's own letters that accounts wait (D-559). */
import { ServerWaitingLettersRequest, type ServerWaitingLetters } from '@purlay/types';
import {
  chooseWaitingLetters,
  readWaitingLetters,
} from '../../modules/administration/waiting-letters';
import {
  requireServerAdmin,
  type ServerAdminSession,
} from '../../modules/auth/server-administrator';
import type { AccountDependencies } from './accounts';
import { validated } from './validate';

const answer = async (
  deps: AccountDependencies,
  admin: ServerAdminSession,
): Promise<ServerWaitingLetters> => ({
  ...(await readWaitingLetters(deps.database, admin)),
  sendsMail: deps.auth.passwordReset !== undefined,
});

export const readAdministrationWaitingLetters = async (
  deps: AccountDependencies,
  request: Request,
): Promise<ServerWaitingLetters> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  return await answer(deps, admin);
};

export const writeAdministrationWaitingLetters = async (
  deps: AccountDependencies,
  request: Request,
  body: unknown,
): Promise<ServerWaitingLetters> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const { on } = validated(ServerWaitingLettersRequest, body);
  await chooseWaitingLetters(deps.database, admin, on);
  return await answer(deps, admin);
};
