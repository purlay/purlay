/**
 * A project's field as the List's columns and the item panel show and take its values (D-457, D-458), as pure steps: its column's
 * key and width, its empty cell's hint, a value in words, and what a typed value reads as. The cells (`field-cell.tsx`), their
 * editors, the panel's section and the List's toasts and conflict lines ask these, so every screen says a value alike.
 */
import {
  FIELD_NUMBER_DECIMALS_MAX,
  FIELD_NUMBER_MAX,
  FIELD_TEXT_MAX,
  fieldValueFits,
  SAVED_VIEW_COLUMN_WIDTH_STEP,
  isErased,
  type FieldKind,
  type FieldNumberFormat,
  type FieldRef,
  type FieldValueInput,
  type ProjectField,
  type ProjectFieldOption,
  type SnapshotFieldValue,
  type User,
} from '@purlay/types';
import { lengthPx } from '@purlay/tokens';
import type { Locale, PlainKey, Translate } from '../../../i18n/types';
import { nameOf } from '../../../lib/author';
import { shortDay } from '../health-words';

/** A field's column in the List: its key, as a saved view names a field (`f:<id>`, D-457 point 11). */
export const fieldColumnOf = (field: Pick<ProjectField, 'id'>): FieldRef => `f:${field.id}`;

/** A kind's column at rest: as wide as its usual value (the approved screens', `cfields-screens` §5). */
const KIND_WIDTH: Readonly<Record<FieldKind, number>> = {
  select: 132,
  multi_select: 184,
  number: 120,
  date: 112,
  person: 200,
  checkbox: 112,
  text: 176,
  url: 184,
  email: 184,
};

/** What a head's name takes per character, and the room its glyph, its padding and its menu's chevron take beside it. */
const NAME_PX_PER_CHARACTER = 7.2;
const HEAD_ROOM_BESIDE_NAME = 78;

/**
 * A field's standard column width: its kind's, or wider where its head's name needs more, so no name is cut at rest, on the step
 * every column's width stands on.
 */
export const fieldColumnWidth = (field: Pick<ProjectField, 'kind' | 'name'>): number =>
  Math.max(
    KIND_WIDTH[field.kind],
    Math.ceil(
      (field.name.length * NAME_PX_PER_CHARACTER + HEAD_ROOM_BESIDE_NAME) /
        SAVED_VIEW_COLUMN_WIDTH_STEP,
    ) * SAVED_VIEW_COLUMN_WIDTH_STEP,
  );

/** How many of a multi-select's choices a cell shows at most before "+n": the approved screens' two. */
const CHOICES_IN_CELL = 2;

/**
 * What a cell's value has beside its words: the cell's padding (`px-2` each side), a mark's dot and its gap to its name
 * (`size-1-5`, `gap-1-5`), and the gap between two marks and before the "+n" (`gap-x-2`).
 */
const CELL_PADDING = 2 * lengthPx['space-2'];
const CHOICE_DOT_ROOM = 2 * lengthPx['space-1-5'];
const CHOICE_GAP = lengthPx['space-2'];
/** What a measure may be short by: a canvas sets no font features or tabular figures, which the cell's text has. */
const MEASURE_SLACK = lengthPx['space-0-5'];

/** How wide a text is in a cell's type (`text-control`), in pixels. */
export type TextWidth = (text: string) => number;

/** A text's width by the head's estimate per character, where no text can be measured (no canvas: a test's page). */
export const estimatedWidth: TextWidth = (text) => text.length * NAME_PX_PER_CHARACTER;

/**
 * How many of a multi-select's chosen names its List cell shows: the first always, as much of it as fits; a later one only
 * whole, and with room after it for the "+n" of those left. A choice that would be cut to a letter is counted in the "+n"
 * instead. Known from the column's width as the view says it, never measured.
 */
export const choicesInCell = (
  columnWidth: number,
  names: readonly string[],
  widthOf: TextWidth,
): number => {
  const room = columnWidth - CELL_PADDING - MEASURE_SLACK;
  const markWidth = (name: string): number => CHOICE_DOT_ROOM + widthOf(name);
  let shown = Math.min(names.length, 1);
  let used = names[0] === undefined ? 0 : markWidth(names[0]);
  for (const name of names.slice(1, CHOICES_IN_CELL)) {
    const after = used + CHOICE_GAP + markWidth(name);
    const left = names.length - shown - 1;
    const more = left > 0 ? CHOICE_GAP + widthOf(`+${String(left)}`) : 0;
    if (after + more > room) break;
    used = after;
    shown += 1;
  }
  return shown;
};

/** A number stands at its cell's end, in tabular figures, as the Estimate does. */
export const atEnd = (field: Pick<ProjectField, 'kind'>): boolean => field.kind === 'number';

/** Whether a field's editor is chosen from (a menu, a picker, a tick) rather than typed into (a card under the cell). */
export const isChosenKind = (kind: FieldKind): boolean =>
  kind === 'select' ||
  kind === 'multi_select' ||
  kind === 'date' ||
  kind === 'person' ||
  kind === 'checkbox';

/** An empty cell's hint, which names what goes in: a number field's by its look (D-458 point 4). */
export const hintOf = (field: ProjectField): PlainKey => {
  if (field.kind !== 'number') return `projects.fields.hint.${field.kind}`;
  if (field.number.style === 'currency') return 'projects.fields.hint.amount';
  if (field.number.style === 'percent') return 'projects.fields.hint.rate';
  return 'projects.fields.hint.number';
};

/** What a screen reader hears of an empty cell, and the panel shows: nobody for a person, No for a tick, else Empty. */
export const noneOf = (kind: FieldKind): PlainKey =>
  kind === 'person'
    ? 'projects.fields.value.nobody'
    : kind === 'checkbox'
      ? 'projects.fields.value.no'
      : 'projects.fields.value.none';

/** One formatter per look and language: a List draws a number field's cell on every row it scrolls to. */
const formatters = new Map<string, Intl.NumberFormat>();

const formatterOf = (format: FieldNumberFormat, locale: Locale): Intl.NumberFormat => {
  const key = `${locale}|${format.style}|${format.style === 'currency' ? format.currency : ''}|${String(format.decimals)}`;
  const known = formatters.get(key);
  if (known !== undefined) return known;
  const digits = {
    minimumFractionDigits: format.decimals,
    maximumFractionDigits: format.decimals,
  };
  const made = new Intl.NumberFormat(
    locale,
    format.style === 'percent'
      ? { style: 'percent', ...digits }
      : format.style === 'currency'
        ? { style: 'currency', currency: format.currency, ...digits }
        : digits,
  );
  formatters.set(key, made);
  return made;
};

/** A number as its field shows it: "₺412.500", "%45", "1.250,5" (a percentage is held as 45 for 45 %). */
export const numberShown = (value: number, format: FieldNumberFormat, locale: Locale): string =>
  formatterOf(format, locale).format(format.style === 'percent' ? value / 100 : value);

/** An address as a cell shows it: the host and the path's start, never the scheme or a closing slash. */
export const shortAddress = (url: string): string =>
  url.replace(/^https?:\/\//iu, '').replace(/\/$/u, '');

/** The options a value names, in the field's order of the value: an index the field no longer has is passed over. */
export const optionsOf = (
  field: ProjectField,
  value: SnapshotFieldValue | undefined,
): readonly ProjectFieldOption[] => {
  if (field.kind !== 'select' && field.kind !== 'multi_select') return [];
  const places = typeof value === 'number' ? [value] : Array.isArray(value) ? value : [];
  return places.flatMap((place) => {
    const option = field.options[place];
    return option === undefined ? [] : [option];
  });
};

/** A person a value may name; `left`, one who is no longer of the team. */
export type FieldPerson = User & { readonly left?: boolean };

/** A person a value names: who they are, or none where nobody tells this screen (they left the workspace). */
export const personOf = (people: readonly FieldPerson[], id: string): FieldPerson | undefined =>
  people.find((person) => person.id === id);

/**
 * A named person in words: an erased account is the deleted user, and one who left is said to be a former member, which the
 * eye is told by the fading alone.
 */
export const personWords = (t: Translate, person: FieldPerson): string => {
  const name = nameOf(person, t('user.erased'));
  return person.left === true && !isErased(person)
    ? t('projects.fields.value.left', { name })
    : name;
};

/**
 * A value in words, for a screen reader's name, a toast and a conflict's line; `null` where the field holds none. A choice by its
 * names, a number as its field shows it, a day as the List says one, a person by name (one who left as a former member).
 */
export const valueWords = (
  t: Translate,
  locale: Locale,
  field: ProjectField,
  value: SnapshotFieldValue | undefined,
  people: readonly User[],
): string | null => {
  if (value === undefined) return null;
  switch (field.kind) {
    case 'select':
    case 'multi_select': {
      const names = optionsOf(field, value).map((option) => option.name);
      return names.length === 0 ? null : names.join(', ');
    }
    case 'number':
      return typeof value === 'number' ? numberShown(value, field.number, locale) : null;
    case 'date':
      return typeof value === 'string' ? shortDay(locale, value) : null;
    case 'person': {
      if (typeof value !== 'string') return null;
      const person = personOf(people, value);
      return person === undefined ? t('projects.work.former') : personWords(t, person);
    }
    case 'checkbox':
      return value === true ? t('projects.fields.value.yes') : null;
    case 'text':
    case 'url':
    case 'email':
      return typeof value === 'string' ? value : null;
  }
};

/** Why a typed value cannot be saved, by the words that say so. */
export type TypedProblem = 'number' | 'tooBig' | 'decimals' | 'url' | 'email' | 'text';

/** What a typed value reads as: the value to save (`null` clears the field), or why it may not be saved. */
export type TypedValue =
  | { readonly kind: 'value'; readonly value: FieldValueInput }
  | { readonly kind: 'invalid'; readonly why: TypedProblem };

/** The marks a number is shown with, which a person may type back with it: the currencies' signs and codes, a percent sign. */
const NUMBER_MARKS = /[\s\u00a0\u202f%₺€$£]|[A-Z]{3}/gu;

/** A whole part written in groups of three, by each language's group mark. */
const GROUPED: Readonly<Record<Locale, RegExp>> = {
  tr: /^\d{1,3}(\.\d{3})+$/u,
  en: /^\d{1,3}(,\d{3})+$/u,
};

/**
 * A typed number, as the person's language writes one: Turkish with a comma before the decimals and dots only between groups of
 * three (412.500,50), English the other way about (412,500.50). A separator anywhere else is refused rather than guessed, so a
 * Turkish "1.5" is never stored as 15. `null` where it is no number; the count of decimals typed comes with it, as a float would
 * hide a fifth.
 */
export const readNumber = (
  typed: string,
  locale: Locale,
): { readonly value: number; readonly decimals: number } | null => {
  const [group, point] = locale === 'tr' ? ['.', ','] : [',', '.'];
  const bare = typed.replace(NUMBER_MARKS, '');
  const sign = bare.startsWith('-') ? '-' : '';
  const unsigned = sign === '' ? bare : bare.slice(1);
  const parts = unsigned.split(point);
  if (parts.length > 2) return null;
  const [whole = '', decimals = ''] = parts;
  if (parts.length === 2 && !/^\d+$/u.test(decimals)) return null;
  if (!/^\d+$/u.test(whole) && !GROUPED[locale].test(whole)) return null;
  const digits = whole.split(group).join('');
  const value = Number(`${sign}${digits}${decimals === '' ? '' : `.${decimals}`}`);
  return Number.isFinite(value) ? { value, decimals: decimals.length } : null;
};

/** A stored number as it is typed back: the person's decimal mark, no grouping, so reopening it and pressing Enter keeps it. */
export const typedNumber = (value: number, locale: Locale): string =>
  value.toLocaleString(locale, {
    useGrouping: false,
    maximumFractionDigits: FIELD_NUMBER_DECIMALS_MAX,
  });

/** A value typed into a number, text, link or e-mail field: what it saves, or why it may not be saved; empty clears it. */
export const readTyped = (
  field: Pick<ProjectField, 'kind'>,
  typed: string,
  locale: Locale,
): TypedValue => {
  const words = typed.trim();
  if (words === '') return { kind: 'value', value: null };
  if (field.kind === 'number') {
    const read = readNumber(words, locale);
    if (read === null) return { kind: 'invalid', why: 'number' };
    if (Math.abs(read.value) > FIELD_NUMBER_MAX) return { kind: 'invalid', why: 'tooBig' };
    if (read.decimals > FIELD_NUMBER_DECIMALS_MAX) return { kind: 'invalid', why: 'decimals' };
    return { kind: 'value', value: read.value };
  }
  if (field.kind === 'url' || field.kind === 'email' || field.kind === 'text')
    return fieldValueFits(field.kind, words)
      ? { kind: 'value', value: words }
      : { kind: 'invalid', why: field.kind };
  return { kind: 'invalid', why: 'text' };
};

/** The words of a typed value's problem. */
export const problemWords = (t: Translate, why: TypedProblem): string =>
  why === 'text'
    ? t('projects.fields.problem.text', { max: FIELD_TEXT_MAX })
    : t(`projects.fields.problem.${why}`);
