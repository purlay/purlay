/**
 * An item's own address (`/w/:slug/projects/i/:itemId`, design §6.10): asked for by its id, then sent on to where it is
 * shown — its project's screen with the item open in the panel, or the items with no project with it opened above them — the
 * address replaced, so Back does not return here. An item in the trash is said to be there, with Restore for whoever may; one
 * that cannot be read is not found, with the way to the overview.
 *
 * While it is read it draws the panel waiting, where the project's screen keeps it until its item lands, beside a project's
 * head (D-441). Nothing under the head: the views bar, the toolbar and the rows are the screen it is sent to, a project's or the
 * items with no project, not known until the item is read; they appear in that screen's waiting shape, under a head that stays,
 * rather than rows that would move. A failure is the error every Projects screen draws, in the page's own frame.
 *
 * A chunk of its own, loaded only by such an address.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { itemHref } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { PanelWaiting } from './parts/panel-waiting';
import { workButtonClasses } from './parts/work-button';
import { focusOnArrival } from '../../ui/ask-for-focus';
import { PageTitle } from '../../ui/page-head';
import { WorkPage } from './parts/work-page';
import { WorkError } from './parts/work-states';
import { ProjectHeadWaiting } from './project-head';
import { useProjectsApi } from './projects-api';
import { InTheTrash, useTrashedItem } from './trash/trashed-item';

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
  // A failure takes the focus the waiting panel held on a phone, so the keyboard starts on the page that says it (WCAG 2.4.3).
  const failedTitle = useRef<HTMLHeadingElement>(null);
  const gone = item.isError && failureKey(codeOf(item.error)) === 'failure.gone';
  const trashed = useTrashedItem(gone ? params.itemId : null);
  const failed = item.isError && trashed !== 'looking';
  useEffect(() => {
    if (failed) focusOnArrival(failedTitle.current);
  }, [failed]);
  const leave = useCallback((): void => {
    navigate(href('projectsOverview', { slug: workspace.slug }), { replace: true });
  }, [navigate, workspace.slug]);

  if (failed) {
    return (
      <WorkPage title={t('projects.opened.title')}>
        <PageTitle barred titleRef={failedTitle}>
          {t('projects.opened.title')}
        </PageTitle>
        {trashed !== null ? (
          <div className="mt-6">
            <InTheTrash trashed={trashed} />
          </div>
        ) : gone ? (
          <div className="mt-6 flex flex-col items-start gap-3">
            <p role="status" className="m-0 text-row text-ink-secondary">
              {t('projects.opened.gone')}
            </p>
            <Link
              to="projectsOverview"
              params={{ slug: workspace.slug }}
              className={workButtonClasses('secondary')}
            >
              {t('projects.work.backToOverview')}
            </Link>
          </div>
        ) : (
          <WorkError
            className="mt-6"
            title={t('projects.opened.error')}
            body={describe(item.error)}
            failure={item.error}
            retryLabel={t('common.retry')}
            onRetry={() => {
              void item.refetch();
            }}
          />
        )}
      </WorkPage>
    );
  }
  return (
    <WorkPage title={t('projects.title')} fill overlays={<PanelWaiting onClose={leave} />}>
      {/* The head every screen it may open on starts with; what stands under it is that screen's, drawn when it is known. */}
      <ProjectHeadWaiting />
    </WorkPage>
  );
};

export default ItemRoute;
