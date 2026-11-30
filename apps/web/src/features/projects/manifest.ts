/**
 * What the projects module tells the shell (D-250, D-364): the items with no project — every issue among them — at one
 * route, the address the issues screen had redirecting there, one place on the rail and in the palette. Data only — the
 * screens are behind `load`, and nothing else imports them.
 */
import { PROJECTS_AUDIT_ACTIONS, PROJECTS_HISTORICAL_AUDIT_ACTIONS } from '@purlay/types';
import { defineModule, type ModuleScreens } from '../../modules/manifest';

const routes = {
  projectsNone: '/w/:slug/projects/none',
  issuesRedirect: '/w/:slug/issues',
} as const;

/** The screens `no-project-screen.tsx` must export: one for each route above. */
export type ProjectsScreens = ModuleScreens<typeof routes>;

export const projects = defineModule({
  id: 'projects',
  load: () => import('./no-project-screen'),
  waiting: 'plain',
  routes,
  rail: [{ route: 'projectsNone', glyph: 'projects', label: 'projects.title', door: true }],
  palette: [{ route: 'projectsNone', glyph: 'projects', label: 'projects.title' }],
  shortcuts: [],
  settings: [],
  auditActions: [...PROJECTS_AUDIT_ACTIONS, ...PROJECTS_HISTORICAL_AUDIT_ACTIONS],
  notices: {
    work_item_assigned: { words: 'projects.items.notice.assigned', path: 'projects/none' },
  },
});
