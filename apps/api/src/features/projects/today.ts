/**
 * The viewer's today (D-364, design §6.4): the day it is where they are, which health is read against. There is no workspace
 * time zone, so the client says it; the server only holds it to a day either side of its own date in UTC, which every zone
 * on Earth is within.
 */
import { daysBetween, isIsoDate } from '@purlay/types';
import { AppError } from '../../platform/errors';

const refused = (says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { today: says } },
  });

export const parseToday = (raw: unknown, now: Date): string => {
  if (typeof raw !== 'string' || !isIsoDate(raw)) throw refused('A day, YYYY-MM-DD.');
  const serverDay = now.toISOString().slice(0, 10);
  if (Math.abs(daysBetween(serverDay, raw)) > 1)
    throw refused('Today where you are, within a day of the server’s date.');
  return raw;
};
