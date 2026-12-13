/**
 * An item's own address (`/w/:slug/projects/i/:itemId`, design §6.10): asked for by its id, then sent on to where it is
 * shown — its project's screen with the item open in the panel, or the items with no project with it opened above them — the
 * address replaced, so Back does not return here. An item that cannot be read is not found, with the way to the overview.
 *
 * A chunk of its own, loaded only by such an address.
 */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { itemHref } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { ListHeader } from '../../ui/list-column';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { ErrorState } from '../../ui/states';
import { NavToggle } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';

const ItemRoute = ({
  params,
}: {
  readonly params: { readonly slug: string; readonly itemId: string };
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const item = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', params.itemId],
    queryFn: ({ signal }) => api.workItem(workspace.id, params.itemId, signal),
  });
  const found = item.data;
  useEffect(() => {
    if (found === undefined) return;
    navigate(
      found.projectId === null
        ? itemHref(workspace.slug, found.id)
        : `${href('project', { slug: workspace.slug, projectId: found.projectId })}?item=${encodeURIComponent(found.id)}`,
      { replace: true },
    );
  }, [found, navigate, workspace.slug]);

  if (item.isError) {
    const gone = failureKey(codeOf(item.error)) === 'failure.gone';
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ListHeader>
          <NavToggle />
          <h1 className="text-page-title max-phone:text-page-title-narrow text-ink">
            {t('projects.opened.title')}
          </h1>
        </ListHeader>
        <div className="flex flex-col items-start gap-3 px-6 py-6">
          {gone ? (
            <>
              <p role="status" className="text-body text-ink-muted">
                {t('projects.opened.gone')}
              </p>
              <Link
                to="projectsOverview"
                params={{ slug: workspace.slug }}
                className="text-label text-accent-text hover:underline"
              >
                {t('projects.work.backToOverview')}
              </Link>
            </>
          ) : (
            <ErrorState
              framed
              title={t('projects.opened.error')}
              body={describe(item.error)}
              retryLabel={t('common.retry')}
              onRetry={() => {
                void item.refetch();
              }}
            />
          )}
        </div>
      </div>
    );
  }
  return (
    <LoadingStatus label={t('projects.opened.loading')} className="flex flex-col gap-3 p-6">
      <Skeleton />
      <Skeleton />
    </LoadingStatus>
  );
};

export default ItemRoute;
