// A project's labels (D-439): made, renamed, given another tone, ordered and deleted. An item's own are part of the item.
import {
  ProjectLabel,
  ProjectLabels,
  type CreateProjectLabelRequest,
  type ReorderProjectLabelsRequest,
  type UpdateProjectLabelRequest,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ProjectLabelsApi {
  /**
   * A new label of the project, last in its order (D-439); the same id again answers the label it made, so a make sent twice
   * makes one.
   */
  readonly createLabel: (
    workspaceId: string,
    projectId: string,
    input: CreateProjectLabelRequest,
  ) => Promise<ProjectLabel>;
  /** Another name or tone, by the project's lead, an owner or an admin, as every change of a label but its make (D-439). */
  readonly updateLabel: (
    workspaceId: string,
    projectId: string,
    labelId: string,
    input: UpdateProjectLabelRequest,
  ) => Promise<ProjectLabel>;
  /** A label, taken off every item that wore it. */
  readonly deleteLabel: (workspaceId: string, projectId: string, labelId: string) => Promise<void>;
  /** Every label of the project in its new order; `409 LABELS_CHANGED` where they are not the labels as they stand. */
  readonly reorderLabels: (
    workspaceId: string,
    projectId: string,
    input: ReorderProjectLabelsRequest,
  ) => Promise<ProjectLabels>;
}

const labelsPath = (workspaceId: string, projectId: string): string =>
  `/api/workspaces/${at(workspaceId)}/projects/${at(projectId)}/labels`;

export const createLabelsApi = (http: Http): ProjectLabelsApi => ({
  createLabel: (workspaceId, projectId, input) =>
    http.request(
      'POST',
      labelsPath(workspaceId, projectId),
      ProjectLabel,
      options({ body: input }),
    ),
  updateLabel: (workspaceId, projectId, labelId, input) =>
    http.request(
      'PATCH',
      `${labelsPath(workspaceId, projectId)}/${at(labelId)}`,
      ProjectLabel,
      options({ body: input }),
    ),
  deleteLabel: (workspaceId, projectId, labelId) =>
    http.send('DELETE', `${labelsPath(workspaceId, projectId)}/${at(labelId)}`, options({})),
  reorderLabels: (workspaceId, projectId, input) =>
    http.request(
      'PUT',
      `${labelsPath(workspaceId, projectId)}/order`,
      ProjectLabels,
      options({ body: input }),
    ),
});
