/**
 * The fields a form that makes work chooses with (addendum Q6): a field drawn as a select, its name over it, and the pickers
 * New item, a template and turning an idea into work share. Each picker is the Projects menu of its
 * choices, the chosen one checked; what a choice changes beyond itself is the form's to say.
 */
import type { OverviewRow, ProjectDetail, ProjectStatus, WorkItemPriority } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { StatusGlyph } from '../../../ui/status-glyph';
import { Face } from './face';
import { PersonPicker } from './person-picker';
import { DOT_TEXT, PRIORITIES_MOST_FIRST, PriorityGlyph, hueOfTone } from './pill';
import { compactFieldClasses } from './work-field';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';
import { WorkMenu, WorkMenuChoice, WorkMenuGroup } from './work-menu';

/** A field drawn as a select: the chosen value with its glyph and a chevron, opening its menu. */
export const SelectButton = ({
  glyph,
  children,
  className,
  ...rest
}: React.ComponentPropsWithRef<'button'> & {
  readonly glyph: React.ReactNode;
}): React.JSX.Element => (
  <button
    {...rest}
    type="button"
    className={cn(
      compactFieldClasses,
      // Drawn as a field, focused as one (addendum Q6): its edge turns the accent, with no ring round it.
      'group flex items-center gap-2 text-left max-narrow:h-touch disabled:cursor-not-allowed disabled:text-ink-tertiary',
      className,
    )}
  >
    <span className="inline-flex shrink-0 text-ink-tertiary">{glyph}</span>
    <span className="flex min-w-0 flex-1 items-center gap-2 truncate">{children}</span>
    <WorkGlyph
      name="chevron"
      size="sm"
      className="shrink-0 text-ink-tertiary transition-transform duration-hover ease-standard group-hover:translate-y-0-5 group-data-[state=open]:translate-y-0-5 motion-reduce:transform-none"
    />
  </button>
);

/** A field's name over its value, as the dialog's fields are labelled. */
export const PickerField = ({
  label,
  id,
  wide = false,
  children,
}: {
  readonly label: string;
  readonly id?: string;
  readonly wide?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className={cn('flex min-w-0 flex-col gap-2', wide && 'col-span-2 max-phone:col-span-1')}>
    <span id={id} className="text-fine-loose font-medium text-ink-secondary">
      {label}
    </span>
    {children}
  </div>
);

/** No project chosen: the item is made in no project, as No project's add line makes it. */
export const NO_PROJECT = '';

/**
 * The project picker: the projects in use, by the Overview's rows, and No project first where the form may make work in none.
 * Choosing the project already chosen changes nothing.
 */
export const ProjectPicker = ({
  projectId,
  rows,
  name,
  withNoProject,
  onChoose,
  triggerRef,
  invalid = false,
  describedBy,
}: {
  readonly projectId: string;
  readonly rows: readonly Pick<OverviewRow, 'projectId' | 'name'>[];
  /** What the trigger says: the chosen project's name, or what stands for none. */
  readonly name: string;
  readonly withNoProject: boolean;
  readonly onChoose: (projectId: string) => void;
  readonly triggerRef?: React.Ref<HTMLButtonElement>;
  readonly invalid?: boolean;
  readonly describedBy?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const label = t('projects.newItem.project');
  const choose = (next: string): void => {
    if (next !== projectId) onChoose(next);
  };
  return (
    <WorkMenu
      align="start"
      label={label}
      trigger={
        <SelectButton
          ref={triggerRef}
          glyph={<WorkGlyph name={projectId === NO_PROJECT ? 'tray' : 'projects'} size="sm" />}
          aria-label={`${label}: ${name}`}
          {...(invalid ? { 'aria-invalid': true } : {})}
          {...(describedBy === undefined ? {} : { 'aria-describedby': describedBy })}
        >
          {name}
        </SelectButton>
      }
    >
      {withNoProject ? (
        <WorkMenuChoice
          checked={projectId === NO_PROJECT}
          mark={<WorkGlyph name="tray" className="text-ink-tertiary" />}
          onSelect={() => {
            choose(NO_PROJECT);
          }}
        >
          {t('projects.none.title')}
        </WorkMenuChoice>
      ) : null}
      {rows.map((row) => (
        <WorkMenuChoice
          key={row.projectId}
          checked={projectId === row.projectId}
          mark={<WorkGlyph name="projects" className="text-ink-tertiary" />}
          onSelect={() => {
            choose(row.projectId);
          }}
        >
          {row.name}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};

/** A status's glyph in its tone, as the List draws it. */
const StatusMark = ({
  status,
}: {
  readonly status: Pick<ProjectStatus, 'tone' | 'glyph'>;
}): React.JSX.Element => (
  <span className={DOT_TEXT[hueOfTone(status.tone)]}>
    <StatusGlyph shape={status.glyph} size="sm" />
  </span>
);

/** The status picker: the statuses offered, in the project's order, each with its glyph in its tone. */
export const StatusPicker = ({
  statuses,
  status,
  onChoose,
}: {
  readonly statuses: readonly ProjectStatus[];
  readonly status: ProjectStatus;
  readonly onChoose: (status: ProjectStatus) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const label = t('projects.panel.status');
  return (
    <WorkMenu
      align="start"
      label={label}
      trigger={
        <SelectButton
          glyph={<StatusMark status={status} />}
          aria-label={`${label}: ${status.name}`}
        >
          {status.name}
        </SelectButton>
      }
    >
      {statuses.map((each) => (
        <WorkMenuChoice
          key={each.id}
          checked={each.id === status.id}
          mark={<StatusMark status={each} />}
          onSelect={() => {
            onChoose(each);
          }}
        >
          {each.name}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};

type ProjectType = ProjectDetail['types'][number];

const typeGlyph = (contains: boolean | undefined): WorkGlyphName =>
  contains === true ? 'flag' : 'task';

/** The type picker: the types offered, in the project's order; with none (No project) it says Item alone. */
export const TypePicker = ({
  types,
  type,
  onChoose,
}: {
  readonly types: readonly ProjectType[];
  readonly type: ProjectType | undefined;
  readonly onChoose: (typeId: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const label = t('projects.newItem.type');
  const name = type?.name ?? t('projects.newItem.item');
  return (
    <WorkMenu
      align="start"
      label={label}
      trigger={
        <SelectButton
          glyph={<WorkGlyph name={typeGlyph(type?.contains)} size="sm" />}
          aria-label={`${label}: ${name}`}
        >
          {name}
        </SelectButton>
      }
    >
      <WorkMenuGroup label={label}>
        {types.length === 0 ? (
          <WorkMenuChoice
            checked
            mark={<WorkGlyph name="task" className="text-ink-tertiary" />}
            onSelect={() => undefined}
          >
            {t('projects.newItem.item')}
          </WorkMenuChoice>
        ) : (
          types.map((each) => (
            <WorkMenuChoice
              key={each.id}
              checked={each.id === type?.id}
              mark={<WorkGlyph name={typeGlyph(each.contains)} className="text-ink-tertiary" />}
              onSelect={() => {
                onChoose(each.id);
              }}
            >
              {each.name}
            </WorkMenuChoice>
          ))
        )}
      </WorkMenuGroup>
    </WorkMenu>
  );
};

/** The assignee's field: who it is, or nobody, and the person picker behind it. */
export const AssigneeField = ({
  assigneeId,
  onChoose,
  ...picker
}: Pick<React.ComponentProps<typeof PersonPicker>, 'members' | 'meId' | 'leadId'> & {
  readonly people: NonNullable<React.ComponentProps<typeof PersonPicker>['people']>;
  readonly assigneeId: string | null;
  readonly onChoose: (assigneeId: string | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const label = t('projects.panel.assignee');
  const assignee = picker.people.find((person) => person.id === assigneeId);
  return (
    <PersonPicker
      {...picker}
      label={label}
      value={assigneeId}
      onChange={onChoose}
      trigger={
        <SelectButton
          glyph={
            assignee === undefined ? (
              <WorkGlyph name="user" size="sm" />
            ) : (
              <Face name={assignee.displayName} username={assignee.username} size="xs" />
            )
          }
          aria-label={`${label}: ${assignee?.displayName ?? t('projects.items.nobody')}`}
        >
          {assignee?.displayName ?? (
            <span className="text-ink-tertiary">{t('projects.items.nobody')}</span>
          )}
        </SelectButton>
      }
    />
  );
};

/** The priority picker, the most pressing first. */
export const PriorityPicker = ({
  priority,
  onChoose,
}: {
  readonly priority: WorkItemPriority;
  readonly onChoose: (priority: WorkItemPriority) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const label = t('projects.panel.priority');
  return (
    <WorkMenu
      align="start"
      label={label}
      trigger={
        <SelectButton
          glyph={<PriorityGlyph priority={priority} />}
          aria-label={`${label}: ${t(`projects.priority.${priority}`)}`}
        >
          {t(`projects.priority.${priority}`)}
        </SelectButton>
      }
    >
      {PRIORITIES_MOST_FIRST.map((each) => (
        <WorkMenuChoice
          key={each}
          checked={priority === each}
          onSelect={() => {
            onChoose(each);
          }}
        >
          {t(`projects.priority.${each}`)}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};
