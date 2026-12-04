/**
 * The navigation registry's rules (D-376), as pure functions: the route decides the level, exactly one page is current, the
 * arrows stop at the ends, and the switcher's find reads names the person's language's way.
 */
import { describe, expect, test } from 'bun:test';
import {
  currentPageOf,
  findOptions,
  foldsOf,
  placeOf,
  walk,
  type NavDeclaration,
  type NavPage,
} from './navigation';

const PAGES: readonly NavPage[] = [
  {
    id: 'overview',
    glyph: 'overview',
    label: 'projects.overview.title',
    route: 'projectsOverview',
    alsoOn: ['projectsNew'],
  },
  { id: 'list', glyph: 'list', label: 'projects.view.list', route: 'project' },
  {
    id: 'board',
    glyph: 'board',
    label: 'projects.view.board',
    route: 'project',
    search: 'view=board',
  },
];

const DECLARATION: NavDeclaration = {
  root: {
    sections: [
      { id: 'places', pages: PAGES.slice(0, 1) },
      { id: 'projects', label: 'projects.title', fold: 'open', rows: true },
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
      sections: [{ id: 'pages', pages: PAGES.slice(1) }],
    },
  ],
};

describe('the route decides the level', () => {
  test('an address under a context’s route opens that level for its param; any other, the root', () => {
    const place = placeOf(DECLARATION, {
      route: 'project',
      params: { slug: 'acme', projectId: 'p1' },
      search: '',
    });
    expect(place.level).toBe('context');
    expect(place.level === 'context' ? place.value : null).toBe('p1');
    expect(
      placeOf(DECLARATION, { route: 'projectsOverview', params: { slug: 'acme' }, search: '' }),
    ).toEqual({
      level: 'root',
    });
    // An item's own address is no project's level.
    expect(
      placeOf(DECLARATION, { route: 'workItem', params: { itemId: 'i1' }, search: '' }).level,
    ).toBe('root');
  });

  test('a context route without its param is the root, never an empty level', () => {
    expect(
      placeOf(DECLARATION, { route: 'project', params: { projectId: '' }, search: '' }).level,
    ).toBe('root');
  });
});

describe('exactly one current page', () => {
  test('Board with its query, List without one, and List keeps being current beside an open item', () => {
    const at = (search: string): string | null =>
      currentPageOf(PAGES, { route: 'project', params: {}, search });
    expect(at('view=board')).toBe('board');
    expect(at('view=board&item=x')).toBe('board');
    expect(at('')).toBe('list');
    expect(at('item=x')).toBe('list');
  });

  test('a page stands for the routes it names (Overview while New project is open), and none is current elsewhere', () => {
    expect(currentPageOf(PAGES, { route: 'projectsNew', params: {}, search: '' })).toBe('overview');
    expect(currentPageOf(PAGES, { route: 'projectsNone', params: {}, search: '' })).toBeNull();
  });
});

describe('the folds and the arrows', () => {
  test('folds start as declared', () => {
    expect([...foldsOf(DECLARATION)]).toEqual([
      ['projects', true],
      ['archived', false],
    ]);
  });

  test('up and down stop at the ends, Home and End jump, and an empty level has nowhere to go', () => {
    expect(walk('ArrowDown', 0, 3)).toBe(1);
    expect(walk('ArrowDown', 2, 3)).toBe(2);
    expect(walk('ArrowUp', 0, 3)).toBe(0);
    expect(walk('Home', 2, 3)).toBe(0);
    expect(walk('End', 0, 3)).toBe(2);
    expect(walk('ArrowDown', 0, 0)).toBe(-1);
  });
});

describe('the switcher’s find', () => {
  const OPTIONS = [
    { name: 'İzmir deposu', key: 'IZM' },
    { name: 'Işık bakımı', key: 'ISK' },
    { name: 'Çağrı merkezi', key: 'CGR' },
    { name: 'Website redesign', key: 'WEB' },
  ];
  const names = (query: string): readonly string[] =>
    findOptions(OPTIONS, query).map((each) => each.name);

  test('folds case, marks and the dotted and dotless i', () => {
    expect(names('izmir')).toEqual(['İzmir deposu']);
    expect(names('ISIK')).toEqual(['Işık bakımı']);
    expect(names('cagri')).toEqual(['Çağrı merkezi']);
  });

  test('every word typed must be in the name or the key; nothing typed keeps every option in order', () => {
    expect(names('web red')).toEqual(['Website redesign']);
    expect(names('cgr')).toEqual(['Çağrı merkezi']);
    expect(names('   ')).toEqual(OPTIONS.map((each) => each.name));
    expect(names('nothing like it')).toEqual([]);
  });
});
