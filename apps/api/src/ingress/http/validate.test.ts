/**
 * A request body as the routes read it: strictly UTF-8 where a route asks for that, and refused in words of its own.
 */
import { describe, expect, test } from 'bun:test';
import { AppError } from '../../platform/errors';
import { strictJsonBody } from './validate';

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
