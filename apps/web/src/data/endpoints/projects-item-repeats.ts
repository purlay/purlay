// A project's items that repeat (D-521): one whole, what sets, changes and deletes it, and the repeat an item says it belongs to.
import {
  ItemRepeat,
  ItemRepeatRule,
  RepeatOfItem,
  WorkItem,
  type CreateItemRepeatRequest,
  type UpdateItemRepeatRequest,
} from '@purlay/types';
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { Http } from '../http';
import { at, options } from './request';

/** A rule of a later release: the contract asks a client to bear it, and to say only that the item repeats. */
const AnyRule = /* @__PURE__ */ Type.Object({ unit: /* @__PURE__ */ Type.String() });

/** The repeat an item belongs to, whatever its rule. */
const RepeatRead = /* @__PURE__ */ Type.Object({ ...RepeatOfItem.properties, rule: AnyRule });
export type RepeatRead = Static<typeof RepeatRead>;

/** An item with the repeat it belongs to; a rule nobody here knows never keeps the item from being read. */
export const ItemRead = /* @__PURE__ */ Type.Object({
  ...WorkItem.properties,
  repeat: /* @__PURE__ */ Type.Optional(RepeatRead),
});
export type ItemRead = Static<typeof ItemRead>;

/** The rule where this release knows it, whole; null for one of a later release. */
export const knownRule = (rule: RepeatRead['rule']): ItemRepeatRule | null =>
  Value.Check(ItemRepeatRule, rule) ? rule : null;

export interface ItemRepeatsApi {
  /** One whole, as it would be made now. */
  readonly itemRepeat: (
    workspaceId: string,
    projectId: string,
    repeatId: string,
    signal?: AbortSignal,
  ) => Promise<ItemRepeat>;
  /** An item repeats from today on; the same id again answers the one it made, as it is now. */
  readonly createItemRepeat: (
    workspaceId: string,
    projectId: string,
    input: CreateItemRepeatRequest,
  ) => Promise<ItemRepeat>;
  /** Another rhythm or last day, a pause or its end; refused where somebody changed it since it was read. */
  readonly updateItemRepeat: (
    workspaceId: string,
    projectId: string,
    repeatId: string,
    input: UpdateItemRepeatRequest,
  ) => Promise<ItemRepeat>;
  /** Nothing more is made; the items it made stay. */
  readonly deleteItemRepeat: (
    workspaceId: string,
    projectId: string,
    repeatId: string,
  ) => Promise<void>;
}

const listAt = (workspaceId: string, projectId: string): string =>
  `/api/workspaces/${at(workspaceId)}/projects/${at(projectId)}/item-repeats`;

const oneAt = (workspaceId: string, projectId: string, repeatId: string): string =>
  `${listAt(workspaceId, projectId)}/${at(repeatId)}`;

export const createItemRepeatsApi = (http: Http): ItemRepeatsApi => ({
  itemRepeat: (workspaceId, projectId, repeatId, signal) =>
    http.request('GET', oneAt(workspaceId, projectId, repeatId), ItemRepeat, options({}, signal)),
  createItemRepeat: (workspaceId, projectId, input) =>
    http.request('POST', listAt(workspaceId, projectId), ItemRepeat, options({ body: input })),
  updateItemRepeat: (workspaceId, projectId, repeatId, input) =>
    http.request(
      'PATCH',
      oneAt(workspaceId, projectId, repeatId),
      ItemRepeat,
      options({ body: input }),
    ),
  deleteItemRepeat: (workspaceId, projectId, repeatId) =>
    http.send('DELETE', oneAt(workspaceId, projectId, repeatId), options()),
});
