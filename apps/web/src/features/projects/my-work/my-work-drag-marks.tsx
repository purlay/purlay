/** What a drag of My work draws over the list: where the carried row lands, and its copy under the pointer. */
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { pillLook } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import type { MyWorkDragState } from './my-work-drag';
import { RowKey } from './my-work-row';
import { SectionMark } from './move-menu';

// Where the carried row lands: a 2px line in the focus colour with an end dot, across the title column on.
export const DropLine = ({ top }: { readonly top: number }): React.JSX.Element => (
  <div
    aria-hidden="true"
    data-drop-line=""
    className="pointer-events-none absolute right-3 left-3 z-sticky h-0-5 -translate-y-1/2 rounded-pill bg-focus-ring before:absolute before:top-1/2 before:right-full before:size-2 before:-translate-y-1/2 before:rounded-pill before:border-marker before:border-focus-ring before:bg-table-surface"
    style={{ top }}
  />
);

export const LiftedRow = ({
  lifted,
  drag,
  item,
  itemKey,
  keyWidth,
}: {
  readonly lifted: React.RefObject<HTMLDivElement | null>;
  readonly drag: MyWorkDragState;
  /** The carried item. */
  readonly item: WorkItem;
  /** Its key, or `''` where it has none. */
  readonly itemKey: string;
  readonly keyWidth: number | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { target } = drag;
  return (
    <div
      ref={lifted}
      aria-hidden="true"
      data-lifted=""
      className="pointer-events-none fixed top-0 left-0 z-popover flex h-row-comfortable items-center gap-2 rounded-row bg-table-surface pr-3 pl-3 text-row shadow-lift"
      style={{ width: drag.width }}
    >
      <WorkGlyph name="grip" size="sm" className="text-ink-tertiary" />
      <WorkGlyph name="task" className="text-ink-tertiary" />
      {itemKey === '' ? null : <RowKey value={itemKey} width={keyWidth} />}
      <span className="min-w-0 flex-1 truncate text-ink">{item.title}</span>
      {target !== null && target.section !== drag.from ? (
        <span className={cn(pillLook('blue', 'md'), 'animate-fade-in')}>
          <SectionMark section={target.section} />
          {t(`projects.mine.section.${target.section}`)}
        </span>
      ) : null}
    </div>
  );
};
