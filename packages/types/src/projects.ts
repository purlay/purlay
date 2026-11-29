/** Projects (`MODULES.md` §11): a workspace's rows, each a title. */
import { Type, type Static } from '@sinclair/typebox';
import type { FactDeclaration } from './fact-declaration';
import { FromClient, Timestamp, Uuid } from './models';

/** The longest title: one line, as a list shows it. */
export const PROJECTS_TITLE_MAX = 200;

export const ProjectsItem = Type.Object({ id: Uuid, title: Type.String(), createdAt: Timestamp });
export type ProjectsItem = Static<typeof ProjectsItem>;

/** `GET /api/workspaces/:workspaceId/projects` — newest first. */
export const ProjectsItemList = Type.Array(ProjectsItem);

/** `POST /api/workspaces/:workspaceId/projects` — a new row. */
export const CreateProjectsItemRequest = FromClient({
  title: Type.String({ minLength: 1, maxLength: PROJECTS_TITLE_MAX, format: 'name' }),
});
export type CreateProjectsItemRequest = Static<typeof CreateProjectsItemRequest>;

/**
 * The facts projects publishes (`docs/MODULE-GUIDE.md` §5), joined to `FACTS` in `facts.ts` already. Declare each with
 * `defineFact` from `./fact-declaration`: `./facts` imports this file, so a value imported from it here is a cycle. A fact that
 * later gains a required field takes a `shape` and a `reads` for the one before it (§5, "Evolving a fact").
 */
export const PROJECTS_FACTS: readonly FactDeclaration[] = [];
