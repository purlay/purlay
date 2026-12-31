/** What stopped a step of one of the module's workers, where it is no fault of what the step was about. */
import { isDeadlock } from '@purlay/db';
import { AppError } from '../../platform/errors';

/** Two writers crossed, and this one gave way: the next pass tries it again, and nothing is written. */
export const gaveWay = (error: unknown): boolean =>
  isDeadlock(error) || (error instanceof AppError && error.body.code === 'REFERENCED_ITEM_BUSY');
