/**
 * Projects' client, built when the module's chunk loads (D-250): its endpoints and the contract's schemas they decode with
 * are not in the first page. It is made from the `Http` the shell made, so it shares the shell's errors, the access
 * refusal's handling and the active workspace; a test's hand-written `Api` already holds its methods.
 *
 * A project is made in the language the person reads Purlay in: the client names it (`locale`), since the person's choice
 * lives in this browser (`i18n/locale.ts`) and the server would otherwise copy a template's words in its own guess.
 */
import { createProjectsApi, type ProjectsApi } from '../../data/endpoints/projects';
import { useApiSource } from '../../data/api-provider';
import type { Http } from '../../data/http';
import { useI18n } from '../../i18n/i18n-provider';
import type { Locale } from '../../i18n/types';
import { useWorkspace } from '../shell/workspace';

const built = new WeakMap<Http, ProjectsApi>();

/** One client per `Http`, so every screen of the module holds the same one. */
const clientOf = (http: Http): ProjectsApi => {
  const known = built.get(http);
  if (known !== undefined) return known;
  const made = createProjectsApi(http);
  built.set(http, made);
  return made;
};

const inLanguages = new WeakMap<ProjectsApi, Map<Locale, ProjectsApi>>();

/** The client with every project it makes named in `locale`, unless the caller named one: one per client and language. */
const inLanguage = (client: ProjectsApi, locale: Locale): ProjectsApi => {
  const byLocale = inLanguages.get(client) ?? new Map<Locale, ProjectsApi>();
  inLanguages.set(client, byLocale);
  const known = byLocale.get(locale);
  if (known !== undefined) return known;
  const made: ProjectsApi = {
    ...client,
    createProject: (workspaceId, input) => client.createProject(workspaceId, { locale, ...input }),
  };
  byLocale.set(locale, made);
  return made;
};

export const useProjectsApi = (): ProjectsApi => {
  const source = useApiSource();
  const { locale } = useI18n();
  const client = source.kind === 'given' ? source.api : clientOf(source.http);
  return inLanguage(client, locale);
};

/**
 * Whether the person may change what projects hold (design §6.7): a member makes and edits projects, items and comments; a
 * guest, even one let into projects, only sees them, and the server refuses their writes (`403`). Screens hide what would
 * be refused.
 */
export const useCanEditProjects = (): boolean => useWorkspace().access.kind !== 'guest';
