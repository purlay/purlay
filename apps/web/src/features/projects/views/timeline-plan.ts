/**
 * What the Timeline's links make of a project (D-403): the arrows to draw, the critical path, and for each item what it is
 * blocked by, what it blocks, whether it starts before a blocker ends and the slack after it. All of it is derived from the
 * project's whole snapshot, never from the rows a search or a fold leaves in sight, so a conflict, a name or the path does not
 * change with the view; only which arrows are drawn does.
 */
import { useMemo } from 'react';
import type { LinkedItem, SnapshotItem, WorkItemLink } from '@purlay/types';
import {
  criticalViewOf,
  dependenciesOf,
  linksByItem,
  type CriticalView,
  type ItemLinks,
  type Related,
  type Slack,
} from './timeline-links';
import { dayNumber, isWeekend, spanOf, spansOf, type Span } from './timeline-model';
import type { RowMarks } from './timeline-words';

/** What a row and its bar say of the item's links. */
export interface ItemMarks extends RowMarks {
  /** What it blocks, each by its key, for its card. */
  readonly blocks: readonly string[];
  /** The days the slack hatches, when the critical path is shown. */
  readonly slack: Slack | null;
}

export interface TimelinePlan {
  readonly links: ReadonlyMap<string, ItemLinks>;
  /** Only items that have a link have marks. */
  readonly marks: ReadonlyMap<string, ItemMarks>;
  /** The items on the critical path, when it is shown; empty otherwise. */
  readonly critical: ReadonlySet<string>;
  readonly view: CriticalView;
  /** What an item is called where its links name it: its key, or its title with "other project" for another project's. */
  readonly names: ReadonlyMap<string, string>;
}

const NOBODY: ReadonlySet<string> = new Set();

const isWorkday = (day: string): boolean => !isWeekend(dayNumber(day));

/** An item of another project is drawn over the days its link carries, with no estimate to assume a start from. */
const outsideSpans = (linked: readonly LinkedItem[]): ReadonlyMap<string, Span> => {
  const made = new Map<string, Span>();
  for (const each of linked) {
    const span = spanOf({ startsOn: each.startsOn, dueOn: each.dueOn, estimateMinutes: null });
    if (span !== null) made.set(each.id, span);
  }
  return made;
};

export const useTimelinePlan = ({
  items,
  links,
  linkedItems,
  isContainer,
  keyOf,
  otherProject,
  showCritical,
}: {
  /** Every item of the project, whatever the view's filter leaves. */
  readonly items: readonly SnapshotItem[];
  readonly links: readonly WorkItemLink[];
  readonly linkedItems: readonly LinkedItem[];
  readonly isContainer: (item: SnapshotItem) => boolean;
  readonly keyOf: (item: SnapshotItem) => string;
  /** "other project", said after the key of an item that is another's. */
  readonly otherProject: string;
  readonly showCritical: boolean;
}): TimelinePlan => {
  const own = useMemo(() => spansOf(items, isContainer), [items, isContainer]);
  const outside = useMemo(() => outsideSpans(linkedItems), [linkedItems]);
  const dependencies = useMemo(() => dependenciesOf(links, own, outside), [links, own, outside]);
  const byItem = useMemo(() => linksByItem(dependencies), [dependencies]);
  const view = useMemo(
    () => criticalViewOf(new Map([...outside, ...own]), dependencies, isWorkday),
    [outside, own, dependencies],
  );
  const names = useMemo(() => {
    const made = new Map<string, string>();
    for (const each of linkedItems)
      made.set(each.id, `${each.key ?? each.title} (${otherProject})`);
    for (const each of items) made.set(each.id, keyOf(each) || each.title);
    return made;
  }, [items, linkedItems, keyOf, otherProject]);

  const marks = useMemo(() => {
    const nameOf = (related: Related): string => names.get(related.id) ?? related.id;
    const critical = showCritical && view.cycle === null ? view.path : NOBODY;
    const slacks = showCritical && view.cycle === null ? view.slack : new Map<string, Slack>();
    const made = new Map<string, ItemMarks>();
    for (const [id, each] of byItem) {
      const slack = slacks.get(id) ?? null;
      made.set(id, {
        blockedBy: each.blockedBy.map(nameOf),
        conflictsWith: each.conflictsWith.map(nameOf),
        blocks: each.blocks.map(nameOf),
        critical: critical.has(id),
        slackDays: slack?.days ?? 0,
        slack,
      });
    }
    return made;
  }, [byItem, names, view, showCritical]);

  return {
    links: byItem,
    marks,
    critical: showCritical && view.cycle === null ? view.path : NOBODY,
    view,
    names,
  };
};
