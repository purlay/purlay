/** An item that repeats as the server keeps it (D-521), its days by the calendar both share, for the tests of the screens that read and set one. */
import {
  dayInZone,
  nextDayOf,
  type CreateItemRepeatRequest,
  type ItemRepeat,
  type ItemTemplateNode,
  type UpdateItemRepeatRequest,
} from '@purlay/types';
import type {
  ItemRead,
  ItemRepeatsApi,
  RepeatRead,
} from '../../../data/endpoints/projects-item-repeats';
import { ApiError } from '../../../data/errors';
import { IDS } from '../../../testing/fixtures';
import { systemClock } from '../../../system-clock';
import { ITEMS, PROJECT_ID, TASK, id, item, must, recordOf } from './project-world';

/** The item that repeats: Tadilat firması seçimi. */
export const REPEATED = id(4);

const PLAIN = {
  typeId: TASK,
  priority: 'none',
  body: '',
  bodyFormat: 'markdown',
  fieldValues: {},
} as const satisfies Partial<ItemTemplateNode>;

export const aRepeat = (over: Partial<ItemRepeat> = {}): ItemRepeat => ({
  id: id(1100),
  title: 'Tadilat firması seçimi',
  assigneeId: IDS.me,
  contains: false,
  itemsUnder: 0,
  parentId: id(1),
  parentLeft: false,
  rule: { unit: 'week', every: 1, weekdays: [1] },
  nextOn: '2027-01-04',
  pausedAt: null,
  setBy: IDS.me,
  startsOn: '2026-12-07',
  endsOn: null,
  refusal: null,
  left: [],
  madeOn: '2026-12-28',
  createdAt: '2026-12-07T09:00:00.000Z',
  updatedAt: '2026-12-07T09:00:00.000Z',
  definition: {
    v: 1,
    contains: false,
    items: [
      {
        key: 'n1',
        title: 'Tadilat firması seçimi',
        ...PLAIN,
        labelIds: [],
        assigneeId: IDS.me,
        dueOffsetDays: 2,
      },
    ],
  },
  ...over,
});

/** What a repeat keeps of an item, with as many under it as the project has. */
const copyOf = (
  itemId: string,
): Pick<ItemRepeat, 'title' | 'itemsUnder' | 'assigneeId' | 'parentId' | 'definition'> => {
  const from = must(ITEMS.find((each) => each.id === itemId));
  return {
    title: from.title,
    itemsUnder: ITEMS.filter(({ parentId }) => parentId === itemId).length,
    assigneeId: from.assigneeId,
    parentId: from.parentId,
    definition: {
      v: 1,
      contains: false,
      items: [
        {
          ...PLAIN,
          labelIds: [],
          key: 'n1',
          title: from.title,
          ...(from.assigneeId === null ? {} : { assigneeId: from.assigneeId }),
        },
        ...ITEMS.filter(({ parentId }) => parentId === itemId).map((under, at) => ({
          ...PLAIN,
          labelIds: [],
          key: `n${String(at + 2)}`,
          parentKey: 'n1',
          title: under.title,
        })),
      ],
    },
  };
};

type Call = keyof ItemRepeatsApi | 'workItem';

export interface ItemRepeatsServer {
  readonly api: ItemRepeatsApi & {
    readonly workItem: (workspaceId: string, itemId: string) => Promise<ItemRead>;
  };
  readonly now: () => ItemRepeat | null;
  /** Any of the project's, by its id. */
  readonly one: (repeatId: string) => ItemRepeat | undefined;
  /** Somebody else's change, a delete as null. */
  readonly elsewhere: (change: (repeat: ItemRepeat | null) => ItemRepeat | null) => void;
  readonly set: CreateItemRepeatRequest[];
  readonly changed: UpdateItemRepeatRequest[];
  readonly deleted: string[];
}

/** `lose` is asked once the work is done: true loses the answer. `refuse` is asked before: what it gives is what the request fails with. */
export const itemRepeatsServer = (
  first: ItemRepeat | null,
  {
    refuse = (): null => null,
    lose = (): boolean => false,
    of = {},
    beside = [],
    zone = 'UTC',
  }: {
    readonly refuse?: (call: Call, times: number) => Error | null;
    readonly lose?: (call: Call, times: number) => boolean;
    /** What the item says of the repeat beside where it stands. */
    readonly of?: Partial<RepeatRead>;
    /** The project's other repeats, whose items this server does not name. */
    readonly beside?: readonly ItemRepeat[];
    readonly zone?: string;
  } = {},
): ItemRepeatsServer => {
  let repeat = first;
  let others = beside;
  let writes = 0;
  const times = new Map<Call, number>();
  const set: CreateItemRepeatRequest[] = [];
  const changed: UpdateItemRepeatRequest[] = [];
  const deleted: string[] = [];
  const today = (): string => dayInZone(zone, systemClock.now().toISOString());
  const answer = async <T>(call: Call, work: () => T): Promise<T> => {
    await Promise.resolve();
    const time = (times.get(call) ?? 0) + 1;
    times.set(call, time);
    const failure = refuse(call, time);
    if (failure !== null) throw failure;
    const done = work();
    if (lose(call, time)) throw new ApiError(0, 'NETWORK', 'Lost.');
    return done;
  };
  const all = (): readonly ItemRepeat[] => [...(repeat === null ? [] : [repeat]), ...others];
  const written = (next: ItemRepeat): ItemRepeat => {
    writes += 1;
    const saved = { ...next, updatedAt: `2026-12-30T10:00:0${String(writes)}.000Z` };
    if (others.some((each) => each.id === saved.id))
      others = others.map((each) => (each.id === saved.id ? saved : each));
    else repeat = saved;
    return saved;
  };
  const held = (repeatId: string): ItemRepeat => {
    const found = all().find((each) => each.id === repeatId);
    if (found === undefined) throw new ApiError(404, 'ITEM_REPEAT_NOT_FOUND', 'Gone.');
    return found;
  };
  const never = (): ApiError =>
    new ApiError(400, 'VALIDATION_FAILED', 'Refused.', { endsOn: 'It would not come again.' });

  return {
    now: () => repeat,
    one: (repeatId) => all().find((each) => each.id === repeatId),
    elsewhere: (change): void => {
      const next = change(repeat);
      if (next === null) repeat = null;
      else written(next);
    },
    set,
    changed,
    deleted,
    api: {
      workItem: (_workspace, itemId) =>
        answer('workItem', () => ({
          ...recordOf(ITEMS.find((each) => each.id === itemId) ?? item(99)),
          ...(repeat === null || itemId !== REPEATED
            ? {}
            : {
                repeat: {
                  id: repeat.id,
                  projectId: PROJECT_ID,
                  occursOn: repeat.startsOn,
                  rule: repeat.rule,
                  nextOn: repeat.nextOn,
                  pausedAt: repeat.pausedAt,
                  setBy: repeat.setBy,
                  ...of,
                },
              }),
        })),
      itemRepeats: () =>
        answer('itemRepeats', () => ({
          projectId: PROJECT_ID,
          repeats: [...all()],
        })),
      itemRepeat: (_workspace, _project, repeatId) => answer('itemRepeat', () => held(repeatId)),
      createItemRepeat: (_workspace, _project, input): Promise<ItemRepeat> => {
        set.push(input);
        return answer('createItemRepeat', () => {
          if (repeat !== null) {
            if (repeat.id === input.id) return repeat;
            throw new ApiError(409, 'ITEM_HAS_REPEAT', 'It repeats.');
          }
          const startsOn = today();
          const endsOn = input.endsOn ?? null;
          const nextOn = nextDayOf({
            rhythm: { rule: input.rule, startsOn, endsOn },
            dueOn: null,
            madeOn: startsOn,
            today: startsOn,
          });
          if (nextOn === null) throw never();
          return written(
            aRepeat({
              id: input.id,
              rule: input.rule,
              startsOn,
              endsOn,
              nextOn,
              madeOn: startsOn,
              createdAt: systemClock.now().toISOString(),
            }),
          );
        });
      },
      updateItemRepeat: (_workspace, _project, repeatId, input): Promise<ItemRepeat> => {
        changed.push(input);
        return answer('updateItemRepeat', () => {
          const was = held(repeatId);
          if (was.updatedAt !== input.expectedUpdatedAt)
            throw new ApiError(409, 'ITEM_REPEAT_CHANGED', 'Changed.');
          const rule = input.rule ?? was.rule;
          const endsOn = input.endsOn === undefined ? was.endsOn : input.endsOn;
          const startsOn = input.rule === undefined ? was.startsOn : today();
          const isPaused = input.paused ?? was.pausedAt !== null;
          const nextOn = nextDayOf({
            rhythm: { rule, startsOn, endsOn },
            dueOn: input.rule === undefined ? was.nextOn : null,
            madeOn: was.madeOn,
            today: today(),
          });
          if (nextOn === null && input.paused === undefined) throw never();
          return written({
            ...was,
            ...(input.fromItemId === undefined ? {} : copyOf(input.fromItemId)),
            rule,
            endsOn,
            startsOn,
            nextOn: isPaused ? null : nextOn,
            pausedAt: isPaused ? (was.pausedAt ?? systemClock.now().toISOString()) : null,
            refusal: null,
          });
        });
      },
      deleteItemRepeat: (_workspace, _project, repeatId): Promise<void> => {
        deleted.push(repeatId);
        return answer('deleteItemRepeat', () => {
          held(repeatId);
          others = others.filter((each) => each.id !== repeatId);
          if (repeat?.id === repeatId) repeat = null;
        });
      },
    },
  };
};
