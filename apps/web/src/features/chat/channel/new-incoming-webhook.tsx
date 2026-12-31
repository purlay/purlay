/** Making a channel's incoming webhook: its name is all it is asked for (D-245). */
import { useEffect, useRef, useState } from 'react';
import type { CreatedIncomingWebhook } from '@purlay/types';
import { isApiError } from '../../../data/errors';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { connectionDraft } from '../../settings/connection-keeping';

/** A webhook's name begun and not made, by channel (D-520); its address is shown once, when it is made, and never kept. */
const NEW_HOOK = connectionDraft<{ readonly name: string }>({ name: 'text' });
const EMPTY = { name: '' };

export const NewIncomingWebhook = ({
  channelId,
  adding,
  onFailure,
  onCancel,
  onMadeBefore,
  onMade,
}: {
  readonly channelId: string;
  /** Asked for beside the hooks there are, so it may be cancelled; with none, the form is always there. */
  readonly adding: boolean;
  /** What went wrong that is not the name's, said on the card; null as it is tried again. */
  readonly onFailure: (words: string | null) => void;
  readonly onCancel: () => void;
  /** An earlier press made one: the list is read again, for the words send the person to it. */
  readonly onMadeBefore: () => void;
  readonly onMade: (made: CreatedIncomingWebhook) => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const describe = useDescribeFailure();
  const begun = useBegunDraft(NEW_HOOK, {
    userId: useSession().user.id,
    about: channelId,
    empty: EMPTY,
  });
  const { name } = begun.draft;
  const nameInput = useRef<HTMLInputElement>(null);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (adding) nameInput.current?.focus();
  }, [adding]);

  const make = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    const wanted = name.trim();
    if (wanted === '') {
      setNameProblem(t('hooks.nameRequired'));
      return;
    }
    setBusy(true);
    setNameProblem(null);
    onFailure(null);
    const making = begun.press();
    try {
      const result = await api.createIncomingWebhook(channelId, {
        name: wanted,
        clientRequestId: making.id,
      });
      making.made({ next: true });
      await onMade(result);
    } catch (failure) {
      // An earlier press made one with other details: these words are the next one's, under an id of its own.
      if (isApiError(failure) && failure.code === 'WEBHOOK_ID_CONFLICT') {
        making.made({ next: true, as: EMPTY });
        onMadeBefore();
      }
      // What the server refused about the name is said on the field (D-142).
      if (isApiError(failure) && failure.code === 'VALIDATION_FAILED')
        setNameProblem(t('hooks.nameInvalid'));
      else if (isApiError(failure) && failure.code === 'INCOMING_WEBHOOK_MADE') {
        making.made({ next: true });
        onMadeBefore();
        onFailure(describe(failure));
      } else onFailure(`${t('hooks.makeFailed')} ${describe(failure)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4 border-t-hairline border-border-subtle pt-4"
      onSubmit={(event) => {
        void make(event);
      }}
    >
      <TextField
        ref={nameInput}
        label={t('hooks.name')}
        placeholder={t('hooks.namePlaceholder')}
        hint={t('hooks.nameHint')}
        value={name}
        autoComplete="off"
        {...(nameProblem === null ? {} : { error: nameProblem })}
        onChange={(event) => {
          begun.change({ name: event.target.value });
        }}
      />
      <BegunNotice
        back={begun.back}
        notKept={begun.notKept.map(() => t('hooks.name'))}
        onClear={() => {
          begun.clear();
          setNameProblem(null);
          onFailure(null);
          nameInput.current?.focus();
        }}
      />
      <div className="flex flex-wrap justify-end gap-2">
        {adding && (
          <Button
            disabled={busy}
            onClick={() => {
              begun.done();
              onCancel();
            }}
          >
            {t('common.cancel')}
          </Button>
        )}
        <Button type="submit" glyph="add" busy={busy}>
          {t('hooks.make')}
        </Button>
      </div>
    </form>
  );
};
