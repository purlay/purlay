/**
 * A thread's question and decision being written (D-246 §1): versioned, so a save over what somebody else wrote is refused until
 * the person has seen it. Left other than by Cancel, it opens again as it was left (D-520); a field the person did not touch is
 * what is saved now.
 */
import { useId, useRef, useState } from 'react';
import type { Message, SetKnowledgeRequest, ThreadKnowledge } from '@purlay/types';
import { DECISION_NOTE_MAX } from '@purlay/types';
import { withoutPassword } from '../../../data/address-with-password';
import { useActions } from '../../../data/actions-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { useChannelMembers } from '../../../data/queries';
import { begunForm, useBegunForm, type BegunFields } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import { Select } from '../../../ui/select';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { knowledgeInput } from './knowledge-input';

type Fields = Omit<SetKnowledgeRequest, 'version'>;

/** What was changed and not saved, by the thread's first message; an address with a password in it is asked for again. */
const KNOWLEDGE = begunForm<Fields>(
  ['isQuestion', 'assigneeId', 'acceptedAnswerId', 'decisionNote', 'decisionUrl'],
  {},
  withoutPassword,
);
const NAMES = KNOWLEDGE.keeps;
const LABELS = {
  isQuestion: 'knowledge.question',
  assigneeId: 'knowledge.owner',
  acceptedAnswerId: 'knowledge.answer',
  decisionNote: 'knowledge.note',
  decisionUrl: 'knowledge.reference',
} as const satisfies Record<keyof Fields, string>;

/** Who sees to the question: a member of the channel, or nobody. */
const Owner = ({
  members,
  owner,
  disabled,
  onChange,
}: {
  readonly members: ReturnType<typeof useChannelMembers>;
  readonly owner: string | null;
  readonly disabled: boolean;
  readonly onChange: (owner: string | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const field = useId();
  return (
    <div className="flex flex-col gap-1 text-label text-ink">
      <label htmlFor={field}>{t('knowledge.owner')}</label>
      <Select
        id={field}
        value={owner ?? ''}
        disabled={disabled || members.isPending || members.isError}
        onChange={(event) => {
          onChange(event.target.value || null);
        }}
      >
        <option value="">{t('knowledge.unassigned')}</option>
        {(members.data ?? []).map((person) => (
          <option key={person.user.id} value={person.user.id}>
            {person.user.displayName}
          </option>
        ))}
      </Select>
      {members.isError && (
        <button
          type="button"
          onClick={() => {
            void members.refetch();
          }}
          className="text-accent-text"
        >
          {t('common.retry')}
        </button>
      )}
    </div>
  );
};

/** The reply that answers the question; the one accepted stays a choice where its reply is not read here. */
const Answer = ({
  choices,
  accepted,
  answerId,
  disabled,
  onChange,
}: {
  readonly choices: readonly Message[];
  readonly accepted: ThreadKnowledge['acceptedAnswer'] | undefined;
  readonly answerId: string | null;
  readonly disabled: boolean;
  readonly onChange: (answerId: string | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <label className="flex flex-col gap-1 text-label text-ink">
      {t('knowledge.answer')}
      <Select
        disabled={disabled}
        value={answerId ?? ''}
        onChange={(event) => {
          onChange(event.target.value || null);
        }}
      >
        <option value="">{t('knowledge.noAnswer')}</option>
        {accepted != null && !choices.some((reply) => reply.id === accepted.id) && (
          <option value={accepted.id}>{accepted.content.slice(0, 100)}</option>
        )}
        {choices.map((reply) => (
          <option key={reply.id} value={reply.id}>
            {reply.content.slice(0, 100) || t('knowledge.fileAnswer')}
          </option>
        ))}
      </Select>
    </label>
  );
};

/** Why it was not saved; and, once what somebody else wrote is on screen, the person's word that they have seen it. */
const Refusal = ({
  words,
  changed,
  onReviewed,
}: {
  readonly words: string;
  readonly changed: boolean;
  readonly onReviewed: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <p role="alert" className="text-label text-danger-text">
        {words}
      </p>
      {changed && (
        <Button variant="secondary" onClick={onReviewed}>
          {t('knowledge.reviewed')}
        </Button>
      )}
    </>
  );
};

/**
 * What was chosen earlier and is no choice any more, a reply deleted or not read here, a member who left: what is shown is what is
 * sent, and what is `gone` of the person's own is asked for again by name.
 */
const useOffered = (
  root: Message,
  choices: readonly Message[],
  { changes, values }: Pick<BegunFields<Fields>, 'changes' | 'values'>,
  now: Fields,
): {
  readonly members: ReturnType<typeof useChannelMembers>;
  readonly assigneeId: string | null;
  readonly answerId: string | null;
  readonly gone: readonly (keyof Fields)[];
} => {
  const members = useChannelMembers(root.channelId, true);
  const hasLeft = (owner: string | null | undefined): boolean =>
    owner != null && members.data?.some(({ user }) => user.id === owner) === false;
  const chosenAnswer = changes.acceptedAnswerId;
  const answerGone = chosenAnswer != null && !choices.some(({ id }) => id === chosenAnswer);
  const ownerGone = values.isQuestion && hasLeft(changes.assigneeId);
  return {
    members,
    assigneeId: [values.assigneeId, now.assigneeId].find((owner) => !hasLeft(owner)) ?? null,
    answerId: answerGone ? now.acceptedAnswerId : values.acceptedAnswerId,
    gone: [
      ...(ownerGone ? ['assigneeId' as const] : []),
      ...(answerGone ? ['acceptedAnswerId' as const] : []),
    ],
  };
};

export const KnowledgeForm = ({
  root,
  replies,
  onClose,
}: {
  readonly root: Message;
  readonly replies: readonly Message[];
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const actions = useActions();
  const describe = useDescribeFailure();
  const { version, ...now } = knowledgeInput(root);
  const begun = useBegunForm(KNOWLEDGE, { userId: useSession().user.id, about: root.id, now });
  const values = begun.values;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The version a save was refused at: sent again until the person says that they have seen what is there since.
  const [refusedAt, setRefusedAt] = useState<number | null>(null);
  const field = useId();
  const first = useRef<HTMLInputElement>(null);
  const choices = replies.filter((reply) => reply.deletedAt === null);
  const selected = root.thread?.knowledge?.acceptedAnswer;
  const { assigneeId, answerId, gone, members } = useOffered(root, choices, begun, now);
  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError('');
    const at = refusedAt ?? version;
    const saving = begun.press()(now);
    try {
      await actions.setKnowledge(root, {
        ...values,
        version: at,
        acceptedAnswerId: answerId,
        assigneeId: values.isQuestion ? assigneeId : null,
      });
      saving.saved(NAMES, values);
      onClose();
    } catch (failure) {
      const conflict = isApiError(failure) && failure.code === 'KNOWLEDGE_CONFLICT';
      if (conflict) setRefusedAt(at);
      setError(conflict ? t('knowledge.conflict') : describe(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="flex items-start gap-2 text-body text-ink">
        <Checkbox
          ref={first}
          disabled={busy}
          checked={values.isQuestion}
          onChange={(event) => {
            begun.change({
              isQuestion: event.target.checked,
              ...(event.target.checked ? {} : { assigneeId: null }),
            });
          }}
        />
        {t('knowledge.question')}
      </label>
      <BegunNotice
        back={begun.back}
        again={gone.map((name) => t(LABELS[name]))}
        notKept={begun.notKept.map((name) => t(LABELS[name]))}
        // A save on its way is painted before its answer: that is no news.
        meanwhile={busy ? [] : begun.meanwhile.map((name) => t(LABELS[name]))}
        onClear={() => {
          begun.clear();
          setError('');
          first.current?.focus();
        }}
      />
      {values.isQuestion && (
        <Owner
          members={members}
          owner={assigneeId}
          disabled={busy}
          onChange={(chosen) => {
            begun.change({ assigneeId: chosen });
          }}
        />
      )}
      <Answer
        choices={choices}
        accepted={selected}
        answerId={answerId}
        disabled={busy}
        onChange={(acceptedAnswerId) => {
          begun.change({ acceptedAnswerId });
        }}
      />
      <label htmlFor={field} className="text-label text-ink">
        {t('knowledge.note')}
      </label>
      <textarea
        disabled={busy}
        id={field}
        rows={4}
        maxLength={DECISION_NOTE_MAX}
        value={values.decisionNote}
        className="w-full resize-y rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-surface-100 px-3 py-2 text-body text-ink"
        onChange={(event) => {
          begun.change({ decisionNote: event.target.value });
        }}
      />
      <TextField
        disabled={busy}
        label={t('knowledge.reference')}
        type="url"
        value={values.decisionUrl ?? ''}
        onChange={(event) => {
          begun.change({ decisionUrl: event.target.value || null });
        }}
      />
      {error !== '' && (
        <Refusal
          words={error}
          changed={refusedAt !== null && version !== refusedAt}
          onReviewed={() => {
            setRefusedAt(null);
            setError('');
          }}
        />
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            begun.done();
            onClose();
          }}
        >
          {t('common.cancel')}
        </Button>
        {/* The form's one commit, primary as the message editor's Save and the issue dialog's are. */}
        <Button type="submit" variant="primary" busy={busy}>
          {t('knowledge.save')}
        </Button>
      </div>
    </form>
  );
};
