/**
 * The reads a project is owed (D-514): told of it, the client reads after a random wait, so that the many who were told
 * together do not all ask together, and what is told of it meanwhile goes into that one read. While changes go on, the next
 * read waits until the pace has passed since the last, and the last change is always read. A tab out of sight reads when it
 * is seen.
 */
import { focusManager, type QueryClient } from '@tanstack/react-query';
import { heldProjects, projectChanged, type ProjectChange } from '../data/project-cache';

/** The longest a read waits, where the frame that owes it says no other. */
export const PROJECT_SPREAD_MS = 2_000;
/** The least between two reads of one project that frames ask for. */
export const PROJECT_PACE_MS = 5_000;

export interface ProjectReads {
  readonly owe: (workspaceId: string, projectId: string, what: ProjectChange) => void;
  /** As `owe`, for the frame that says it, spread as widely as the frame says where it says so. */
  readonly told: (frame: {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly what: ProjectChange;
    readonly readWithinMs?: number;
  }) => void;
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
  /** A project with a read waiting, or one so lately made that the next waits: `owed` is what that next one reads. */
  interface Paced {
    owed?: ProjectChange | undefined;
    // Absent only until its wait is scheduled, in the same call.
    cancel?: () => void;
  }
  const paced = new Map<string, Paced>();

  const owe = (
    workspaceId: string,
    projectId: string,
    what: ProjectChange,
    withinMs = PROJECT_SPREAD_MS,
  ): void => {
    const name = `${workspaceId}/${projectId}`;
    const already = paced.get(name);
    if (already !== undefined) {
      if (already.owed !== 'values') already.owed = what;
      return;
    }
    const entry: Paced = { owed: what };
    paced.set(name, entry);
    const read = (onReturn: boolean): void => {
      const owed = entry.owed;
      if (owed === undefined) return;
      entry.owed = undefined;
      projectChanged(client, workspaceId, projectId, owed, { onReturn });
      entry.cancel = schedule(() => {
        if (entry.owed === undefined) paced.delete(name);
        else whenSeen();
      }, PROJECT_PACE_MS);
    };
    const whenSeen = (): void => {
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
    };
    entry.cancel = schedule(whenSeen, Math.floor(random() * withinMs));
  };

  return {
    owe,
    told: ({ workspaceId, projectId, what, readWithinMs }): void => {
      owe(workspaceId, projectId, what, readWithinMs);
    },
    oweHeld: (): void => {
      for (const { workspaceId, projectId } of heldProjects(client))
        owe(workspaceId, projectId, 'values');
    },
    stop: (): void => {
      for (const { cancel } of paced.values()) cancel?.();
      paced.clear();
    },
  };
};
