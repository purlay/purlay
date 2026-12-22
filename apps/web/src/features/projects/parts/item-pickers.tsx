/**
 * The fields a form that makes work chooses with (addendum Q6): a field drawn as a select, its name over it, and the two pickers
 * New item opens with and turning an idea into work reuses, the project and the status. Each picker is the Projects menu of its
 * choices, the chosen one checked; what a choice changes beyond itself is the form's to say.
 */
import type { OverviewRow, ProjectStatus } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { StatusGlyph } from '../../../ui/status-glyph';
import { DOT_TEXT, hueOfTone } from './pill';
import { compactFieldClasses } from './work-field';
import { WorkGlyph } from './work-glyph';
import { WorkMenu, WorkMenuChoice } from './work-menu';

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
