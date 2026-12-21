/**
 * A template copied into the rows of a new project (design §6.2): its types, statuses and ready-made items, each with a
 * new id, the words in the language of the one who makes it, each item's dates their offsets from the project's start, its
 * level under its parents and its estimate, and the links between its items (version 2, D-366; a version-1 definition has
 * neither starts, estimates nor links); its fields and their options, in their order (version 3, D-457 point 14), each name
 * kept and keyed as the API keeps one, and never a value.
 * Pure: the ids come from `newId`, and nothing is read or written. A copy is the project's from then on; changing the
 * template later reaches no project made from it.
 */
import {
  isOptionFieldKind,
  rankSpread,
  savedViewName,
  savedViewNameKey,
  statusLooks,
  type FieldKind,
  type FieldNumberFormat,
  type OptionFieldKind,
  type PushLocale,
  type StatusGlyph,
  type StatusTone,
  type TemplateFieldShape,
  type TemplateLink,
  type TemplateWords,
  type WorkItemGlyph,
  type WorkItemState,
} from '@purlay/types';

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
    readonly tone?: StatusTone;
    readonly glyph?: StatusGlyph;
  }[];
  readonly items: readonly {
    readonly key: string;
    readonly typeKey: string;
    readonly title: TemplateWords;
    readonly body?: TemplateWords;
    readonly parentKey?: string;
    readonly startOffsetDays?: number;
    readonly dueOffsetDays?: number;
    readonly estimateMinutes?: number;
  }[];
  readonly links?: readonly TemplateLink[];
  readonly fields?: readonly TemplateFieldShape[];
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
    readonly tone: StatusTone;
    readonly glyph: StatusGlyph;
  }[];
  readonly items: readonly {
    readonly id: string;
    readonly typeId: string;
    readonly statusId: string;
    readonly parentId: string | null;
    /** 1 at the top, its parent's plus one under one. */
    readonly depth: number;
    /** Its place among its siblings, in the template's order (design §6.28). */
    readonly rank: string;
    readonly title: string;
    readonly body: string;
    readonly startsOn: string | null;
    readonly dueOn: string | null;
    readonly estimateMinutes: number | null;
  }[];
  /** A `blocks` link from its blocker to the item it blocks; a related pair the smaller id first, as the table holds it. */
  readonly links: readonly {
    readonly id: string;
    readonly kind: TemplateLink['kind'];
    readonly sourceId: string;
    readonly targetId: string;
  }[];
  /** The project's fields in the template's order; a number with its look, any other kind with none. */
  readonly fields: readonly {
    readonly id: string;
    readonly name: string;
    readonly nameKey: string;
    readonly kind: FieldKind;
    readonly number: FieldNumberFormat | undefined;
    readonly position: number;
  }[];
  /** Every field's options, each field's in its order; `tone` `neutral` where the template gives none. */
  readonly options: readonly {
    readonly id: string;
    readonly fieldId: string;
    readonly kind: OptionFieldKind;
    readonly name: string;
    readonly nameKey: string;
    readonly tone: StatusTone;
    readonly position: number;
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
  // A status the template gives no look takes the one its place gives (design §6.26).
  const looks = statusLooks(definition.statuses);
  const statuses = definition.statuses.map((status, position) => ({
    id: newId(),
    name: wordsIn(status.name, language),
    position,
    category: status.category,
    tone: status.tone ?? looks[position]?.tone ?? 'neutral',
    glyph: status.glyph ?? looks[position]?.glyph ?? 'dashed',
  }));
  const typeIds = new Map(definition.types.map((type, at) => [type.key, types[at]?.id ?? '']));
  const itemIds = new Map(definition.items.map((item) => [item.key, newId()]));
  const parentKeys = new Map(definition.items.map((item) => [item.key, item.parentKey]));
  /** An item's level, counted up its parents; the definition was held to three (`templateDefinitionProblems`). */
  const depthOf = (key: string): number => {
    let depth = 1;
    for (let parent = parentKeys.get(key); parent !== undefined; parent = parentKeys.get(parent))
      depth += 1;
    return depth;
  };
  const dayAfterStart = (offset: number | undefined): string | null =>
    startsOn === null || offset === undefined ? null : plusDays(startsOn, offset);
  // Each sibling set evenly spaced in the order the template lists it (design §6.28).
  const setOf = (item: CopiedDefinition['items'][number]): string => item.parentKey ?? '';
  const setSizes = new Map<string, number>();
  for (const item of definition.items)
    setSizes.set(setOf(item), (setSizes.get(setOf(item)) ?? 0) + 1);
  const spreads = new Map([...setSizes].map(([set, size]) => [set, rankSpread(size)]));
  const placed = new Map<string, number>();
  const rankOf = (item: CopiedDefinition['items'][number]): string => {
    const at = placed.get(setOf(item)) ?? 0;
    placed.set(setOf(item), at + 1);
    return spreads.get(setOf(item))?.[at] ?? '';
  };
  // A ready-made item starts where work starts: the first open status.
  const firstOpen = statuses.find((status) => status.category === 'open');
  const items = definition.items.map((item) => {
    if (firstOpen === undefined) throw new Error('the template has no open status');
    return {
      id: idOf(itemIds, 'item', item.key),
      typeId: idOf(typeIds, 'type', item.typeKey),
      statusId: firstOpen.id,
      parentId: item.parentKey === undefined ? null : idOf(itemIds, 'item', item.parentKey),
      depth: depthOf(item.key),
      rank: rankOf(item),
      title: wordsIn(item.title, language),
      body: item.body === undefined ? '' : wordsIn(item.body, language),
      startsOn: dayAfterStart(item.startOffsetDays),
      dueOn: dayAfterStart(item.dueOffsetDays),
      estimateMinutes: item.estimateMinutes ?? null,
    };
  });
  const links = (definition.links ?? []).map((link) => {
    const from = idOf(itemIds, 'item', link.fromKey);
    const to = idOf(itemIds, 'item', link.toKey);
    const [first, second] = link.kind === 'blocks' || from < to ? [from, to] : [to, from];
    return { id: newId(), kind: link.kind, sourceId: first, targetId: second };
  });
  // A name kept and keyed as the API keeps a field's or an option's (`fields.ts`), so the copy meets the same unique keys.
  const named = (words: TemplateWords): { readonly name: string; readonly nameKey: string } => {
    const name = savedViewName(wordsIn(words, language));
    return { name, nameKey: savedViewNameKey(name) };
  };
  const copied = (definition.fields ?? []).map((field, position) => {
    const id = newId();
    const { kind } = field;
    const options = isOptionFieldKind(kind)
      ? (field.options ?? []).map((option, at) => ({
          id: newId(),
          fieldId: id,
          kind,
          ...named(option.name),
          tone: option.tone ?? 'neutral',
          position: at,
        }))
      : [];
    return { field: { id, ...named(field.name), kind, number: field.number, position }, options };
  });
  return {
    types,
    statuses,
    items,
    links,
    fields: copied.map((each) => each.field),
    options: copied.flatMap((each) => each.options),
  };
};
