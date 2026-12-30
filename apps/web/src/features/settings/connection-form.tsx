/**
 * The form each of Administration → Server's connections is typed in (D-179 §4.8): a card gives its fields, and this is what
 * stands around them. It asks for a recent sign-in before anything is typed (D-517), says what the try or the call came to
 * under the fields, and ends in the button that saves.
 */
import type { ProbeResult } from '@purlay/types';
import type { BegunFields } from '../../data/use-begun-form';
import type { PlainKey } from '../../i18n/types';
import { useI18n } from '../../i18n/i18n-provider';
import { BegunNotice } from '../../ui/begun-notice';
import { Button } from '../../ui/button';
import { ProbeFailure } from '../setup/parts';
import { ChangeFailure, Reveal } from './server-parts';
import { AsksRecentSignIn, isSignInTooOld } from './sign-in-again';

export const ConnectionForm = ({
  children,
  saveLabel,
  filled,
  busy,
  failed,
  channel,
  failure,
  onSave,
  onCancel,
  onDisconnect,
}: {
  /** The fields. */
  readonly children: React.ReactNode;
  readonly saveLabel: string;
  /** Whether every field that is needed has something in it. */
  readonly filled: boolean;
  readonly busy: boolean;
  /** The try that did not work, and whose it was where its words are its own. */
  readonly failed: Extract<ProbeResult, { ok: false }> | null;
  readonly channel?: 'oidc' | 'google';
  /** The call that failed outright. */
  readonly failure: unknown;
  readonly onSave: () => void;
  /** Closes the form; `null` where the settings must be entered again, and it stands open with a way to disconnect. */
  readonly onCancel: (() => void) | null;
  readonly onDisconnect: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <AsksRecentSignIn onCancel={onCancel ?? undefined}>
      <Reveal>
        <form
          className="flex max-w-dialog flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (filled) onSave();
          }}
        >
          {children}
          {failed !== null && (
            <ProbeFailure result={failed} {...(channel === undefined ? {} : { channel })} />
          )}
          {failure !== null && <ChangeFailure failure={failure} typed />}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              busy={busy}
              disabled={!filled || busy || isSignInTooOld(failure)}
            >
              {failed === null ? saveLabel : t('setup.tryAgain')}
            </Button>
            {onCancel === null ? (
              <Button variant="dangerQuiet" disabled={busy} onClick={onDisconnect}>
                {t('settings.server.disconnect')}
              </Button>
            ) : (
              <Button variant="ghost" disabled={busy} onClick={onCancel}>
                {t('common.cancel')}
              </Button>
            )}
          </div>
        </form>
      </Reveal>
    </AsksRecentSignIn>
  );
};

/** What a connection's form says of the words it brought back, each field by its own label. It stands under the first field. */
export const ConnectionNotice = <Fields extends object>({
  begun,
  labels,
  moved = [],
  onClear,
}: {
  readonly begun: Pick<BegunFields<Fields>, 'back' | 'meanwhile' | 'notKept'>;
  readonly labels: Readonly<Record<keyof Fields & string, PlainKey>>;
  /** What changed meanwhile that no field of the form shows. */
  readonly moved?: readonly PlainKey[];
  readonly onClear: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const said = (label: PlainKey): string => t(label);
  return (
    <BegunNotice
      back={begun.back}
      notKept={begun.notKept.map((name) => said(labels[name]))}
      meanwhile={[...moved.map(said), ...begun.meanwhile.map((name) => said(labels[name]))]}
      onClear={onClear}
    />
  );
};
