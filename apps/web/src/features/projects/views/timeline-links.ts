/**
 * The Timeline's dependencies (design 2026-12-12 `timeline-calendar-v1`, D-397, D-403), pure: which `blocks` links are drawn,
 * which of them are conflicts, what each item is blocked by, the critical path and the slack after a bar, and the route an
 * arrow takes between two rows.
 *
 * - **One definition of an item's days** for the arrows, the conflicts, the path and the slack: the days it is drawn over
 *   (`spanOf`: an assumed start, an open bar of three days), so what a bar says and what its arrow says never disagree. An item
 *   of another project is drawn over the days its link carries (`LinkedItem`), with no estimate.
 * - **A conflict** is a successor that starts on the day its blocker ends or before (D-397).
 * - **Slack** is `criticalPath`'s, in working days; where it is drawn is from the day after an item ends to the day before the
 *   earliest item it blocks starts, and only for an item off the path.
 */
import { criticalPath, type WorkItemLink } from '@purlay/types';
import { dayName, dayNumber, type Span } from './timeline-model';

export type DependencyLink = Pick<WorkItemLink, 'id' | 'kind' | 'sourceId' | 'targetId'>;

export interface Dependency {
  readonly id: string;
  readonly blocker: string;
  readonly successor: string;
  readonly blockerSpan: Span;
  readonly successorSpan: Span;
  /** Which end is an item of another project, which has no row here: its arrow is a stub with a marker. */
  readonly elsewhere: 'blocker' | 'successor' | null;
  readonly conflict: boolean;
}

/** The `blocks` links whose two ends have days, as arrows: an end is this project's (`own`) or another's (`outside`). */
export const dependenciesOf = (
  links: readonly DependencyLink[],
  own: ReadonlyMap<string, Span>,
  outside: ReadonlyMap<string, Span>,
): readonly Dependency[] => {
  const dependencies: Dependency[] = [];
  for (const link of links) {
    if (link.kind !== 'blocks') continue;
    const blockerOwn = own.get(link.sourceId);
    const successorOwn = own.get(link.targetId);
    const blockerSpan = blockerOwn ?? outside.get(link.sourceId);
    const successorSpan = successorOwn ?? outside.get(link.targetId);
    if (blockerSpan === undefined || successorSpan === undefined) continue;
    if (blockerOwn === undefined && successorOwn === undefined) continue;
    dependencies.push({
      id: link.id,
      blocker: link.sourceId,
      successor: link.targetId,
      blockerSpan,
      successorSpan,
      elsewhere:
        blockerOwn === undefined ? 'blocker' : successorOwn === undefined ? 'successor' : null,
      conflict: successorSpan.start <= blockerSpan.end,
    });
  }
  return dependencies;
};

/** The item at the other end of a link, and whether it is another project's. */
export interface Related {
  readonly id: string;
  readonly elsewhere: boolean;
}

export interface ItemLinks {
  readonly blockedBy: readonly Related[];
  readonly blocks: readonly Related[];
  /** The blockers this item starts on the day of or before the end of. */
  readonly conflictsWith: readonly Related[];
  /** Every dependency it is an end of: what a row in sight draws. */
  readonly dependencies: readonly Dependency[];
}

interface Building {
  blockedBy: Related[];
  blocks: Related[];
  conflictsWith: Related[];
  dependencies: Dependency[];
}

/** Each item's links, in one pass: a window of rows reads the arrows of its rows, never scans the links. */
export const linksByItem = (
  dependencies: readonly Dependency[],
): ReadonlyMap<string, ItemLinks> => {
  const items = new Map<string, Building>();
  const of = (id: string): Building => {
    let held = items.get(id);
    if (held === undefined) {
      held = { blockedBy: [], blocks: [], conflictsWith: [], dependencies: [] };
      items.set(id, held);
    }
    return held;
  };
  for (const each of dependencies) {
    const blocker = of(each.blocker);
    const successor = of(each.successor);
    blocker.dependencies.push(each);
    successor.dependencies.push(each);
    blocker.blocks.push({ id: each.successor, elsewhere: each.elsewhere === 'successor' });
    const from = { id: each.blocker, elsewhere: each.elsewhere === 'blocker' };
    successor.blockedBy.push(from);
    if (each.conflict) successor.conflictsWith.push(from);
  }
  return items;
};

/** Working days an item off the path can slip, and the days they lie over, from the day after it to the day before its successor. */
export interface Slack {
  readonly days: number;
  readonly from: number;
  readonly to: number;
}

export type CriticalView =
  | { readonly cycle: string }
  | {
      readonly cycle: null;
      /** Blocker first. */
      readonly path: ReadonlySet<string>;
      /** The last day of the path; `null` when nothing dated is linked. */
      readonly endsOn: number | null;
      readonly slack: ReadonlyMap<string, Slack>;
    };

export const criticalViewOf = (
  spans: ReadonlyMap<string, Span>,
  dependencies: readonly Dependency[],
  isWorkday: (day: string) => boolean,
): CriticalView => {
  const linked = new Set(dependencies.flatMap((each) => [each.blocker, each.successor]));
  const items = [...linked].flatMap((id) => {
    const span = spans.get(id);
    return span === undefined
      ? []
      : [{ id, startsOn: dayName(span.start), dueOn: dayName(span.end) }];
  });
  const found = criticalPath(
    items,
    dependencies.map((each) => ({
      kind: 'blocks',
      sourceId: each.blocker,
      targetId: each.successor,
    })),
    isWorkday,
  );
  if (found.cycle !== null) return { cycle: found.cycle };
  const path = new Set(found.path);
  const earliest = new Map<string, number>();
  for (const each of dependencies)
    earliest.set(
      each.blocker,
      Math.min(earliest.get(each.blocker) ?? Number.POSITIVE_INFINITY, each.successorSpan.start),
    );
  const slack = new Map<string, Slack>();
  for (const [id, days] of found.slack) {
    const span = spans.get(id);
    const before = earliest.get(id);
    if (days === 0 || path.has(id) || span === undefined || before === undefined) continue;
    slack.set(id, { days, from: span.end + 1, to: before - 1 });
  }
  return {
    cycle: null,
    path,
    endsOn: found.endsOn === null ? null : dayNumber(found.endsOn),
    slack,
  };
};

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The corner of an elbow, rounded. */
const ELBOW = 4;
/** How far a line runs out of its blocker before it turns, and the length of its head. */
const LEAD = 8;
const HEAD = 6;
const HEAD_HALF = 4;
/** An arrow needs this much room between the two ends to turn in; with less it runs back under the blocker's row. */
const ROOM = 20;

/**
 * An arrow's path from the blocker's end to the successor's start, and its head (straight when both are on one row): out of the blocker, down or up a column of its
 * own and into the successor. With less than `ROOM` between them it drops half a row, runs back under the blocker and comes
 * in from the left, so a successor that starts before its blocker ends is still told by a line that goes back.
 */
export const routeOf = (
  from: Point,
  to: Point,
  rowHeight: number,
): { readonly line: string; readonly head: string } => {
  const sign = to.y > from.y ? 1 : -1;
  const turn = ELBOW * sign;
  const line =
    to.y === from.y
      ? `M${String(from.x)} ${String(from.y)}H${String(to.x - HEAD)}`
      : to.x - from.x >= ROOM
        ? `M${String(from.x)} ${String(from.y)}H${String(from.x + LEAD - ELBOW)}q${String(ELBOW)} 0 ${String(ELBOW)} ${String(turn)}V${String(to.y - turn)}q0 ${String(turn)} ${String(ELBOW)} ${String(turn)}H${String(to.x - HEAD)}`
        : `M${String(from.x)} ${String(from.y)}h${String(LEAD)}V${String(from.y + (sign * rowHeight) / 2)}H${String(to.x - ROOM + HEAD)}V${String(to.y)}H${String(to.x - HEAD)}`;
  const head = `M${String(to.x - HEAD)} ${String(to.y - HEAD_HALF)}L${String(to.x)} ${String(to.y)}L${String(to.x - HEAD)} ${String(to.y + HEAD_HALF)}Z`;
  return { line, head };
};
