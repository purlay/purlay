/**
 * Make a channel: a name, an optional topic, and nothing else (`API.md` §4).
 *
 * The name is put into the form the contract states as it is typed — "Genel Sohbet" becomes
 * `genel-sohbet` (`channel-name.ts`, D-123) — and checked against it before a round trip; the server stays the authority, and what it
 * refuses comes back into the same field: a taken name as "taken", a field it names as
 * "invalid", anything else as one line under the form. The form is left as it was on a
 * failure, so nothing typed is lost to a retry, and the focus goes to Name, unless the person has
 * gone on to another field: the button that sent it was busy, and a busy button holds no focus.
 *
 * Closed other than by Cancel, it opens again as it was left (D-520), Private with it: without the tick, a channel meant for a
 * few would be made for everybody.
 */
import { useDescribeFailure } from '../../../data/failure';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useActions } from '../../../data/actions-provider';
import { isApiError } from '../../../data/errors';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { href } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { CancelBegun } from '../../../ui/cancel-begun';
import { Icon } from '../../../components/icon';
import { Dialog } from '../../../ui/dialog';
import { focusStays } from '../../../ui/focus-home';
import { fieldFocusFor } from '../../../ui/main';
import { perOpening, useStillHere } from '../../../ui/per-opening';
import { TextField } from '../../../ui/text-field';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { CHANNEL_NAME, finishedChannelName } from '../channel/channel-name';
import { useChannelNameTyping } from '../channel/name-field';
import { Checkbox } from '../../../ui/checkbox';

interface Problem {
  readonly field: 'name' | 'form';
  readonly message: string;
}

/** A channel begun and not made, by workspace. */
const NEW_CHANNEL = begunDraft<{
  readonly name: string;
  readonly topic: string;
  readonly secret: boolean;
}>({ keeps: ['name', 'topic', 'secret'], choices: ['secret'] });
const EMPTY = { name: '', topic: '', secret: false };

const NewChannelForm = ({
  open,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const { workspace } = useWorkspace();
  const { createChannel } = useActions();
  const { navigate } = useRoute();
  const formId = useId();
  const begun = useBegunDraft(NEW_CHANNEL, {
    userId: useSession().user.id,
    about: workspace.id,
    empty: EMPTY,
  });
  const { name, topic, secret } = begun.draft;
  const stillHere = useStillHere();
  const nameTyping = useChannelNameTyping(name, (typed) => {
    begun.change({ name: typed });
  });
  const privateHint = useId();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const mayMoveFocus = useRef<(() => boolean) | null>(null);
  // Once the message is drawn, so that it is read with the field.
  useLayoutEffect(() => {
    if (problem !== null && mayMoveFocus.current?.() === true) nameField.current?.focus();
  }, [problem]);

  const submit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    mayMoveFocus.current = focusStays();
    const wanted = finishedChannelName(name);
    if (!CHANNEL_NAME.test(wanted)) {
      setProblem({ field: 'name', message: t('newChannel.invalid') });
      return;
    }
    setBusy(true);
    setProblem(null);
    const making = begun.press();
    try {
      const channel = await createChannel(workspace.id, {
        name: wanted,
        ...(topic.trim() === '' ? {} : { topic: topic.trim() }),
        ...(secret ? { type: 'private' as const } : {}),
      });
      making.made();
      if (!stillHere()) return;
      onOpenChange(false);
      const address = href('channel', { slug: workspace.slug, channelId: channel.id });
      // The first message is what comes next, on a phone too.
      fieldFocusFor.current = address;
      navigate(address);
    } catch (failure) {
      setBusy(false);
      if (isApiError(failure) && failure.code === 'CHANNEL_NAME_TAKEN') {
        setProblem({ field: 'name', message: t('newChannel.taken') });
      } else if (isApiError(failure) && failure.code === 'VALIDATION_FAILED') {
        setProblem({ field: 'name', message: t('newChannel.invalid') });
      } else {
        setProblem({ field: 'form', message: `${t('newChannel.failed')} ${describe(failure)}` });
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('newChannel.title')}
      description={t('newChannel.description')}
      closeLabel={t('common.close')}
      footer={
        <>
          <CancelBegun
            begun={begun}
            onClose={() => {
              onOpenChange(false);
            }}
          />
          <Button type="submit" form={formId} variant="primary" busy={busy}>
            {t('newChannel.create')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          void submit(event);
        }}
        className="flex flex-col gap-4"
      >
        <TextField
          ref={nameField}
          label={t('newChannel.name')}
          hint={t('newChannel.nameHint')}
          value={name}
          required
          autoComplete="off"
          spellCheck={false}
          {...(problem?.field === 'name' ? { error: problem.message } : {})}
          {...nameTyping}
        />
        <BegunNotice
          back={begun.back}
          onClear={() => {
            begun.clear();
            setProblem(null);
            nameField.current?.focus();
          }}
        />
        <TextField
          label={t('newChannel.topic')}
          hint={t('newChannel.topicHint')}
          value={topic}
          autoComplete="off"
          onChange={(event) => {
            begun.change({ topic: event.target.value });
          }}
        />
        <label className="flex items-start gap-2 text-body text-ink">
          <Checkbox
            checked={secret}
            aria-describedby={privateHint}
            onChange={(event) => {
              begun.change({ secret: event.target.checked });
            }}
          />
          <span className="flex flex-col">
            <span className="flex items-center gap-1">
              <Icon name="private-channel" size="sm" />
              {t('newChannel.private')}
            </span>
            <span id={privateHint} className="text-caption text-ink-muted">
              {t('newChannel.privateHint')}
            </span>
          </span>
        </label>
        {problem?.field === 'form' && (
          <p role="alert" className="text-label text-danger-text">
            {problem.message}
          </p>
        )}
      </form>
    </Dialog>
  );
};

export const NewChannelDialog = perOpening(NewChannelForm);
