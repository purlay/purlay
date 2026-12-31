/** One line of the assigned work's list, drawn by its kind. */
import type { WorkItem } from '@purlay/types';
import type { RowAttributes } from '../../../ui/windowed-rows';
import { blockerWords, type BlockedEntry } from '../blocking';
import type { HealthShape } from '../parts/pill';
import { doneItemHref } from './done-lately';
import type { RowProject } from './my-work-data';
import { DoneHeadRow, DoneItemRow, DoneNoteRow } from './my-work-done-rows';
import type { MyWorkDragState } from './my-work-drag';
import { SectionHeadRow, type HeadRuns } from './my-work-head-row';
import { ItemRow, type ItemRowRuns } from './my-work-item-row';
import type { Line } from './my-work-lines';
import { MyWorkRow, type RowActions } from './my-work-row';
import { AddRow, EmptyRow, type AddLines } from './my-work-section-rows';
import type { SectionKey } from './model';

/** What every line of the list is drawn from. */
export interface LineView {
  readonly canEdit: boolean;
  readonly phone: boolean;
  readonly reduced: boolean;
  readonly today: string;
  readonly slug: string;
  readonly search: string;
  readonly sections: Readonly<Record<SectionKey, readonly WorkItem[]>>;
  readonly counts: Readonly<Record<SectionKey, number>>;
  readonly health: ReadonlyMap<string, HealthShape>;
  readonly projectOf: (item: WorkItem) => RowProject | undefined;
  readonly keyWidth: number | null;
  readonly blockedOf: (itemId: string) => BlockedEntry | undefined;
  readonly chosen: ReadonlySet<string>;
  /** The row M was last pressed on, and how often. */
  readonly moveAsked: { readonly id: string; readonly n: number };
  /** The item whose context menu is open. */
  readonly menuFor: string | null;
  readonly drag: MyWorkDragState | null;
  readonly actions: RowActions;
  readonly headRuns: HeadRuns;
  readonly itemRuns: ItemRowRuns;
  readonly add: AddLines;
  readonly inner: React.RefObject<Map<string, HTMLElement>>;
  readonly indexOf: (line: Line) => number;
  readonly toggleDone: () => void;
  readonly retryDone: () => void;
  readonly openHref: (href: string) => void;
}

const AssignedItemLine = ({
  line,
  attributes,
  view,
}: {
  readonly line: Extract<Line, { kind: 'item' }>;
  readonly attributes: RowAttributes;
  readonly view: LineView;
}): React.JSX.Element => {
  const { item } = line;
  const chosen = view.chosen.has(item.id);
  const blocked = view.blockedOf(item.id);
  return (
    <ItemRow
      line={line}
      attributes={attributes}
      chosen={chosen}
      menuOpen={view.menuFor === item.id}
      carried={view.drag?.itemId === item.id}
      phone={view.phone}
      inner={view.inner}
      runs={view.itemRuns}
    >
      <MyWorkRow
        item={item}
        project={view.projectOf(item)}
        health={item.projectId === null ? undefined : view.health.get(item.projectId)}
        section={line.section}
        counts={view.counts}
        today={view.today}
        blockedCount={blocked?.count ?? 0}
        firstBlocker={blocked === undefined ? '' : blockerWords(blocked.first)}
        canEdit={view.canEdit}
        chosen={chosen}
        reduced={view.reduced}
        moveAsked={view.moveAsked.id === item.id ? view.moveAsked.n : 0}
        keyWidth={view.keyWidth}
        actions={view.actions}
      />
    </ItemRow>
  );
};

export const AssignedLine = ({
  line,
  attributes,
  view,
}: {
  readonly line: Line;
  readonly attributes: RowAttributes;
  readonly view: LineView;
}): React.JSX.Element => {
  switch (line.kind) {
    case 'doneHead':
      return <DoneHeadRow line={line} attributes={attributes} onToggle={view.toggleDone} />;
    case 'doneNote':
      return <DoneNoteRow line={line} attributes={attributes} onRetry={view.retryDone} />;
    case 'done': {
      const { item } = line;
      return (
        <DoneItemRow
          line={line}
          attributes={attributes}
          onOpen={() => {
            view.openHref(doneItemHref(view.slug, item));
          }}
          project={view.projectOf(item)}
          health={item.projectId === null ? undefined : view.health.get(item.projectId)}
          today={view.today}
          keyWidth={view.keyWidth}
        />
      );
    }
    case 'head': {
      const target = view.drag?.target ?? null;
      const dropping = target?.section === line.section && view.drag?.from !== line.section;
      return (
        <SectionHeadRow
          line={line}
          attributes={attributes}
          canEdit={view.canEdit}
          dropping={dropping}
          whole={dropping && target.whole}
          runs={view.headRuns}
        />
      );
    }
    case 'empty': {
      const target = view.drag?.target ?? null;
      return (
        <EmptyRow
          line={line}
          attributes={attributes}
          whole={target?.section === line.section && target.whole}
          search={view.search}
          held={view.sections[line.section].length}
        />
      );
    }
    case 'add':
      return (
        <AddRow line={line} attributes={attributes} add={view.add} at={() => view.indexOf(line)} />
      );
    case 'item':
      return <AssignedItemLine line={line} attributes={attributes} view={view} />;
  }
};
