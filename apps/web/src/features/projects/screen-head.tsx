/** The head and the summary of a project's screen over the screen's own state, each drawn again only for what it says (D-369). */
import { useCallback, useRef } from 'react';
import type { ProjectDetail, SnapshotItem, WorkspaceMember } from '@purlay/types';
import { NoProjectHead } from './no-project-head';
import { SummaryStrip } from './parts/summary-strip';
import { ProjectHead } from './project-head';
import { NO_ITEMS } from './project-source';
import { useShowFinished } from './use-narrowing';
import type { ScreenWork } from './use-screen-work';

/** No members yet, one array for every render, so what is memoised over them is not drawn again for nothing. */
const NO_MEMBERS: readonly WorkspaceMember[] = [];

export const ScreenHead = ({
  project,
  screen: { noProject, held, tallies, people },
  onEdit,
  onTemplates,
  onRepeats,
}: {
  readonly project: ProjectDetail;
  readonly screen: Pick<ScreenWork, 'noProject' | 'held' | 'tallies' | 'people'>;
  /** The same function at every drawing. */
  readonly onEdit: () => void;
  readonly onTemplates: () => void;
  readonly onRepeats: () => void;
}): React.JSX.Element => {
  const { items = NO_ITEMS } = held;
  const latestItems = useRef(items);
  latestItems.current = items;
  const itemsNow = useCallback((): readonly SnapshotItem[] => latestItems.current, []);
  if (noProject) return <NoProjectHead items={items} />;
  return (
    <ProjectHead
      project={project}
      progress={tallies.progress}
      assigneeIds={tallies.assigneeIds}
      members={people.asMembers ?? NO_MEMBERS}
      onEdit={onEdit}
      onTemplates={onTemplates}
      onRepeats={onRepeats}
      itemsNow={itemsNow}
    />
  );
};

/** The project's figures under its toolbar; none for the items in no project, nor for a project with no items. */
export const ScreenSummary = ({
  screen: { noProject, work, tallies, today, views },
}: {
  readonly screen: Pick<ScreenWork, 'noProject' | 'work' | 'tallies' | 'today' | 'views'>;
}): React.JSX.Element | null => {
  const showFinished = useShowFinished(views);
  if (noProject || work === null || work.allItems.length === 0) return null;
  const { progress, overdueCount, currentStage } = tallies;
  return (
    <SummaryStrip
      project={work.project}
      items={work.allItems}
      today={today}
      done={progress.done}
      total={progress.total}
      overdue={overdueCount}
      currentStageId={currentStage?.id}
      board={views.kind === 'board'}
      hiddenFinished={views.state.filter.hideFinished === true ? progress.done : 0}
      onShowFinished={showFinished}
    />
  );
};
