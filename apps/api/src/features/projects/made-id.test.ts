import { expect, test } from 'bun:test';
import { MESSAGE_ID_SKEW, messageId } from '@purlay/types';
import { AppError } from '../../platform/errors';
import { NOW } from '../../testing/doubles';
import { requireMadeId } from './made-id';

const at = (offset: number): string => messageId(new Date(NOW.getTime() + offset));
const refused = (id: string): unknown => {
  try {
    requireMadeId(id, NOW, 'item');
  } catch (error) {
    if (error instanceof AppError) return error.body;
    throw error;
  }
  return null;
};

test('an id is a UUIDv7 of now, of any time before, or of what a clock may be ahead', () => {
  const { aheadMs } = MESSAGE_ID_SKEW;
  for (const id of [at(0), at(-90 * 24 * 60 * 60 * 1000), at(aheadMs)])
    expect(refused(id)).toBeNull();
  for (const id of [at(aheadMs + 1), 'ffffffff-ffff-7fff-bfff-ffffffffffff', crypto.randomUUID()])
    expect(refused(id)).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { fields: { id: expect.any(String) as string } },
    });
});
