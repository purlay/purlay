/** A channel's name and topic, in its details: a form for a member, two lines for anybody else (D-123). */
import { useId, useRef, useState } from 'react';
import type { Channel, UpdateChannelRequest } from '@purlay/types';
import { useActions } from '../../../data/actions-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { begunForm, useBegunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { CHANNEL_NAME, finishedChannelName } from './channel-name';
import { useChannelNameTyping } from './name-field';

interface Fields {
  readonly name: string;
  readonly topic: string;
}

/** What was changed and not saved, by channel (D-520). */
const NAME_AND_TOPIC = begunForm<Fields>(['name', 'topic']);
const LABELS = { name: 'details.name', topic: 'details.topic' } as const;

const fieldsOf = ({ name, topic }: Pick<Channel, 'name' | 'topic'>): Fields => ({
  name: name ?? '',
  topic: topic ?? '',
});

const NameAndTopicForm = ({ channel }: { readonly channel: Channel }): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const { updateChannel } = useActions();
  // Only what the person edits is theirs; a field they have not touched shows the channel as it is
  // now, so a rename by somebody else appears here and is never sent back over it (D-123 §6).
  const now = fieldsOf(channel);
  const begun = useBegunForm(NAME_AND_TOPIC, {
    userId: useSession().user.id,
    about: channel.id,
    now,
  });
  const [problem, setProblem] = useState<{
    field: 'name' | 'topic' | 'form';
    message: string;
  } | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const nameField = useRef<HTMLInputElement>(null);
  const { changes } = begun;
  const nameTyping = useChannelNameTyping(begun.values.name, (typed) => {
    begun.change({ name: typed });
    setState('idle');
  });
  const wanted: UpdateChannelRequest = {
    ...(changes.name === undefined ? {} : { name: finishedChannelName(changes.name) }),
    ...(changes.topic === undefined
      ? {}
      : { topic: changes.topic.trim() === '' ? null : changes.topic.trim() }),
  };
  const changed =
    (wanted.name !== undefined && wanted.name !== channel.name) ||
    (wanted.topic !== undefined && wanted.topic !== channel.topic);

  const submit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (wanted.name !== undefined && !CHANNEL_NAME.test(wanted.name)) {
      setProblem({ field: 'name', message: t('newChannel.invalid') });
      return;
    }
    setState('busy');
    setProblem(null);
    const saving = begun.press()(now);
    try {
      saving.saved(['name', 'topic'], fieldsOf(await updateChannel(channel.id, wanted)));
      setState('saved');
    } catch (failure) {
      setState('idle');
      if (isApiError(failure) && failure.code === 'CHANNEL_NAME_TAKEN') {
        setProblem({ field: 'name', message: t('newChannel.taken') });
      } else if (isApiError(failure) && failure.code === 'VALIDATION_FAILED') {
        setProblem(
          'topic' in failure.fields
            ? { field: 'topic', message: t('details.topicInvalid') }
            : { field: 'name', message: t('newChannel.invalid') },
        );
      } else {
        setProblem({ field: 'form', message: `${t('details.saveFailed')} ${describe(failure)}` });
      }
    }
  };

  return (
    <form
      id={useId()}
      onSubmit={(event) => {
        void submit(event);
      }}
      className="flex flex-col gap-3"
    >
      <TextField
        ref={nameField}
        label={t('details.name')}
        hint={t('newChannel.nameHint')}
        value={begun.values.name}
        autoComplete="off"
        spellCheck={false}
        {...(problem?.field === 'name' ? { error: problem.message } : {})}
        {...nameTyping}
      />
      <BegunNotice
        back={begun.back}
        meanwhile={begun.meanwhile.map((name) => t(LABELS[name]))}
        onClear={() => {
          begun.clear();
          setProblem(null);
          nameField.current?.focus();
        }}
      />
      <TextField
        label={t('details.topic')}
        hint={t('newChannel.topicHint')}
        value={begun.values.topic}
        autoComplete="off"
        {...(problem?.field === 'topic' ? { error: problem.message } : {})}
        onChange={(event) => {
          begun.change({ topic: event.target.value });
          setState('idle');
        }}
      />
      <div className="flex items-center justify-end gap-3">
        <p role="status" className="min-w-0 flex-1 text-right text-label text-ink-muted">
          {state === 'saved' ? t('details.saved') : ''}
        </p>
        {problem?.field === 'form' && (
          <p role="alert" className="text-label text-danger-text">
            {problem.message}
          </p>
        )}
        <Button type="submit" variant="primary" busy={state === 'busy'} disabled={!changed}>
          {t('details.save')}
        </Button>
      </div>
    </form>
  );
};

export const NameAndTopic = ({ channel }: { readonly channel: Channel }): React.JSX.Element => {
  const { t } = useI18n();
  if (channel.state !== null) return <NameAndTopicForm key={channel.id} channel={channel} />;
  return (
    <p className="text-body text-ink-muted">
      {channel.topic ?? t('header.noTopic')} · {t('details.onlyMembers')}
    </p>
  );
};
