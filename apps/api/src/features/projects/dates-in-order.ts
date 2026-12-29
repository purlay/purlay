import { invalid } from './item-row';

/**
 * A start after the due day is refused here by the field the change gave, rather than by the table's check as a 500: the start
 * when it gave one, else the due day.
 */
export const requireStartNotAfterDue = (
  startsOn: string | null,
  dueOn: string | null,
  startGiven: boolean,
): void => {
  if (startsOn === null || dueOn === null || startsOn <= dueOn) return;
  if (startGiven) throw invalid('startsOn', 'The start is on or before the due date.');
  throw invalid('dueOn', 'The due date is on or after the start.');
};
