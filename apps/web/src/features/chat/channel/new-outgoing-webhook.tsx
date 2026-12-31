/** Making a channel's outgoing webhook: its name, where it posts to and what about (D-312). */
import { useEffect, useRef, useState } from 'react';
import type { CreatedOutgoingWebhook, WebhookEventType } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { isApiError } from '../../../data/errors';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { connectionDraft } from '../../settings/connection-keeping';

/**
 * A webhook begun and not made, by channel (D-520). Never its address, which often carries a token: the person is told to enter
 * it again.
 */
const NEW_HOOK = connectionDraft<{
  readonly name: string;
  readonly selected: readonly WebhookEventType[];
  readonly url: string;
}>({ name: 'text', selected: 'choice', url: 'secret' });
const EMPTY = { name: '', selected: ['message.created' as const], url: '' };

const LABELS = {
  name: 'outHooks.name',
  url: 'outHooks.url',
  selected: 'outHooks.events',
} as const;

const events: readonly WebhookEventType[] = [
  'message.created',
  'thread.resolved',
  'thread.reopened',
];

const Events = ({
  selected,
  onChange,
}: {
  readonly selected: readonly WebhookEventType[];
  readonly onChange: (selected: readonly WebhookEventType[]) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <fieldset className="flex min-w-0 flex-col rounded-md border-hairline border-border-subtle">
      <legend className="mx-3 px-1 text-label font-medium text-ink">{t('outHooks.events')}</legend>
      {events.map((event) => (
        <label
          key={event}
          className="flex min-h-control cursor-pointer items-start gap-3 px-3 py-2 text-label text-ink hover:bg-surface-050 max-narrow:min-h-touch"
        >
          <Checkbox
            checked={selected.includes(event)}
            onChange={(change) => {
              onChange(
                change.target.checked
                  ? [...selected, event]
                  : selected.filter((value) => value !== event),
              );
            }}
          />
          {t(`outHooks.event.${event}`)}
        </label>
      ))}
    </fieldset>
  );
};

export const NewOutgoingWebhook = ({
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
  /** What went wrong, said on the card; null as it is tried again. */
  readonly onFailure: (words: string | null) => void;
  readonly onCancel: () => void;
  /** An earlier press made one: the list is read again, for the words send the person to it. */
  readonly onMadeBefore: () => void;
  readonly onMade: (made: CreatedOutgoingWebhook) => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const describe = useDescribeFailure();
  const begun = useBegunDraft(NEW_HOOK, {
    userId: useSession().user.id,
    about: channelId,
    empty: EMPTY,
  });
  const { name, selected, url } = begun.draft;
  const nameInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => {
    if (adding) nameInput.current?.focus();
  }, [adding]);

  const make = async (event: React.SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    onFailure(null);
    setFields({});
    const making = begun.press();
    try {
      const result = await api.createOutgoingWebhook(channelId, {
        name: name.trim(),
        url: url.trim(),
        events: [...selected],
        clientRequestId: making.id,
      });
      making.made({ next: true });
      await onMade(result);
    } catch (error) {
      // An earlier press made one with other details: these words are the next one's, under an id of its own.
      if (isApiError(error) && error.code === 'WEBHOOK_ID_CONFLICT') {
        making.made({ next: true, as: { name: '', url: '' } });
        onMadeBefore();
      }
      if (isApiError(error) && error.code === 'VALIDATION_FAILED') setFields(error.fields);
      onFailure(describe(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(event) => {
        void make(event);
      }}
      className="flex flex-col gap-4 border-t-hairline border-border-subtle pt-4"
    >
      <TextField
        ref={nameInput}
        label={t('outHooks.name')}
        placeholder={t('outHooks.namePlaceholder')}
        {...(fields['name'] === undefined ? {} : { error: t('hooks.nameInvalid') })}
        value={name}
        required
        autoComplete="off"
        onChange={(event) => {
          begun.change({ name: event.target.value });
        }}
      />
      <BegunNotice
        back={begun.back}
        notKept={begun.notKept.map((field) => t(LABELS[field]))}
        onClear={() => {
          begun.clear();
          onFailure(null);
          setFields({});
          nameInput.current?.focus();
        }}
      />
      <TextField
        label={t('outHooks.url')}
        {...(fields['url'] === undefined ? {} : { error: t('outHooks.urlInvalid') })}
        type="url"
        placeholder="https://example.com/webhooks/purlay"
        value={url}
        required
        autoComplete="off"
        onChange={(event) => {
          begun.change({ url: event.target.value });
        }}
      />
      <Events
        selected={selected}
        onChange={(next) => {
          begun.change({ selected: next });
        }}
      />
      {fields['events'] !== undefined && (
        <p role="alert" className="text-body text-danger-text">
          {t('outHooks.eventsInvalid')}
        </p>
      )}
      <p className="flex items-start gap-2 rounded-md bg-warning-subtle p-3 text-caption text-warning-text">
        <Icon name="info" size="sm" />
        {t('outHooks.disclosure')}
      </p>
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
          {t('outHooks.make')}
        </Button>
      </div>
    </form>
  );
};
