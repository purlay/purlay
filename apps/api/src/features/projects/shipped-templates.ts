/**
 * The templates every workspace has (design §6.2): constants in code, not rows, named in both languages, so a project made
 * from one has its type and status names in the words of the one who made it. Generic by design: nothing in them names a
 * company, an industry or a way of working that is not everyone's.
 */
import type { PushLocale } from '@purlay/types';
import type { CopiedDefinition } from './template-copy';

export interface ShippedTemplate {
  /** Its key, which a client names it by: shipped templates have no row, so no UUID. */
  readonly id: string;
  readonly name: Readonly<Record<PushLocale, string>>;
  readonly definition: CopiedDefinition;
}

/** The shape of a plain list of things to do: one type, open or done, and nothing ready-made. */
const SIMPLE_LIST: ShippedTemplate = {
  id: 'simple-list',
  name: { en: 'Simple list', tr: 'Basit liste' },
  definition: {
    types: [{ key: 'task', name: { en: 'Task', tr: 'Görev' }, glyph: 'task', contains: false }],
    statuses: [
      { key: 'to-do', name: { en: 'To do', tr: 'Yapılacak' }, category: 'open' },
      { key: 'done', name: { en: 'Done', tr: 'Bitti' }, category: 'done' },
    ],
    items: [],
  },
};

const SHIPPED_TEMPLATES: readonly ShippedTemplate[] = [SIMPLE_LIST];

export const shippedTemplate = (id: string): ShippedTemplate | undefined =>
  SHIPPED_TEMPLATES.find((template) => template.id === id);
