/**
 * Deleting the chosen items from the bulk bar, one way for the List and the Board (r3 M16, D-508): at once, into the trash, with one
 * toast that says how many went and one Undo that brings them all back. A sub-item goes with its chosen parent, not on its own,
 * since asked for alone too it would be gone already and said as a failure; where that parent stays, it is asked for by itself, as the
 * server judges one named with a parent it keeps (D-511). The deletes, and the Undo's restores, go together, five
 * hundred in a request (D-511). What was refused is named with why, the rest done all the same; what every item would meet (no
 * connection, a session that is over) stops the run. One chosen item is deleted as one is anywhere (`use-delete-item.ts`).
 */
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { whilePersonHere } from '../../../lib/page-person';
import { isNowhere, takesGround } from '../../../ui/focus-home';
import { covering } from '../../../ui/layers';
import { useWorkspace } from '../../shell/workspace';

import { sendMany, type ManyEnd } from '../many-items';
import { isOnItsWay, itemMoveOf, settleItemMove, startItemMove } from '../moves-under-way';
import { useProjectsApi } from '../projects-api';
import { branchOf } from '../project-work';
import type { Undone } from '../parts/chosen-run';
import { pageHeading } from '../parts/kept-place';
import { duringChange } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { useWorkToast } from '../parts/work-toast';
import { useReadItemsAgain } from '../trash-acts';
import type { DeleteGround } from './bulk-ground';
import { outermostChosen } from './bulk-steps';
import {
  byReason,
  inOneLine,
  nextRunTag,
  noneWords,
  useDescribeRunFailure,
  useListed,
  useRunOfMany,
  type LeftOut,
} from './many-said';
import type { DrawnView } from './view-handle';

/** An item in the trash, with what puts it back. */
interface Gone {
  readonly item: SnapshotItem;
  readonly deletionId: string;
  readonly subItems: number;
}

/** Whether the focus is the delete's to place once the items are gone: it fell to the page, or is still in the bar that goes. */
export const focusWithBar = (): boolean =>
  isNowhere() || document.activeElement?.closest('[data-selection-bar]') != null;

/**
 * Once the chosen are gone: the focus to what takes their place, and with no item left to the page's heading, as wherever a view
 * goes with the last of its items (`useKeptPlace`): the two act in either order. Under a panel it is the panel's.
 */
export const placeAfterDelete = (next: string | undefined, view: DrawnView): void => {
  if (next !== undefined) {
    view.current?.focusItem(next);
    return;
  }
  if (covering() === null) pageHeading()?.focus();
  if (focusWithBar()) takesGround();
};

/** Nobody here knows of it: its request went out twice and no answer came. */
const isUnsure = (end: ManyEnd<unknown>): boolean => end.kind === 'left' && end.asked;

/** The failure that left those nobody knows of so: one run is stopped by one. */
const unsureBy = (ends: readonly ManyEnd<unknown>[]): unknown => {
  const end = ends.find(isUnsure);
  return end?.kind === 'left' ? end.failure : null;
};

const isNotFound = (end: ManyEnd<unknown>): boolean =>
  end.kind === 'refused' && codeOf(end.failure) === 'WORK_ITEM_NOT_FOUND';

/** What became of each item a delete asked for. */
interface Ended {
  readonly gone: readonly Gone[];
  /** Gone before this delete: by somebody else, or by the person themselves elsewhere. */
  readonly already: readonly SnapshotItem[];
  readonly unsure: readonly SnapshotItem[];
  readonly left: readonly { readonly item: SnapshotItem; readonly failure: unknown }[];
}

type DeleteEnd = ManyEnd<{
  readonly outcome: 'changed' | 'unchanged';
  readonly deletionId: string;
  readonly subItems: number;
}>;

const endedAs = (items: readonly SnapshotItem[], ends: readonly DeleteEnd[]): Ended => {
  const gone: Gone[] = [];
  const already: SnapshotItem[] = [];
  const unsure: SnapshotItem[] = [];
  const left: { item: SnapshotItem; failure: unknown }[] = [];
  for (const [at, item] of items.entries()) {
    const end = ends[at];
    if (end === undefined) continue;
    if (end.kind === 'done' && (end.answer.outcome === 'changed' || end.again)) {
      const { deletionId, subItems } = end.answer;
      gone.push({ item, deletionId, subItems });
    } else if (end.kind === 'done' || isNotFound(end)) already.push(item);
    else if (isUnsure(end)) unsure.push(item);
    else left.push({ item, failure: end.failure });
  }
  return { gone, already, unsure, left };
};

/** Brings back what a run put in the trash, each as far as it can, and says it once. */
const useRestoreMany = (
  keyOf: (item: SnapshotItem) => string,
): ((gone: readonly Gone[], tag: string) => Promise<void>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const readAgain = useReadItemsAgain();
  const describe = useDescribeRunFailure();
  const { show } = useWorkToast();
  const listed = useListed();
  const run = useRunOfMany();
  return async (gone, tag) => {
    const here = whilePersonHere();
    const ends = await run(
      (onProgress) =>
        sendMany(gone, {
          here,
          onProgress,
          send: (part) =>
            api.restoreWorkItems(workspace.id, {
              deletions: part.map(({ item, deletionId }) => ({ itemId: item.id, deletionId })),
            }),
        }),
      { total: gone.length, tag, doing: 'restore' },
    );
    const back = ends.flatMap((end) => (end.kind === 'done' ? [end.answer] : []));
    const dropped = back.reduce((sum, each) => sum + each.linksDropped, 0);
    const unsure = gone.flatMap(({ item }, at) =>
      ends[at] !== undefined && isUnsure(ends[at]) ? [keyOf(item)] : [],
    );
    const left = gone.flatMap(({ item }, at): LeftOut[] => {
      const end = ends[at];
      if (end === undefined || end.kind === 'done' || isUnsure(end)) return [];
      const reason = isNotFound(end) ? t('projects.trash.notThere') : describe(end.failure);
      return [{ key: keyOf(item), reason }];
    });
    show({
      tag,
      ...(back.length === 0 ? { tone: 'error' as const } : { glyph: 'check' as const }),
      message:
        back.length === 0
          ? t(noneWords('restore', { isUnsure: unsure.length > 0, failure: unsureBy(ends) }))
          : t('projects.trash.restoredMany', { count: back.length }),
      ...inOneLine([
        dropped === 0 ? null : t('projects.trash.linksDropped', { count: dropped }),
        unsure.length === 0 ? null : t('projects.bulk.unknown', { items: listed(unsure) }),
        ...[...byReason(left)].map(([reason, keys]) =>
          t('projects.trash.notRestored', { items: listed(keys), reason }),
        ),
      ]),
    });
    if (here()) await readAgain();
  };
};

/** Nothing was left undone. */
const ALL_DONE: Undone = { ids: [], unsure: false };

/** What is asked for of `open`, and what is not, with why. */
interface Turns {
  /**
   * The next to ask for, in one run: those no other still to go holds. One that stays (not the person's to delete, or refused) holds
   * nothing back: the chosen under it have their turn. One that goes with its parent is never asked about.
   */
  readonly next: () => readonly SnapshotItem[];
  readonly stays: (itemId: string) => void;
  readonly notAsked: readonly { readonly item: SnapshotItem; readonly reason: string }[];
}

const turnsOf = (
  all: readonly SnapshotItem[],
  open: ReadonlySet<string>,
  refuses: DeleteGround['refuses'],
): Turns => {
  const going = new Set(open);
  const asked = new Set<string>();
  const notAsked: { item: SnapshotItem; reason: string }[] = [];
  const next = (): readonly SnapshotItem[] => {
    const turn: SnapshotItem[] = [];
    const before = notAsked.length;
    for (const item of outermostChosen(all, going)) {
      if (asked.has(item.id)) continue;
      const reason = refuses(item);
      if (reason === null) turn.push(item);
      else {
        notAsked.push({ item, reason });
        going.delete(item.id);
      }
    }
    if (notAsked.length > before) return next();
    for (const { id } of turn) asked.add(id);
    return turn;
  };
  return {
    next,
    stays: (itemId): void => {
      going.delete(itemId);
    },
    notAsked,
  };
};

/** Deletes the chosen items, resolving once the items are read again, with those it could not delete. */
export const useBulkDelete = ({
  items: itemsNow,
  keyOf,
  projectIdOf,
  refuses,
  refusalOf,
  deleteOne,
  leave,
}: DeleteGround): ((chosen: ReadonlySet<string>) => Promise<Undone>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const readAgain = useReadItemsAgain();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const listed = useListed();
  const run = useRunOfMany();
  const restoreMany = useRestoreMany(keyOf);
  /** What the toast says first: what was deleted, else what somebody else had, else that nothing was, as far as is known. */
  const headline = (moved: number, already: number, otherwise: PlainKey): string => {
    if (moved > 0) return t('projects.trash.movedMany', { count: moved });
    if (already > 0) return t('projects.trash.alreadyMany', { count: already });
    return t(otherwise);
  };
  const send = (
    items: readonly SnapshotItem[],
    { here, tag }: { readonly here: () => boolean; readonly tag: string },
  ): Promise<readonly DeleteEnd[]> =>
    run(
      (onProgress) =>
        sendMany(items, {
          here,
          onProgress,
          send: (part) =>
            api.deleteWorkItems(workspace.id, { itemIds: part.map((item) => item.id) }),
        }),
      { total: items.length, tag, doing: 'delete' },
    );
  return async (chosen) => {
    const all = itemsNow();
    /** The items with everything under them. */
    const under = (rows: readonly SnapshotItem[]): readonly SnapshotItem[] => {
      const ids = new Set(rows.flatMap((row) => [...branchOf(all, row.id)]));
      return all.filter((each) => ids.has(each.id));
    };
    // Asked once: the bar stands until the items are gone, and may be pressed again.
    const open = all.filter(
      (item) => chosen.has(item.id) && !isOnItsWay(itemMoveOf(client, projectIdOf(item), item.id)),
    );
    const turns = turnsOf(all, new Set(open.map((item) => item.id)), refuses);
    const first = turns.next();
    const { notAsked } = turns;
    const [only] = open;
    if (only === undefined) return ALL_DONE;
    if (open.length === 1 && first.length === 1 && deleteOne !== null) {
      const state = await deleteOne(only);
      return state === 'refused' || state === 'unsure'
        ? { ids: [only.id], unsure: state === 'unsure' }
        : ALL_DONE;
    }
    const tag = nextRunTag('trash');
    const here = whilePersonHere();
    return await duringChange(async (change) => {
      const going = under(first);
      for (const row of going)
        startItemMove(client, projectIdOf(row), row.id, { state: 'deleting', row });
      const items: SnapshotItem[] = [];
      const ends: DeleteEnd[] = [];
      for (let turn = first; turn.length > 0; turn = turns.next()) {
        const answers = await send(turn, { here, tag });
        // One gone already took what was under it along.
        for (const [at, item] of turn.entries()) {
          const end = answers[at];
          if (end?.kind === 'refused' && !isNotFound(end)) turns.stays(item.id);
        }
        items.push(...turn);
        ends.push(...answers);
      }
      const { gone, already, unsure, left } = endedAs(items, ends);
      const notMoved = [
        ...notAsked.map(({ item, reason }) => ({ key: keyOf(item), reason })),
        ...left.map(({ item, failure }) => ({
          key: keyOf(item),
          reason: refusalOf(item, failure),
        })),
      ];
      const subItems = gone.reduce((sum, each) => sum + each.subItems, 0);
      const said = {
        tag,
        ...(gone.length + already.length === 0
          ? { tone: 'error' as const }
          : { glyph: 'trash' as const }),
        message: headline(
          gone.length,
          already.length,
          noneWords('delete', { isUnsure: unsure.length > 0, failure: unsureBy(ends) }),
        ),
        ...inOneLine([
          subItems === 0 ? null : t('projects.trash.movedManyUnder', { count: subItems }),
          unsure.length === 0
            ? null
            : t('projects.bulk.unknown', { items: listed(unsure.map(keyOf)) }),
          already.length === 0 || gone.length === 0
            ? null
            : t('projects.trash.alreadyMany', { count: already.length }),
          ...[...byReason(notMoved)].map(([reason, keys]) =>
            t('projects.trash.notMoved', { items: listed(keys), reason }),
          ),
        ]),
      };
      change.end(() => {
        if (gone.length === 0) show(said);
        else
          undoable.show(said, async () => {
            await restoreMany(gone, tag);
            return 'said';
          });
      });
      const went = under([...gone.map((each) => each.item), ...already]);
      const wentIds = new Set(went.map((item) => item.id));
      if (here()) {
        leave(went);
        await readAgain();
      }
      for (const row of going) settleItemMove(client, projectIdOf(row), row.id, null);
      return {
        // One under a parent that nobody knows of, or that a run cut short left, stays chosen with it.
        ids: open.flatMap(({ id }) => (wentIds.has(id) ? [] : [id])),
        unsure: unsure.length > 0,
      };
    });
  };
};
