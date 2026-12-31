/**
 * A request body as the routes read it: strictly UTF-8 where a route asks for that, and refused in words of its own.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Type, type TSchema } from '@sinclair/typebox';
import { AppError } from '../../platform/errors';
import { strictJsonBody, validated } from './validate';

describe('a JSON body read strictly as UTF-8', () => {
  const read = async (body: string | Uint8Array, type = 'application/json'): Promise<unknown> =>
    await strictJsonBody(
      { request: new Request('https://purlay.test', { method: 'POST', body }) },
      type,
    ).catch((error: unknown) => (error instanceof AppError ? error.body : error));

  test('reads JSON, leaves any other type to the framework, and reads nothing as null', async () => {
    expect(await read('{"title":"Başlık 🚀"}')).toEqual({ title: 'Başlık 🚀' });
    expect(await read('{"title":"x"}', 'text/plain')).toBeUndefined();
    expect(await read('')).toBeNull();
  });

  test('refuses bytes that are not UTF-8, and text that is not JSON, each in its own words', async () => {
    expect(await read(new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x7d]))).toEqual({
      code: 'VALIDATION_FAILED',
      message: 'The request body is not valid UTF-8.',
      details: { fields: { body: 'is not valid UTF-8' } },
    });
    expect(await read('{"title":')).toEqual({
      code: 'VALIDATION_FAILED',
      message: 'The request body is not valid JSON.',
      details: { fields: { body: 'is not valid JSON' } },
    });
  });
});

describe('a body refused against its contract', () => {
  const refusal = (schema: TSchema, body: unknown): unknown => {
    try {
      validated(schema, body);
      return null;
    } catch (error) {
      return error instanceof AppError ? error.body : error;
    }
  };

  test('a NUL is refused wherever it stands, and named by its field; what has none is given back as it is', () => {
    const Body = Type.Object({
      lines: Type.Array(Type.Object({ words: Type.String() })),
      marks: Type.Record(Type.String(), Type.Union([Type.String(), Type.Null(), Type.Number()])),
    });
    const body = { lines: [{ words: 'ç🚀\n' }], marks: { a: null, b: 0, c: '' } };
    expect(validated(Body, body)).toBe(body);
    const fieldOf = (given: unknown): unknown =>
      Object.keys(
        (refusal(Body, given) as { details: { fields: Record<string, string> } }).details.fields,
      );
    expect(fieldOf({ ...body, lines: [{ words: 'a' }, { words: 'a\u0000' }] })).toEqual([
      'lines/1/words',
    ]);
    expect(fieldOf({ ...body, marks: { 'a\u0000': 'b' } })).toEqual(['marks']);
    expect(refusal(Type.String(), '\u0000')).toMatchObject({
      details: { fields: { body: 'Holds a NUL character, which no text here may.' } },
    });
  });

  test('a value that fits none of a field’s shapes is said in words, not in the schema’s vocabulary', () => {
    const Body = Type.Object({
      choice: Type.Union([
        Type.Object({ sort: Type.String() }, { additionalProperties: false }),
        Type.Object({ sorts: Type.Array(Type.String()) }, { additionalProperties: false }),
      ]),
    });
    expect(refusal(Body, { choice: { sort: 'due', sorts: [] } })).toEqual({
      code: 'VALIDATION_FAILED',
      message: 'The request did not match the contract.',
      details: { fields: { choice: 'Is not any of the shapes this field may take.' } },
    });
  });
});

/**
 * A route is handed its body as `unknown`, so it can use none of it before something says what it is. What says so is
 * `validated`, which refuses a NUL (#2768); the ways around it are to read the request itself or to check a schema by hand.
 */
describe('no route reads a request around `validated`', () => {
  const SOURCES = join(import.meta.dir, '../..');
  const AROUND =
    /\.searchParams\b|request\.(?:json|text|formData)\(\)|(?:Value\.Check|fitsInCharacters)\(\w+, (?:body|query|input)\)|\b(?:body|query) as (?!unknown)/g;

  /** Each file that does, how many times, and why nothing it reads there reaches the database as it came. */
  const KNOWN: Readonly<Record<string, readonly [times: number, why: string]>> = {
    'ingress/http/validate.ts': [6, 'the boundary itself'],
    'ingress/http/server.ts': [1, 'a DELETE’s optional body, which is then validated'],
    'ingress/http/setup.ts': [1, 'a token, which is hashed'],
    'ingress/http/auth.ts': [
      5,
      'the sign-in library’s own errors and state, looked up in this process',
    ],
    'ingress/http/routes/github-app-routes.ts': [
      1,
      'a state held to its pattern and hashed; the rest goes to GitHub',
    ],
    'features/projects/http/ideas.ts': [
      1,
      'a field that chooses the contract, against which the body is then validated',
    ],
    'ingress/http/uploads.ts': [1, 'the query of an upload, which is then validated'],
    'features/chat/http/notifications.ts': [
      1,
      'a workspace’s id, which the guard refuses unless it is one',
    ],
  };

  test('but those named here, each as often as is said', () => {
    const found: Record<string, number> = {};
    for (const pattern of ['ingress/http/**/*.ts', 'features/*/http/**/*.ts']) {
      for (const file of new Bun.Glob(pattern).scanSync({ cwd: SOURCES })) {
        if (file.endsWith('.test.ts')) continue;
        const times = readFileSync(join(SOURCES, file), 'utf8').match(AROUND)?.length ?? 0;
        if (times > 0) found[file] = times;
      }
    }
    expect(found).toEqual(
      Object.fromEntries(Object.entries(KNOWN).map(([file, [times]]) => [file, times])),
    );
  });
});
