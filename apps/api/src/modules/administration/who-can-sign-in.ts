/**
 * Who of a workspace's people can sign in, as the console says and enforces it (D-567): the account may
 * (`accountMaySignIn`) and something signs in to it, by the one rule about the ways in (`auth/ways-in.ts`) or by
 * the workspace's own company sign-in. The list, a workspace's page, the members it may be handed to and the
 * hand-over itself all ask here, so none says what another denies.
 */
import type { Executor } from '@purlay/db';
import { accountMaySignIn } from '../../platform/may-sign-in';
import { hasWayIn, signInAccounts, type SignInServer } from '../auth/ways-in';
import { peopleACompanySignsIn, type WorkspacePerson } from '../workspaces/identity/catalogue';

const key = ({ workspaceId, userId }: WorkspacePerson): string => `${workspaceId}:${userId}`;

/** Answers for the people asked, in a fixed number of statements however many they are. */
export const whoCanSignIn = async (
  executor: Executor,
  server: SignInServer,
  people: readonly WorkspacePerson[],
): Promise<(person: WorkspacePerson) => boolean> => {
  // Nobody asked about is nobody to read: an empty list is no statement.
  const admitted =
    people.length === 0
      ? []
      : await executor
          .selectFrom('users')
          .select('id')
          .where('id', 'in', [...new Set(people.map((person) => person.userId))])
          .where(accountMaySignIn())
          .execute();
  const may = new Set(admitted.map(({ id }) => id));
  const accounts = await signInAccounts(executor, [...may]);
  const byAccount = ({ userId }: WorkspacePerson): boolean => {
    const account = accounts.get(userId);
    return account !== undefined && hasWayIn(account, server);
  };
  const byCompany = await peopleACompanySignsIn(
    executor,
    people.filter((person) => may.has(person.userId) && !byAccount(person)),
  );
  const open = new Set([...people.filter(byAccount), ...byCompany].map(key));
  return (person) => open.has(key(person));
};
