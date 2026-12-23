/**
 * Reporting a message or a person (D-479): why, from the short list, and a note if the person wishes. It says who reads the
 * report and what they are shown before it is sent; the person it is about is not told. The dialog stays open with what was
 * typed when the server refuses.
 */
import { useId, useState } from 'react';
import { REPORT_NOTE_MAX, REPORT_REASONS, type Message, type User } from '@purlay/types';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { nameOf } from '../../../lib/author';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { Select } from '../../../ui/select';
import { useToast } from '../../../ui/toast';
import { useWorkspace } from '../../shell/workspace';

export interface ReportSubject {
  readonly person: User;
  /** The message reported; without one, the person is. */
  readonly message?: Message;
}

export const ReportDialog = ({
  subject: { person, message },
  open,
  onOpenChange,
}: {
  readonly subject: ReportSubject;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const { workspace } = useWorkspace();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const id = useId();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = REPORT_REASONS.find((each) => each === reason);

  const close = (next: boolean): void => {
    onOpenChange(next);
    if (next) return;
    setReason('');
    setNote('');
    setProblem(null);
  };

  const send = async (): Promise<void> => {
    if (busy) return;
    if (chosen === undefined) {
      setProblem(t('report.reason.missing'));
      return;
    }
    setBusy(true);
    setProblem(null);
    const words = note.trim();
    const input = { reason: chosen, ...(words === '' ? {} : { note: words }) };
    try {
      await (message === undefined
        ? api.reportMember(workspace.id, person.id, input)
        : api.reportMessage(message.id, input));
      close(false);
      show({ message: t('report.done') });
    } catch (failure) {
      setProblem(`${t('report.failed')} ${describe(failure)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={
        message === undefined
          ? t('report.title.person', { name: nameOf(person, t('user.erased')) })
          : t('report.title.message')
      }
      description={t(message === undefined ? 'report.body.person' : 'report.body.message')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              close(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={`${id}-form`} variant="primary" busy={busy}>
            {t('report.send')}
          </Button>
        </>
      }
    >
      <form
        id={`${id}-form`}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-reason`} className="text-label text-ink">
            {t('report.reason')}
          </label>
          <Select
            id={`${id}-reason`}
            className="w-full"
            value={reason}
            required
            disabled={busy}
            aria-describedby={problem === null ? undefined : `${id}-problem`}
            aria-invalid={problem !== null && chosen === undefined ? true : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setProblem(null);
            }}
          >
            <option value="" disabled>
              {t('report.reason.choose')}
            </option>
            {REPORT_REASONS.map((each) => (
              <option key={each} value={each}>
                {t(`report.reason.${each}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-note`} className="text-label text-ink">
            {t('report.note')}
          </label>
          <textarea
            id={`${id}-note`}
            rows={4}
            maxLength={REPORT_NOTE_MAX}
            value={note}
            readOnly={busy}
            className="w-full resize-y rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-surface-100 px-3 py-2 text-body text-ink max-narrow:text-title max-narrow:font-normal"
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </div>
        {problem !== null && (
          <p id={`${id}-problem`} role="alert" className="text-label text-danger-text">
            {problem}
          </p>
        )}
      </form>
    </Dialog>
  );
};
