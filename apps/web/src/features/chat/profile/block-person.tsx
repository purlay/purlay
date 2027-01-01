/**
 * Blocking somebody (D-478): the question before it, and the way back, wherever the person is met — their profile, the
 * menu of a message of theirs, and the place one of their messages is drawn in. The person is never told, and the
 * dialog says so, with what a block does and does not do.
 */
import { useState } from 'react';
import type { User } from '@purlay/types';
import { useQuery } from '@tanstack/react-query';
import { useActions } from '../../../data/actions-provider';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { nameOf } from '../../../lib/author';
import { Button } from '../../../ui/button';
import { ConfirmDialog } from '../../../ui/confirm-dialog';
import { useToast } from '../../../ui/toast';

/** Blocks or unblocks, and says what the server refused; `busy` while it is asked. */
export const useBlocking = (): {
  readonly busy: boolean;
  readonly block: (person: User) => void;
  readonly unblock: (person: User) => void;
} => {
  const { t } = useI18n();
  const actions = useActions();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const [busy, setBusy] = useState(false);
  const run = (work: Promise<void>, done: string, failed: string): void => {
    setBusy(true);
    void work
      .then(
        () => {
          show({ message: done });
        },
        (failure: unknown) => {
          show({ message: `${failed} ${describe(failure)}` });
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return {
    busy,
    block: (person): void => {
      const name = nameOf(person, t('user.erased'));
      run(actions.blockPerson(person.id), t('block.done', { name }), t('block.failed'));
    },
    unblock: (person): void => {
      const name = nameOf(person, t('user.erased'));
      run(actions.unblockPerson(person.id), t('block.undone', { name }), t('block.undoFailed'));
    },
  };
};

export const BlockPersonDialog = ({
  person,
  open,
  onOpenChange,
  onConfirm,
}: {
  readonly person: User;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirm: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('block.title', { name: nameOf(person, t('user.erased')) })}
      description={t('block.body')}
      confirmLabel={t('block.confirm')}
      confirmGlyph="unavailable"
      onConfirm={onConfirm}
    />
  );
};

/** On the person's profile: Block, or that they are blocked and the way back. Nothing until it is known which. */
export const BlockPersonControl = ({
  person,
}: {
  readonly person: User;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const api = useApi();
  const [asking, setAsking] = useState(false);
  const { busy, block, unblock } = useBlocking();
  const blocks = useQuery({
    queryKey: keys.blocks,
    queryFn: async ({ signal }) => await api.blockedPeople(signal),
  });
  if (blocks.data === undefined) return null;
  if (blocks.data.some((each) => each.user.id === person.id))
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-body text-ink-muted">{t('block.standing')}</p>
        <Button
          waiting={busy}
          onClick={() => {
            unblock(person);
          }}
        >
          {t('block.undo')}
        </Button>
      </div>
    );
  return (
    <>
      {/* Pulled out by its own padding, so its words start where the panel's do. */}
      <Button
        variant="ghost"
        className="-ml-4"
        glyph="unavailable"
        waiting={busy}
        onClick={() => {
          setAsking(true);
        }}
      >
        {t('block.confirm')}
      </Button>
      <BlockPersonDialog
        person={person}
        open={asking}
        onOpenChange={setAsking}
        onConfirm={() => {
          block(person);
        }}
      />
    </>
  );
};

/** In the place of a blocked person's message: that it is one, and the way back. Never what it said: nobody sent that. */
export const BlockedMessageNote = ({
  person,
}: {
  readonly person: User | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { busy, unblock } = useBlocking();
  return (
    <p className="flex flex-wrap items-center gap-2 text-body text-ink-muted">
      <span>{t('message.blockedSender')}</span>
      {person !== null && (
        <>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="text-label underline"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) unblock(person);
            }}
          >
            {t('block.undo')}
          </button>
        </>
      )}
    </p>
  );
};
