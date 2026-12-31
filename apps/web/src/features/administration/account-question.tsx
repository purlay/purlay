/** What is asked before an account is changed: the act by its name, what it does, and a newer sign-in where it needs one. */
import { useState } from 'react';
import type { ServerUser } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { NamedKey, PlainKey, Translate } from '../../i18n/types';
import { Button } from '../../ui/button';
import { Dialog } from '../../ui/dialog';
import { ChangeFailure } from '../settings/server-parts';
import { isSignInTooOld, SignInAgainButton, SignInAgainFirst } from '../settings/sign-in-again';
import type { ReturnAct } from '../shell/return-place';
import type { AccountAction } from './account-actions';
import { useSuspensionEffect } from './suspension-effect';

export interface Question {
  readonly user: ServerUser;
  readonly action: AccountAction;
  /** Whether the sign-in was too old for it when it was asked. */
  readonly signInFirst: boolean;
}

interface QuestionWords {
  readonly title: PlainKey;
  /** On the button that asks and on the one that confirms. */
  readonly does: PlainKey;
  readonly says: NamedKey;
  /** Red is for what takes something away. */
  readonly weight: 'primary' | 'danger';
}

/** What the dialog says before an action is taken. */
const QUESTIONS = {
  approve: {
    title: 'admin.approve',
    does: 'admin.approve',
    says: 'admin.confirmApprove',
    weight: 'primary',
  },
  deny: { title: 'admin.deny', does: 'admin.deny', says: 'admin.confirmDeny', weight: 'danger' },
  grant: {
    title: 'admin.grant',
    does: 'admin.grant',
    says: 'admin.confirmGrant',
    weight: 'primary',
  },
  revoke: {
    title: 'admin.revoke',
    does: 'admin.revoke',
    says: 'admin.confirmRevoke',
    weight: 'danger',
  },
  endSessions: {
    title: 'admin.endSessions',
    does: 'admin.endSessions',
    says: 'admin.confirmSessions',
    weight: 'danger',
  },
  twoFactorOff: {
    title: 'admin.twoFactorOff',
    does: 'admin.twoFactorOff',
    says: 'admin.confirmTwoFactorOff',
    weight: 'danger',
  },
  // "Suspend" alone does not say what.
  suspend: {
    title: 'admin.confirmSuspend.title',
    does: 'settings.server.accounts.suspend',
    says: 'admin.confirmSuspend',
    weight: 'danger',
  },
} as const satisfies Record<AccountAction, QuestionWords>;

/** The two of these that ask a recent sign-in (D-517), by the name the page they come back to knows them under. */
const actOf = (action: AccountAction | undefined): ReturnAct =>
  action === 'grant' || action === 'twoFactorOff' ? action : 'change';

const saysOf = (t: Translate, { user, action }: Question, own: boolean): string =>
  own ? t('admin.confirmSessions.own') : t(QUESTIONS[action].says, { name: user.displayName });

/** What is asked before an account is changed: what it does, and whether it needs a newer sign-in first. */
export const AccountQuestion = ({
  asking,
  endsOwn,
  busy,
  failure,
  onClose,
  onConfirm,
}: {
  readonly asking: Question | null;
  /** Whether it ends the administrator's own sessions. */
  readonly endsOwn: (question: Question) => boolean;
  readonly busy: boolean;
  readonly failure: unknown;
  readonly onClose: () => void;
  readonly onConfirm: (question: Question) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  // The question as it was drawn, kept while the dialog goes: it does not empty under the eye.
  const [drawn, setDrawn] = useState(asking);
  if (asking !== null && asking !== drawn) setDrawn(asking);
  const words = drawn === null ? null : QUESTIONS[drawn.action];
  const effect = useSuspensionEffect(asking?.action === 'suspend' ? asking.user : null);
  return (
    <Dialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={words === null ? '' : t(words.title)}
      description={drawn === null ? '' : saysOf(t, drawn, endsOwn(drawn))}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {asking?.signInFirst === true || isSignInTooOld(failure) ? (
            <SignInAgainButton act={actOf(drawn?.action)} />
          ) : (
            <Button
              variant={words?.weight ?? 'danger'}
              busy={busy}
              disabled={effect.checking}
              onClick={() => {
                if (asking !== null) onConfirm(asking);
              }}
            >
              {words !== null && t(words.does)}
            </Button>
          )}
        </>
      }
    >
      {!busy && effect.said}
      {asking?.signInFirst === true && <SignInAgainFirst act={actOf(asking.action)} />}
      {failure !== null && <ChangeFailure failure={failure} />}
    </Dialog>
  );
};
