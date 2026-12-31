/** The line a column's Add item opens, and what a card made there takes of the column. */
import type { CreateWorkItemRequest, WorkItem } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useCreateItem, useNewTitle } from '../item-change';
import { requestDetail } from '../parts/work-toast';
import { WorkGlyph } from '../parts/work-glyph';
import { currentStageOf } from '../project-work';
import { TitleSaid } from '../title-said';
import type { BoardLane } from './board-lanes';
import type { ProjectWork } from './project-views';

/**
 * What a card made in a column takes of it: its status, its person, its priority (#2209), its label (D-528) or its option (#2203);
 * nobody's, No priority's, No label's and Empty's are made as any, with nothing of theirs.
 */
const addedTo = (
  lane: BoardLane,
): Pick<
  CreateWorkItemRequest,
  'statusId' | 'assigneeId' | 'priority' | 'labelIds' | 'fieldValues'
> => {
  if (lane.kind === 'status') return { statusId: lane.status.id };
  if (lane.kind === 'person')
    return lane.assigneeId === null ? {} : { assigneeId: lane.assigneeId };
  if (lane.kind === 'priority') return lane.id === 'none' ? {} : { priority: lane.id };
  if (lane.kind === 'label') return lane.label === null ? {} : { labelIds: [lane.label.id] };
  return lane.option === null ? {} : { fieldValues: { [lane.field.id]: lane.option.id } };
};

/**
 * The new item a column's Add item opens: a title and Enter, made in this status, or with this column's person, priority or
 * option in the project's first status (`addedTo`); Escape lets it go.
 */
export const AddCard = ({
  work,
  lane,
  onMade,
  onDone,
}: {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
  /** One is made, or the first of a list: asked where it may land out of sight of this line (D-542). */
  readonly onMade?: ((item: WorkItem) => Promise<void>) | undefined;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const title = useNewTitle(t);
  // A card lands in the project's current stage, as New item's task does (G0c).
  const stage = currentStageOf(work.project, work.allItems ?? work.items);
  // How many of its cards are on their way: the line stays open to the next title meanwhile.
  const { saving, create } = useCreateItem(title);
  const said = title.reason !== null;
  return (
    <div
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        // Kept open while a card is on its way, so a refused title has its field to come back to; and while a pasted list waits.
        if (title.title.trim() === '' && title.list === null && saving === 0) onDone();
      }}
    >
      <form
        className={cn(
          'flex h-9 items-center gap-1 rounded-md bg-table-surface px-2',
          said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
        )}
        onSubmit={(event) => {
          event.preventDefault();
          create(
            (asked) => ({
              title: asked,
              projectId: work.project.id,
              ...addedTo(lane),
              ...(stage === undefined ? {} : { parentId: stage.id }),
            }),
            {
              failed: (failure) => ({
                message: `${t('projects.board.addFailed')} ${describe(failure)}`,
                ...requestDetail(t, failure),
              }),
              ...(onMade === undefined
                ? {}
                : {
                    made: onMade,
                    listMade: async ([first]: readonly WorkItem[]): Promise<void> => {
                      if (first !== undefined) await onMade(first);
                    },
                  }),
            },
          );
        }}
      >
        <WorkGlyph name="task" className="text-ink-tertiary" />
        <label className="min-w-0 flex-1">
          <VisuallyHidden>{t('projects.board.addTitle')}</VisuallyHidden>
          <input
            {...title.field}
            // A field that opens on the person's own press takes the focus it was opened for.
            autoFocus
            aria-busy={saving > 0}
            placeholder={t('projects.board.addPlaceholder')}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              if (!title.dropList()) onDone();
            }}
            className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
          />
        </label>
      </form>
      <TitleSaid title={title} />
    </div>
  );
};
