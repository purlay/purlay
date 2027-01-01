import { describe, expect, test } from 'bun:test';
import { moduleOf, type RouteName } from './routes';

/** Every route and whose it is, spelt out so that a route that changes hands says so here. */
const OWNERS: Readonly<Record<RouteName, string | null>> = {
  signIn: null,
  signInEmail: null,
  signInReset: null,
  signInPassword: null,
  signInFirstPassword: null,
  signInAddress: null,
  signInNative: null,
  signUp: null,
  invite: null,
  mailStop: null,
  setup: null,
  setupVerify: null,
  home: null,
  account: null,
  workspaceAccess: null,
  serverHome: null,
  serverSection: null,
  serverWorkspace: null,
  workspace: null,
  channel: 'chat',
  questions: 'chat',
  inbox: 'chat',
  search: 'chat',
  shared: 'chat',
  saved: 'chat',
  drafts: 'chat',
  unreads: 'chat',
  followed: 'chat',
  projectsOverview: 'projects',
  projectsNone: 'projects',
  projectsNoneTrash: 'projects',
  projectsMine: 'projects',
  projectsIdeas: 'projects',
  projectsNew: 'projects',
  project: 'projects',
  projectTrash: 'projects',
  workItem: 'projects',
  issuesRedirect: 'projects',
  welcome: null,
  updates: null,
  settingsHome: null,
  settings: null,
  gallery: null,
};

describe('which module a route belongs to', () => {
  test('every route is the core’s or one module’s, as written down here', () => {
    const names = Object.keys(OWNERS) as RouteName[];
    expect(Object.fromEntries(names.map((name) => [name, moduleOf(name)]))).toEqual(OWNERS);
  });
});
