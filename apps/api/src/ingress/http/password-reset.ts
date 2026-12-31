/**
 * Choosing a new password by a mailed link over HTTP (D-363): validated, handed to
 * `modules/auth/password-reset.ts`, and answered. `POST /auth/password-reset` is `202` whatever the address;
 * without a relay it is `503 PASSWORD_RESET_UNAVAILABLE` — never a `202` that sends nothing. Spending answers
 * `204` and no cookie: a reset opens no session.
 */
import {
  PasswordResetConsume,
  PasswordResetRequest,
  PasswordResetToken,
  type PasswordResetPreview,
} from '@purlay/types';
import {
  consumePasswordReset,
  previewPasswordReset,
  requestPasswordReset,
  type PasswordResetDependencies,
} from '../../modules/auth/password-reset';
import type { Asker } from '../../modules/auth/password-turns';
import type { Network } from '../../platform/client-key';
import { validated } from './validate';

/** `POST /auth/password-reset` — a link asked for; `client` is the asker's address as the edge keys it. */
export const askForPasswordReset = async (
  dependencies: PasswordResetDependencies,
  body: unknown,
  client: Network,
): Promise<void> => {
  await requestPasswordReset(dependencies, validated(PasswordResetRequest, body), client);
};

/** `POST /auth/password-reset/preview` — the address a link was made for, shown before a password is chosen. */
export const previewReset = async (
  dependencies: PasswordResetDependencies,
  body: unknown,
  client: Network,
): Promise<PasswordResetPreview> =>
  await previewPasswordReset(dependencies, validated(PasswordResetToken, body).token, client);

/** `POST /auth/password-reset/consume` — the link spent with the password chosen. */
export const consumeReset = async (
  dependencies: PasswordResetDependencies,
  body: unknown,
  asker: Asker,
): Promise<void> => {
  const { token, password } = validated(PasswordResetConsume, body);
  await consumePasswordReset(dependencies, { token, password }, asker);
};
