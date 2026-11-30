/**
 * Projects' client, built when the module's chunk loads (D-250): its endpoints and the contract's schemas they decode with
 * are not in the first page. It is made from the `Http` the shell made, so it shares the shell's errors, the access
 * refusal's handling and the active workspace; a test's hand-written `Api` already holds its methods.
 */
import { createProjectsApi, type ProjectsApi } from '../../data/endpoints/projects';
import { useApiSource } from '../../data/api-provider';
import type { Http } from '../../data/http';

const built = new WeakMap<Http, ProjectsApi>();

/** One client per `Http`, so every screen of the module holds the same one. */
const clientOf = (http: Http): ProjectsApi => {
  const known = built.get(http);
  if (known !== undefined) return known;
  const made = createProjectsApi(http);
  built.set(http, made);
  return made;
};

export const useProjectsApi = (): ProjectsApi => {
  const source = useApiSource();
  return source.kind === 'given' ? source.api : clientOf(source.http);
};
