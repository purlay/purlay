/**
 * New item's kinds (buttons v1 §7): each shipped type a glyph its menu can tell from the others, any other a container's flag or
 * a task; the remembered default falling back to the first type that holds nothing, as New item did before it remembered.
 */
import { describe, expect, test } from 'bun:test';
import type { ProjectDetail } from '@purlay/types';
import { fallbackOrder, kindGlyph, newItemContext, newItemKindOptions } from './new-item-kinds';

type ProjectType = ProjectDetail['types'][number];
const kind = (id: string, glyph: string, contains = false): ProjectType =>
  ({ id, name: id, position: 0, glyph, contains }) as ProjectType;

describe('New item’s kinds', () => {
  test('a shipped type has its own glyph; another is a flag when it holds items, else a task', () => {
    expect(kindGlyph(kind('Bug', 'bug'))).toBe('alert');
    expect(kindGlyph(kind('Epic', 'epic', true))).toBe('layers');
    expect(kindGlyph(kind('Phase', 'dashed', true))).toBe('flag');
    expect(kindGlyph(kind('Chore', 'dashed'))).toBe('task');
  });

  test('the options keep the project’s order; the fallback puts its first type that holds nothing first', () => {
    const types = [kind('Stage', 'stage', true), kind('Task', 'task'), kind('Bug', 'bug')];
    expect(newItemKindOptions(types).map((option) => option.id)).toEqual(['Stage', 'Task', 'Bug']);
    expect(fallbackOrder(types)).toEqual(['Task', 'Stage', 'Bug']);
    expect(fallbackOrder([kind('Stage', 'stage', true)])).toEqual(['Stage']);
    expect(fallbackOrder([])).toEqual([]);
  });

  test('are remembered per project', () => {
    expect(newItemContext('p1')).toBe('project:p1:new-item');
  });
});
