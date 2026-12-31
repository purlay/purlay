/**
 * Reporting a message or a person (D-479): why, from the short list, and a note if the person wishes. It says who reads the
 * report and what they are shown before it is sent; the person it is about is not told. The dialog stays open with what was
 * typed when the server refuses, and closed other than by Cancel it opens again as it was left (D-520).
 */
import { useId, useRef, useState } from 'react';
import { REPORT_NOTE_MAX, REPORT_REASONS, type Message, type User } from '@purlay/types';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { nameOf } from '../../../lib/author';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { CancelBegun } from '../../../ui/cancel-begun';
import { Dialog } from '../../../ui/dialog';
import { perOpening, useStillHere } from '../../../ui/per-opening';
import { Select } from '../../../ui/select';
import { useToast } from '../../../ui/toast';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';

export interface ReportSubject {
  readonly person: User;
  /** The message reported; without one, the person is. */
  readonly message?: Message;
}

/** A report begun and not sent, by the message, or by the workspace and the person in it. */
const NEW_REPORT = begunDraft<{ readonly reason: string; readonly note: string }>({
  keeps: ['reason', 'note'],
  choices: ['reason'],
});
const EMPTY = { reason: '', note: '' };

const ReportForm = ({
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
  const begun = useBegunDraft(NEW_REPORT, {
    userId: useSession().user.id,
    about: message?.id ?? `${workspace.id}:${person.id}`,
    empty: EMPTY,
  });
  const { reason, note } = begun.draft;
  const field = useRef<HTMLSelectElement>(null);
  const stillHere = useStillHere();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = REPORT_REASONS.find((each) => each === reason);

  const send = async (): Promise<void> => {
    if (busy) return;
    if (chosen === undefined) {
      setProblem(t('report.reason.missing'));
      return;
    }
    setBusy(true);
    setProblem(null);
    const making = begun.press();
    const words = note.trim();
    const input = { reason: chosen, ...(words === '' ? {} : { note: words }) };
    try {
      await (message === undefined
        ? api.reportMember(workspace.id, person.id, input)
        : api.reportMessage(message.id, input));
      making.made();
      if (stillHere()) onOpenChange(false);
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
      onOpenChange={onOpenChange}
      title={
        message === undefined
          ? t('report.title.person', { name: nameOf(person, t('user.erased')) })
          : t('report.title.message')
      }
      description={t(message === undefined ? 'report.body.person' : 'report.body.message')}
      closeLabel={t('common.close')}
      footer={
        <>
          <CancelBegun
            begun={begun}
            onClose={() => {
              onOpenChange(false);
            }}
          />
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
            ref={field}
            id={`${id}-reason`}
            className="w-full"
            value={reason}
            required
            disabled={busy}
            aria-describedby={problem === null ? undefined : `${id}-problem`}
            aria-invalid={problem !== null && chosen === undefined ? true : undefined}
            onChange={(event) => {
              begun.change({ reason: event.target.value });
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
        <BegunNotice
          back={begun.back}
          onClear={() => {
            begun.clear();
            setProblem(null);
            field.current?.focus();
          }}
        />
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
              begun.change({ note: event.target.value });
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

export const ReportDialog = perOpening(ReportForm);
