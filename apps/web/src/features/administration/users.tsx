import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SERVER_APPROVAL_BATCH_MAX, type ServerUser, type ServerUsersQuery } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { TextField } from '../../ui/text-field';
import { Select } from '../../ui/select';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '../../ui/cn';
import { SettingsCard } from '../settings/page';
import { ChangeFailure } from '../settings/server-parts';
import { useServerClient } from '../settings/server-context';
import { useSignInAge } from '../settings/sign-in-again';
import { settleArrival } from '../shell/arrival';
import { useSession } from '../session/session';
import { keys } from '../../data/keys';
import { AccountQuestion, type Question } from './account-question';
import { AccountActions, type AccountAction } from './account-actions';
import { useAdministrationClient } from './context';
import { useEndOwnSessions } from './own-sessions';
import { OpenPasswordLinks } from './open-password-links';
import { PasswordLinkDialog, type LinkFor } from './password-link-dialog';
import { SectionPage } from './section-page';
import { Empty, Pagination, QueryState, usePages } from './parts';
import { UserDetail } from './user-detail';
import { WaitingLetters } from './waiting-letters';
import { BatchApprovals } from './batch-approvals';

/** What asks for a recent sign-in (D-517); taking access away does not. */
const ASKS_RECENT_SIGN_IN: ReadonlySet<AccountAction> = new Set(['grant', 'twoFactorOff']);

export const Users = (): React.JSX.Element => {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<ServerUsersQuery['status']>();
  const [filter, setFilter] = useState<ServerUsersQuery>({});
  const [working, setWorking] = useState(false);
  const [linkFor, setLinkFor] = useState<LinkFor | null>(null);
  return (
    <SectionPage
      label="admin.users"
      body="admin.users.body"
      action={
        <Button
          variant="primary"
          disabled={working}
          onClick={() => {
            setLinkFor({ kind: 'new' });
          }}
        >
          {t('admin.addPerson')}
        </Button>
      }
    >
      <WaitingLetters />
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter({ q: q.trim(), ...(status === undefined ? {} : { status }) });
        }}
      >
        <div className="min-w-0 flex-1 max-narrow:basis-full">
          <TextField
            label={t('admin.search')}
            value={q}
            readOnly={working}
            maxLength={100}
            onChange={(event) => {
              setQ(event.target.value);
            }}
          />
        </div>
        <label className="flex flex-col gap-1 text-label text-ink">
          {t('admin.status')}
          <Select
            disabled={working}
            value={status ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === '' ||
                value === 'active' ||
                value === 'suspended' ||
                value === 'admins' ||
                value === 'pending' ||
                value === 'denied'
              )
                setStatus(value || undefined);
            }}
          >
            <option value="">{t('admin.all')}</option>
            <option value="active">{t('admin.active')}</option>
            <option value="suspended">{t('admin.suspended')}</option>
            <option value="admins">{t('admin.admins')}</option>
            <option value="pending">{t('admin.pending')}</option>
            <option value="denied">{t('admin.denied')}</option>
          </Select>
        </label>
        <Button type="submit" disabled={working}>
          {t('admin.find')}
        </Button>
      </form>
      <UserList
        key={JSON.stringify(filter)}
        filter={filter}
        onBusy={setWorking}
        onPasswordLink={({ id, email, displayName }) => {
          setLinkFor({ kind: 'account', id, email, name: displayName });
        }}
      />
      {/* Under the accounts, and out of the way of a search: what was looked for is at the top. */}
      {q.trim() === '' && <OpenPasswordLinks onRenew={setLinkFor} />}
      {linkFor !== null && (
        <PasswordLinkDialog
          target={linkFor}
          onClose={() => {
            setLinkFor(null);
          }}
          onShowAccount={(email) => {
            setLinkFor(null);
            setQ(email);
            setStatus(undefined);
            setFilter({ q: email });
          }}
        />
      )}
    </SectionPage>
  );
};

/**
 * One account: a checkbox for a pending one in its own leading column, who it is, then what can be done to it
 * (`account-actions.tsx`).
 */
const AccountRow = ({
  user,
  busy,
  self,
  selection,
  selectColumn,
  saved,
  onDetails,
  onAsk,
  onRestore,
  onPasswordLink,
}: {
  readonly user: ServerUser;
  readonly busy: boolean;
  readonly self: boolean;
  readonly selection: {
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onChange: (checked: boolean) => void;
  } | null;
  /** Some row in the list can be selected: one that cannot keeps the column empty, so every name starts on one edge. */
  readonly selectColumn: boolean;
  /** The last change was to this account: said here, beside what changed. */
  readonly saved: boolean;
  readonly onDetails: () => void;
  readonly onAsk: (action: AccountAction) => void;
  readonly onRestore: () => void;
  readonly onPasswordLink: (user: ServerUser) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describedBy = `account-${user.id}`;
  const status =
    user.admissionState !== 'approved'
      ? t(`admin.${user.admissionState}`)
      : user.isServerAdmin
        ? t('settings.server.accounts.admin')
        : user.suspendedAt === null
          ? t('admin.active')
          : t('admin.suspended');
  // An account that cannot sign in, or not yet, does not read as an active one: its state in a tone, its words unchanged.
  const tone =
    user.admissionState === 'pending'
      ? 'bg-warning-subtle text-warning-text'
      : user.admissionState === 'denied' || (user.suspendedAt !== null && !user.isServerAdmin)
        ? 'bg-danger-subtle text-danger-text'
        : null;
  return (
    <li className="relative flex items-start gap-3 not-last:border-b-hairline border-border-subtle px-6 py-4 max-narrow:px-4">
      {selection !== null && (
        // The box's hit area is a control's height and centred on the name's line, so it is easy to hit and in line.
        <label className="-m-2 flex shrink-0 cursor-pointer p-2">
          <Checkbox
            aria-label={t('admin.bulk.select', { name: user.displayName })}
            aria-describedby={describedBy}
            checked={selection.checked}
            disabled={selection.disabled}
            onChange={(event) => {
              selection.onChange(event.target.checked);
            }}
          />
        </label>
      )}
      {selection === null && selectColumn && (
        <span aria-hidden="true" className="size-icon-md shrink-0" />
      )}
      {/* What can be done stands at the row's end, and under the person on a phone. */}
      <div className="flex min-w-0 flex-1 items-center gap-4 max-narrow:flex-col max-narrow:items-stretch max-narrow:gap-3">
        {/* Room for the menu that stands beside the name on a phone. */}
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-col',
            user.admissionState === 'pending' && 'max-narrow:pr-10',
          )}
        >
          <h3 className="text-label text-ink break-words">{user.displayName}</h3>
          <p id={describedBy} className="text-caption text-ink-muted break-all">
            @{user.username} · {user.email}
          </p>
          <p className="text-caption text-ink-muted">
            <span
              {...(tone === null ? {} : { className: cn('rounded-pill px-2 font-medium', tone) })}
            >
              {status}
            </span>{' '}
            · {t(user.emailVerified ? 'admin.verified' : 'admin.unverified')}
          </p>
          {saved && (
            <p role="status" className="text-caption font-medium text-success-text">
              {t('admin.saved')}
            </p>
          )}
        </div>
        <AccountActions
          user={user}
          busy={busy}
          self={self}
          onDetails={onDetails}
          onAsk={onAsk}
          onRestore={onRestore}
          onPasswordLink={() => {
            onPasswordLink(user);
          }}
        />
      </div>
    </li>
  );
};

/** A change is said on its row; one that took the row out of the list is said above it. */
const SavedAway = ({
  changed,
  users,
}: {
  readonly changed: string | null;
  readonly users: readonly ServerUser[] | undefined;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (changed === null || users?.some((user) => user.id === changed) !== false) return null;
  return (
    <p role="status" className="text-body text-ink-muted">
      {t('admin.saved')}
    </p>
  );
};

const UserList = ({
  filter,
  onBusy,
  onPasswordLink,
}: {
  readonly filter: ServerUsersQuery;
  readonly onBusy: (busy: boolean) => void;
  readonly onPasswordLink: (user: ServerUser) => void;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t } = useI18n();
  const pages = usePages();
  const session = useSession();
  const endOwnSessions = useEndOwnSessions();
  const queries = useQueryClient();
  const providers = useServerClient();
  const query = useQuery({
    queryKey: keys.serverUsers(filter, pages.after),
    queryFn: async ({ signal }) =>
      await client.users(
        { ...filter, ...(pages.after === undefined ? {} : { after: pages.after }) },
        signal,
      ),
    retry: false,
  });
  const [selected, setSelected] = useState<ServerUser | null>(null);
  const [asking, setAsking] = useState<Question | null>(null);
  const signInAge = useSignInAge();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  /** Whose account was last changed. */
  const [changed, setChanged] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<ReadonlyMap<string, ServerUser>>(new Map());
  const working = (value: boolean): void => {
    setBusy(value);
    onBusy(value);
    if (value) {
      setFailure(null);
      setChanged(null);
    }
  };
  const refresh = async (): Promise<void> => {
    await queries.invalidateQueries({ queryKey: keys.server });
    await queries.invalidateQueries({ queryKey: keys.me });
  };
  const endsOwn = ({ user, action }: { user: ServerUser; action: AccountAction }): boolean =>
    action === 'endSessions' && user.id === session.user.id;
  const leave = async (): Promise<void> => {
    working(true);
    try {
      await endOwnSessions();
    } catch (error) {
      setFailure(error);
      working(false);
    }
  };
  const change = async (user: ServerUser, action: AccountAction | 'restore'): Promise<void> => {
    if (busy) return;
    working(true);
    try {
      if (action === 'approve' || action === 'deny')
        await client.admission(user.id, action === 'approve' ? 'approved' : 'denied');
      else if (action === 'grant' || action === 'revoke')
        await client.role(user.id, action === 'grant');
      else if (action === 'endSessions') await client.revokeSessions(user.id);
      else if (action === 'twoFactorOff') await client.turnOffTwoFactor(user.id);
      else if (action === 'restore') await providers.lift(user.id);
      else await providers.suspend(user.id);
      setAsking(null);
      setChanged(user.id);
      settleArrival();
    } catch (error) {
      setFailure(error);
    } finally {
      await refresh();
      working(false);
    }
  };
  return (
    <>
      <BatchApprovals
        users={query.data?.data ?? []}
        selected={[...approvals.values()]}
        busy={busy}
        loading={query.isFetching}
        onBusy={working}
        refresh={refresh}
        onSelection={(users) => {
          setApprovals(new Map(users.map((user) => [user.id, user])));
        }}
      />
      {failure !== null && asking === null && <ChangeFailure failure={failure} />}
      <SavedAway changed={changed} users={query.data?.data} />
      <QueryState query={query}>
        {(data) => (
          <>
            <SettingsCard title={t('admin.users')}>
              {data.data.length === 0 ? (
                <Empty />
              ) : (
                <ul>
                  {data.data.map((user) => (
                    <AccountRow
                      key={user.id}
                      user={user}
                      busy={busy}
                      saved={user.id === changed}
                      self={user.id === session.user.id}
                      selectColumn={data.data.some(
                        (account) => account.admissionState === 'pending',
                      )}
                      selection={
                        user.admissionState === 'pending'
                          ? {
                              checked: approvals.has(user.id),
                              disabled:
                                busy ||
                                query.isFetching ||
                                (approvals.size >= SERVER_APPROVAL_BATCH_MAX &&
                                  !approvals.has(user.id)),
                              onChange: (checked): void => {
                                setApprovals((held) => {
                                  const next = new Map(held);
                                  if (checked) next.set(user.id, user);
                                  else next.delete(user.id);
                                  return next;
                                });
                              },
                            }
                          : null
                      }
                      onDetails={() => {
                        setSelected(user);
                      }}
                      onAsk={(action) => {
                        setAsking({
                          user,
                          action,
                          signInFirst: ASKS_RECENT_SIGN_IN.has(action) && signInAge() === 'old',
                        });
                      }}
                      onRestore={() => {
                        void change(user, 'restore');
                      }}
                      onPasswordLink={onPasswordLink}
                    />
                  ))}
                </ul>
              )}
            </SettingsCard>
            <Pagination
              pages={pages}
              nextCursor={data.nextCursor}
              busy={query.isFetching || busy}
            />
          </>
        )}
      </QueryState>
      <AccountQuestion
        asking={asking}
        endsOwn={endsOwn}
        busy={busy}
        failure={failure}
        onClose={() => {
          setAsking(null);
          setFailure(null);
        }}
        onConfirm={({ user, action }) => {
          void (endsOwn({ user, action }) ? leave() : change(user, action));
        }}
      />
      {selected !== null && (
        <UserDetail
          id={selected.id}
          onClose={() => {
            setSelected(null);
          }}
        />
      )}
    </>
  );
};
