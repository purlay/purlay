/**
 * Which of My work's lists its address names (D-532): the work assigned to the person, the items they made, or those they
 * follow, and for the last two whether the open ones or the done. In the address, so Back, a reload and a link keep it.
 */
import { MY_WORK_LISTS, type MyWorkList, type WorkItemState } from '@purlay/types';

const MINE_LISTS = ['assigned', ...MY_WORK_LISTS] as const;
export type MineList = (typeof MINE_LISTS)[number];

const LIST = 'list';
const STATE = 'state';

export interface MineAddress {
  readonly list: MineList;
  readonly state: WorkItemState;
}

/** The lists a person has. A guest makes no items, so they have no list of them. */
export const mineListsFor = (guest: boolean): readonly MineList[] =>
  guest ? MINE_LISTS.filter((list) => list !== 'made') : MINE_LISTS;

/** The address read: a list the person does not have, or one there is not, is the assigned work, which is open. */
export const readMineAddress = (search: string, guest: boolean): MineAddress => {
  const params = new URLSearchParams(search);
  const list = mineListsFor(guest).find((each) => each === params.get(LIST)) ?? 'assigned';
  return { list, state: list !== 'assigned' && params.get(STATE) === 'done' ? 'done' : 'open' };
};

/** The query of an address, without its `?` and without what is the default. */
export const mineSearch = ({ list, state }: MineAddress): string => {
  const params = new URLSearchParams();
  if (list !== 'assigned') {
    params.set(LIST, list);
    if (state === 'done') params.set(STATE, state);
  }
  return params.toString();
};

export const isPagedList = (list: MineList): list is MyWorkList => list !== 'assigned';
