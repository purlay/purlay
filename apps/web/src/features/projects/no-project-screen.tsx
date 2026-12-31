/**
 * The projects module's screens (`manifest.ts`), and the work items with no project (D-364; every issue of D-254, which projects
 * absorbed, is one) among them: drawn as a project is (G0 M7), with its List, Board, panel and toolbar, over a project that is
 * not on the server (`no-project.ts`), so these items look and are worked on as every other item is. Its address stays
 * `projects/none`, and an item's notice still opens it there (`?item=`), or in its project when it is in one.
 *
 * This file is the module's chunk (`manifest.ts`): nothing the shell loads first imports it, and `budget:web` looks for
 * `PROJECTS_SCREEN` in the initial chunks.
 */
import { lazy, Suspense, useEffect } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { commentInSearch, itemHref, itemInSearch } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { IssuesRedirect } from './issues-redirect';
import { OverviewScreen } from './overview-screen';
import type { ProjectsScreens } from './manifest';
import { useProjectReadAhead } from './project-read-ahead';
import { SkeletonRows } from './parts/work-states';
import { WorkPage } from './parts/work-page';

// A project's screen, the items in no project drawn as one, an item's own address, the new project's dialog, My work and
// Fikirler: each a chunk of its own.
const ProjectScreen = lazy(() => import('./project-screen'));
const NoProjectWork = lazy(async () => ({
  default: (await import('./project-screen')).NoProjectWork,
}));
const ItemRoute = lazy(() => import('./item-route'));
const NewProjectDialog = lazy(() => import('./new-project-dialog'));
const MyWorkScreen = lazy(() => import('./my-work/my-work-screen'));
// Fikirler (D-451): a chunk of its own, as My work.
const IdeasScreen = lazy(() => import('./ideas/ideas-screen'));

// The trash (D-508): a chunk of its own, asked for only by its address.
const TrashScreen = lazy(() => import('./trash/trash-screen'));

/** What `budget:web` looks for in the initial chunks: this screen's code must never be among them. */
export const PROJECTS_SCREEN = 'screen-of-the-projects-module';

export const NoProjectScreen = (): React.JSX.Element => (
  <div data-screen={PROJECTS_SCREEN} className="flex min-h-0 flex-1 flex-col">
    <Suspense fallback={<Waiting />}>
      <NoProjectWork />
    </Suspense>
  </div>
);

/**
 * The Overview, or the item an old address opened over it (`?item=`, kept for bookmarks and for what was sent before): that goes on
 * to the item's own place with the comment it names, replaced so Back does not return to it. The place says what an item in the
 * trash, gone or out of reach is, as for every address of an item.
 */
const OverviewRoute = (): React.JSX.Element => {
  const { workspace } = useWorkspace();
  const { search, navigate } = useRoute();
  // On the Overview's items the item opens over the list, so that address stays (#2386).
  const itemId = new URLSearchParams(search).get('view') === 'items' ? null : itemInSearch(search);
  const place =
    itemId === null ? null : itemHref(workspace.slug, itemId, commentInSearch(search) ?? undefined);
  useEffect(() => {
    if (place !== null) navigate(place, { replace: true });
  }, [navigate, place]);
  return place === null ? <OverviewScreen /> : <Waiting />;
};

/** The Overview with the new project's dialog over it; closed, the address is the Overview's again. */
const NewProjectScreen = (): React.JSX.Element => {
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  return (
    <>
      <OverviewScreen />
      <Suspense fallback={null}>
        <NewProjectDialog
          onClose={() => {
            navigate(href('projectsOverview', { slug: workspace.slug }), { replace: true });
          }}
        />
      </Suspense>
    </>
  );
};

const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkPage title={t('projects.title')}>
      <SkeletonRows label={t('projects.work.loading')} />
    </WorkPage>
  );
};

/**
 * A project's screen, its reads asked for as soon as its route is drawn, while the screen's code is still on its way: it then
 * draws what the project is rather than a waiting shape that guesses it (D-447). A read that fails is asked again by the screen,
 * which says the failure, as after the sidebar's read ahead.
 */
const ProjectRoute = ({
  params,
}: {
  readonly params: { readonly slug: string; readonly projectId: string };
}): React.JSX.Element => {
  const readAhead = useProjectReadAhead();
  useEffect(() => {
    readAhead(params.projectId);
  }, [readAhead, params.projectId]);
  return (
    <Suspense fallback={<Waiting />}>
      {/* Keyed by the project, so another project's screen starts afresh; its item, view and sort change in place. */}
      <ProjectScreen key={params.projectId} params={params} />
    </Suspense>
  );
};

/** What the manifest's `load` reads: the screen of each of the module's routes. */
export const screens: ProjectsScreens = {
  projectsOverview: OverviewRoute,
  projectsNone: NoProjectScreen,
  projectsMine: () => (
    <div data-screen={PROJECTS_SCREEN} className="flex min-h-0 flex-1 flex-col">
      <Suspense fallback={<Waiting />}>
        <MyWorkScreen />
      </Suspense>
    </div>
  ),
  projectsIdeas: () => (
    <div data-screen={PROJECTS_SCREEN} className="flex min-h-0 flex-1 flex-col">
      <Suspense fallback={<Waiting />}>
        <IdeasScreen />
      </Suspense>
    </div>
  ),
  projectsNew: NewProjectScreen,
  project: ProjectRoute,
  projectsNoneTrash: () => (
    <Suspense fallback={<Waiting />}>
      <TrashScreen projectId={null} />
    </Suspense>
  ),
  projectTrash: ({ params }) => (
    <Suspense fallback={<Waiting />}>
      <TrashScreen key={params.projectId} projectId={params.projectId} />
    </Suspense>
  ),
  workItem: ({ params }) => (
    <Suspense fallback={<Waiting />}>
      <ItemRoute params={params} />
    </Suspense>
  ),
  issuesRedirect: IssuesRedirect,
};
