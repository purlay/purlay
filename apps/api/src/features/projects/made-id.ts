/**
 * The id a client gives what it asks to be made. Items and projects are listed and paged by their ids, so one is a UUIDv7 and never
 * from the future: that one would stand first in every list for good (D-33, whose bound this is).
 *
 * Asked only of what is about to be made: an id that is there already for its maker is answered before. **There is no bound
 * behind**, as Chat has: a window begun this morning has had its id since then.
 */
import { MESSAGE_ID_SKEW, isMessageIdShape, messageIdTime } from '@purlay/types';
import { invalid } from './item-row';

export const requireMadeId = (id: string, now: Date, what: 'item' | 'project'): void => {
  if (!isMessageIdShape(id)) throw invalid('id', `Give the ${what} a UUIDv7 as its id.`);
  if (messageIdTime(id) > now.getTime() + MESSAGE_ID_SKEW.aheadMs)
    throw invalid('id', `Give the ${what} an id made now, not one of a later time.`);
};
