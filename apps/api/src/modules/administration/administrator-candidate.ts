/**
 * Who may be made a server administrator: an active, approved account whose address is proved. A server that sends no mail
 * proves none, so there a person an administrator added may be one as well, once they chose their password (D-503 §14). One
 * rule for the act and for the console that offers it, so the two cannot disagree.
 */
import type { Executor } from '@purlay/db';
import { linkAccounts, type LinkAccount } from './password-link-rules';

const mayAdministrate = (account: LinkAccount, sendsMail: boolean): boolean => {
  if (account.suspended || !account.approved) return false;
  if (account.emailVerified) return true;
  // Such an account has a password by a link that was used, and by nothing else: a link not used yet leaves none.
  return !sendsMail && !account.awaitsProof && account.hasPassword && !account.signsInElsewhere;
};

/** Those of the accounts that may be made administrators now. */
export const administratorCandidates = async (
  executor: Executor,
  ids: readonly string[],
  sendsMail: boolean,
): Promise<ReadonlySet<string>> => {
  const accounts = await linkAccounts(executor, ids);
  return new Set(
    [...accounts.values()]
      .filter((account) => mayAdministrate(account, sendsMail))
      .map(({ id }) => id),
  );
};
