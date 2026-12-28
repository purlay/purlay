// The trash of the projects module (D-508): an item put there, what is in it, and what brings it back or ends it.
import {
  DeletedWorkItem,
  EmptiedTrash,
  RestoredWorkItem,
  TrashedItem,
  TrashPage,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface TrashApi {
  /** Into the trash, under the deletion answered; `null` from a server older than the trash, which deletes for good. */
  readonly deleteWorkItem: (workspaceId: string, itemId: string) => Promise<DeletedWorkItem | null>;
  /** What was deleted from a project, or of the items in none (`null`), the last deleted first, a page after `before`. */
  readonly trash: (
    workspaceId: string,
    projectId: string | null,
    before: string | undefined,
    signal?: AbortSignal,
  ) => Promise<TrashPage>;
  /** The deletion that holds an item no other read finds. */
  readonly trashedItem: (
    workspaceId: string,
    itemId: string,
    signal?: AbortSignal,
  ) => Promise<TrashedItem>;
  readonly restoreFromTrash: (workspaceId: string, deletionId: string) => Promise<RestoredWorkItem>;
  /** Deletes for good; so does `emptyTrash`, all that was there up to the deletion `through`. */
  readonly purgeFromTrash: (workspaceId: string, deletionId: string) => Promise<void>;
  readonly emptyTrash: (
    workspaceId: string,
    projectId: string | null,
    through: string,
  ) => Promise<EmptiedTrash>;
}

/** A project's trash, or that of the items in none, which is where a deletion of either is named too. */
const trashAt = (workspaceId: string, projectId: string | null): string =>
  projectId === null
    ? `/api/workspaces/${at(workspaceId)}/trash`
    : `/api/workspaces/${at(workspaceId)}/projects/${at(projectId)}/trash`;

export const createTrashApi = (http: Http): TrashApi => ({
  deleteWorkItem: (workspaceId, itemId) =>
    http.requestMaybe(
      'DELETE',
      `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}`,
      DeletedWorkItem,
      options(),
    ),
  trash: (workspaceId, projectId, before, signal) =>
    http.request(
      'GET',
      trashAt(workspaceId, projectId),
      TrashPage,
      options({ query: before === undefined ? {} : { before } }, signal),
    ),
  trashedItem: (workspaceId, itemId, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}/trash`,
      TrashedItem,
      options({}, signal),
    ),
  restoreFromTrash: (workspaceId, deletionId) =>
    http.request(
      'POST',
      `${trashAt(workspaceId, null)}/${at(deletionId)}/restore`,
      RestoredWorkItem,
      options(),
    ),
  purgeFromTrash: (workspaceId, deletionId) =>
    http.send('DELETE', `${trashAt(workspaceId, null)}/${at(deletionId)}`, options()),
  emptyTrash: (workspaceId, projectId, through) =>
    http.request(
      'DELETE',
      trashAt(workspaceId, projectId),
      EmptiedTrash,
      options({ query: { through } }),
    ),
});
