/**
 * The dialogs over a project's screen: Finish anyway, New item and Edit project. Drawn among the page's overlays, outside what
 * scrolls, with what is open kept by the screen.
 */
import { lazy, Suspense, useMemo, useState } from 'react';
import { itemKeyOf, type ProjectDetail } from '@purlay/types';
import { FinishAnywayDialog } from './finish-anyway-dialog';
import type { NewItems } from './use-new-items';
import type { OpenWork } from './use-project-work';
import type { ScreenWork } from './use-screen-work';
import type { BlockedRefusal, WorkActions } from './views/project-views';

const EditProjectDialog = lazy(() => import('./edit-project-dialog'));
const NewItemDialog = lazy(() => import('./new-item-dialog'));

/** The item whose refused finish Finish anyway is open for (G2 design §3.4). */
interface RefusedFinish {
  readonly itemId: string;
  readonly refusal: BlockedRefusal;
}

export interface OpenDialogs {
  readonly refused: RefusedFinish | null;
  readonly editing: boolean;
  readonly finishAnyway: WorkActions['finishAnyway'];
  readonly closeFinishAnyway: () => void;
  readonly edit: () => void;
  readonly closeEdit: () => void;
}

/** Which of them are open, and what opens and closes each: the same functions at every drawing. */
export const useOpenDialogs = (): OpenDialogs => {
  const [refused, setRefused] = useState<RefusedFinish | null>(null);
  const [editing, setEditing] = useState(false);
  const ways = useMemo(
    () => ({
      finishAnyway: (itemId: string, refusal: BlockedRefusal): void => {
        setRefused({ itemId, refusal });
      },
      closeFinishAnyway: (): void => {
        setRefused(null);
      },
      edit: (): void => {
        setEditing(true);
      },
      closeEdit: (): void => {
        setEditing(false);
      },
    }),
    [],
  );
  return { refused, editing, ...ways };
};

const FinishAnyway = ({
  refused: { itemId, refusal },
  work,
  actions,
  onClose,
}: {
  readonly refused: RefusedFinish;
  readonly work: OpenWork;
  readonly actions: WorkActions;
  readonly onClose: () => void;
}): React.JSX.Element | null => {
  const item = work.allItems.find((each) => each.id === itemId);
  if (item === undefined) return null;
  return (
    <FinishAnywayDialog
      item={item}
      itemKey={itemKeyOf(work.project.key, item.number)}
      refusal={refusal}
      changes={work.changes}
      onDone={() => {
        actions.dismissNote(item.id);
      }}
      onClose={onClose}
      returnFocus={() => {
        actions.focusItem.current?.(item.id);
      }}
    />
  );
};

export const ProjectDialogs = ({
  project,
  screen: { noProject, work },
  dialogs,
  newItem,
  actions,
}: {
  readonly project: ProjectDetail;
  readonly screen: Pick<ScreenWork, 'noProject' | 'work'>;
  readonly dialogs: OpenDialogs;
  readonly newItem: NewItems['dialog'];
  readonly actions: WorkActions;
}): React.JSX.Element => (
  <>
    {dialogs.refused !== null && work !== null && (
      <FinishAnyway
        refused={dialogs.refused}
        work={work}
        actions={actions}
        onClose={dialogs.closeFinishAnyway}
      />
    )}
    {newItem.typeId !== null && (
      <Suspense fallback={null}>
        <NewItemDialog
          projectId={noProject ? '' : project.id}
          typeId={newItem.typeId}
          onClose={newItem.close}
        />
      </Suspense>
    )}
    {dialogs.editing && (
      <Suspense fallback={null}>
        <EditProjectDialog project={project} onClose={dialogs.closeEdit} />
      </Suspense>
    )}
  </>
);
