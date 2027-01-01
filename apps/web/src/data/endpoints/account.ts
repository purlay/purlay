// The signed-in person: ways in, passwords and two-step verification, sessions, profile.
import {
  AUTH_BASE_PATH,
  AuthMethods,
  BackupCodes,
  DeviceSessionList,
  EmailChangePreview,
  EmailSignInPreview,
  FIRST_LINK_ROUTE,
  MeResponse,
  MySignIn,
  NativeAuthorizeResponse,
  Passkey,
  PasskeyCreationOptions,
  PasskeyRequestOptions,
  PasswordResetPreview,
  PasswordSignInAnswer,
  PASSKEY_OPTIONS_ROUTE,
  PASSKEY_SIGN_IN_ROUTE,
  Profile,
  RemovedPasskey,
  TwoFactorEnrolment,
  WaitingLinkAnswer,
  type EmailChangeRequest,
  type EmailSignInRequest,
  type LinkedProvider,
  type NativeAuthorizeRequest,
  type PasskeyAdditionRequest,
  type PasskeyOptionsRequest,
  type PasskeyRemovalRequest,
  type PasskeySignInRequest,
  type PasswordResetRequest,
  type RemoveIdentityRequest,
  type UpdateProfileRequest,
  type WaitingLink,
  PasswordLinkPreview,
  type PasswordLinkConsume,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

/** What a change of two-step verification that is on asks for: the password, and a code from the app or a backup code. */
interface SecondStepProof {
  readonly password: string;
  readonly code: string;
}

export interface AccountApi {
  readonly me: (signal?: AbortSignal) => Promise<MeResponse>;
  /** Which ways in this server offers: GitHub always, email when mail is configured (D-138 §6). */
  readonly authMethods: (signal?: AbortSignal) => Promise<AuthMethods>;
  /** The signed-in person says yes to the native application: the address to send the browser to (D-191). */
  readonly authorizeNative: (input: NativeAuthorizeRequest) => Promise<NativeAuthorizeResponse>;
  /** Asks for a sign-in link; `202` whatever the address (D-138 §1). */
  readonly requestEmailSignIn: (input: EmailSignInRequest) => Promise<void>;
  /** Asks for a password-reset link; `202` whatever the address, `503` where there is no mail (D-363 §2). */
  readonly requestPasswordReset: (input: PasswordResetRequest) => Promise<void>;
  /** The address a reset link was made for, without spending it (D-363 §5). */
  readonly previewPasswordReset: (
    token: string,
    signal?: AbortSignal,
  ) => Promise<PasswordResetPreview>;
  /** Spends the link with the password chosen; no session is opened (D-363 §6, §7). */
  readonly consumePasswordReset: (token: string, password: string) => Promise<void>;
  /** Whose password an administrator's link chooses, without spending it (D-503). */
  readonly previewPasswordLink: (
    token: string,
    signal?: AbortSignal,
  ) => Promise<PasswordLinkPreview>;
  /** Spends an administrator's link; a new person's account is made by it. No session is opened. */
  readonly consumePasswordLink: (input: PasswordLinkConsume) => Promise<void>;
  /** Password sign-in, the library's route; a refusal is a `LibraryFailure`. The session cookie is set. */
  /**
   * The library's password sign-in: `signed-in` with the session cookie set, or `second-step` when the account
   * asks for a code too (D-236) — no session yet, only the challenge's cookie. A refusal is a `LibraryFailure`.
   */
  readonly signInWithPassword: (input: {
    email: string;
    password: string;
  }) => Promise<'signed-in' | 'second-step'>;
  /**
   * A sign-in's second step: a code from the app, or a backup code; sets the session (D-236, D-504). `linking` is the
   * provider the page said the code links (D-506); a code sent without it links nothing.
   */
  readonly verifySignInCode: (input: {
    code: string;
    kind: 'app' | 'backup';
    linking?: LinkedProvider;
  }) => Promise<void>;
  /** The identity that waits for this browser's code before it is linked, or null (D-506). Spends nothing. */
  readonly waitingLink: (signal?: AbortSignal) => Promise<WaitingLink | null>;
  /** Starts turning two-step verification on: the password, then the key and the backup codes (D-236). */
  readonly startTwoFactor: (password: string) => Promise<TwoFactorEnrolment>;
  /** Turns it on with the first right code from the app; the session stays the same (D-236). */
  readonly confirmTwoFactor: (code: string) => Promise<void>;
  /** Turns it off, with the password and a code from the app or a backup code (D-236, D-504). */
  readonly stopTwoFactor: (proof: SecondStepProof) => Promise<void>;
  /** New backup codes, with the same two; the old ones are spent (D-236, D-504). */
  readonly newBackupCodes: (proof: SecondStepProof) => Promise<BackupCodes>;
  /** Change the caller's password, ending every other session; a refusal is a `LibraryFailure`. */
  readonly changePassword: (input: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<void>;
  /**
   * The first password of an account that has none, ending every other session of the person (D-481). `proof` is what the
   * letter's link carried, for an account GitHub or Google made (D-540).
   */
  readonly setFirstPassword: (password: string, proof?: string) => Promise<void>;
  /** Asks for that letter, to the account's own address (D-540). */
  readonly askFirstPasswordLetter: () => Promise<void>;
  /** The person has read that an administrator's link chose their password, at that instant (D-503 §12). */
  readonly dismissPasswordLinkNotice: (usedAt: string) => Promise<void>;
  /**
   * GitHub or Google stops signing in to the caller's account, ending every other session (D-507). With the password
   * where the account has one and a code where its second step is on.
   */
  readonly removeMyIdentity: (input: RemoveIdentityRequest) => Promise<void>;
  /** A challenge for a passkey to sign, tied to this browser by a cookie; a refusal is a `LibraryFailure` (D-566). */
  readonly askPasskeySignIn: () => Promise<PasskeyRequestOptions>;
  /** The device's answer to it; the session cookie is set. A refusal is a `LibraryFailure`. */
  readonly signInWithPasskey: (answer: PasskeySignInRequest) => Promise<void>;
  /** The proof, for what a device is asked to make a passkey with (D-566). */
  readonly askPasskeyOptions: (input: PasskeyOptionsRequest) => Promise<PasskeyCreationOptions>;
  /** The device's answer to those options, from the same session. */
  readonly addPasskey: (answer: PasskeyAdditionRequest) => Promise<Passkey>;
  readonly renamePasskey: (passkeyId: string, name: string) => Promise<void>;
  /** A passkey stops signing in, ending every other session (D-566); the answer is what the device knows it by. */
  readonly removePasskey: (
    passkeyId: string,
    proof: PasskeyRemovalRequest,
  ) => Promise<RemovedPasskey>;
  /** Asks for another address, with the same proof; `202` whatever the address (D-565). */
  readonly askEmailChange: (input: EmailChangeRequest) => Promise<void>;
  /** Gives up the change that waits; nothing to give up is as good (D-565). */
  readonly giveUpEmailChange: () => Promise<void>;
  /** The address a link changes to, without spending it (D-565). */
  readonly previewEmailChange: (token: string, signal?: AbortSignal) => Promise<EmailChangePreview>;
  /** Spends the link: the account has the new address, and its other sessions end (D-565). */
  readonly confirmEmailChange: (token: string) => Promise<void>;
  /** The address a link was sent to, without spending it (D-138 §4). */
  readonly previewEmailSignIn: (token: string, signal?: AbortSignal) => Promise<EmailSignInPreview>;
  /** Spends the link: signed in with the session cookie set, or the account's second step first (D-504), as a password's. */
  readonly consumeEmailSignIn: (
    token: string,
    invitation?: string,
  ) => Promise<'signed-in' | 'second-step'>;
  /** The ways the caller signs in: their address, and the GitHub account linked to it, if any (D-176, D-179 §5). */
  readonly mySignIn: (signal?: AbortSignal) => Promise<MySignIn>;
  /** Where the caller is signed in, the one used last first (D-193). */
  readonly mySessions: (signal?: AbortSignal) => Promise<DeviceSessionList>;
  /** Ends one of the caller's sessions by its id; one already ended is `SESSION_NOT_FOUND` (D-193 §2). */
  readonly endMySession: (sessionId: string) => Promise<void>;
  readonly signOut: () => Promise<void>;
  /** Ends every session the person holds, this one with them (D-11). */
  readonly signOutEverywhere: () => Promise<void>;
  /** The caller's own title, time zone and status line (D-131). */
  readonly updateProfile: (input: UpdateProfileRequest) => Promise<Profile>;
}

export const createAccountApi = (http: Http): AccountApi => ({
  me: (signal) => http.request('GET', '/api/me', MeResponse, options({}, signal)),
  authMethods: (signal) =>
    http.request('GET', '/api/auth/methods', AuthMethods, options({}, signal)),
  authorizeNative: (input) =>
    http.request(
      'POST',
      '/api/native/authorize',
      NativeAuthorizeResponse,
      options({ body: input }),
    ),
  requestEmailSignIn: (input) => http.send('POST', '/auth/email', options({ body: input })),
  requestPasswordReset: (input) =>
    http.send('POST', '/auth/password-reset', options({ body: input })),
  previewPasswordReset: (token, signal) =>
    http.request(
      'POST',
      '/auth/password-reset/preview',
      PasswordResetPreview,
      options({ body: { token } }, signal),
    ),
  consumePasswordReset: (token, password) =>
    http.send('POST', '/auth/password-reset/consume', options({ body: { token, password } })),
  previewPasswordLink: (token, signal) =>
    http.request(
      'POST',
      '/auth/password-link/preview',
      PasswordLinkPreview,
      options({ body: { token } }, signal),
    ),
  consumePasswordLink: (input) =>
    http.send('POST', '/auth/password-link/consume', options({ body: input })),
  signInWithPassword: async (input) =>
    (await http.libraryRequest('/auth/sign-in/email', PasswordSignInAnswer, input))
      .twoFactorRedirect === true
      ? 'second-step'
      : 'signed-in',
  askPasskeySignIn: () =>
    http.libraryRequest(`${AUTH_BASE_PATH}${PASSKEY_OPTIONS_ROUTE}`, PasskeyRequestOptions, {}),
  signInWithPasskey: (answer) => http.library(`${AUTH_BASE_PATH}${PASSKEY_SIGN_IN_ROUTE}`, answer),
  verifySignInCode: ({ code, kind, linking }) =>
    http.library(
      kind === 'app' ? '/auth/two-factor/verify-totp' : '/auth/two-factor/verify-backup-code',
      { code, ...(linking === undefined ? {} : { linking }) },
    ),
  waitingLink: async (signal) =>
    (
      await http.request(
        'GET',
        `${AUTH_BASE_PATH}${FIRST_LINK_ROUTE}`,
        WaitingLinkAnswer,
        options({}, signal),
      )
    ).link,
  startTwoFactor: (password) =>
    http.libraryRequest('/auth/two-factor/enable', TwoFactorEnrolment, { password }),
  confirmTwoFactor: (code) => http.library('/auth/two-factor/verify-totp', { code }),
  stopTwoFactor: (proof) => http.library('/auth/two-factor/disable', proof),
  newBackupCodes: (proof) =>
    http.libraryRequest('/auth/two-factor/generate-backup-codes', BackupCodes, proof),
  changePassword: (input) =>
    http.library('/auth/change-password', { ...input, revokeOtherSessions: true }),
  setFirstPassword: (password, proof) =>
    http.send(
      'POST',
      '/api/me/password',
      options({ body: { password, ...(proof === undefined ? {} : { proof }) } }),
    ),
  askFirstPasswordLetter: () => http.send('POST', '/api/me/password/letter', options({})),
  dismissPasswordLinkNotice: (usedAt) =>
    http.send('POST', '/api/me/password-link/seen', options({ body: { usedAt } })),
  removeMyIdentity: (input) =>
    http.send('POST', '/api/me/sign-in/remove', options({ body: input })),
  askPasskeyOptions: (input) =>
    http.request(
      'POST',
      '/api/me/passkeys/options',
      PasskeyCreationOptions,
      options({ body: input }),
    ),
  addPasskey: (answer) =>
    http.request('POST', '/api/me/passkeys', Passkey, options({ body: answer })),
  renamePasskey: (passkeyId, name) =>
    http.send('PATCH', `/api/me/passkeys/${at(passkeyId)}`, options({ body: { name } })),
  removePasskey: (passkeyId, proof) =>
    http.request(
      'POST',
      `/api/me/passkeys/${at(passkeyId)}/remove`,
      RemovedPasskey,
      options({ body: proof }),
    ),
  askEmailChange: (input) => http.send('POST', '/api/me/email-change', options({ body: input })),
  giveUpEmailChange: () => http.send('DELETE', '/api/me/email-change', options({})),
  previewEmailChange: (token, signal) =>
    http.request(
      'POST',
      '/api/auth/email-change/preview',
      EmailChangePreview,
      options({ body: { token } }, signal),
    ),
  confirmEmailChange: (token) =>
    http.send('POST', '/api/auth/email-change/confirm', options({ body: { token } })),
  previewEmailSignIn: (token, signal) =>
    http.request(
      'POST',
      '/auth/email/preview',
      EmailSignInPreview,
      options({ body: { token } }, signal),
    ),
  consumeEmailSignIn: async (token, invitation): Promise<'signed-in' | 'second-step'> => {
    const answer = await http.requestMaybe(
      'POST',
      '/auth/email/consume',
      PasswordSignInAnswer,
      options({ body: { token, ...(invitation === undefined ? {} : { invitation }) } }),
    );
    return answer?.twoFactorRedirect === true ? 'second-step' : 'signed-in';
  },
  mySignIn: (signal) => http.request('GET', '/api/me/sign-in', MySignIn, options({}, signal)),
  mySessions: (signal) =>
    http.request('GET', '/api/me/sessions', DeviceSessionList, options({}, signal)),
  endMySession: (sessionId) => http.send('DELETE', `/api/me/sessions/${at(sessionId)}`, options()),
  signOut: () => http.send('POST', '/auth/logout', options()),
  signOutEverywhere: () => http.send('POST', '/auth/logout-all', options()),
  updateProfile: (input) =>
    http.request('PATCH', '/api/me/profile', Profile, options({ body: input })),
});
