/** What Remind me offers (D-522): two mornings and the days before the due date, each only while it is ahead and not set already. */
import {
  ITEM_REMINDER_AHEAD_MIN_MS,
  momentBeforeDue,
  type ItemReminder,
  type SetItemReminderRequest,
} from '@purlay/types';
import { morningsAhead, type Zone } from '../../../lib/remind-times';
import type { RemindedItem } from './reminder-words';

const DAYS_BEFORE_OFFERED = [0, 1, 2, 7] as const;

/** When to be reminded, as the server is asked for it. */
export type When = Omit<SetItemReminderRequest, 'id'>;

interface Choice {
  /** Which it is, the same however often it is worked out. */
  readonly id: string;
  readonly when: When;
  readonly at: string;
}
type MorningChoice = Choice & { readonly morning: 'tomorrow' | 'monday' };
type DueChoice = Choice & { readonly daysBefore: number };

export interface Choices {
  readonly mornings: readonly MorningChoice[];
  readonly byDue: readonly DueChoice[];
}

export const choicesFor = (
  item: Pick<RemindedItem, 'dueOn'>,
  set: readonly ItemReminder[],
  now: Date,
  /** The mornings are the person's own; the due date is a day of the workspace's. */
  zones: { readonly person: Zone; readonly workspace: string },
): Choices => {
  const isSet = (when: When): boolean =>
    set.some(({ remindAt, daysBefore }) =>
      when.daysBefore === undefined
        ? remindAt !== null && Date.parse(remindAt) === Date.parse(when.remindAt ?? '')
        : daysBefore === when.daysBefore,
    );
  const [tomorrow, monday] = morningsAhead(now, zones.person);
  // On a Sunday the next Monday is tomorrow.
  const mornings = [tomorrow, ...(monday?.at === tomorrow?.at ? [] : [monday])].flatMap((each) =>
    each === undefined || isSet({ remindAt: each.at })
      ? []
      : [{ id: each.id, when: { remindAt: each.at }, at: each.at, morning: each.id }],
  );
  const { dueOn } = item;
  if (dueOn === null) return { mornings, byDue: [] };
  const byDue = DAYS_BEFORE_OFFERED.flatMap((daysBefore) => {
    const at = momentBeforeDue(zones.workspace, dueOn, daysBefore);
    return at.getTime() - now.getTime() < ITEM_REMINDER_AHEAD_MIN_MS || isSet({ daysBefore })
      ? []
      : [
          {
            id: `due-${String(daysBefore)}`,
            when: { daysBefore },
            at: at.toISOString(),
            daysBefore,
          },
        ];
  });
  return { mornings, byDue };
};
