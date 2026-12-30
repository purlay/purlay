/**
 * What chat tells the shell (D-250, `docs/MODULES.md` §6): its routes, the places it puts on the rail and in the
 * palette, its keys and its settings pages. Data only — the screens are `chat.ts`, behind `load`.
 */
import { CHAT_AUDIT_ACTIONS } from '@purlay/types';
import { defineModule, shortcut, type ModuleScreens } from '../../modules/manifest';

const routes = {
  channel: '/w/:slug/c/:channelId',
  questions: '/w/:slug/questions',
  inbox: '/w/:slug/inbox',
  search: '/w/:slug/search',
  shared: '/w/:slug/shared',
  saved: '/w/:slug/saved',
  drafts: '/w/:slug/drafts',
  unreads: '/w/:slug/unreads',
  followed: '/w/:slug/followed',
} as const;

/** The screens `chat.ts` must export: one for each route above, so a route without a screen does not compile. */
export type ChatScreens = ModuleScreens<typeof routes>;

export const chat = defineModule({
  id: 'chat',
  load: () => import('./chat'),
  // The channel is where a person lands: the chunk is asked for before anything waits on it.
  preload: true,
  routes,
  conversations: ['channel'],
  rail: [
    // Chat's door: the workspace's front door, which opens the channel you were last in.
    { route: 'workspace', glyph: 'channels', label: 'rail.chat', door: true },
    // Under the hairline while chat is open, the approved design's four places in v0.14.0's order (D-438): the inbox,
    // search, the inbox's mentions and saved. Open questions, Shared and Drafts are rows at the top of chat's sidebar.
    { route: 'inbox', glyph: 'inbox', label: 'inbox.title' },
    { route: 'search', glyph: 'search', label: 'search.title' },
    {
      route: 'inbox',
      glyph: 'mention',
      label: 'inbox.category.mentions',
      search: 'category=mentions',
    },
    { route: 'saved', glyph: 'saved', label: 'saved.title' },
  ],
  palette: [
    { route: 'questions', glyph: 'open-question', label: 'questions.title' },
    { route: 'inbox', glyph: 'inbox', label: 'inbox.title' },
    { route: 'saved', glyph: 'saved', label: 'saved.title' },
    { route: 'drafts', glyph: 'edit', label: 'drafts.title' },
    { route: 'unreads', glyph: 'channels', label: 'unreads.title' },
    { route: 'followed', glyph: 'notifications', label: 'followed.title' },
    { route: 'shared', glyph: 'file', label: 'shared.title' },
    { route: 'search', glyph: 'search', label: 'search.title' },
  ],
  shortcuts: [
    shortcut(
      'shortcuts.group.navigation',
      'shortcuts.channels',
      (k) => [
        [k.alt, '↑'],
        [k.alt, '↓'],
      ],
      'shortcuts.close',
      // On a focused List or My work row of Projects the same keys move the row (addendum A5); on a focused List column head
      // Alt+↓ opens the head's menu (D-440).
      'shortcuts.channelsScope',
    ),
    shortcut(
      'shortcuts.group.navigation',
      'shortcuts.rowMenu',
      (k) => [[k.shift, 'F10']],
      'shortcuts.channels',
    ),
    shortcut(
      'shortcuts.group.navigation',
      'shortcuts.readAll',
      (k) => [[k.shift, k.escape]],
      'shortcuts.deepWork',
    ),
    shortcut('shortcuts.group.messages', 'shortcuts.move', () => [['↑'], ['↓']]),
    shortcut('shortcuts.group.messages', 'shortcuts.thread', () => [['T']]),
    shortcut('shortcuts.group.messages', 'shortcuts.reply', () => [['R']]),
    shortcut('shortcuts.group.messages', 'shortcuts.edit', () => [['E']]),
    shortcut('shortcuts.group.messages', 'shortcuts.messageMenu', (k) => [[k.shift, 'F10']]),
    shortcut('shortcuts.group.messages', 'shortcuts.resolve', (k) => [[k.mod, k.shift, 'R']]),
    shortcut('shortcuts.group.composer', 'shortcuts.send', (k) => [[k.enter]]),
    shortcut('shortcuts.group.composer', 'shortcuts.newline', (k) => [[k.shift, k.enter]]),
    shortcut('shortcuts.group.composer', 'shortcuts.codeSend', (k) => [[k.mod, k.enter]]),
    shortcut('shortcuts.group.composer', 'shortcuts.bold', (k) => [[k.mod, 'B']]),
    shortcut('shortcuts.group.composer', 'shortcuts.italic', (k) => [[k.mod, 'I']]),
    shortcut('shortcuts.group.composer', 'shortcuts.strike', (k) => [[k.mod, k.shift, 'X']]),
    shortcut('shortcuts.group.composer', 'shortcuts.inlineCode', (k) => [[k.mod, 'E']]),
    shortcut('shortcuts.group.composer', 'shortcuts.codeBlock', (k) => [
      [k.mod, k.alt, k.shift, 'C'],
    ]),
    shortcut('shortcuts.group.composer', 'shortcuts.link', (k) => [[k.mod, k.shift, 'U']]),
    shortcut('shortcuts.group.composer', 'shortcuts.bullets', (k) => [[k.mod, k.shift, '8']]),
    shortcut('shortcuts.group.composer', 'shortcuts.numbers', (k) => [[k.mod, k.shift, '7']]),
    shortcut('shortcuts.group.composer', 'shortcuts.quote', (k) => [[k.mod, k.shift, '9']]),
    shortcut('shortcuts.group.composer', 'shortcuts.editLast', () => [['↑']]),
    shortcut('shortcuts.group.composer', 'shortcuts.preview', (k) => [[k.mod, k.shift, 'P']]),
  ],
  // What can be done with the message in focus (D-536), from a chunk of its own.
  paletteSource: { load: () => import('./palette-source') },
  settings: [
    {
      id: 'notifications',
      load: async (): Promise<{ readonly default: React.ComponentType }> => ({
        default: (await import('../settings/pages/notifications')).NotificationsPage,
      }),
      group: 'account',
      glyph: 'notifications',
      for: 'everyone',
      after: 'preferences',
    },
    {
      id: 'blocked',
      load: async (): Promise<{ readonly default: React.ComponentType }> => ({
        default: (await import('./settings/blocked')).BlockedPage,
      }),
      group: 'account',
      glyph: 'unavailable',
      for: 'everyone',
      after: 'notifications',
    },
    {
      id: 'integrations',
      load: async (): Promise<{ readonly default: React.ComponentType }> => ({
        default: (await import('./settings/integrations')).IntegrationsPage,
      }),
      group: 'workspace',
      glyph: 'integration',
      for: 'admins',
      after: 'invitations',
    },
    {
      id: 'reports',
      load: async (): Promise<{ readonly default: React.ComponentType }> => ({
        default: (await import('./settings/reports')).ReportsPage,
      }),
      group: 'workspace',
      glyph: 'warning',
      for: 'admins',
      after: 'members',
    },
  ],
  administration: {
    id: 'reports',
    label: 'admin.reports',
    body: 'admin.reports.body',
    glyph: 'warning',
    load: async (): Promise<{ readonly default: React.ComponentType }> => ({
      default: (await import('./settings/server-reports')).ServerReports,
    }),
  },
  auditActions: CHAT_AUDIT_ACTIONS,
  // Chat's notifications are its own list in the inbox, bound to a message (D-250 §1). What it writes to the core's is that a
  // report waits (D-479): about no conversation of the reader's, and only for those who run the workspace.
  notices: {
    content_reported: {
      words: 'reports.notice.message',
      byParam: {
        param: 'about',
        values: { person: { words: 'reports.notice.person' } },
      },
      path: () => 'settings/reports',
      for: 'admins',
    },
  },
});
