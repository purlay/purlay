/**
 * Fikirler's client (D-450), built when the place's chunk (or the rail's count) loads, from the `Http` the shell made, as the
 * projects module's own is (`projects-api.ts`): its endpoints and schemas stay out of the first page and out of the other
 * Projects screens. A test's hand-written `Api` already holds its methods.
 */
import { canDecideIdeas } from '@purlay/types';
import { useApiSource } from '../../../data/api-provider';
import { createIdeasApi, type IdeasApi } from '../../../data/endpoints/ideas';
import type { Http } from '../../../data/http';
import { useWorkspace } from '../../shell/workspace';

const built = new WeakMap<Http, IdeasApi>();

const clientOf = (http: Http): IdeasApi => {
  const known = built.get(http);
  if (known !== undefined) return known;
  const made = createIdeasApi(http);
  built.set(http, made);
  return made;
};

export const useIdeasApi = (): IdeasApi => {
  const source = useApiSource();
  return source.kind === 'given' ? source.api : clientOf(source.http);
};

/** A guest never sees Fikirler (D-450): no place, no read, and the address says so. */
export const useSeesIdeas = (): boolean => useWorkspace().access.kind !== 'guest';

/** Owners and admins decide, change a decision, reconsider and undo (D-450); the server refuses anyone else. */
export const useDecidesIdeas = (): boolean => {
  const { role, access } = useWorkspace();
  return access.kind !== 'guest' && canDecideIdeas(role);
};
