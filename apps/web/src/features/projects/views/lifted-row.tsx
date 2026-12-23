/** A List row carried under the pointer (`list-rows.tsx`). */
import type { SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { StatusGlyph } from '../../../ui/status-glyph';
import { hueOfTone, pillLook } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import type { ProjectWork } from './project-views';
import { COL } from './row-look';

/**
 * The copy of a row carried under the pointer while it is dragged (addendum A4): the grip in its select column, its key and title,
 * its status; drawn on the raised surface with the card's lifted shadow.
 */
export const LiftedRow = ({
  item,
  itemKey,
  work,
}: {
  readonly item: SnapshotItem;
  readonly itemKey: string;
  readonly work: ProjectWork;
}): React.JSX.Element => {
  const status = work.project.statuses.find((each) => each.id === item.statusId);
  return (
    <div className="flex h-row-comfortable items-center rounded-row bg-table-surface text-row shadow-lift">
      <span className={cn(COL.check, 'grid place-items-center text-ink-tertiary')}>
        <WorkGlyph name="grip" size="sm" />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2 pr-2 pl-6">
        <span className="min-w-key shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
          {itemKey}
        </span>
        <span className="min-w-0 truncate font-medium text-ink">{item.title}</span>
      </span>
      {status === undefined ? null : (
        <span className={cn(COL.status, 'flex items-center px-2')}>
          <span className={pillLook(hueOfTone(status.tone), 'md')}>
            <StatusGlyph shape={status.glyph} />
            {status.name}
          </span>
        </span>
      )}
    </div>
  );
};
