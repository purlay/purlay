/**
 * *Passkeys* among the ways the account signs in (#2517, D-566): what one is, the button that adds one, and each key the person
 * holds with its name, its days and a menu to name or remove it.
 *
 * What may be done is the server's answer, as on every row of the card: `canAddPasskey`, `passkeyLimitReached` where only the
 * number held is in the way, and of each key whether it signs in now (`usable`) and whether something else does without it
 * (`removable`). A browser that has no passkeys still lists them, since naming and removing ask nothing of the device. The row
 * is not drawn where no key can be had and none is held.
 */
import type { MySignIn, Passkey } from '@purlay/types';
import { useId, useRef, useState } from 'react';
import { useAuthMethods } from '../../../data/queries';
import { preparePasskeys, supportsPasskeys } from '../../../data/webauthn';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { IconButton } from '../../../ui/icon-button';
import { Menu, MenuItem } from '../../../ui/menu';
import { AccountNote, AccountRow } from './account-row';
import { AddPasskeyDialog } from './add-passkey-dialog';
import { RenamePasskeyDialog, usePasskeyName } from './passkey-name';
import { RemovePasskeyDialog } from './remove-passkey-dialog';
import { passkeyIsTheWayOn, wayOn } from './way-on';

type Act = 'rename' | 'remove';

/**
 * Whether the server takes keys of this account, room for another or not: no organisation signs the person in then, so a key
 * that signs nobody in was made for another address.
 */
const takesKeys = ({ canAddPasskey, passkeyLimitReached }: MySignIn): boolean =>
  canAddPasskey === true || passkeyLimitReached !== undefined;

interface KeyRowProps {
  readonly passkey: Passkey;
  readonly signIn: MySignIn;
  readonly mayRename: boolean;
  readonly onAct: (act: Act) => void;
}

/** One key: its name and days, why it signs nobody in or may not go, and its menu. */
const KeyRow = ({ passkey, signIn, mayRename, onAct }: KeyRowProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const nameOf = usePasskeyName();
  const wordsId = useId();
  const name = nameOf(passkey);
  const on = wayOn(signIn, 'key');
  const days = [
    t('settings.account.passkeys.addedOn', { date: format.date(passkey.createdAt) }),
    passkey.lastSignInAt === undefined
      ? t('settings.account.passkeys.neverUsed')
      : t('settings.account.lastSignIn', { date: format.date(passkey.lastSignInAt) }),
  ];
  const unused = takesKeys(signIn)
    ? 'settings.account.passkeys.oldAddress'
    : 'settings.account.passkeys.unused';

  return (
    <li className="flex items-center gap-3 border-t-hairline border-border-subtle py-3 last:pb-0">
      <div id={wordsId} className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-label text-ink wrap-anywhere">{name}</span>
        <span className="text-caption text-ink-muted">{days.join(' ')}</span>
        {!passkey.usable && <AccountNote tone="warning">{t(unused)}</AccountNote>}
        {!passkey.removable && (
          <AccountNote>
            {t('settings.account.onlyWayIn')}
            {on !== undefined && ` ${t(on)}`}
          </AccountNote>
        )}
      </div>
      {(mayRename || passkey.removable) && (
        <Menu
          align="end"
          trigger={
            <IconButton
              glyph="more"
              label={t('settings.account.passkeys.menu', { name })}
              aria-describedby={wordsId}
            />
          }
        >
          {mayRename && (
            <MenuItem
              glyph="edit"
              onSelect={() => {
                onAct('rename');
              }}
            >
              {t('settings.account.passkeys.rename')}
            </MenuItem>
          )}
          {passkey.removable && (
            <MenuItem
              glyph="delete"
              tone="danger"
              onSelect={() => {
                onAct('remove');
              }}
            >
              {t('settings.account.remove.entry')}
            </MenuItem>
          )}
        </Menu>
      )}
    </li>
  );
};

interface PasskeysRowProps {
  readonly signIn: MySignIn;
  /** The card's list, which takes the focus when what had it has gone. */
  readonly listFocus: () => HTMLElement | null;
  /** The way to a fresh sign-in, when the session is too old. */
  readonly onSignOut: () => void;
}

export const PasskeysRow = ({
  signIn,
  listFocus,
  onSignOut,
}: PasskeysRowProps): React.JSX.Element => {
  const { t } = useI18n();
  const addButton = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [asked, setAsked] = useState<{ readonly act: Act; readonly passkey: Passkey }>();
  const [asking, setAsking] = useState(false);
  const passkeys = signIn.passkeys ?? [];
  const mayAdd = signIn.canAddPasskey === true;
  const limit = signIn.passkeyLimitReached;
  const taken = takesKeys(signIn);
  // Only where no key is taken is it in question whether the server still does, and so whether one is named here.
  const methods = useAuthMethods(!taken && passkeys.length > 0);
  const mayRename = taken || methods.data?.passkey !== false;
  const supported = supportsPasskeys();
  const shown = signIn.passkeys !== undefined && (mayAdd || passkeys.length > 0);

  return (
    <>
      {shown && (
        <AccountRow
          glyph="lock"
          title={t('settings.account.passkeys.title')}
          small={t('settings.account.passkeys.hint')}
          note={
            <>
              {mayAdd && !supported && (
                <AccountNote>{t('settings.account.passkeys.unsupported')}</AccountNote>
              )}
              {limit !== undefined && (
                <AccountNote>{t('settings.account.passkeys.full', { count: limit })}</AccountNote>
              )}
            </>
          }
          below={
            passkeys.length === 0 ? undefined : (
              <ul aria-label={t('settings.account.passkeys.list')} className="flex flex-col">
                {passkeys.map((passkey) => (
                  <KeyRow
                    key={passkey.id}
                    passkey={passkey}
                    signIn={signIn}
                    mayRename={mayRename}
                    onAct={(act) => {
                      setAsked({ act, passkey });
                      setAsking(true);
                    }}
                  />
                ))}
              </ul>
            )
          }
        >
          {mayAdd && supported ? (
            <Button
              ref={addButton}
              variant={passkeyIsTheWayOn(signIn) ? 'primary' : 'secondary'}
              onClick={() => {
                preparePasskeys();
                setAdding(true);
              }}
            >
              {t('settings.account.passkeys.add')}
            </Button>
          ) : undefined}
        </AccountRow>
      )}
      {/* Outside the row: the removal of a last key can take the row away before its dialog has closed. */}
      <AddPasskeyDialog
        signIn={signIn}
        open={adding}
        onOpenChange={setAdding}
        onSignOut={onSignOut}
        addButton={() => addButton.current}
        listFocus={listFocus}
      />
      {asked?.act === 'rename' && (
        <RenamePasskeyDialog
          passkey={asked.passkey}
          open={asking}
          onOpenChange={setAsking}
          listFocus={listFocus}
        />
      )}
      {asked?.act === 'remove' && (
        <RemovePasskeyDialog
          passkey={asked.passkey}
          signIn={signIn}
          open={asking}
          onOpenChange={setAsking}
          onSignOut={onSignOut}
          listFocus={listFocus}
        />
      )}
    </>
  );
};
