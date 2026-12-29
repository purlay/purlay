/**
 * Finish anyway (plan G2.5, D-378, G2 design §3.4): the project's lead, an owner or an admin finishes an item over its open
 * blockers with a reason of 1 to 500 characters, posted on the item for everyone and never edited or deleted. The primary is grey
 * until the trimmed reason fits, then runs its cycle (D-380): busy, green Finished held before the dialog closes, or Try again
 * with nothing changed. A refusal on the way (the say changed meanwhile) keeps the reason and says who can.
 */
import { useId, useRef, useState } from 'react';
import { OVERRIDE_REASON_MAX, type SnapshotItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { begunDraft, useBegunDraft } from '../../data/use-begun-draft';
import { useI18n } from '../../i18n/i18n-provider';
import { BegunNotice } from '../../ui/begun-notice';
import { cn } from '../../ui/cn';
import { useSession } from '../session/session';
import { blockerWords } from './blocking';
import { ActionButton } from './parts/action-button';
import { useActionCycle } from './parts/action-cycle';
import { WorkButton } from './parts/work-button';
import { WorkDialog } from './parts/work-dialog';
import { fieldLabelClasses } from './parts/work-field';
import { WorkGlyph } from './parts/work-glyph';
import type { OptimisticChanges } from './optimistic-change';
import type { BlockedRefusal } from './views/project-views';

/** The blockers named before "and n more". */
const STILL_OPEN_NAMED = 3;

const FIELD =
  'block w-full resize-y rounded-row border-hairline border-field-edge border-b-field-edge-bottom bg-field px-3 py-3 text-row text-ink transition duration-hover ease-standard placeholder:text-ink-tertiary hover:border-field-edge-hover hover:border-b-field-edge-bottom focus:border-accent focus:bg-table-surface focus:shadow-input-focus focus:outline-none aria-[invalid=true]:border-pill-red-dot';

/** A reason begun and not sent, by item. */
const REASON = begunDraft<{ readonly reason: string }>({ keeps: ['reason'] });
const NO_REASON = { reason: '' };

export const FinishAnywayDialog = ({
  item,
  itemKey,
  refusal,
  changes,
  onDone,
  onClose,
  returnFocus,
}: {
  readonly item: SnapshotItem;
  readonly itemKey: string;
  readonly refusal: BlockedRefusal;
  /** The screen's one way of changing its items, so the finish is shown at once and moves back if refused. */
  readonly changes: OptimisticChanges;
  /** The finish was taken: what the screen clears (the refusal's line). */
  readonly onDone: () => void;
  readonly onClose: () => void;
  /** Where focus goes once it closes: the button that opened it left the page with the refusal's line. */
  readonly returnFocus: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const cycle = useActionCycle();
  const fieldId = useId();
  const begun = useBegunDraft(REASON, {
    userId: useSession().user.id,
    about: item.id,
    empty: NO_REASON,
  });
  const { reason } = begun.draft;
  const field = useRef<HTMLTextAreaElement>(null);
  const [refused, setRefused] = useState(false);
  const trimmed = reason.trim();
  const tooLong = trimmed.length > OVERRIDE_REASON_MAX;
  const ready = trimmed.length > 0 && !tooLong && !refused;
  const named = refusal.blockers.slice(0, STILL_OPEN_NAMED);
  const more = refusal.count - named.length;

  const finish = async (): Promise<void> => {
    const finishing = begun.press();
    const outcome = await changes.change(
      item.id,
      refusal.shown,
      { ...refusal.request, override: { reason: trimmed } },
      'now',
    );
    if (outcome.kind === 'settled') {
      finishing.made();
      onDone();
      return;
    }
    // The say changed meanwhile: the reason stays, and the sentence says who can.
    if (outcome.kind === 'refused' && isApiError(outcome.failure) && outcome.failure.status === 403)
      setRefused(true);
    throw new Error('not finished');
  };

  return (
    <WorkDialog
      narrow
      onClose={onClose}
      returnFocus={returnFocus}
      title={t('projects.override.title', { key: itemKey || item.title })}
      description={t('projects.override.body')}
      closeLabel={t('common.close')}
      footer={
        <>
          <WorkButton
            height="primary"
            onClick={() => {
              begun.done();
              onClose();
            }}
          >
            {t('common.cancel')}
          </WorkButton>
          <ActionButton
            cycle={cycle}
            disabled={!ready}
            labels={{
              pending: t('projects.override.busy'),
              done: t('projects.override.done'),
              retry: t('projects.action.retry'),
              failed: t('projects.override.failed'),
            }}
            work={finish}
            afterDone={onClose}
          >
            {t('projects.override.button')}
          </ActionButton>
        </>
      }
    >
      <div className="mt-1 text-control font-medium text-ink">
        {t('projects.override.stillOpen')}
      </div>
      <ul className="mt-2 flex flex-col gap-2">
        {named.map((blocker) => (
          <li key={blocker.id} className="flex min-w-0 items-center gap-2 text-row text-ink">
            <WorkGlyph name="lock" size="sm" className="shrink-0 text-pill-red-ink" />
            <span className="min-w-0 truncate">
              {blockerWords({
                id: blocker.id,
                key: blocker.key ?? '',
                title: blocker.title,
                project: null,
              })}
            </span>
          </li>
        ))}
        {more > 0 ? (
          <li className="text-meta text-ink-secondary">
            {t('projects.chip.tipMore', { count: more })}
          </li>
        ) : null}
      </ul>
      <label className={fieldLabelClasses} htmlFor={fieldId}>
        {t('projects.override.reason')}
      </label>
      <textarea
        ref={field}
        id={fieldId}
        rows={3}
        value={reason}
        aria-required="true"
        aria-invalid={tooLong || undefined}
        aria-describedby={`${fieldId}-hint`}
        className={FIELD}
        onChange={(event) => {
          begun.change({ reason: event.target.value });
        }}
      />
      <div
        id={`${fieldId}-hint`}
        className="mt-2 flex items-start justify-between gap-3 text-meta text-ink-secondary"
      >
        <span>{t('projects.override.hint')}</span>
        <span className={cn('shrink-0 tabular-nums', tooLong && 'font-medium text-pill-red-ink')}>
          {`${format.number(trimmed.length)}/${format.number(OVERRIDE_REASON_MAX)}`}
        </span>
      </div>
      <BegunNotice
        back={begun.back}
        className="mt-3"
        onClear={() => {
          begun.clear();
          field.current?.focus();
        }}
      />
      {refused ? (
        <div role="alert" className="mt-3 text-meta text-pill-red-ink">
          {t('projects.override.refused')}
        </div>
      ) : null}
    </WorkDialog>
  );
};
