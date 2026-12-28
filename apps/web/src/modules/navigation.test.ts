/**
 * The navigation registry's rules (D-376, D-379), as pure functions: a row the module handed up is current on its own
 * address, and the arrows stop at the ends.
 */
import { describe, expect, test } from 'bun:test';
import { foldsOf, isCurrentRow, walk, type NavDeclaration } from './navigation';

const DECLARATION: NavDeclaration = {
  root: {
    sections: [
      { id: 'projects', label: 'projects.title', fold: 'open', rows: true },
      { id: 'archived', label: 'projects.sidebar.archived', fold: 'folded', rows: true },
    ],
  },
};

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

  test('on a route it stands for too, with the same params: a project’s trash', () => {
    const project = { ...row, alsoOn: ['projectTrash'] };
    const trashOf = (projectId: string): boolean =>
      isCurrentRow(project, {
        route: 'projectTrash',
        params: { slug: 'acme', projectId },
        search: '',
      });
    expect(trashOf('p1')).toBe(true);
    expect(trashOf('p2')).toBe(false);
    expect(at('projectTrash', 'p1')).toBe(false);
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
