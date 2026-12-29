/**
 * The contract's lengths counted in characters, as JSON Schema defines them and as the tables' checks do (`char_length`). TypeBox
 * counts UTF-16 units, so a character outside the basic plane (an emoji, a rare ideograph) counts twice there. What is taken so
 * must be read back so: a stored value checked by TypeBox alone would be refused for the length it was let in with.
 */
import { ValueErrorType, type ValueError } from '@sinclair/typebox/errors';
import { Value } from '@sinclair/typebox/value';
import type { Static, TSchema } from '@sinclair/typebox';

/**
 * Whether the issue is a `maxLength` the string keeps once it is counted in characters. A `name` is counted without the spaces
 * at its edges, which whoever takes one trims before storing it, so padding never pushes a name over.
 */
const keepsItsLength = (issue: ValueError): boolean =>
  issue.type === ValueErrorType.StringMaxLength &&
  typeof issue.value === 'string' &&
  typeof issue.schema['maxLength'] === 'number' &&
  Array.from(issue.schema['format'] === 'name' ? issue.value.trim() : issue.value).length <=
    issue.schema['maxLength'];

/** What of the value breaks the schema, its lengths counted in characters. */
export const issuesInCharacters = (schema: TSchema, value: unknown): readonly ValueError[] =>
  Value.Check(schema, value)
    ? []
    : [...Value.Errors(schema, value)].filter((issue) => !keepsItsLength(issue));

/**
 * Whether the value is what the schema describes, its lengths counted in characters. TypeBox has no way to count so, and its
 * narrowing is restated here on that one ground.
 */
export const fitsInCharacters = <T extends TSchema>(
  schema: T,
  value: unknown,
): value is Static<T> => issuesInCharacters(schema, value).length === 0;
