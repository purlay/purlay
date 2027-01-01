/**
 * A workspace none of whose owners can sign in, handed to one of its members (D-567). The members are read when
 * this opens and not before: their names, addresses and roles are all the console says of a workspace's people.
 */
import { useId, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ServerWorkspace, ServerWorkspaceCandidate } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { Radio } from '../../ui/checkbox';
import { Dialog } from '../../ui/dialog';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { ErrorState } from '../../ui/states';
import { isSetupFailure } from '../setup/client';
import { Note } from '../setup/parts';
import { ChangeFailure } from '../settings/server-parts';
import { isSignInTooOld, SignInAgainButton } from '../settings/sign-in-again';
import { useAdministrationClient } from './context';

const isStillOwned = (failure: unknown): boolean =>
  isSetupFailure(failure) && failure.reason === 'owner-can-sign-in';

/** The person chosen stopped being one it may go to, while the window was open. */
const isGoneMember = (failure: unknown): boolean =>
  isSetupFailure(failure) &&
  (failure.code === 'USER_NOT_FOUND' ||
    failure.reason === 'guest' ||
    failure.reason === 'owner-unavailable');

/** The company's directory keeps this person's membership: their role is not changed from here. */
const isManaged = (failure: unknown): boolean =>
  isSetupFailure(failure) && failure.code === 'WORKSPACE_MEMBERSHIP_MANAGED';

const ROLE_WORDS = {
  owner: 'members.role.owner',
  admin: 'members.role.admin',
  member: 'members.role.member',
} as const;

/** Only a server that sends mail writes to anybody, and only it is said to. */
const useClosingNote = ():
  'admin.workspace.handOver.noteMailed' | 'admin.workspace.handOver.note' => {
  const client = useAdministrationClient();
  const mail = useQuery({
    queryKey: keys.serverWaitingLetters,
    queryFn: async ({ signal }) => await client.waitingLetters(signal),
  });
  return mail.data?.sendsMail === true
    ? 'admin.workspace.handOver.noteMailed'
    : 'admin.workspace.handOver.note';
};

export const HandOverDialog = ({
  workspace,
  onClose,
  home,
}: {
  readonly workspace: ServerWorkspace;
  readonly onClose: () => void;
  /** Where the focus goes once what opened this is gone with what it did. */
  readonly home: () => HTMLElement | null;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t, format } = useI18n();
  const queries = useQueryClient();
  const formId = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // The button that opened this goes once the workspace has an owner who can sign in.
  const buttonGoes = useRef(false);
  const note = useClosingNote();
  const members = useInfiniteQuery({
    queryKey: keys.serverOwnerCandidates(workspace.id),
    queryFn: async ({ pageParam, signal }) =>
      await client.ownerCandidates(workspace.id, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // Who may be chosen changes under the administrator's eyes: every opening reads it anew.
    gcTime: 0,
    retry: false,
  });
  const list = members.data?.pages.flatMap((page) => page.data) ?? [];
  const stillOwned = isStillOwned(failure) || isStillOwned(members.error);

  const close = (): void => {
    buttonGoes.current = stillOwned;
    onClose();
    // The page behind says what is so now.
    if (stillOwned) void queries.invalidateQueries({ queryKey: keys.server });
  };

  const submit = async (): Promise<void> => {
    if (busy || chosen === null) return;
    setBusy(true);
    setFailure(null);
    try {
      await client.handOver(workspace.id, chosen);
      buttonGoes.current = true;
      onClose();
      void queries.invalidateQueries({ queryKey: keys.server });
    } catch (error) {
      setFailure(error);
      setBusy(false);
      if (isGoneMember(error) || isManaged(error)) {
        setChosen(null);
        void members.refetch();
      }
    }
  };

  const owners = format.list(workspace.owners.map((owner) => owner.displayName));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title={t('admin.workspace.handOver.title', { name: workspace.name })}
      returnFocus={() => (buttonGoes.current ? home() : null)}
      description={
        stillOwned
          ? t('admin.workspace.handOver.stillOwned')
          : owners === ''
            ? t('admin.workspace.handOver.bodyNobody')
            : t('admin.workspace.handOver.body', { names: owners })
      }
      closeLabel={t('common.close')}
      footer={
        stillOwned ? (
          <Button onClick={close}>{t('common.close')}</Button>
        ) : (
          <>
            <Button disabled={busy} onClick={close}>
              {t('common.cancel')}
            </Button>
            {isSignInTooOld(failure) ? (
              <SignInAgainButton />
            ) : (
              <Button
                type="submit"
                form={formId}
                variant="primary"
                busy={busy}
                disabled={chosen === null}
              >
                {t('admin.workspace.handOver.submit')}
              </Button>
            )}
          </>
        )
      }
    >
      {stillOwned ? null : members.isPending ? (
        <LoadingStatus label={t('common.loading')}>
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      ) : members.data === undefined ? (
        <ErrorState
          title={t('admin.loadError')}
          body={t('admin.loadError.body')}
          retryLabel={t('common.retry')}
          onRetry={() => {
            void members.refetch();
          }}
        />
      ) : (
        <form
          id={formId}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Members
            list={list}
            busy={busy}
            chosen={chosen}
            onChoose={(id) => {
              setChosen(id);
              setFailure(null);
            }}
          />
          {members.isFetchNextPageError && (
            <Note tone="warn">{t('admin.workspace.handOver.moreFailed')}</Note>
          )}
          {members.hasNextPage && (
            <Button
              className="self-start"
              busy={members.isFetchingNextPage}
              onClick={() => {
                void members.fetchNextPage();
              }}
            >
              {t(members.isFetchNextPageError ? 'common.retry' : 'admin.workspace.handOver.more')}
            </Button>
          )}
          {list.length > 0 && <p className="text-body text-ink-muted">{t(note)}</p>}
          <Refusal failure={failure} />
        </form>
      )}
    </Dialog>
  );
};

/** What was answered where nothing was handed over and the window stays. */
const Refusal = ({ failure }: { readonly failure: unknown }): React.JSX.Element | null => {
  const { t } = useI18n();
  if (failure === null) return null;
  if (isManaged(failure)) return <Note tone="warn">{t('admin.workspace.handOver.managed')}</Note>;
  if (isGoneMember(failure)) return <Note tone="warn">{t('admin.workspace.handOver.gone')}</Note>;
  return <ChangeFailure failure={failure} />;
};

const Members = ({
  list,
  busy,
  chosen,
  onChoose,
}: {
  readonly list: readonly ServerWorkspaceCandidate[];
  readonly busy: boolean;
  readonly chosen: string | null;
  readonly onChoose: (id: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (list.length === 0)
    return <p className="text-body text-ink-muted">{t('admin.workspace.handOver.nobody')}</p>;
  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-1">
      <legend className="mb-2 text-label text-ink">{t('admin.workspace.handOver.members')}</legend>
      {list.map((member) => (
        <Candidate
          key={member.id}
          member={member}
          checked={chosen === member.id}
          onChoose={() => {
            onChoose(member.id);
          }}
        />
      ))}
    </fieldset>
  );
};

const Candidate = ({
  member,
  checked,
  onChoose,
}: {
  readonly member: ServerWorkspaceCandidate;
  readonly checked: boolean;
  readonly onChoose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  return (
    <label className="flex min-h-touch cursor-pointer items-start gap-3 py-1">
      <Radio
        name="new-owner"
        checked={checked}
        onChange={onChoose}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-which`}
      />
      <span className="flex min-w-0 flex-col">
        <span id={`${id}-name`} className="text-label text-ink wrap-anywhere">
          {member.displayName}
        </span>
        <span id={`${id}-which`} className="text-caption text-ink-muted wrap-anywhere">
          {member.email}, {t(ROLE_WORDS[member.role])}
        </span>
      </span>
    </label>
  );
};
