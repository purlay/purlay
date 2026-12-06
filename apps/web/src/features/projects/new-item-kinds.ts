/**
 * New item's kinds on a project's screen (buttons v1 §7): the types the person may add, as the split's options, each with a glyph
 * a reader can tell from the others in its menu, and the place its remembered default is kept under.
 */
import type { ProjectDetail } from '@purlay/types';
import type { WorkGlyphName } from './parts/work-glyph';
import type { SplitOption } from './parts/split-action-button';

type ProjectType = ProjectDetail['types'][number];

/** The shipped templates' type glyphs, drawn with the Projects glyphs; any other type is a container's flag or a task. */
const KIND_GLYPHS: Readonly<Record<string, WorkGlyphName>> = {
  task: 'task',
  bug: 'alert',
  epic: 'layers',
  milestone: 'flag',
  stage: 'flag',
  document: 'folder',
};

export const kindGlyph = (type: ProjectType): WorkGlyphName =>
  KIND_GLYPHS[type.glyph] ?? (type.contains ? 'flag' : 'task');

export const newItemKindOptions = (types: readonly ProjectType[]): readonly SplitOption[] =>
  types.map((type) => ({ id: type.id, label: type.name, glyph: kindGlyph(type) }));

/**
 * The kinds in the order the remembered default falls back through: the first that holds nothing (a task) before the rest, as New
 * item made before it remembered anything.
 */
export const fallbackOrder = (types: readonly ProjectType[]): readonly string[] => {
  const first = types.find((type) => !type.contains) ?? types[0];
  return first === undefined
    ? []
    : [first.id, ...types.filter((type) => type.id !== first.id).map((type) => type.id)];
};

/** Where a project's New item default is kept, per person (`remembered-choice.ts`). */
export const newItemContext = (projectId: string): string => `project:${projectId}:new-item`;
