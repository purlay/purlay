/** A project's items in the view chosen, or what stands in its place: the view's shape, a failure, or that there is nothing to draw. */
import { Suspense } from 'react';
import type { ProjectDetail } from '@purlay/types';
import { RevealCreatedItem, type MadeItem } from './made-item';
import { EmptyProject, NothingFound } from './project-empty';
import { ProjectError, ViewSkeleton } from './project-states';
import { isWork } from './project-work';
import type { NewItems } from './use-new-items';
import type { OpenWork } from './use-project-work';
import type { ScreenWork } from './use-screen-work';
import { NO_FILTER, filterCountOf } from './views/filter-menu';
import { standardView, type ProjectViewProps, type WorkActions } from './views/project-views';
import { componentOf } from './views/view-chunks';

const NoItems = ({
  work: { project, noProject, rights },
  newItems: { kind, container, row, dialog },
}: {
  readonly work: OpenWork;
  readonly newItems: NewItems;
}): React.JSX.Element => (
  <EmptyProject
    name={project.name}
    noProject={noProject}
    editable={rights.edit}
    container={container}
    onNewItem={
      kind === undefined
        ? undefined
        : (): void => {
            dialog.open(kind.id);
          }
    }
    onAddContainer={row.open}
  />
);

export const ProjectView = ({
  screen: { itemsFailed, work, views, shown, narrowing },
  project,
  actions,
  newItems,
  madeItem,
}: {
  readonly screen: Pick<ScreenWork, 'itemsFailed' | 'work' | 'views' | 'shown' | 'narrowing'>;
  readonly project: ProjectDetail;
  readonly actions: WorkActions;
  readonly newItems: NewItems;
  readonly madeItem: MadeItem;
}): React.JSX.Element => {
  const { kind, state, change } = views;
  const { query, setQuery } = narrowing.search;
  const skeleton = <ViewSkeleton kind={kind} statuses={project.statuses} />;
  if (views.pending) return skeleton;
  if (itemsFailed !== null) return <ProjectError read={itemsFailed} />;
  // Read or failed: the screen draws its waiting shape until then.
  if (work === null) return skeleton;
  if (work.allItems.length === 0 && newItems.row.typeId === null)
    return <NoItems work={work} newItems={newItems} />;
  const { items } = work;
  // By its groups a List draws no stage, so a search that finds a stage's title alone leaves it nothing either (#1984).
  const drawsNone =
    kind === 'list' && shown.grouping !== null
      ? !items.some((each) => isWork(project, each))
      : items.length === 0;
  if (drawsNone && (query.trim() !== '' || filterCountOf(state) > 0))
    return (
      <NothingFound
        query={query}
        filter={state}
        onClearSearch={() => {
          setQuery('');
        }}
        onClearFilter={() => {
          change(NO_FILTER);
        }}
      />
    );
  const View = componentOf<ProjectViewProps>(standardView(kind));
  const { showItem } = actions;
  const landed = items.some((each) => each.id === madeItem.item?.id);
  return (
    <Suspense fallback={skeleton}>
      <View work={work} view={shown} actions={actions} items={items} label={project.name} />
      {landed && madeItem.item !== null && showItem !== undefined ? (
        <RevealCreatedItem item={madeItem.item} showItem={showItem} onShown={madeItem.shown} />
      ) : null}
    </Suspense>
  );
};
