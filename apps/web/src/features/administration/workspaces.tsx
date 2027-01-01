import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ServerWorkspace, ServerWorkspacesQuery } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Link, useRoute } from '../../router/router-provider';
import { href } from '../../router/routes';
import { Button, buttonStyle } from '../../ui/button';
import { Select } from '../../ui/select';
import { GlyphEmptyState } from '../../ui/states';
import { TextField } from '../../ui/text-field';
import { SettingsCard } from '../settings/page';
import { useAdministrationClient } from './context';
import { CreateWorkspaceDialog } from './create-workspace-dialog';
import { Empty, Facts, Pagination, QueryState, usePages } from './parts';
import { SectionPage } from './section-page';
import { WorkspaceStatus } from './workspace-status';
import { keys } from '../../data/keys';

/** The console's list of workspaces, from which one is managed and a new one is made for somebody (D-567). */
export const WorkspacesSection = (): React.JSX.Element => {
  const { t } = useI18n();
  const { navigate } = useRoute();
  const [making, setMaking] = useState(false);
  return (
    <SectionPage
      label="admin.workspaces"
      body="admin.workspaces.body"
      action={
        <Button
          variant="primary"
          onClick={() => {
            setMaking(true);
          }}
        >
          {t('admin.workspace.create')}
        </Button>
      }
    >
      <Workspaces />
      {making && (
        <CreateWorkspaceDialog
          onClose={() => {
            setMaking(false);
          }}
          onMade={(workspace) => {
            navigate(href('serverWorkspace', { workspaceId: workspace.id }));
          }}
        />
      )}
    </SectionPage>
  );
};

export const Workspaces = ({
  dataOnly = false,
}: {
  readonly dataOnly?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<ServerWorkspacesQuery['status']>();
  const [filter, setFilter] = useState<ServerWorkspacesQuery>({});
  return (
    <>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter({ q: q.trim(), ...(status === undefined ? {} : { status }) });
        }}
      >
        <div className="min-w-0 flex-1 max-narrow:basis-full">
          <TextField
            label={t('admin.workspaceSearch')}
            value={q}
            maxLength={100}
            onChange={(event) => {
              setQ(event.target.value);
            }}
          />
        </div>
        <label className="flex flex-col gap-1 text-label text-ink">
          {t('admin.status')}
          <Select
            value={status ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              if (value === '' || value === 'active' || value === 'deleted' || value === 'full')
                setStatus(value || undefined);
            }}
          >
            <option value="">{t('admin.all')}</option>
            <option value="active">{t('admin.active')}</option>
            <option value="deleted">{t('admin.deleted')}</option>
            <option value="full">{t('admin.full')}</option>
          </Select>
        </label>
        <Button type="submit">{t('admin.find')}</Button>
      </form>
      <WorkspaceList key={JSON.stringify(filter)} filter={filter} dataOnly={dataOnly} />
    </>
  );
};
const WorkspaceList = ({
  filter,
  dataOnly,
}: {
  readonly filter: ServerWorkspacesQuery;
  readonly dataOnly: boolean;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t } = useI18n();
  const pages = usePages();
  const query = useQuery({
    queryKey: keys.serverWorkspaces(filter, pages.after),
    queryFn: async ({ signal }) =>
      await client.workspaces(
        { ...filter, ...(pages.after === undefined ? {} : { after: pages.after }) },
        signal,
      ),
    retry: false,
  });
  const unfiltered = (filter.q ?? '') === '' && filter.status === undefined;
  return (
    <QueryState query={query}>
      {(data) => (
        <>
          {data.data.length === 0 ? (
            unfiltered && !dataOnly && pages.after === undefined ? (
              <div role="status">
                <GlyphEmptyState
                  glyph="groups"
                  tone="accent"
                  title={t('admin.workspace.none')}
                  body={t('admin.workspace.none.body')}
                />
              </div>
            ) : (
              // In a card, as the other lists' empty states are: a bare one floats on the page's ground.
              <SettingsCard>
                <Empty />
              </SettingsCard>
            )
          ) : dataOnly ? (
            data.data.map((workspace) => <Usage key={workspace.id} workspace={workspace} />)
          ) : (
            <SettingsCard>
              <ul>
                {data.data.map((workspace) => (
                  <Row key={workspace.id} workspace={workspace} />
                ))}
              </ul>
            </SettingsCard>
          )}
          <Pagination pages={pages} nextCursor={data.nextCursor} busy={query.isFetching} />
        </>
      )}
    </QueryState>
  );
};

const Row = ({ workspace }: { readonly workspace: ServerWorkspace }): React.JSX.Element => {
  const { t, format } = useI18n();
  const owners = workspace.owners
    .map((owner) =>
      owner.suspended ? t('admin.ownerSuspended', { name: owner.displayName }) : owner.displayName,
    )
    .join(', ');
  const unnamed = workspace.ownerCount - workspace.owners.length;
  return (
    <li className="flex items-start justify-between gap-6 not-first:border-t-hairline border-border-subtle px-6 py-5 max-narrow:flex-col max-narrow:gap-3 max-narrow:px-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 text-heading text-ink wrap-anywhere">{workspace.name}</h2>
          <WorkspaceStatus workspace={workspace} />
        </div>
        <p className="text-label font-normal text-ink-muted tabular-nums wrap-anywhere">
          {t('admin.workspace.summary', {
            slug: workspace.slug,
            count: workspace.memberCount,
            used: format.bytes(Number(workspace.usedBytes)),
            quota: format.bytes(Number(workspace.quotaBytes)),
          })}
          <span className="block">
            {t('admin.workspace.ownedBy', {
              names: unnamed > 0 ? `${owners} +${String(unnamed)}` : owners || t('admin.none'),
            })}
          </span>
        </p>
      </div>
      <Link
        to="serverWorkspace"
        params={{ workspaceId: workspace.id }}
        aria-label={t('admin.workspace.manageNamed', { name: workspace.name })}
        className={buttonStyle('secondary')}
      >
        {t('admin.workspace.manage')}
      </Link>
    </li>
  );
};

/** The storage view: what each workspace takes up and how long it keeps history. */
const Usage = ({ workspace }: { readonly workspace: ServerWorkspace }): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <SettingsCard title={workspace.name} description={`/${workspace.slug}`}>
      <Facts
        items={[
          [
            t('admin.status'),
            workspace.deletedAt !== null ? t('admin.deleted') : t('admin.active'),
          ],
          [
            t('admin.used'),
            <span title={`${workspace.usedBytes} B`}>
              {format.bytes(Number(workspace.usedBytes))}
            </span>,
          ],
          [
            t('admin.quota'),
            <span title={`${workspace.quotaBytes} B`}>
              {format.bytes(Number(workspace.quotaBytes))}
            </span>,
          ],
          [
            t('admin.retention'),
            workspace.retentionDays === null
              ? t('admin.forever')
              : t('admin.days', { count: workspace.retentionDays }),
          ],
        ]}
      />
    </SettingsCard>
  );
};
