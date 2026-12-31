/** What the server says of an account that waits (D-278): to the account itself, and to an administrator's own letters (D-559). */
import { Elysia, type AnyElysia } from 'elysia';
import type { AccountDependencies } from '../accounts';
import { readOwnAdmission } from '../own-admission';
import {
  readAdministrationWaitingLetters,
  writeAdministrationWaitingLetters,
} from '../waiting-letters';

export const admissionRoutes = (dependencies: AccountDependencies): AnyElysia =>
  new Elysia()
    .get('/api/admission', async ({ request }) => await readOwnAdmission(dependencies, request))
    .get(
      '/api/server/waiting-letters',
      async ({ request }) => await readAdministrationWaitingLetters(dependencies, request),
    )
    .put(
      '/api/server/waiting-letters',
      async ({ request, body }) =>
        await writeAdministrationWaitingLetters(dependencies, request, body),
    );
