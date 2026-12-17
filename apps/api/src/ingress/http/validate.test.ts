/**
 * A request body as the routes read it: strictly UTF-8 where a route asks for that, and refused in words of its own.
 */
import { describe, expect, test } from 'bun:test';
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
