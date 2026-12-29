// A project's item templates (D-516): the list, one whole, what changes them, and the items one makes.
import {
  ItemTemplate,
  ItemTemplates,
  MadeFromItemTemplate,
  type CreateItemTemplateRequest,
  type ReorderItemTemplatesRequest,
  type UpdateItemTemplateRequest,
  type UseItemTemplateRequest,
} from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ItemTemplatesApi {
  /** The project's templates in its order, each by name and by how many items it makes. */
  readonly itemTemplates: (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) => Promise<ItemTemplates>;
  /** One whole, as a use of it would make it now. */
  readonly itemTemplate: (
    workspaceId: string,
    projectId: string,
    templateId: string,
    signal?: AbortSignal,
  ) => Promise<ItemTemplate>;
  /** A new one from an item; the same id again answers the one it made. */
  readonly createItemTemplate: (
    workspaceId: string,
    projectId: string,
    input: CreateItemTemplateRequest,
  ) => Promise<ItemTemplate>;
  readonly updateItemTemplate: (
    workspaceId: string,
    projectId: string,
    templateId: string,
    input: UpdateItemTemplateRequest,
  ) => Promise<ItemTemplate>;
  readonly deleteItemTemplate: (
    workspaceId: string,
    projectId: string,
    templateId: string,
  ) => Promise<void>;
  /** Every template of the project, each once, in its new order. */
  readonly reorderItemTemplates: (
    workspaceId: string,
    projectId: string,
    input: ReorderItemTemplatesRequest,
  ) => Promise<ItemTemplates>;
  /** Makes its items; the same item id again answers what it made, as it is now. */
  readonly makeFromItemTemplate: (
    workspaceId: string,
    projectId: string,
    templateId: string,
    input: UseItemTemplateRequest,
  ) => Promise<MadeFromItemTemplate>;
}

const listAt = (workspaceId: string, projectId: string): string =>
  `/api/workspaces/${at(workspaceId)}/projects/${at(projectId)}/item-templates`;

export const createItemTemplatesApi = (http: Http): ItemTemplatesApi => ({
  itemTemplates: (workspaceId, projectId, signal) =>
    http.request('GET', listAt(workspaceId, projectId), ItemTemplates, options({}, signal)),
  itemTemplate: (workspaceId, projectId, templateId, signal) =>
    http.request(
      'GET',
      `${listAt(workspaceId, projectId)}/${at(templateId)}`,
      ItemTemplate,
      options({}, signal),
    ),
  createItemTemplate: (workspaceId, projectId, input) =>
    http.request('POST', listAt(workspaceId, projectId), ItemTemplate, options({ body: input })),
  updateItemTemplate: (workspaceId, projectId, templateId, input) =>
    http.request(
      'PATCH',
      `${listAt(workspaceId, projectId)}/${at(templateId)}`,
      ItemTemplate,
      options({ body: input }),
    ),
  deleteItemTemplate: (workspaceId, projectId, templateId) =>
    http.send('DELETE', `${listAt(workspaceId, projectId)}/${at(templateId)}`, options()),
  reorderItemTemplates: (workspaceId, projectId, input) =>
    http.request(
      'PUT',
      `${listAt(workspaceId, projectId)}/order`,
      ItemTemplates,
      options({ body: input }),
    ),
  makeFromItemTemplate: (workspaceId, projectId, templateId, input) =>
    http.request(
      'POST',
      `${listAt(workspaceId, projectId)}/${at(templateId)}/items`,
      MadeFromItemTemplate,
      options({ body: input }),
    ),
});
