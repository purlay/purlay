/**
 * What a field's dialog may save, and what saving it asks of the server (D-457), as plain functions: the one folding of names
 * the server holds (`savedViewNameKey`), the rules of a name and of the options, the options' order, the request a new field
 * is made with, and the steps an edited one is changed by (the API changes a field and each option on its own).
 */
import {
  FIELD_NAME_KEY_MAX,
  isOptionFieldKind,
  savedViewName,
  savedViewNameKey,
  type CreateProjectFieldRequest,
  type FieldKind,
  type FieldNumberFormat,
  type ProjectField,
  type SnapshotItem,
  type StatusTone,
  type UpdateFieldOptionRequest,
  type UpdateProjectFieldRequest,
} from '@purlay/types';

/** The tones a new option starts in, one after another: the first of the eight is the neutral a status has when none is chosen. */
const NEW_OPTION_TONES: readonly StatusTone[] = ['blue', 'green'];
const DEFAULT_NUMBER: FieldNumberFormat = { style: 'currency', currency: 'TRY', decimals: 0 };
const PLAIN_NUMBER: FieldNumberFormat = { style: 'plain', decimals: 0 };

/** One option as the dialog holds it: `id` is the UUIDv7 it is made under, so a save sent again makes it once. */
export interface DraftOption {
  readonly id: string;
  readonly name: string;
  readonly tone: StatusTone;
}

/** A field as the dialog holds it while it is changed. */
export interface FieldDraft {
  readonly kind: FieldKind;
  readonly name: string;
  readonly number: FieldNumberFormat;
  readonly options: readonly DraftOption[];
}

export const draftOf = (field: ProjectField): FieldDraft => ({
  kind: field.kind,
  name: field.name,
  number: field.kind === 'number' ? field.number : PLAIN_NUMBER,
  options: 'options' in field ? field.options.map((option) => ({ ...option })) : [],
});

/** A new field's start: a number in the project's likely currency, a choice with two options to name. */
export const emptyDraft = (kind: FieldKind, makeId: () => string): FieldDraft => ({
  kind,
  name: '',
  number: kind === 'number' ? DEFAULT_NUMBER : PLAIN_NUMBER,
  options: isOptionFieldKind(kind)
    ? NEW_OPTION_TONES.map((tone) => ({ id: makeId(), name: '', tone }))
    : [],
});

/** A name's refusal, if it has one: nothing, one the project's other fields hold, or one the server would not keep. */
export type NameProblem =
  | { readonly kind: 'empty' }
  | { readonly kind: 'taken'; readonly by: string }
  | { readonly kind: 'unfit' };

/** An option's refusal: a name that was given and emptied (it would delete the option unasked), or one the field already holds. */
export type OptionProblem = 'empty' | 'repeated' | 'unfit';

const unfit = (name: string): boolean => savedViewNameKey(name).length > FIELD_NAME_KEY_MAX;

/** Why a field's name may not be saved: empty, held by another field by the one folding of names, or too long once folded. */
export const nameProblemOf = (name: string, otherNames: readonly string[]): NameProblem | null => {
  const kept = savedViewName(name);
  if (kept === '') return { kind: 'empty' };
  const key = savedViewNameKey(kept);
  const by = otherNames.find((other) => savedViewNameKey(other) === key);
  if (by !== undefined) return { kind: 'taken', by };
  return unfit(kept) ? { kind: 'unfit' } : null;
};

/** The options that were there when the dialog opened: an option not among them is new, and is dropped if it was never named. */
export type OriginalOptionIds = ReadonlySet<string>;

/** The refusal of each option, in the dialog's order; `null` for one that is fine, and for a new one never named. */
export const optionProblemsOf = (
  options: readonly DraftOption[],
  original: OriginalOptionIds,
): readonly (OptionProblem | null)[] => {
  const keys = options.map((option) => savedViewNameKey(option.name));
  return options.map((option, at) => {
    const kept = savedViewName(option.name);
    if (kept === '') return original.has(option.id) ? 'empty' : null;
    if (keys.indexOf(keys[at] ?? '') !== at) return 'repeated';
    return unfit(kept) ? 'unfit' : null;
  });
};

/** The options a save keeps: a new row never named is dropped, as a blank line of a form is. */
export const keptOptions = (
  options: readonly DraftOption[],
  original: OriginalOptionIds,
): readonly DraftOption[] =>
  options.filter((option) => original.has(option.id) || savedViewName(option.name) !== '');

/** One option moved a place up or down, or the list as it was where there is no such place. */
export const movedOption = (
  options: readonly DraftOption[],
  at: number,
  by: -1 | 1,
): readonly DraftOption[] => {
  const to = at + by;
  const option = options[at];
  if (option === undefined || to < 0 || to >= options.length) return options;
  const moved = [...options];
  moved.splice(at, 1);
  moved.splice(to, 0, option);
  return moved;
};

/** The option `moving` dragged to the place of `target`, or the list as it was when either is not there or they are one. */
export const placedOption = (
  options: readonly DraftOption[],
  moving: string,
  target: string,
): readonly DraftOption[] => {
  const from = options.findIndex((option) => option.id === moving);
  const to = options.findIndex((option) => option.id === target);
  const option = options[from];
  if (option === undefined || to < 0 || from === to) return options;
  const placed = [...options];
  placed.splice(from, 1);
  placed.splice(to, 0, option);
  return placed;
};

/**
 * What of a new field's draft an earlier press had made otherwise, as that one asked it: the rest of the draft was written since.
 */
export const madeOtherwise = (
  draft: FieldDraft,
  made: ProjectField,
): Partial<Pick<FieldDraft, 'name' | 'options'>> => {
  const { name, options } = draftOf(made);
  const named = keptOptions(draft.options, new Set()).map((option) => ({
    id: option.id,
    name: savedViewName(option.name),
    tone: option.tone,
  }));
  const asMade =
    named.length === options.length &&
    named.every((option, at) => {
      const there = options[at];
      return option.id === there?.id && option.name === there.name && option.tone === there.tone;
    });
  return {
    ...(savedViewName(draft.name) === name ? {} : { name }),
    // With every option taken out since, nothing of them is left to keep.
    ...(asMade || named.length === 0 ? {} : { options }),
  };
};

/** The request a new field is made with: the names as the server keeps them, a number's look, a choice's named options. */
export const createRequestOf = (
  id: string,
  draft: FieldDraft,
  original: OriginalOptionIds,
): CreateProjectFieldRequest => {
  const name = savedViewName(draft.name);
  if (draft.kind === 'number') return { id, name, kind: 'number', number: draft.number };
  if (draft.kind === 'select' || draft.kind === 'multi_select')
    return {
      id,
      name,
      kind: draft.kind,
      options: keptOptions(draft.options, original).map((option) => ({
        id: option.id,
        name: savedViewName(option.name),
        tone: option.tone,
      })),
    };
  return { id, name, kind: draft.kind };
};

/** One call an edit makes, in the order they are made. */
export type EditStep =
  | { readonly step: 'deleteOption'; readonly optionId: string }
  | { readonly step: 'updateField'; readonly change: UpdateProjectFieldRequest }
  | {
      readonly step: 'updateOption';
      readonly optionId: string;
      readonly change: UpdateFieldOptionRequest;
    }
  | {
      readonly step: 'createOption';
      readonly option: { readonly id: string; readonly name: string; readonly tone: StatusTone };
    }
  | { readonly step: 'reorderOptions'; readonly ids: readonly string[] };

/** What it takes to turn a list of options, or of a project's labels (D-528), into another. */
export interface OptionChanges {
  readonly gone: readonly string[];
  readonly changed: readonly { readonly id: string; readonly change: UpdateFieldOptionRequest }[];
  readonly made: readonly DraftOption[];
  /** The order wanted, or `null` where the others leave that order. */
  readonly order: readonly string[] | null;
}

export const optionChangesOf = (
  current: readonly DraftOption[],
  draft: readonly DraftOption[],
): OptionChanges => {
  const held = new Map(current.map((option) => [option.id, option]));
  const wanted = keptOptions(draft, new Set(held.keys())).map((option) => ({
    id: option.id,
    name: savedViewName(option.name),
    tone: option.tone,
  }));
  const wantedIds = new Set(wanted.map((option) => option.id));
  const changed = wanted.flatMap((option) => {
    const was = held.get(option.id);
    if (was === undefined) return [];
    const change = {
      ...(option.name === was.name ? {} : { name: option.name }),
      ...(option.tone === was.tone ? {} : { tone: option.tone }),
    };
    return Object.keys(change).length === 0 ? [] : [{ id: option.id, change }];
  });
  const made = wanted.filter((option) => !held.has(option.id));
  // What the others leave: the options that stay in their order, then the new ones as they were made.
  const left = [...current.filter((option) => wantedIds.has(option.id)), ...made];
  const order = wanted.map((option) => option.id);
  return {
    gone: current.filter((option) => !wantedIds.has(option.id)).map((option) => option.id),
    changed,
    made,
    order: left.map((option) => option.id).join() === order.join() ? null : order,
  };
};

const sameNumberFormat = (a: FieldNumberFormat, b: FieldNumberFormat): boolean =>
  a.style === b.style &&
  a.decimals === b.decimals &&
  (a.style !== 'currency' || (b.style === 'currency' && a.currency === b.currency));

/**
 * What it takes to turn the field as it stands into the draft: the options gone first (a name they held is free again), the
 * field's own change, the options renamed or recoloured, the new ones, and last the order, only where it differs from the one
 * those leave. Nothing for what did not change, so a save of an untouched dialog sends nothing, and one tried again after a
 * failure sends only what is left.
 *
 * The draft is the person's change laid on the field as it stands (`OPTION_LIST`): an option somebody else made meanwhile is in
 * it, and one they removed is not, so whatever the field holds and the draft does not is the person's own removal.
 */
export const editStepsOf = (current: ProjectField, draft: FieldDraft): readonly EditStep[] => {
  const { gone, changed, made, order } = optionChangesOf(
    'options' in current ? current.options : [],
    draft.options,
  );
  const name = savedViewName(draft.name);
  const change: { name?: string; number?: FieldNumberFormat } = {};
  if (name !== current.name) change.name = name;
  if (current.kind === 'number' && !sameNumberFormat(current.number, draft.number))
    change.number = draft.number;
  return [
    ...gone.map((optionId): EditStep => ({ step: 'deleteOption', optionId })),
    ...(Object.keys(change).length === 0 ? [] : [{ step: 'updateField', change } as const]),
    ...changed.map((each): EditStep => ({
      step: 'updateOption',
      optionId: each.id,
      change: each.change,
    })),
    ...made.map((option): EditStep => ({ step: 'createOption', option })),
    ...(order === null ? [] : [{ step: 'reorderOptions', ids: order } as const]),
  ];
};

/** The place a field holds in a snapshot's `fields`, which an item's `values` are keyed by; `-1` for one not there. */
export const placeOfField = (fields: readonly ProjectField[], fieldId: string): number =>
  fields.findIndex((field) => field.id === fieldId);

/** How many of the items hold a value in the field at `place`: what a delete of the field takes from them. */
export const valuesInField = (items: readonly SnapshotItem[], place: number): number => {
  const key = String(place);
  let count = 0;
  for (const item of items) if (item.values?.[key] !== undefined) count += 1;
  return count;
};

/**
 * How many of the items tick each option of the field at `place`, by the option's id: what a removal of the option takes from
 * them. A select holds its option's place among the field's options, a multi-select the places in a list.
 */
export const optionUsage = (
  items: readonly SnapshotItem[],
  place: number,
  field: ProjectField,
): Readonly<Record<string, number>> => {
  if (!('options' in field)) return {};
  const counts: Record<string, number> = {};
  const key = String(place);
  for (const item of items) {
    const value = item.values?.[key];
    const places = Array.isArray(value) ? value : typeof value === 'number' ? [value] : [];
    for (const at of places) {
      const option = field.options[at];
      if (option !== undefined) counts[option.id] = (counts[option.id] ?? 0) + 1;
    }
  }
  return counts;
};
