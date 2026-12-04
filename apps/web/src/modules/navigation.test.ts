/**
 * The navigation registry's rules (D-376, D-379), as pure functions: exactly one place is current, a page or a row the module
 * handed up, and the arrows stop at the ends.
 */
import { describe, expect, test } from 'bun:test';
import {
  currentPageOf,
  foldsOf,
  isCurrentRow,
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
  { id: 'none', glyph: 'tray', label: 'projects.none.title', route: 'projectsNone' },
];

const DECLARATION: NavDeclaration = {
  root: {
    sections: [
      { id: 'places', pages: PAGES },
      { id: 'projects', label: 'projects.title', fold: 'open', rows: true },
      { id: 'archived', label: 'projects.sidebar.archived', fold: 'folded', rows: true },
    ],
  },
};

describe('exactly one current page', () => {
  test('a page is current on its route, whatever the query', () => {
    expect(currentPageOf(PAGES, { route: 'projectsNone', params: {}, search: '' })).toBe('none');
    expect(currentPageOf(PAGES, { route: 'projectsNone', params: {}, search: 'item=x' })).toBe(
      'none',
    );
  });

  test('a page stands for the routes it names (Overview while New project is open), and none is current elsewhere', () => {
    expect(currentPageOf(PAGES, { route: 'projectsNew', params: {}, search: '' })).toBe('overview');
    expect(currentPageOf(PAGES, { route: 'project', params: {}, search: '' })).toBeNull();
  });
});

describe('a row the module hands up is the current place on its own address', () => {
  const row = { route: 'project', params: { projectId: 'p1' } };
  const at = (route: string, projectId: string, search = ''): boolean =>
    isCurrentRow(row, { route, params: { slug: 'acme', projectId }, search });

  test('on its route with every one of its params, whatever the query: a view or an open item', () => {
    expect(at('project', 'p1')).toBe(true);
    expect(at('project', 'p1', 'view=board')).toBe(true);
    expect(at('project', 'p1', 'item=i1')).toBe(true);
    expect(at('project', 'p1', 'view=board&item=i1')).toBe(true);
  });

  test('not for another thing on the same route, nor on another route', () => {
    expect(at('project', 'p2')).toBe(false);
    expect(at('projectsOverview', 'p1')).toBe(false);
    expect(isCurrentRow(row, { route: 'project', params: { slug: 'acme' }, search: '' })).toBe(
      false,
    );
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
