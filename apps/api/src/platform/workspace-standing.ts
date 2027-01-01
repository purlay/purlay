/**
 * Whether a workspace stands, asked in one place (D-568, #2518). No other file writes a condition on
 * `workspaces.deleted_at`, but for the few that `workspace-standing.test.ts` lists with their reason; it reads the source
 * for the others. A new door chooses one of the three.
 *
 * Today each of them is "not deleted". They ask different questions, and which door asks which is decided now,
 * while a wrong choice changes nothing.
 *
 * `alias` is the name the query knows `workspaces` by. It is left out only where the query reads that table alone and
 * names its columns bare.
 */
import { sql, type RawBuilder } from '@purlay/db';

const notDeleted = (alias: string | undefined): RawBuilder<boolean> =>
  sql<boolean>`${sql.ref(alias === undefined ? 'deleted_at' : `${alias}.deleted_at`)} is null`;

/** For whoever reads, writes, is told or is sent something inside: asks whether it is open to those inside. */
export const openWorkspace = (alias?: string): RawBuilder<boolean> => notDeleted(alias);

/**
 * For the server's console, bookkeeping, sign-in, the rules about who owns, and a lock the guard follows: asks only
 * whether it exists, whether or not it is open. Each use says why, in the test's list.
 */
export const existingWorkspace = (alias?: string): RawBuilder<boolean> => notDeleted(alias);

/** For a removal by age: asks whether what is in it may be removed, which cannot be taken back. */
export const retainableWorkspace = (alias?: string): RawBuilder<boolean> => notDeleted(alias);
