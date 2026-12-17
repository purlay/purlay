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
 * The measure of a route whose limits are characters, as the tables' checks count them (`char_length`), not UTF-16 units. A
 * route that takes it stores every `name` field trimmed, as that field is counted.
 */
export const IN_CHARACTERS: Measure = { codePoints: true };

/**
 * Whether the issue is a `maxLength` the string keeps once it is counted in code points: TypeBox counts UTF-16 units, so a
 * character outside the basic plane (an emoji, a rare ideograph) counts twice there, and once in JSON Schema's own definition
 * of a string's length and in PostgreSQL's `char_length`, which the tables' checks use. A `name` is counted without the
 * spaces at its edges, which the routes of such a measure trim before they store it, so padding never pushes a name over.
 */
const fitsInCodePoints = (issue: ValueError): boolean =>
  issue.type === ValueErrorType.StringMaxLength &&
  typeof issue.value === 'string' &&
  typeof issue.schema['maxLength'] === 'number' &&
  Array.from(issue.schema['format'] === 'name' ? issue.value.trim() : issue.value).length <=
    issue.schema['maxLength'];

/**
 * A field's refusal in words a person reads where TypeBox's own would say the schema rather than the rule: a length counted
 * in characters, a name's format, a value that fits none of a union's shapes. Any other issue keeps TypeBox's message, which
 * names the rule ("Expected string") and never the value or the schema itself.
 */
const wordsFor = (issue: ValueError): string => {
  if (
    issue.type === ValueErrorType.StringMaxLength &&
    typeof issue.schema['maxLength'] === 'number'
  )
    return `At most ${String(issue.schema['maxLength'])} characters.`;
  if (issue.type === ValueErrorType.StringFormat && issue.schema['format'] === 'name')
    return 'One line of visible text, without line breaks, control characters or text-direction overrides.';
  // A union's own message names the schema's construct ("Expected union value"); which shape was meant is not knowable here.
  if (issue.type === ValueErrorType.Union) return 'Is not any of the shapes this field may take.';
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
  if (issues.length === 0) return body;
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

const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true });

/**
 * A JSON body read as UTF-8 that refuses a byte sequence it cannot decode, where the framework's own reading replaces each with
 * U+FFFD and stores what nobody sent. Given to a route group as its parse hook (`onParse`): the framework then reads every
 * body of that group through it, so a group whose routes read their own bytes (a webhook, an upload) must not take it, and
 * it is not the whole application's for that reason. A body
 * of no other type is left to the framework; an empty one is `null`, for the route's schema to judge if it reads one. A
 * refusal thrown here reaches the error hook as the cause of the framework's parse error (`errors.ts`).
 */
export const strictJsonBody = async (
  { request }: { readonly request: Request },
  contentType: string,
): Promise<unknown> => {
  if (contentType !== 'application/json') return undefined;
  let text: string;
  try {
    text = STRICT_UTF8.decode(await request.arrayBuffer());
  } catch {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'The request body is not valid UTF-8.',
      details: { fields: { body: 'is not valid UTF-8' } },
    });
  }
  if (text === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'The request body is not valid JSON.',
      details: { fields: { body: 'is not valid JSON' } },
    });
  }
};
