/**
 * What the projects module tells the shell (D-250, D-364): the Overview, its front door; the items with no project — every
 * issue among them — and the address the issues screen had redirecting there; its door on the rail, its own sidebar and its
 * places in the palette. Data only — the screens are behind `load`, the sidebar behind its own, and nothing else imports them.
 */
import { PROJECTS_AUDIT_ACTIONS, PROJECTS_HISTORICAL_AUDIT_ACTIONS } from '@purlay/types';
import { defineModule, shortcut, type ModuleScreens } from '../../modules/manifest';
import { itemPath, projectPath } from '../../router/project-addresses';

const routes = {
  projectsOverview: '/w/:slug/projects',
  projectsNone: '/w/:slug/projects/none',
  projectsNew: '/w/:slug/projects/new',
  project: '/w/:slug/projects/p/:projectId',
  workItem: '/w/:slug/projects/i/:itemId',
  issuesRedirect: '/w/:slug/issues',
} as const;

/** The screens `no-project-screen.tsx` must export: one for each route above. */
export type ProjectsScreens = ModuleScreens<typeof routes>;

export const projects = defineModule({
  id: 'projects',
  load: () => import('./no-project-screen'),
  waiting: 'plain',
  routes,
  rail: [{ route: 'projectsOverview', glyph: 'projects', label: 'projects.title', door: true }],
  // Declared, drawn by the shell (D-376): the workspace level, and a project's own level with the pages that are built. A page
  // is added here in the release that builds it (Timeline, Calendar, saved views), never before.
  sidebar: {
    levels: {
      root: {
        sections: [
          {
            id: 'places',
            pages: [
              {
                id: 'overview',
                glyph: 'overview',
                label: 'projects.overview.title',
                route: 'projectsOverview',
                alsoOn: ['projectsNew'],
              },
              {
                id: 'none',
                glyph: 'tray',
                label: 'projects.none.title',
                route: 'projectsNone',
                counter: 'noProject',
              },
            ],
          },
          {
            id: 'projects',
            label: 'projects.title',
            fold: 'open',
            action: { route: 'projectsNew', glyph: 'plus', label: 'projects.newProject.title' },
            rows: true,
          },
          { id: 'archived', label: 'projects.sidebar.archived', fold: 'folded', rows: true },
        ],
      },
      contexts: [
        {
          id: 'project',
          route: 'project',
          param: 'projectId',
          back: 'projects.title',
          backLabel: 'nav.projects.backLabel',
          switcher: {
            label: 'nav.projects.switch',
            find: 'nav.projects.find',
            noMatch: 'nav.projects.noMatch',
          },
          sections: [
            {
              id: 'pages',
              pages: [
                { id: 'list', glyph: 'list', label: 'projects.view.list', route: 'project' },
                {
                  id: 'board',
                  glyph: 'board',
                  label: 'projects.view.board',
                  route: 'project',
                  search: 'view=board',
                },
              ],
            },
          ],
        },
      ],
    },
    source: () => import('./projects-sidebar'),
    // New item, beside the workspace's name (design §6.34): in the sidebar's own chunk.
    head: async (): Promise<{ readonly default: React.ComponentType }> => ({
      default: (await import('./projects-sidebar')).NewItemHead,
    }),
  },
  palette: [
    { route: 'projectsOverview', glyph: 'table', label: 'projects.overview.title' },
    { route: 'projectsNew', glyph: 'add', label: 'projects.newProject.title' },
    { route: 'projectsNone', glyph: 'task-list', label: 'projects.none.title' },
  ],
  // Each project by its name and New item on a project's screen: rows from the module's own data, in a chunk of their own.
  paletteSource: { load: () => import('./palette-source') },
  // The keys a project's List, Board and item panel answer, in a group of their own (Task 3.17).
  shortcuts: [
    shortcut('shortcuts.group.projects', 'shortcuts.projects.walk', () => [['↑'], ['↓']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.branch', () => [['←'], ['→']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.open', (k) => [[k.enter]]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.choose', () => [['Space']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.range', (k) => [[k.shift, 'Space']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.all', (k) => [[k.mod, 'A']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.status', () => [['1…9']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.assignMe', () => [['I']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.due', () => [['D']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.newItem', () => [['C']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.step', () => [['J'], ['K']]),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.reorder',
      (k) => [
        [k.alt, '↑'],
        [k.alt, '↓'],
      ],
      undefined,
      // Chat's next unread conversation everywhere else (addendum A5).
      'shortcuts.projects.reorderScope',
    ),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.close', (k) => [[k.escape]]),
  ],
  settings: [],
  auditActions: [...PROJECTS_AUDIT_ACTIONS, ...PROJECTS_HISTORICAL_AUDIT_ACTIONS],
  // A person at work on a project is not shown what changed in the product (its words are the changelog's English): the
  // notes wait for a chat screen (G0c UX-M5).
  quietReleaseNotes: true,
  notices: {
    work_item_assigned: {
      words: 'projects.items.notice.assigned',
      titled: 'projects.items.notice.assignedTitled',
      path: itemPath,
    },
    work_item_mentioned: {
      words: 'projects.items.notice.mentioned',
      titled: 'projects.items.notice.mentionedTitled',
      path: itemPath,
      mention: true,
    },
    work_item_commented: {
      words: 'projects.items.notice.commented',
      titled: 'projects.items.notice.commentedTitled',
      path: itemPath,
    },
    work_item_status_changed: {
      words: 'projects.items.notice.statusChanged',
      titled: 'projects.items.notice.statusChangedTitled',
      path: itemPath,
      // The server says which happened (`params.state`, D-372); an older one does not, and is said as either.
      byParam: {
        param: 'state',
        values: {
          done: {
            words: 'projects.items.notice.finished',
            titled: 'projects.items.notice.finishedTitled',
          },
          open: {
            words: 'projects.items.notice.reopened',
            titled: 'projects.items.notice.reopenedTitled',
          },
        },
      },
    },
    // D-373: the lead is told when somebody else moves the project's due date.
    project_due_changed: {
      words: 'projects.notice.dueChanged',
      titled: 'projects.notice.dueChangedTitled',
      path: projectPath,
    },
    // Plan G2: an item's last open blocker finished or went.
    work_item_unblocked: {
      words: 'projects.items.notice.unblocked',
      titled: 'projects.items.notice.unblockedTitled',
      path: itemPath,
    },
  },
});
