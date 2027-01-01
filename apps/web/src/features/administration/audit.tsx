import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Value } from '@sinclair/typebox/value';
import {
  ServerAuditAction,
  ServerAuditQuery,
  type AuditExportFormat,
  type ServerAuditEntry,
} from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Icon } from '../../components/icon';
import { Button, buttonStyle } from '../../ui/button';
import { Disclosure } from '../../ui/disclosure';
import { Select } from '../../ui/select';
import { TextField } from '../../ui/text-field';
import { SettingsCard } from '../settings/page';
import { useAdministrationClient } from './context';
import { Empty, Pagination, QueryState, usePages } from './parts';
import { AuditPersonPicker } from './audit-person-picker';
import { keys } from '../../data/keys';

/** The entries of a link that may be for a person with no account yet: they have no account to name. */
const LINK_ACTIONS: readonly string[] = [
  'server.person_link_mailed',
  'server.person_link_copied',
  'server.password_link_withdrawn',
] satisfies readonly ServerAuditAction[];

/** Whom and which workspace an entry is about, by name; one that is gone says so. The ids stand in the technical details. */
const AuditTarget = ({ entry }: { readonly entry: ServerAuditEntry }): React.JSX.Element | null => {
  const { t } = useI18n();
  const about: string[] = [];
  // An older server sends no names: nothing is said of what is not known.
  if (entry.targetUserId !== null && entry.targetUserName !== undefined)
    about.push(t('admin.audit.account', { name: entry.targetUserName ?? t('user.erased') }));
  if (entry.targetUserId === null && LINK_ACTIONS.includes(entry.action))
    about.push(t('admin.audit.newPerson'));
  if (typeof entry.targetWorkspaceName === 'string')
    about.push(
      t(
        entry.targetWorkspaceDeleted === true
          ? 'admin.audit.workspaceDeleted'
          : 'admin.audit.workspace',
        { name: entry.targetWorkspaceName },
      ),
    );
  return about.length === 0 ? null : (
    <>
      {about.map((line) => (
        <p key={line} className="min-w-0 text-body text-ink break-words">
          {line}
        </p>
      ))}
    </>
  );
};

export const Audit = (): React.JSX.Element => {
  const { t } = useI18n();
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [actorName, setActorName] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filter, setFilter] = useState<ServerAuditQuery>({});
  const [invalid, setInvalid] = useState(false);
  const actionName = (name: string): string => {
    const known = ServerAuditAction.anyOf.find((item) => item.const === name);
    return known === undefined ? name : t(`admin.audit.action.${known.const}`);
  };
  const submit = (): void => {
    const start = from === '' ? undefined : new Date(from);
    const end = to === '' ? undefined : new Date(to);
    if (
      (start !== undefined && !Number.isFinite(start.getTime())) ||
      (end !== undefined && !Number.isFinite(end.getTime()))
    ) {
      setInvalid(true);
      return;
    }
    const query: unknown = {
      ...(action === '' ? {} : { action }),
      ...(actor.trim() === '' ? {} : { actorUserId: actor.trim() }),
      ...(start === undefined ? {} : { from: start.toISOString() }),
      ...(end === undefined ? {} : { to: end.toISOString() }),
    };
    if (
      !Value.Check(ServerAuditQuery, query) ||
      (start !== undefined && end !== undefined && start > end)
    ) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setFilter(query);
  };
  return (
    <>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="flex min-w-0 flex-col gap-1 text-label text-ink max-narrow:w-full">
          {t('admin.action')}
          <Select
            className="max-narrow:w-full"
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
            }}
          >
            <option value="">{t('admin.all')}</option>
            {ServerAuditAction.anyOf.map((item) => (
              <option key={item.const} value={item.const}>
                {actionName(item.const)}
              </option>
            ))}
          </Select>
        </label>
        <div className="min-w-0 flex-1 max-narrow:w-full max-narrow:flex-auto">
          <AuditPersonPicker
            name={actorName}
            onChange={(user) => {
              setActor(user?.id ?? '');
              setActorName(user?.displayName ?? null);
            }}
          />
        </div>
        {/* Narrow, each field takes the row, as the action and the person do: two half-width dates read as a pair that is not one. */}
        <div className="max-narrow:w-full">
          <TextField
            label={t('admin.from')}
            type="datetime-local"
            className="max-narrow:w-full"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
        </div>
        <div className="max-narrow:w-full">
          <TextField
            label={t('admin.to')}
            type="datetime-local"
            className="max-narrow:w-full"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          />
        </div>
        <Button type="submit">{t('admin.find')}</Button>
      </form>
      {invalid && (
        <p role="alert" className="text-body text-danger-text">
          {t('admin.dateError')}
        </p>
      )}
      <AuditList
        key={JSON.stringify(filter)}
        filter={filter}
        actionName={actionName}
        chooseActor={(id, name) => {
          setActor(id);
          setActorName(name);
        }}
      />
    </>
  );
};
const AuditList = ({
  filter,
  actionName,
  chooseActor,
}: {
  readonly filter: ServerAuditQuery;
  readonly actionName: (action: string) => string;
  readonly chooseActor: (id: string, name: string) => void;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t, format } = useI18n();
  const pages = usePages();
  const download = (format: AuditExportFormat): string => {
    const params = new URLSearchParams({ format });
    for (const [key, value] of Object.entries(filter))
      if (key !== 'after' && key !== 'limit') params.set(key, String(value));
    return `/api/server/audit/export?${params.toString()}`;
  };
  const query = useQuery({
    queryKey: keys.serverAuditPage(filter, pages.after),
    queryFn: async ({ signal }) =>
      await client.audit(
        { ...filter, ...(pages.after === undefined ? {} : { after: pages.after }) },
        signal,
      ),
    retry: false,
  });
  return (
    <QueryState query={query}>
      {(data) => (
        <>
          <SettingsCard title={t('admin.audit')}>
            {/* The exports as the list's toolbar, ruled off from the entries they export. */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-hairline border-border-subtle px-6 py-3 max-narrow:px-4">
              <span className="text-label text-ink-muted">{t('admin.audit.download')}</span>
              <div className="flex flex-wrap gap-2">
                <a href={download('csv')} download className={buttonStyle('secondary')}>
                  <Icon name="download" size="sm" />
                  {t('admin.audit.csv')}
                </a>
                <a href={download('ndjson')} download className={buttonStyle('secondary')}>
                  <Icon name="download" size="sm" />
                  {t('admin.audit.ndjson')}
                </a>
              </div>
            </div>
            {data.data.length === 0 ? (
              <Empty />
            ) : (
              <ol>
                {data.data.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-col gap-1 not-last:border-b-hairline border-border-subtle px-6 py-4 max-narrow:px-4"
                  >
                    {/* What happened and when on one line, as a log reads; who did it under it. */}
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <p className="min-w-0 text-label text-ink break-words">
                        {actionName(entry.action)}
                      </p>
                      <time
                        className="shrink-0 text-caption text-ink-muted tabular-nums"
                        dateTime={entry.createdAt}
                      >
                        {format.absolute(entry.createdAt)}
                      </time>
                    </div>
                    <AuditTarget entry={entry} />
                    {/* Said as who did it: under the account it was done to, a bare name read as that account's. */}
                    <p className="flex min-w-0 flex-wrap items-baseline gap-x-1 text-body text-ink-muted">
                      <span>{t('admin.audit.actor')}</span>{' '}
                      {entry.actorUserId === null ? (
                        <span className="min-w-0 break-words">
                          {entry.actorName ?? t('admin.system')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="max-w-full cursor-pointer rounded-sm text-left text-accent-text break-words hover:underline"
                          onClick={() => {
                            if (entry.actorUserId !== null)
                              chooseActor(entry.actorUserId, entry.actorName ?? t('admin.system'));
                          }}
                        >
                          {entry.actorName ?? t('admin.system')}
                        </button>
                      )}
                    </p>
                    <Disclosure
                      className="text-caption text-ink-muted"
                      summary={t('admin.audit.details')}
                    >
                      <p className="font-mono break-all">{entry.actorUserId}</p>
                      {[entry.targetUserId, entry.targetWorkspaceId].map(
                        (target) =>
                          target !== null && (
                            <p key={target} className="text-caption text-ink-muted break-all">
                              {t('admin.target')}: {target}
                            </p>
                          ),
                      )}
                      {entry.targetModule !== null && (
                        <p className="font-mono text-caption text-ink-muted">
                          {entry.targetModule}
                        </p>
                      )}
                      {entry.note !== null && (
                        <p className="text-caption text-ink-muted break-words">{entry.note}</p>
                      )}
                    </Disclosure>
                  </li>
                ))}
              </ol>
            )}
          </SettingsCard>
          <Pagination pages={pages} nextCursor={data.nextCursor} busy={query.isFetching} />
        </>
      )}
    </QueryState>
  );
};
