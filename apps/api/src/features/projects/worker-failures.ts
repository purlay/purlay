/** What stopped a step of one of the module's workers, where it is no fault of what the step was about. */
import { DatabaseUnavailableError, isDeadlock } from '@purlay/db';
import { AppError } from '../../platform/errors';

/** The database, or the module's share of it, is not to be had: no other step would fare better. */
export const isAway = (error: unknown): boolean =>
  error instanceof DatabaseUnavailableError ||
  (error instanceof AppError && error.body.code === 'DATABASE_UNAVAILABLE');

/** Two writers crossed, and this one gave way: the next pass tries it again, and nothing is written. */
export const gaveWay = (error: unknown): boolean =>
  isDeadlock(error) || (error instanceof AppError && error.body.code === 'REFERENCED_ITEM_BUSY');
