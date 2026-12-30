/**
 * What the projects module tells the shell (D-250, D-364): the Overview, its front door; the items with no project — every
 * issue among them — and the address the issues screen had redirecting there; its door on the rail, its own sidebar and its
 * places in the palette. Data only — the screens are behind `load`, the sidebar behind its own, and nothing else imports them.
 */
import { PROJECTS_AUDIT_ACTIONS, PROJECTS_HISTORICAL_AUDIT_ACTIONS } from '@purlay/types';
import { defineModule, shortcut, type ModuleScreens } from '../../modules/manifest';
import { ideaPath, itemPath, projectPath } from '../../router/project-addresses';

const routes = {
  projectsOverview: '/w/:slug/projects',
  projectsNone: '/w/:slug/projects/none',
  projectsMine: '/w/:slug/projects/mine',
  projectsIdeas: '/w/:slug/projects/ideas',
  projectsNew: '/w/:slug/projects/new',
  projectsNoneTrash: '/w/:slug/projects/none/trash',
  project: '/w/:slug/projects/p/:projectId',
  projectTrash: '/w/:slug/projects/p/:projectId/trash',
  workItem: '/w/:slug/projects/i/:itemId',
  issuesRedirect: '/w/:slug/issues',
} as const;

/** The screens `no-project-screen.tsx` must export: one for each route above. */
export type ProjectsScreens = ModuleScreens<typeof routes>;

export const projects = defineModule({
  id: 'projects',
  load: () => import('./no-project-screen'),
  routes,
  // The door, and its places under the rail's hairline while a Projects screen is open, in place of chat's (D-437, D-438):
  // the workspace's pages, and Search, which is the command palette ("Search ⌘K") and finds projects, work and messages. A
  // place is added in the release that builds its page (the workspace's Workload, portfolio timeline, My time), never before.
  rail: [
    { route: 'projectsOverview', glyph: 'projects', label: 'projects.title', door: true },
    {
      route: 'projectsOverview',
      glyph: 'overview',
      label: 'projects.overview.title',
      alsoOn: ['projectsNew'],
    },
    {
      route: 'projectsMine',
      glyph: 'person',
      label: 'projects.mine.title',
      counter: 'myWork',
      counterSpoken: 'projects.mine.navCount',
    },
    {
      route: 'projectsNone',
      alsoOn: ['projectsNoneTrash'],
      glyph: 'tray',
      label: 'projects.none.title',
      counter: 'noProject',
      counterSpoken: 'projects.none.navCount',
    },
    // Fikirler (D-451): never a guest's; its count is the deciders' alone (D-450), the others' summary answers 0.
    {
      route: 'projectsIdeas',
      glyph: 'idea',
      label: 'projects.ideas.title',
      counter: 'ideas',
      counterSpoken: 'projects.ideas.navCount',
      fullMembers: true,
    },
    { opens: 'palette', glyph: 'search', label: 'search.title' },
  ],
  // My work's and No project's counts, from the Overview's read, and Fikirler's from its summary, in a chunk of their own.
  railCounts: () => import('./rail-counts'),
  // Declared, drawn by the shell (D-376): the workspace's level, where each project is a row that is current on its own address.
  // Overview, My work and No project are the rail's places, not rows here (D-437, D-438). A project's views are the
  // screen's own bar, not the sidebar's (D-379).
  sidebar: {
    levels: {
      root: {
        sections: [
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
    { route: 'projectsMine', glyph: 'person', label: 'projects.mine.title' },
    { route: 'projectsNone', glyph: 'task-list', label: 'projects.none.title' },
    { route: 'projectsIdeas', glyph: 'idea', label: 'projects.ideas.title', fullMembers: true },
  ],
  // New idea from anywhere on a phone (D-450): chat's header and the drawer's head draw it; never a guest's, as Fikirler is not.
  phoneCreate: {
    label: 'projects.ideas.new',
    glyph: 'idea',
    fullMembers: true,
    load: () => import('./ideas/new-idea-anywhere'),
  },
  // Each project by its name and New item on a project's screen: rows from the module's own data, in a chunk of their own.
  paletteSource: { load: () => import('./palette-source') },
  // The keys a project's List, Board and item panel answer, in a group of their own (Task 3.17).
  shortcuts: [
    shortcut('shortcuts.group.projects', 'shortcuts.projects.walk', () => [['↑'], ['↓']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.branch', () => [['←'], ['→']]),
    // An item row's cells at a desk, and the jumps to the ends (D-446).
    shortcut('shortcuts.group.projects', 'shortcuts.projects.cells', () => [
      ['→'],
      ['←'],
      ['Home'],
      ['End'],
    ]),
    // ⌘↑ ⌘↓ too on a Mac, its own keys for the ends; elsewhere the Windows key's arrows are the system's.
    shortcut('shortcuts.group.projects', 'shortcuts.projects.jump', (k) => [
      [k.mod, 'Home'],
      [k.mod, 'End'],
      ...(k.mod === '⌘'
        ? [
            ['⌘', '↑'],
            ['⌘', '↓'],
          ]
        : []),
    ]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.open', (k) => [[k.enter], ['F2']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.choose', () => [['Space']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.range', (k) => [
      [k.shift, 'Space'],
      [k.shift, '↑'],
      [k.shift, '↓'],
    ]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.all', (k) => [[k.mod, 'A']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.undo', (k) => [[k.mod, 'Z']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.status', () => [['1…9']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.assignMe', () => [['I']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.due', () => [['D']]),
    // An item's fields (D-531), as `keys.ts` has their letters.
    shortcut('shortcuts.group.projects', 'shortcuts.projects.setStatus', () => [['W']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.setPriority', () => [['P']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.setAssignee', () => [['A']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.setLabels', () => [['L']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.setEstimate', () => [['G']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.newItem', () => [['C']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.step', () => [['J'], ['K']]),
    // Fikirler's keys follow the place (D-452): C captures an idea there, a digit is a score step on an idea's row. Opened in
    // Fikirler, the reference lists them first.
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.newIdea',
      () => [['C']],
      undefined,
      'shortcuts.projects.inIdeas',
      'projectsIdeas',
    ),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.score',
      () => [['1…9']],
      undefined,
      'shortcuts.projects.inIdeas',
      'projectsIdeas',
    ),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.decide',
      () => [['Y'], ['S'], ['H']],
      undefined,
      'shortcuts.projects.inIdeas',
      'projectsIdeas',
    ),
    // The review session's card takes its own keys (D-452); its letters and digits are single keys D-453 turns off, the
    // arrows and Enter are not.
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.reviewScore',
      () => [['1…9']],
      undefined,
      'shortcuts.projects.inReview',
    ),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.reviewDecide',
      () => [['Y'], ['S'], ['H']],
      undefined,
      'shortcuts.projects.inReview',
    ),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.reviewSave',
      (k) => [[k.enter]],
      undefined,
      'shortcuts.projects.inReview',
    ),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.reviewSkip',
      () => [['J'], ['→']],
      undefined,
      'shortcuts.projects.inReview',
    ),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.reviewBack',
      () => [['K'], ['←']],
      undefined,
      'shortcuts.projects.inReview',
    ),
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.reviewEnd',
      (k) => [[k.escape]],
      undefined,
      'shortcuts.projects.inReview',
    ),
    // Fikre dönüştür's F (D-460), in a chat message's open menu: Projects' key, so in its group, a single key D-453 turns off.
    shortcut(
      'shortcuts.group.projects',
      'shortcuts.projects.messageIdea',
      () => [['F']],
      undefined,
      'shortcuts.projects.inMessageMenu',
    ),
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
    // A focused List column head sorts (D-432), as a click and a Shift+click on it do.
    shortcut('shortcuts.group.projects', 'shortcuts.projects.sort', (k) => [[k.enter], ['Space']]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.sortAdd', (k) => [
      [k.shift, k.enter],
      [k.shift, 'Space'],
    ]),
    // A focused List column head's menu, and Width… from it (D-440).
    shortcut('shortcuts.group.projects', 'shortcuts.projects.columnMenu', (k) => [
      [k.shift, 'F10'],
      [k.alt, '↓'],
    ]),
    shortcut('shortcuts.group.projects', 'shortcuts.projects.columnWidth', (k) => [
      ['←'],
      ['→'],
      [k.shift, '←'],
      [k.shift, '→'],
    ]),
    // My work's Move to (D-386): a row's section, the person's own.
    shortcut('shortcuts.group.projects', 'shortcuts.projects.moveTo', () => [['M']]),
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
    // D-450 §14: an idea's decision, and its return from Sonra: the line opens the idea in Fikirler's panel.
    idea_decided: {
      words: 'projects.ideas.notice.decided',
      titled: 'projects.ideas.notice.decidedTitled',
      path: ideaPath,
      // The server says which decision (`params.decision`); an older one does not, and is said as a decision alone.
      byParam: {
        param: 'decision',
        values: {
          do: {
            words: 'projects.ideas.notice.decidedDo',
            titled: 'projects.ideas.notice.decidedDoTitled',
          },
          later: {
            words: 'projects.ideas.notice.decidedLater',
            titled: 'projects.ideas.notice.decidedLaterTitled',
          },
          no: {
            words: 'projects.ideas.notice.decidedNo',
            titled: 'projects.ideas.notice.decidedNoTitled',
          },
        },
      },
    },
    idea_returned: {
      words: 'projects.ideas.notice.returned',
      titled: 'projects.ideas.notice.returnedTitled',
      path: ideaPath,
      // A Sonra the author gave themselves, back on its day: a reminder to them, naming nobody.
      byParam: {
        param: 'reminder',
        values: {
          own: {
            unsigned: true,
            words: 'projects.ideas.notice.returnedOwn',
            titled: 'projects.ideas.notice.returnedOwnTitled',
          },
        },
      },
    },
    // D-450 §8: the work an idea became has shipped, told once to its author, voters and followers.
    idea_shipped: {
      words: 'projects.ideas.notice.shipped',
      titled: 'projects.ideas.notice.shippedTitled',
      path: ideaPath,
    },
    // D-521: an item that repeats was made on its day, by nobody, and is the person's.
    work_item_repeated: {
      unsigned: true,
      words: 'projects.items.notice.repeated',
      titled: 'projects.items.notice.repeatedTitled',
      path: itemPath,
    },
    // D-521: or it could not be made, said to whoever set it: why, where they can do something about it.
    item_repeat_refused: {
      unsigned: true,
      words: 'projects.items.notice.repeatRefused',
      titled: 'projects.items.notice.repeatRefusedTitled',
      more: 'projects.items.notice.repeatRefusedMore',
      path: projectPath,
      byParam: {
        param: 'reason',
        values: {
          PROJECT_ITEMS_LIMIT: {
            unsigned: true,
            words: 'projects.items.notice.repeatProjectFull',
            titled: 'projects.items.notice.repeatProjectFullTitled',
          },
          WORK_ITEMS_LIMIT: {
            unsigned: true,
            words: 'projects.items.notice.repeatWorkspaceFull',
            titled: 'projects.items.notice.repeatWorkspaceFullTitled',
          },
          WIP_LIMIT_REACHED: {
            unsigned: true,
            words: 'projects.items.notice.repeatStatusFull',
            titled: 'projects.items.notice.repeatStatusFullTitled',
          },
        },
      },
    },
    // D-522: the person's own reminder on an item, at the time they asked for.
    work_item_reminder: {
      unsigned: true,
      words: 'projects.items.notice.reminder',
      titled: 'projects.items.notice.reminderTitled',
      dated: 'projects.items.notice.reminderDated',
      glyph: 'reminder',
      path: itemPath,
    },
  },
  // D-450 §11.5, D-460: a chat message becomes an idea in two taps; the item, its lookup and its toast are a chunk of their own.
  messageAction: {
    label: 'projects.ideas.fromMessage.convert',
    glyph: 'idea',
    shortcut: 'F',
    fullMembers: true,
    publicChannelsOnly: true,
    load: () => import('./ideas/capture-from-message'),
  },
});
