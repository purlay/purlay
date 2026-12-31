/**
 * What every saved view is held to, a project's (`saved-views.ts`, D-377) and a workspace's (`workspace-views.ts`, D-547) alike:
 * its refusals, what its name may be, and what its definition may say past its shape.
 */
import {
  SAVED_VIEW_COLUMNS_MAX,
  SAVED_VIEW_COLUMN_WIDTH_STEP,
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SAVED_VIEW_NAME_KEY_MAX,
  isStandardViewName,
  savedViewDefinitionBytes,
  savedViewDefinitionFault,
  savedViewNameKey,
  type SavedViewDefinition,
  type SavedViewDefinitionFault,
} from '@purlay/types';
import { AppError } from '../../platform/errors';
import { invalid } from './item-row';

export const viewNotFound = (): AppError =>
  new AppError({ code: 'SAVED_VIEW_NOT_FOUND', message: 'Saved view not found.' });

export const viewForbidden = (message: string): AppError =>
  new AppError({ code: 'FORBIDDEN', message });

export const viewNameTaken = (): AppError =>
  new AppError({
    code: 'SAVED_VIEW_NAME_TAKEN',
    message:
      'Another view here is already called that, or it is a standard view’s name: choose another.',
  });

export const viewsChangedSince = (): AppError =>
  new AppError({
    code: 'SAVED_VIEW_CHANGED',
    message: 'Somebody changed these views since you read them: read them again.',
  });

export const viewsLimit = (message: string): AppError =>
  new AppError({ code: 'SAVED_VIEWS_LIMIT', message });

export const viewIdTaken = (): AppError =>
  invalid('id', 'This id names another view: make the view under a new id.');

/** The key a view's name is compared by, once it may be one: not too long when its letters are spelled out, nor a standard view's. */
export const viewNameKey = (name: string): string => {
  const key = savedViewNameKey(name);
  if (key.length > SAVED_VIEW_NAME_KEY_MAX)
    throw invalid('name', 'This name is too long once its letters are spelled out: shorten it.');
  if (isStandardViewName(name)) throw viewNameTaken();
  return key;
};

/** A save made against another reading than what stands is refused; one that names no reading is not asked. */
export const requireReadSince = (expected: string | undefined, updatedAt: Date): void => {
  if (expected !== undefined && Date.parse(expected) !== updatedAt.getTime())
    throw viewsChangedSince();
};

/** How each fault of a definition (`savedViewDefinitionFault`) is said on `definition`. */
const FAULT_WORDS: Readonly<Record<SavedViewDefinitionFault, string>> = {
  'sort-repeated': 'A view sorts by each column once: remove the repeated sort.',
  'width-off-step': `A column's width is a multiple of ${String(SAVED_VIEW_COLUMN_WIDTH_STEP)} pixels.`,
  'too-many-widths': `A view keeps the widths of at most ${String(SAVED_VIEW_COLUMNS_MAX)} columns.`,
  'field-clause-repeated': 'A view filters by each field once: remove the repeated clause.',
  'field-range-reversed': "A number filter's least value is at most its greatest.",
  'day-range-reversed': "A date filter's first day is on or before its last.",
  'estimate-range-reversed': "An estimate filter's least time is at most its greatest.",
  'set-clause-empty':
    'Each filter in an "or" group names at least one value: fill it in or remove it.',
  'subgroup-repeats-group': 'A view groups by two different columns: choose another second one.',
  'calc-unfit': 'Only a column of numbers is summed or averaged: count this one instead.',
};

/** What the shape cannot say of a definition, in words, or nothing. */
export const definitionFault = (definition: SavedViewDefinition): string | null => {
  const fault = savedViewDefinitionFault(definition);
  return fault === null ? null : FAULT_WORDS[fault];
};

/**
 * What the shape cannot say of a definition, refused by name on `definition` (D-431), and a definition over its bound, before
 * the table's own check would answer it as a 500.
 */
export const requireDefinitionFits = (definition: SavedViewDefinition): void => {
  const fault = definitionFault(definition);
  if (fault !== null) throw invalid('definition', fault);
  if (savedViewDefinitionBytes(definition) > SAVED_VIEW_DEFINITION_MAX_BYTES)
    throw invalid(
      'definition',
      `A view's definition is at most ${String(SAVED_VIEW_DEFINITION_MAX_BYTES)} bytes: remove some people from its filter, or some columns.`,
    );
};
