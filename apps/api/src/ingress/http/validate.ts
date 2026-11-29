/**
 * A request body, checked against the contract before anything reads it.
 *
 * Not the framework's own schema layer: its refusal **echoes the submitted value
 * back and publishes the schema** — `found: {what you sent}` and `minLength` per
 * issue — so a typo returns a description of the server's own rules
 * (`docs/spikes/elysia.md`). This produces the envelope `API.md` §1 specifies,
 * whose `details` name the fields and nothing else.
 *
 * `Value.Check` narrows, so only one answer needs a cast to be believed: a body whose every issue is a length that fits once
 * counted in characters, for a route that asks for that measure.
 */
import { Value } from '@sinclair/typebox/value';
import { ValueErrorType, type ValueError } from '@sinclair/typebox/errors';
import type { Static, TSchema } from '@sinclair/typebox';
import { AppError } from '../../platform/errors';

/** How a request's text is measured: `codePoints` counts a string's `maxLength` in characters, as JSON Schema does. */
export interface Measure {
  readonly codePoints?: boolean;
}

/**
 * Whether the issue is a `maxLength` the string keeps once it is counted in code points: TypeBox counts UTF-16 units, so a
 * character outside the basic plane (an emoji, a rare ideograph) counts twice there, and once in JSON Schema's own definition
 * of a string's length and in PostgreSQL's `char_length`, which the tables' checks use.
 */
const fitsInCodePoints = (issue: ValueError): boolean =>
  issue.type === ValueErrorType.StringMaxLength &&
  typeof issue.value === 'string' &&
  typeof issue.schema['maxLength'] === 'number' &&
  Array.from(issue.value).length <= issue.schema['maxLength'];

/** A field's refusal in words a person reads: the rule it broke, never the schema's own vocabulary. */
const wordsFor = (issue: ValueError): string => {
  if (
    issue.type === ValueErrorType.StringMaxLength &&
    typeof issue.schema['maxLength'] === 'number'
  )
    return `At most ${String(issue.schema['maxLength'])} characters.`;
  if (issue.type === ValueErrorType.StringFormat && issue.schema['format'] === 'name')
    return 'One line of visible text, without line breaks, control characters or text-direction overrides.';
  return issue.message;
};

export const validated = <T extends TSchema>(
  schema: T,
  body: unknown,
  measure: Measure = {},
): Static<T> => {
  if (Value.Check(schema, body)) return body;

  const issues = [...Value.Errors(schema, body)].filter(
    (issue) => !(measure.codePoints === true && fitsInCodePoints(issue)),
  );
  // Every issue was a length that fits once counted in characters: the body is what the contract describes. TypeBox has no
  // way to count a length in code points, so its narrowing is restated here, on that one ground.
  if (issues.length === 0) return body as Static<T>;
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path.replace(/^\//, '') || 'body';
    // The first problem per field. A list of every way one value is wrong is
    // noise to a person and a schema description to a prober.
    fields[field] ??= wordsFor(issue);
  }
  throw new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields },
  });
};

/**
 * A query string as the schema reads it. Every parameter goes to the schema, so one it does not know
 * is refused by name rather than ignored; one given twice is refused, because the guard and the
 * schema would each read a different copy. Query strings are text: the parameters named in
 * `numbers` and `booleans` are converted, and anything but the words they expect is left as it came,
 * for the schema to refuse.
 */
export const queryOf = (
  url: URL,
  convert: { readonly numbers?: readonly string[]; readonly booleans?: readonly string[] } = {},
): Record<string, unknown> => {
  const repeated = [...url.searchParams.keys()].find((key, at, keys) => keys.indexOf(key) !== at);
  if (repeated !== undefined) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'Each parameter is given once.',
      details: { fields: { [repeated]: 'given more than once' } },
    });
  }
  const query: Record<string, unknown> = Object.fromEntries(url.searchParams);
  for (const key of convert.numbers ?? []) {
    const value = url.searchParams.get(key);
    // Only plain digits become a number: `Number` also reads `0x10`, `1e1`, `1.0`, a blank and
    // padding, and a query that is not an integer is for the schema to refuse, not to be rounded.
    if (value !== null && /^-?\d+$/.test(value)) query[key] = Number(value);
  }
  for (const key of convert.booleans ?? []) {
    const value = url.searchParams.get(key);
    if (value === 'true' || value === 'false') query[key] = value === 'true';
  }
  return query;
};
