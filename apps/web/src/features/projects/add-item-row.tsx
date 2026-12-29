/**
 * The add row at a project's top (approved design's add row, editing), the quick way to make an item: a type, a title and Enter,
 * the row of the item appearing when the server has made it; Escape closes it.
 */
import { useId, useRef, useState } from 'react';
import type { ProjectDetail, SnapshotItem, WorkItem } from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useCreateItem, useNewTitle } from './item-change';
import { kindGlyph } from './new-item-kinds';
import { WorkButton } from './parts/work-button';
import { FieldError } from './parts/work-field';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenu, WorkMenuChoice, WorkMenuGroup } from './parts/work-menu';
import { requestDetail } from './parts/work-toast';
import type { NewItems } from './use-new-items';
import type { ScreenWork } from './use-screen-work';

type ProjectTypes = Readonly<ProjectDetail['types']>;

/**
 * The type at the row's start: chosen from a menu where the person may make more than one (a task, a bug; a stage or an epic
 * for the lead or an admin), else its glyph alone.
 */
const AddedType = ({
  types,
  type,
  onType,
}: {
  readonly types: ProjectTypes;
  readonly type: ProjectTypes[number] | undefined;
  readonly onType: (typeId: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const glyph = type === undefined ? 'task' : kindGlyph(type);
  if (types.length <= 1) return <WorkGlyph name={glyph} className="ml-5 text-ink-tertiary" />;
  return (
    <WorkMenu
      align="start"
      label={t('projects.work.newItem.type')}
      trigger={
        <WorkButton
          tier="ghost"
          height="small"
          glyph={glyph}
          aria-label={`${t('projects.work.newItem.type')}: ${type?.name ?? ''}`}
        >
          {type?.name}
          <WorkGlyph name="chevron" size="xs" className="text-ink-tertiary" />
        </WorkButton>
      }
    >
      <WorkMenuGroup label={t('projects.work.newItem.type')}>
        {types.map((each) => (
          <WorkMenuChoice
            key={each.id}
            checked={each.id === type?.id}
            mark={<WorkGlyph name={kindGlyph(each)} className="text-ink-tertiary" />}
            onSelect={() => {
              onType(each.id);
            }}
          >
            {each.name}
          </WorkMenuChoice>
        ))}
      </WorkMenuGroup>
    </WorkMenu>
  );
};

/** The add row of a project's screen, while it is open (`NewItems.row`) for one who may add an item. */
export const ScreenAddRow = ({
  screen: { projectId, noProject, rights, tallies },
  newItems: { row, types },
  onMade,
}: {
  readonly screen: Pick<ScreenWork, 'projectId' | 'noProject' | 'rights' | 'tallies'>;
  readonly newItems: NewItems;
  readonly onMade: (item: WorkItem) => Promise<void>;
}): React.JSX.Element | null =>
  row.typeId === null || !rights.edit ? null : (
    <AddItemRow
      projectId={noProject ? null : projectId}
      stage={noProject ? undefined : tallies.currentStage}
      types={types}
      typeId={row.typeId}
      onType={row.open}
      onClose={row.close}
      onMade={onMade}
    />
  );

const AddItemRow = ({
  projectId,
  stage,
  types,
  typeId,
  onType,
  onClose,
  onMade,
}: {
  /** None for an item in no project, which is sent with no project and no type. */
  readonly projectId: string | null;
  /** The current stage, where a task is put (G0c UX-H4); none in a project without an open stage. */
  readonly stage: SnapshotItem | undefined;
  /** The types the person may make here, in the project's order. */
  readonly types: ProjectTypes;
  /** The type chosen, which is what is sent. */
  readonly typeId: string;
  readonly onType: (typeId: string) => void;
  readonly onClose: () => void;
  /** What follows a made item: the items read again, the item shown where it landed and said. */
  readonly onMade: (item: WorkItem) => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const title = useNewTitle(t);
  const reasonId = useId();
  // How many of its items are on their way: the row stays open to the next title meanwhile.
  const { saving, create } = useCreateItem(title);
  const input = useRef<HTMLInputElement>(null);
  // Where the focus was as the row opened (New item's button, a List row C was pressed on): Escape gives it back, as the row's
  // field going takes it from the page otherwise.
  const [opener] = useState(() => document.activeElement);
  const type = types.find((each) => each.id === typeId);
  // A stage goes at the top; anything else into the current stage, said at the row's end.
  const into = type?.contains === true ? undefined : stage;
  const said = title.reason !== null;
  return (
    <div className="mt-4">
      <form
        className={cn(
          'flex h-row-comfortable items-center gap-2 rounded-md bg-table-surface pl-3',
          said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
        )}
        onSubmit={(event) => {
          event.preventDefault();
          create(
            (asked) =>
              projectId === null
                ? { title: asked }
                : {
                    title: asked,
                    projectId,
                    typeId,
                    ...(into === undefined ? {} : { parentId: into.id }),
                  },
            {
              failed: (failure) => ({
                tone: 'error',
                message: `${t('projects.items.new.failed')} ${describe(failure)}`,
                ...requestDetail(t, failure),
              }),
              made: onMade,
            },
          );
        }}
      >
        <AddedType
          types={types}
          type={type}
          onType={(chosen) => {
            onType(chosen);
            input.current?.focus();
          }}
        />
        <label className="min-w-0 flex-1">
          <VisuallyHidden>{t('projects.items.new.title')}</VisuallyHidden>
          <input
            ref={input}
            // The add row opens to be typed in: the person asked for it with New item or Add stage.
            autoFocus
            value={title.title}
            autoComplete="off"
            aria-busy={saving > 0}
            placeholder={t('projects.work.newItem.placeholder')}
            {...(said ? { 'aria-invalid': true, 'aria-describedby': reasonId } : {})}
            onChange={(event) => {
              title.change(event.target.value);
            }}
            onPaste={title.paste}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              onClose();
              if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
            }}
            className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
          />
        </label>
        {into === undefined ? null : (
          <span className="max-w-1/3 shrink-0 truncate pr-3 text-fine-loose text-ink-tertiary">
            {t('projects.work.newItem.inStage', { stage: into.title })}
          </span>
        )}
      </form>
      {title.reason === null ? null : <FieldError id={reasonId}>{title.reason}</FieldError>}
    </div>
  );
};
