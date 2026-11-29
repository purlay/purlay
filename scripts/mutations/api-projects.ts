// Area api-projects: ids ascending; areas.ts says what belongs here.
import type { Mutation } from '../mutate';

export const API_PROJECTS: readonly Mutation[] = [
  {
    id: 'projects-declares-no-budget',
    why: 'the module says it needs no share of the database, so its requests can hold every connection and make chat’s sends queue (D-250 rule 7)',
    file: 'apps/api/src/features/projects/module.ts',
    find: 'budget: { poolShare: projectsBudget },',
    replace: "budget: { none: 'a mutant' },",
    tests: ['apps/api/src/module-budgets.test.ts'],
  },
  {
    id: 'projects-list-forgets-its-workspace-filter',
    why: 'a list shows a person who belongs to two workspaces the rows of the other one (D-21)',
    file: 'apps/api/src/features/projects/items.ts',
    find: "      .where('workspace_id', '=', context.workspaceId)\n",
    replace: '',
    tests: ['apps/api/src/features/projects/http/projects.integration.test.ts'],
  },
  {
    id: 'projects-route-skips-membership',
    why: 'the list answers a person who is not in the workspace, which tells a stranger the workspace exists (D-21)',
    file: 'apps/api/src/features/projects/http/handlers.ts',
    find: 'const context = await requireWorkspaceMembership(database, userId, workspaceId);\n  return await list',
    replace: 'const context = { workspaceId } as never;\n  void userId;\n  return await list',
    tests: ['apps/api/src/features/projects/http/projects.integration.test.ts'],
  },
];
