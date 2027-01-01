/**
 * The proof a change of how one signs in asks for (D-504): the password where the account has one, and a code where its second
 * step is on. Shared by the dialogs that remove a provider (D-507) and change the address (D-565), so the fields, and what is
 * said when the server refuses them, are the same in both: a wrong password or code under its field, a wait in minutes, a
 * session that is too old with the way to a fresh one, anything else over the buttons. What was typed stays, since a code is
 * used only by the change it allowed.
 */
import type { MySignIn } from '@purlay/types';
import { useState } from 'react';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/text-field';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { CODE_FIELD_MAX, withoutSpaces } from '../../password/code-field';
import { PASSWORD_FIELD_MAX } from '../../password/password-rules';
import { refusedWait } from '../../sign-in/wait-words';

/** What is said of a proof, and of the form it stands in. */
export interface ProofSaid {
  readonly password?: string;
  readonly code?: string;
  readonly form?: string;
  /** The session is too old for this: the way on is to sign in again. */
  readonly stale?: true;
}

/** What the person typed, and what the request carries of it. */
export interface TypedProof {
  readonly password: string;
  readonly code: string;
  readonly setPassword: (typed: string) => void;
  readonly setCode: (typed: string) => void;
  /** What the account asks for and is not filled in. */
  readonly missing: () => ProofSaid;
  readonly sent: () => { readonly password?: string; readonly code?: string };
  readonly forget: () => void;
}

export const useTypedProof = ({
  hasPassword,
  twoFactor,
}: Pick<MySignIn, 'hasPassword' | 'twoFactor'>): TypedProof => {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  return {
    password,
    code,
    setPassword,
    setCode,
    missing: () => ({
      ...(hasPassword && password === ''
        ? { password: t('settings.account.remove.missingPassword') }
        : {}),
      ...(twoFactor && withoutSpaces(code) === ''
        ? { code: t('settings.account.twoFactor.missingCode') }
        : {}),
    }),
    sent: () => ({
      ...(hasPassword ? { password } : {}),
      ...(twoFactor ? { code: withoutSpaces(code) } : {}),
    }),
    forget: (): void => {
      setPassword('');
      setCode('');
    },
  };
};

/** What the server refused, said where it belongs; `failed` is how the sentence over the buttons begins. */
export const useProofRefusal = (): ((caught: unknown, failed: string) => ProofSaid) => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  return (caught, failed) => {
    if (isApiError(caught)) {
      if (caught.code === 'REAUTHENTICATION_REQUIRED') return { stale: true };
      if (caught.code === 'RATE_LIMITED') {
        const { key, count } = refusedWait(caught, 'settings.account.twoFactor.tooMany');
        return { form: t(key, { count }) };
      }
      const { password: wrongPassword, code: wrongCode } = caught.fields;
      if (wrongPassword !== undefined || wrongCode !== undefined)
        return {
          ...(wrongPassword === undefined
            ? {}
            : { password: t('settings.account.twoFactor.wrongPassword') }),
          ...(wrongCode === undefined ? {} : { code: t('settings.account.twoFactor.wrongProof') }),
        };
    }
    return { form: `${failed} ${describe(caught)}` };
  };
};

interface ProofFieldsProps {
  readonly signIn: MySignIn;
  readonly said: ProofSaid;
  readonly proof: TypedProof;
  /** Something was typed: what was said of it is old. */
  readonly onTyped: () => void;
}

/** What the account asks for: its password, where it has one, and a code, where its second step is on. */
export const ProofFields = ({
  signIn,
  said,
  proof,
  onTyped,
}: ProofFieldsProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {signIn.hasPassword && (
        <>
          {/* Names the account for a password manager, which offers the password filed under it. */}
          <VisuallyHidden asChild>
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={signIn.email}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
            />
          </VisuallyHidden>
          <TextField
            label={t('settings.account.twoFactor.password')}
            type="password"
            value={proof.password}
            autoComplete="current-password"
            spellCheck={false}
            maxLength={PASSWORD_FIELD_MAX}
            {...(said.password === undefined ? {} : { error: said.password })}
            onChange={(event) => {
              proof.setPassword(event.target.value);
              onTyped();
            }}
          />
        </>
      )}
      {signIn.twoFactor && (
        <TextField
          label={t('settings.account.twoFactor.eitherCode')}
          value={proof.code}
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={CODE_FIELD_MAX}
          {...(said.code === undefined ? {} : { error: said.code })}
          onChange={(event) => {
            proof.setCode(event.target.value);
            onTyped();
          }}
        />
      )}
    </>
  );
};

/** What was refused of the whole form, after its fields: a session too old with the way to a fresh one, or a sentence. */
export const ProofRefused = ({
  said,
  onSignOut,
}: {
  readonly said: ProofSaid;
  /** The way to a fresh sign-in. */
  readonly onSignOut: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {said.stale === true && (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-label text-danger-text">{t('erase.reauthenticate')}</p>
          <Button onClick={onSignOut}>{t('erase.signOut')}</Button>
        </div>
      )}
      {said.form !== undefined && (
        <p role="alert" className="text-label text-danger-text">
          {said.form}
        </p>
      )}
    </>
  );
};
