/**
 * The reads a project is owed (D-514): told of it, the client reads after a random wait, so that the many who were told
 * together do not all ask together, and what is told of it meanwhile goes into that one read. A tab out of sight reads when
 * it is seen.
 */
import { focusManager, type QueryClient } from '@tanstack/react-query';
import { heldProjects, projectChanged, type ProjectChange } from '../data/project-cache';

/** The longest a read waits. */
export const PROJECT_SPREAD_MS = 2_000;

export interface ProjectReads {
  readonly owe: (workspaceId: string, projectId: string, what: ProjectChange) => void;
  /** Every project held, after a socket opens: `values`, for a delete may be among what was missed. */
  readonly oweHeld: () => void;
  /** Lets go of every read still owed. */
  readonly stop: () => void;
}

export const createProjectReads = ({
  client,
  schedule,
  random,
}: {
  readonly client: QueryClient;
  readonly schedule: (run: () => void, ms: number) => () => void;
  readonly random: () => number;
}): ProjectReads => {
  // `cancel` is absent only until its wait is scheduled, in the same call.
  const owed = new Map<string, { what: ProjectChange; cancel?: () => void }>();

  const owe = (workspaceId: string, projectId: string, what: ProjectChange): void => {
    const name = `${workspaceId}/${projectId}`;
    const already = owed.get(name);
    if (already !== undefined) {
      if (what === 'values') already.what = what;
      return;
    }
    const entry: { what: ProjectChange; cancel?: () => void } = { what };
    owed.set(name, entry);
    const read = (onReturn: boolean): void => {
      owed.delete(name);
      projectChanged(client, workspaceId, projectId, entry.what, { onReturn });
    };
    entry.cancel = schedule(
      () => {
        if (focusManager.isFocused()) {
          read(false);
          return;
        }
        const unsubscribe = focusManager.subscribe((seen) => {
          if (!seen) return;
          unsubscribe();
          read(true);
        });
        entry.cancel = unsubscribe;
      },
      Math.floor(random() * PROJECT_SPREAD_MS),
    );
  };

  return {
    owe,
    oweHeld: (): void => {
      for (const { workspaceId, projectId } of heldProjects(client))
        owe(workspaceId, projectId, 'values');
    },
    stop: (): void => {
      for (const { cancel } of owed.values()) cancel?.();
      owed.clear();
    },
  };
};
