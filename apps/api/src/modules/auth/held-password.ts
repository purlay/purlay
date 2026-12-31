/** Whether an account has a password (D-179 §3): the one condition, for every query that asks. */
import { sql } from '@purlay/db';

/** The library's name for a password's row in `accounts.provider_id`. */
export const PASSWORD_PROVIDER_ID = 'credential';

/** Of a row of `accounts`, which the query reads by that name: it is a password. A credential without a hash is none. */
export const HOLDS_PASSWORD = sql<boolean>`(accounts.provider_id = ${sql.lit(PASSWORD_PROVIDER_ID)} and accounts.password is not null)`;
