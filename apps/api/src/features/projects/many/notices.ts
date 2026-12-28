/**
 * The notices of a write of many items: one for each person and kind of news, however many items it is of. It names the first and
 * says how many more there are (`others`), so an assignment of two hundred items is one line in an inbox and not two hundred.
 */
import type { ModuleNotice } from '../../../platform/ports/notification-sink';

/** One notice for each person of these, all of one kind, and of one state where they name one. */
export const gathered = (notices: readonly ModuleNotice[]): readonly ModuleNotice[] => {
  const byPerson = new Map<string, { readonly first: ModuleNotice; others: number }>();
  for (const notice of notices) {
    const person = `${notice.recipientId} ${String(notice.params['state'] ?? '')}`;
    const told = byPerson.get(person);
    if (told === undefined) byPerson.set(person, { first: notice, others: 0 });
    else told.others += 1;
  }
  return [...byPerson.values()].map(({ first, others }) =>
    others === 0 ? first : { ...first, params: { ...first.params, others } },
  );
};
