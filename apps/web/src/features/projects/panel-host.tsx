/** Where the item open beside a project's views is drawn: its panel, a chunk of its own, and the panel's shape until it is here. */
import { Suspense } from 'react';
import type { ProjectDetail } from '@purlay/types';
import { PanelWaiting, fieldRoomOf } from './parts/panel-waiting';
import { preloadable } from './parts/preloadable';
import type { OpenedItem } from './use-opened-item';
import type { ListDrag } from './views/manual-order';
import type { ProjectWork, WorkActions } from './views/project-views';

const { Component: ItemPanel, preload } = preloadable(() => import('./item-panel'));
export const preloadItemPanel = preload;

export const PanelHost = ({
  opened: { id, arrived, ask, close },
  work,
  actions,
  order,
  project,
}: {
  readonly opened: OpenedItem;
  /** None while the project's items are read: a panel the screen arrived with waits in its shape. */
  readonly work: ProjectWork | null;
  readonly actions: WorkActions;
  readonly order: ListDrag;
  /** Counts its fields, for the rows a waiting panel keeps (#2179). */
  readonly project: ProjectDetail | undefined;
}): React.JSX.Element | null => {
  const waiting = arrived ? <PanelWaiting onClose={close} fields={fieldRoomOf(project)} /> : null;
  if (id === null || work === null) return waiting;
  return (
    <Suspense fallback={waiting}>
      <ItemPanel
        key={id}
        itemId={id}
        slideIn={!arrived}
        work={work}
        actions={actions}
        onClose={close}
        order={order}
        ask={ask}
      />
    </Suspense>
  );
};
