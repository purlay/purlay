/**
 * The manifests, held against the things that read them (D-250, `docs/MODULES.md` §6): a manifest that names a
 * route the router does not know, puts another module's route on the rail, or lists a place in the palette that is
 * not its own is a test failing here, whichever module wrote it. The tests are over `MODULES`, so a module added
 * to the registry is held to them without a line of its own.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { en } from '../i18n/catalogue/en';
import { tr } from '../i18n/catalogue/tr';
import { matchRoute, moduleOf, spell, type RouteName } from '../router/routes';
import { sectionsFor } from '../features/settings/sections';
import { installDom } from '../testing/dom';
import { renderApp } from '../testing/render';
import { ShortcutList } from '../features/shortcuts/shortcuts-dialog';
import type {
  ModuleManifest,
  ModuleNotice,
  ModuleRail,
  ModuleSettingsPage,
  ModuleShortcut,
} from './manifest';
import {
  AUDIT_ACTIONS,
  CORE_AUDIT_ACTIONS,
  PROJECTS_NOTIFICATION_KINDS,
  REPORT_NOTIFICATION_KINDS,
} from '@purlay/types';
import {
  MODULES,
  auditActionsOf,
  messageActionsOf,
  hasNotices,
  noticesOf,
  phoneCreateOf,
  running,
  sidebarModule,
} from './registry';
import { NAV_GLYPHS } from '../components/drawn-glyphs';

installDom();

/** An address for a route, every param the client has given a value. */
const addressOf = (name: string): string =>
  spell(name as RouteName, {
    slug: 'x',
    channelId: 'x',
    section: 'x',
    projectId: 'x',
    itemId: 'x',
  });

const allIds = MODULES.map((module) => module.id);

describe('every module’s routes', () => {
  test('are known to the router, mean themselves, and are the module’s', () => {
    for (const module of MODULES) {
      expect(Object.keys(module.routes).length).toBeGreaterThan(0);
      for (const name of Object.keys(module.routes)) {
        expect(matchRoute(addressOf(name)).name as string).toBe(name);
        expect(moduleOf(name as RouteName)).toBe(module.id);
      }
    }
  });

  test('are one module’s each: no two manifests declare the same name', () => {
    const names = MODULES.flatMap((module) => Object.keys(module.routes));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('every module’s rail entries', () => {
  test('are for a route the module owns or the core does, never another module’s', () => {
    for (const module of MODULES) {
      for (const entry of module.rail) {
        // Search, where it opens the palette, has no route of its own (D-437).
        if (!('route' in entry)) continue;
        const route = entry.route as string;
        expect(matchRoute(addressOf(route)).name as string).toBe(route);
        expect([null, module.id as string | null]).toContain(moduleOf(route as RouteName));
      }
    }
  });
});

/** What makes a manifest's doors wrong: more than one, or one that opens another module's route. */
const doorProblems = (module: {
  readonly id: string;
  readonly rail: readonly ({ readonly route: string; readonly door?: true } | object)[];
}): string[] => {
  const doors = module.rail.filter(
    (entry): entry is { readonly route: string; readonly door: true } => 'door' in entry,
  );
  const problems = doors.length > 1 ? [`${module.id} has ${String(doors.length)} doors`] : [];
  for (const door of doors) {
    const owner = moduleOf(door.route as RouteName);
    if (owner !== null && owner !== module.id) {
      problems.push(`${module.id}'s door opens ${door.route}, a route of ${owner}`);
    }
  }
  return problems;
};

describe('every module’s product door (design §6.10)', () => {
  test('is one at most, and opens a route of its own module or the core’s front door', () => {
    for (const module of MODULES) expect(doorProblems(module)).toEqual([]);
    // Chat and Projects are products with a door each; a module made later may have none until it is one.
    for (const id of ['chat', 'projects']) {
      const module = MODULES.find((candidate) => candidate.id === id);
      expect(module?.rail.filter((entry) => 'door' in entry)).toHaveLength(1);
    }
  });

  test('the rule refuses two doors, and a door to another module’s screen', () => {
    expect(
      doorProblems({
        id: 'projects',
        rail: [
          { route: 'projectsNone', door: true },
          { route: 'issuesRedirect', door: true },
        ],
      }),
    ).toEqual(['projects has 2 doors']);
    expect(doorProblems({ id: 'projects', rail: [{ route: 'inbox', door: true }] })).toEqual([
      "projects's door opens inbox, a route of chat",
    ]);
  });
});

describe('a module’s rail (design §6.10)', () => {
  // The rule is the type's (`ModuleRail`): a rail with places and no door draws nothing, which only an end-to-end test saw once.
  test('is empty, or starts with its one door: the compiler refuses the rest', () => {
    const door = {
      route: 'projectsOverview',
      glyph: 'projects',
      label: 'projects.title',
      door: true,
    } as const;
    const place = { route: 'projectsMine', glyph: 'person', label: 'projects.mine.title' } as const;
    const none: ModuleRail = [];
    const doorOnly: ModuleRail = [door];
    const doorThenPlaces: ModuleRail = [
      door,
      place,
      { opens: 'palette', glyph: 'search', label: 'search.title' },
    ];
    // @ts-expect-error places and no door: the rail would draw nothing
    const noDoor: ModuleRail = [place];
    // @ts-expect-error a second door
    const twoDoors: ModuleRail = [door, door];
    // @ts-expect-error a door that is not first
    const lateDoor: ModuleRail = [place, door];
    expect([none, doorOnly, doorThenPlaces, noDoor, twoDoors, lateDoor]).toHaveLength(6);
  });
});

describe('every module’s palette places', () => {
  test('are the module’s own routes, so the module’s gate is the one that offers them', () => {
    for (const module of MODULES) {
      for (const place of module.palette) {
        expect(moduleOf(place.route)).toBe(module.id);
      }
    }
  });
});

describe('every module’s shortcut places', () => {
  test('are the module’s own routes, so a misspelt one cannot quietly stop leading its group', () => {
    for (const module of MODULES) {
      for (const row of module.shortcuts) {
        if (row.place !== undefined) expect(Object.keys(module.routes)).toContain(row.place);
      }
    }
  });
});

describe('where a module’s pages and keys sit', () => {
  test('a settings page is after the page its manifest names, and the page exists', () => {
    const ids = sectionsFor('owner', true, allIds).map((section) => section.id as string);
    for (const module of MODULES) {
      for (const page of module.settings as readonly ModuleSettingsPage[]) {
        expect(ids).toContain(page.id);
        if (page.after === undefined) continue;
        expect(ids).toContain(page.after);
        expect(ids.indexOf(page.id)).toBeGreaterThan(ids.indexOf(page.after));
      }
    }
  });

  test('a shortcut row is after the row its manifest names, in the group it names', async () => {
    const view = await renderApp(<ShortcutList mac={false} modules={allIds} />);
    const groups = [...view.container.querySelectorAll('section')].map((section) => ({
      title: section.querySelector('h3')?.textContent,
      rows: [...section.querySelectorAll('li')].map(
        (row) => row.querySelector('[data-shortcut-label]')?.textContent,
      ),
    }));
    for (const module of MODULES) {
      for (const row of module.shortcuts as readonly ModuleShortcut[]) {
        const group = groups.find((candidate) => candidate.title === en[row.group]);
        expect(group).toBeDefined();
        const at = group?.rows.indexOf(en[row.label]) ?? -1;
        expect(at).toBeGreaterThanOrEqual(0);
        if (row.after !== undefined) {
          expect(at).toBeGreaterThan(group?.rows.indexOf(en[row.after]) ?? Infinity);
        }
      }
    }
    // The core's own rows stay where they were, and chat's sit among them as its manifest says.
    expect(groups[0]?.rows.slice(0, 5)).toEqual([
      en['shortcuts.palette'],
      en['shortcuts.reference'],
      en['shortcuts.settings'],
      en['shortcuts.close'],
      en['shortcuts.channels'],
    ]);
  });
});

describe('the registry', () => {
  test('lists every module that has a manifest, so a manifest left out of it is a failing test', () => {
    const features = join(import.meta.dirname, '..', 'features');
    const withManifest = readdirSync(features).filter((folder) =>
      existsSync(join(features, folder, 'manifest.ts')),
    );
    expect(withManifest.sort()).toEqual([...allIds].sort());
  });
});

describe('the modules a server runs', () => {
  test('are the registry’s that its list names, in the registry’s order', () => {
    expect(running([]).map((module) => module.id)).toEqual([]);
    expect(running(['projects', 'chat', 'unknown']).map((module) => module.id)).toEqual([
      'chat',
      'projects',
    ]);
  });
});

describe('whose sidebar the column draws (design §6.10)', () => {
  test('a module’s screen draws its own where it has one; chat has none, so its lists stay', () => {
    expect(sidebarModule('projects', ['chat', 'projects'])?.id).toBe('projects');
    expect(sidebarModule('chat', ['chat', 'projects'])).toBeNull();
  });

  test('an address of a module the server does not run is drawn beside what it does run, never beside chat’s lists', () => {
    expect(sidebarModule('chat', ['projects'])?.id).toBe('projects');
    expect(sidebarModule('projects', ['chat'])).toBeNull();
    expect(sidebarModule('chat', [])).toBeNull();
  });

  test('a core screen draws chat’s lists where chat runs, else the sidebar of the first door’s module', () => {
    expect(sidebarModule(null, ['chat', 'projects'])).toBeNull();
    expect(sidebarModule(null, ['chat'])).toBeNull();
    expect(sidebarModule(null, ['projects'])?.id).toBe('projects');
    expect(sidebarModule(null, [])).toBeNull();
  });
});

describe('every module’s sidebar declaration (D-376)', () => {
  const declared = (MODULES as readonly ModuleManifest[]).flatMap((module) =>
    module.sidebar === undefined
      ? []
      : [
          {
            id: module.id,
            levels: module.sidebar.levels,
            routes: module.routes,
          },
        ],
  );

  test('Projects declares its sidebar; chat keeps its own lists', () => {
    expect(declared.map((module) => module.id)).toEqual(['projects']);
  });

  test('names only routes the module owns, with words in both languages and glyphs the shell draws', () => {
    for (const module of declared) {
      const { root } = module.levels;
      const routes = [
        ...root.sections.flatMap((section) =>
          section.action === undefined ? [] : [section.action.route],
        ),
      ];
      for (const route of routes) expect(Object.keys(module.routes)).toContain(route);
      const words = [
        ...root.sections.flatMap((section) => [section.label, section.action?.label]),
      ].filter((key) => key !== undefined);
      for (const key of words) {
        expect(en[key]).toBeDefined();
        expect(tr[key]).toBeDefined();
      }
      const glyphs = [
        ...root.sections.flatMap((section) =>
          section.action === undefined ? [] : [section.action.glyph],
        ),
      ];
      for (const glyph of glyphs) expect(Object.keys(NAV_GLYPHS)).toContain(glyph);
    }
  });

  test('its section ids are one each', () => {
    for (const module of declared) {
      const ids = module.levels.root.sections.map((section) => section.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('the audit actions a server offers to filter by (D-265)', () => {
  test('every action of the wire is the core’s or exactly one module’s, so a module that records one says so', () => {
    const owned: readonly string[] = [
      ...CORE_AUDIT_ACTIONS,
      ...MODULES.flatMap((module) => module.auditActions),
    ];
    expect([...owned].sort()).toEqual([...AUDIT_ACTIONS].sort());
    expect(new Set(owned).size).toBe(owned.length);
  });

  test('are the core’s and the running modules’, in the wire’s order', () => {
    expect(auditActionsOf(allIds)).toEqual(AUDIT_ACTIONS);
    const withoutProjects = auditActionsOf(['chat']);
    expect(withoutProjects).toContain('channel.created');
    expect(withoutProjects).not.toContain('work_item.created');
    const core = auditActionsOf([]);
    expect(core).toEqual(
      AUDIT_ACTIONS.filter((action) => CORE_AUDIT_ACTIONS.includes(action as never)),
    );
    expect(core).toContain('member.removed');
    expect(core).not.toContain('channel.created');
  });

  test('each has the words the filter and the line need, in English', () => {
    for (const action of AUDIT_ACTIONS) {
      expect(en[`audit.kind.${action}` as keyof typeof en]).toBeDefined();
    }
  });
});

describe('every module’s notices (D-286)', () => {
  test('open a place of the module’s own, in words both languages have', () => {
    for (const module of MODULES) {
      const notices: Readonly<Record<string, ModuleNotice>> = module.notices;
      for (const [kind, notice] of Object.entries(notices)) {
        const routes: readonly string[] = Object.values(module.routes);
        const place = notice.path('0199155c-8100-7b7f-8c11-2a4d3f9e1b80');
        // A route of the module's own, which may name the subject in its query, or a page of its own in Settings.
        const pages = module.settings.map((page) => `/w/:slug/settings/${page.id}`);
        expect([...routes, ...pages], `${kind} opens ${place}`).toContain(
          `/w/:slug/${place.split('?')[0] ?? ''}`,
        );
        // Its subject is named, but for a report's, whose list is one page of Settings (D-479).
        if (kind !== 'content_reported')
          expect(place, kind).toContain('0199155c-8100-7b7f-8c11-2a4d3f9e1b80');
        // What nobody did names nobody (D-521).
        if (notice.unsigned === true) expect(en[notice.words], kind).not.toContain('{name}');
        else expect(en[notice.words], kind).toContain('{name}');
        if (notice.titled !== undefined) {
          expect(en[notice.titled], kind).toContain('{title}');
          expect(tr[notice.titled], kind).toContain('{title}');
        }
      }
    }
  });

  test('are the kinds the server’s manifest declares for the module, and only where it runs', () => {
    const projects = MODULES.find((module) => module.id === 'projects');
    expect(Object.keys(projects?.notices ?? {})).toEqual(
      PROJECTS_NOTIFICATION_KINDS.map((kind) => kind.type),
    );
    expect(Object.keys(noticesOf(['chat']))).toEqual(
      REPORT_NOTIFICATION_KINDS.map((kind) => kind.type),
    );
    expect(Object.keys(noticesOf(['chat', 'projects']))).toEqual([
      'content_reported',
      'work_item_assigned',
      'work_item_mentioned',
      'work_item_commented',
      'work_item_status_changed',
      'project_due_changed',
      'work_item_unblocked',
      'idea_decided',
      'idea_returned',
      'idea_shipped',
      'work_item_repeated',
      'item_repeat_refused',
      'work_item_reminder',
    ]);
    expect(Object.keys(noticesOf([]))).toEqual([]);
  });

  test('offer their place to whom they are written to: a report’s only to those who run the workspace (D-479)', () => {
    for (const role of ['owner', 'admin'] as const) expect(hasNotices(['chat'], role)).toBe(true);
    expect(hasNotices(['chat'], 'member')).toBe(false);
    expect(hasNotices(['chat', 'projects'], 'member')).toBe(true);
    expect(hasNotices([], 'owner')).toBe(false);
  });
});

describe('what the modules add to a chat message’s menu (D-460)', () => {
  test('is offered where the module runs, and a guest is offered none kept for full members', () => {
    expect(messageActionsOf(['chat'], false, true)).toEqual([]);
    expect(
      messageActionsOf(['chat', 'projects'], false, true).map((entry) => entry.module),
    ).toEqual(['projects']);
    expect(messageActionsOf(['chat', 'projects'], true, true)).toEqual([]);
  });

  test('a private channel’s or a direct message’s message is offered none kept for public channels (the owner, 2026-12-22)', () => {
    expect(messageActionsOf(['chat', 'projects'], false, false)).toEqual([]);
  });

  test('names an item in both languages, with one letter for its key', () => {
    for (const { action } of messageActionsOf(['chat', 'projects'], false, true)) {
      expect(en[action.label]).toBeTruthy();
      expect(tr[action.label]).toBeTruthy();
      if (action.shortcut !== undefined) expect(action.shortcut).toMatch(/^[A-Z]$/);
    }
  });
});

describe('what the person can make from anywhere on a phone (D-450)', () => {
  test('is Projects’ New idea where Projects runs, and nothing for a guest or where it does not', () => {
    const create = phoneCreateOf(['chat', 'projects'], false);
    expect(create?.label).toBe('projects.ideas.new');
    expect(create?.glyph).toBe('idea');
    expect(phoneCreateOf(['chat'], false)).toBeNull();
    expect(phoneCreateOf(['chat', 'projects'], true)).toBeNull();
  });

  test('is named in both languages', () => {
    const create = phoneCreateOf(['projects'], false);
    expect(create).not.toBeNull();
    if (create === null) return;
    expect(en[create.label]).toBe('New idea');
    expect(tr[create.label]).toBe('Yeni fikir');
  });
});
