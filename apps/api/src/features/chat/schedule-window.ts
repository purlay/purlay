import { SCHEDULE_AHEAD_MAX_DAYS, SCHEDULE_AHEAD_MIN_MS } from '@purlay/types';
import { DAY_MS } from '../../platform/clock';
import { AppError } from '../../platform/errors';

/** The one rule for a time a person asks to be woken at: scheduled messages and reminders share it. */
export const requireWithinScheduleWindow = (
  at: Date,
  now: Date,
  field: 'sendAt' | 'remindAt',
): void => {
  const ahead = at.getTime() - now.getTime();
  if (
    !Number.isFinite(ahead) ||
    ahead < SCHEDULE_AHEAD_MIN_MS ||
    ahead > SCHEDULE_AHEAD_MAX_DAYS * DAY_MS
  ) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'Choose a future time within the next year.',
      details: { fields: { [field]: 'between five seconds and one year from now' } },
    });
  }
};
