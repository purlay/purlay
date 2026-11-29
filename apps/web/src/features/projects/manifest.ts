/**
 * What projects tells the shell (D-250, `docs/MODULES.md` §6): one route and one place on the rail and in the palette. Data
 * only — the screen is `projects-screen.tsx`, behind `load`, and nothing else imports it.
 */
import { defineModule, type ModuleScreens } from '../../modules/manifest';

const routes = { projects: '/w/:slug/projects' } as const;

/** The screens `projects-screen.tsx` must export: one for each route above. */
export type ProjectsScreens = ModuleScreens<typeof routes>;

export const projects = defineModule({
  id: 'projects',
  load: () => import('./projects-screen'),
  waiting: 'plain',
  routes,
  rail: [{ route: 'projects', glyph: 'bullet-list', label: 'projects.title' }],
  palette: [{ route: 'projects', glyph: 'bullet-list', label: 'projects.title' }],
  shortcuts: [],
  settings: [],
  auditActions: [],
  notices: {},
});
