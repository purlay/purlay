/**
 * A template copied into the rows of a new project (design §6.2): its types, statuses and ready-made items, each with a
 * new id, the words in the language of the one who makes it, and each item's date its offset from the project's start.
 * Pure: the ids come from `newId`, and nothing is read or written. A copy is the project's from then on; changing the
 * template later reaches no project made from it.
 */
import type { PushLocale, WorkItemGlyph, WorkItemState } from '@purlay/types';

/** Words as a template holds them: a saved template's are the words its project had; a shipped one's are per language. */
export type TemplateWords = string | Readonly<Record<PushLocale, string>>;

/** A template's definition (`TemplateDefinition`), its words in either form. */
export interface CopiedDefinition {
  readonly types: readonly {
    readonly key: string;
    readonly name: TemplateWords;
    readonly glyph: WorkItemGlyph;
    readonly contains: boolean;
  }[];
  readonly statuses: readonly {
    readonly key: string;
    readonly name: TemplateWords;
    readonly category: WorkItemState;
  }[];
  readonly items: readonly {
    readonly key: string;
    readonly typeKey: string;
    readonly title: TemplateWords;
    readonly body?: TemplateWords;
    readonly parentKey?: string;
    readonly dueOffsetDays?: number;
  }[];
}

export interface CopiedRows {
  readonly types: readonly {
    readonly id: string;
    readonly name: string;
    readonly position: number;
    readonly glyph: WorkItemGlyph;
    readonly contains: boolean;
  }[];
  readonly statuses: readonly {
    readonly id: string;
    readonly name: string;
    readonly position: number;
    readonly category: WorkItemState;
  }[];
  readonly items: readonly {
    readonly id: string;
    readonly typeId: string;
    readonly statusId: string;
    readonly parentId: string | null;
    readonly title: string;
    readonly body: string;
    readonly dueOn: string | null;
  }[];
}

export const wordsIn = (words: TemplateWords, language: PushLocale): string =>
  typeof words === 'string' ? words : words[language];

const DAY_MS = 86_400_000;

/** `day` plus `days`, as calendar days: counted in UTC, so no change of clocks makes one day two or none. */
const plusDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The id a key of the template became; a key the template does not hold is a mistake in the definition, not a request. */
const idOf = (ids: ReadonlyMap<string, string>, what: string, key: string): string => {
  const id = ids.get(key);
  if (id === undefined) throw new Error(`the template has no ${what} ${key}`);
  return id;
};

export const rowsFromTemplate = (
  definition: CopiedDefinition,
  startsOn: string | null,
  language: PushLocale,
  newId: () => string,
): CopiedRows => {
  const types = definition.types.map((type, position) => ({
    id: newId(),
    name: wordsIn(type.name, language),
    position,
    glyph: type.glyph,
    contains: type.contains,
  }));
  const statuses = definition.statuses.map((status, position) => ({
    id: newId(),
    name: wordsIn(status.name, language),
    position,
    category: status.category,
  }));
  const typeIds = new Map(definition.types.map((type, at) => [type.key, types[at]?.id ?? '']));
  const itemIds = new Map(definition.items.map((item) => [item.key, newId()]));
  // A ready-made item starts where work starts: the first open status.
  const firstOpen = statuses.find((status) => status.category === 'open');
  const items = definition.items.map((item) => {
    if (firstOpen === undefined) throw new Error('the template has no open status');
    return {
      id: idOf(itemIds, 'item', item.key),
      typeId: idOf(typeIds, 'type', item.typeKey),
      statusId: firstOpen.id,
      parentId: item.parentKey === undefined ? null : idOf(itemIds, 'item', item.parentKey),
      title: wordsIn(item.title, language),
      body: item.body === undefined ? '' : wordsIn(item.body, language),
      dueOn:
        startsOn === null || item.dueOffsetDays === undefined
          ? null
          : plusDays(startsOn, item.dueOffsetDays),
    };
  });
  return { types, statuses, items };
};
