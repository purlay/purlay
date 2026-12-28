/**
 * Whether an account may sign in at all, by what its own row says: it is not erased, not suspended, approved, and its
 * address is verified where its admission asked for that. Which ways in it has, and which the server offers, is another
 * question (`auth/my-sign-in.ts`).
 */
import { sql, type RawBuilder } from '@purlay/db';

/** The predicate, for a statement that names the `users` table `users` or by an alias. */
export const accountMaySignIn = (users = 'users'): RawBuilder<boolean> => {
  const column = (name: string): RawBuilder<unknown> => sql.ref(`${users}.${name}`);
  return sql<boolean>`(${column('deleted_at')} is null and ${column('suspended_at')} is null and ${column('admission_state')} = 'approved' and (not ${column('admission_requires_verified_email')} or ${column('email_verified')}))`;
};
