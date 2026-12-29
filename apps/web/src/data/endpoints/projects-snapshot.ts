/** A project's snapshot and its fields alone (D-366, D-514): one gate and one projection behind both. */
import { ProjectFields, ProjectSnapshot } from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface SnapshotApi {
  /**
   * Every item of a project in the compact shape its views draw from (D-366): the browser keeps the answer and asks with its
   * `ETag`, so a project that did not change answers `304` and the kept one is used.
   */
  readonly projectSnapshot: (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) => Promise<ProjectSnapshot>;
  /** The snapshot's fields alone (D-514). */
  readonly projectFields: (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) => Promise<ProjectFields>;
}

export const createSnapshotApi = (http: Http): SnapshotApi => {
  const read = (workspaceId: string, projectId: string): string =>
    `/api/workspaces/${at(workspaceId)}/projects/${at(projectId)}`;
  return {
    projectSnapshot: (workspaceId, projectId, signal) =>
      http.request(
        'GET',
        `${read(workspaceId, projectId)}/items`,
        ProjectSnapshot,
        options({}, signal),
      ),
    projectFields: (workspaceId, projectId, signal) =>
      http.request(
        'GET',
        `${read(workspaceId, projectId)}/fields`,
        ProjectFields,
        options({}, signal),
      ),
  };
};
