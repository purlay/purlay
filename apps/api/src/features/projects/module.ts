/**
 * Projects, as a module (`MODULES.md` §11): its manifest and what it contributes to the places the core leaves open.
 * Its data is held whether or not it runs, as every bundled module's is (`composition.ts`).
 */
import type { WorkspacePurge } from '../../modules/workspaces/deletion-purge';
import { projectsBudget } from './budget';
import { projectsExport } from './export';
import { projectsFactConsumers } from './facts';
import { projectsRoutes } from './http/routes';
import { projectsPersonalExport } from './personal-export';
import { projectsWorkers } from './workers';

/** A purged workspace keeps its row as a tombstone and the cascade never fires, so the purge names the table. */
const projectsWorkspacePurge: WorkspacePurge = { before: [], after: [], tables: ['projects'] };

export const projectsModule = {
  manifest: {
    id: 'projects',
    requires: [],
    optional: [],
    degrades: {},
    provides: [],
    budget: { poolShare: projectsBudget },
    routes: ['/api/workspaces/:workspaceId/projects'],
    jobs: [],
    publishes: [],
    consumes: [],
  },
  workspacePurge: projectsWorkspacePurge,
  export: projectsExport,
  personalExport: projectsPersonalExport,
  routes: projectsRoutes,
  workers: projectsWorkers,
  factConsumers: projectsFactConsumers,
};
