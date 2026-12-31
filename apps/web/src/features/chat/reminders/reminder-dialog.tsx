/**
 * Pick date and time… (and Change…): a native date-and-time input in the viewer's time zone, a minute
 * ahead at the soonest and a year at the latest (`lib/remind-times.ts`). A time that will not do is said on the
 * field before anything is asked of the server, which holds the same bounds. A time picked and not set is there again (D-520).
 *
 * Opened through the deferred door (`app/deferred.ts`): few people open it, so it is not in chat's chunk.
 */
import { useRef, useState } from 'react';
import type { Message } from '@purlay/types';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { reminderBounds, reminderPresets, validateReminder } from '../../../lib/remind-times';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { CancelBegun } from '../../../ui/cancel-begun';
import { Dialog } from '../../../ui/dialog';
import { perOpening } from '../../../ui/per-opening';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { useFeedPorts } from '../channel/feed-ports';
import { useReminderActions, useReminderOf } from './use-reminders';

/** A reminder's time picked and not set, by the message. */
const REMINDER = begunDraft<{ readonly typed: string | null }>({ keeps: ['typed'] });
const EMPTY = { typed: null };

const ReminderForm = ({
  message,
  open,
  onOpenChange,
}: {
  readonly message: Message;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const clock = useFeedPorts().clock;
  const actions = useReminderActions();
  const current = useReminderOf(message);
  const begun = useBegunDraft(REMINDER, {
    userId: useSession().user.id,
    about: message.id,
    empty: EMPTY,
  });
  const { typed } = begun.draft;
  const field = useRef<HTMLInputElement>(null);
  const [asked, setAsked] = useState(false);
  if (actions === null) return null;

  const now = clock.now();
  const bounds = reminderBounds(now, format);
  // What the field holds: what was typed, else the reminder the message has, else tomorrow morning.
  const tomorrow = reminderPresets(now, format).find(({ id }) => id === 'tomorrow');
  const value = typed ?? format.inputValue(current?.remindAt ?? tomorrow?.at ?? now.toISOString());
  const check = validateReminder(value, now, format);
  const error =
    asked && !check.ok
      ? t(
          check.reason === 'missing'
            ? 'reminders.error.missing'
            : check.reason === 'past'
              ? 'reminders.error.past'
              : 'reminders.error.far',
        )
      : undefined;

  const close = (): void => {
    begun.done();
    onOpenChange(false);
  };

  const submit = (): void => {
    setAsked(true);
    if (!check.ok) return;
    actions.set(message, check.at);
    close();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('reminders.dialog.title')}
      description={t('reminders.dialog.body')}
      closeLabel={t('common.close')}
      footer={
        <>
          <CancelBegun
            begun={begun}
            onClose={() => {
              onOpenChange(false);
            }}
          />
          <Button variant="primary" onClick={submit}>
            {t(current === undefined ? 'reminders.dialog.set' : 'reminders.dialog.save')}
          </Button>
        </>
      }
    >
      {/* Enter in the field asks, as the button does. */}
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <TextField
          ref={field}
          label={t('reminders.dialog.field')}
          type="datetime-local"
          value={value}
          min={bounds.min}
          max={bounds.max}
          required
          {...(error === undefined ? {} : { error })}
          onChange={(event) => {
            begun.change({ typed: event.target.value });
          }}
        />
        <BegunNotice
          back={begun.back}
          onClear={() => {
            begun.clear();
            setAsked(false);
            field.current?.focus();
          }}
        />
      </form>
    </Dialog>
  );
};

export const ReminderDialog = perOpening(ReminderForm);
