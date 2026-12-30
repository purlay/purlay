/** What a new item was asked with beside its id, which every way of adding one sends, so it is made once (#2850). */
import type { CreateWorkItemRequest } from '@purlay/types';

export const askedOf = ({
  id,
  ...asked
}: CreateWorkItemRequest): Omit<CreateWorkItemRequest, 'id'> => {
  if (id === undefined) throw new Error('an item is asked for under an id of its own');
  return asked;
};
