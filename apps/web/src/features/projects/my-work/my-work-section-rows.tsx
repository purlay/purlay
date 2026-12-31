/** A section's rows that are no item: the line saying it is empty, and its add line with the project of what is added. */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import type { RowAttributes, WindowedRowsHandle } from '../../../ui/windowed-rows';
import { usePhone } from '../../shell/narrow';
import { WorkGlyph } from '../parts/work-glyph';
import { AddItem } from '../views/tree-add-item';
import type { useCreateInSection } from './my-work-data';
import type { Adding, Line } from './my-work-lines';

export const EmptyRow = ({
  line,
  attributes,
  whole,
  search,
  held,
}: {
  readonly line: Extract<Line, { kind: 'empty' }>;
  readonly attributes: RowAttributes;
  /** The line takes the drop for its section. */
  readonly whole: boolean;
  readonly search: string;
  /** How many items the section holds, searched away or not. */
  readonly held: number;
}): React.JSX.Element => {
  const { t } = useI18n();
  const phone = usePhone();
  return (
    <div
      {...attributes}
      role="row"
      data-line="empty"
      data-section={line.section}
      className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
    >
      <div
        role="gridcell"
        className={cn(
          'flex h-full items-center border-b-hairline border-table-divider pl-11 text-control font-normal text-ink-tertiary max-phone:pl-4',
          whole && 'bg-table-selected',
        )}
      >
        {search.trim() !== '' && held > 0
          ? t('projects.mine.noMatch', { search: search.trim() })
          : line.section === 'plan'
            ? t('projects.mine.emptyPlan')
            : t(phone ? 'projects.mine.emptySectionPhone' : 'projects.mine.emptySection')}
      </div>
    </div>
  );
};

/** The add line's project (spec §2): No project at first, then the last one used, kept for the session. */
const ProjectChip = ({
  value,
  onChange,
  projects,
}: {
  readonly value: string | null;
  readonly onChange: (projectId: string | null) => void;
  readonly projects: readonly { readonly projectId: string; readonly name: string }[];
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <label className="relative mr-2 inline-flex shrink-0 items-center">
      <VisuallyHidden>{t('projects.mine.project')}</VisuallyHidden>
      <select
        value={value ?? ''}
        onChange={(event) => {
          onChange(event.target.value === '' ? null : event.target.value);
          event.currentTarget.form?.querySelector('input')?.focus();
        }}
        className="h-7 max-w-col-health appearance-none truncate rounded-pill border-hairline border-table-border bg-table-surface pr-7 pl-2 text-fine-loose text-ink-secondary hover:border-edge-strong"
      >
        <option value="">{t('projects.none.title')}</option>
        {projects.map((project) => (
          <option key={project.projectId} value={project.projectId}>
            {project.name}
          </option>
        ))}
      </select>
      <WorkGlyph
        name="chevron"
        size="xs"
        className="pointer-events-none absolute right-2 text-ink-tertiary"
      />
    </label>
  );
};

/** What the add lines share: the line that is open, what makes an item in a section and the projects offered. */
export interface AddLines {
  readonly adding: Adding;
  readonly createIn: ReturnType<typeof useCreateInSection>;
  readonly projects: readonly { readonly projectId: string; readonly name: string }[];
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
}

export const AddRow = ({
  line,
  attributes,
  add: { adding, createIn, projects, handle },
  at,
}: {
  readonly line: Extract<Line, { kind: 'add' }>;
  readonly attributes: RowAttributes;
  readonly add: AddLines;
  /** Where the line is among the list's lines: where Escape gives the focus back. */
  readonly at: () => number;
}): React.JSX.Element => {
  const { t } = useI18n();
  const made = createIn(line.section, adding.project);
  const words = t('projects.mine.addTo', {
    section: t(`projects.mine.section.${line.section}`),
  });
  const open = (): void => {
    adding.setSection(line.section);
  };
  return (
    <div
      {...attributes}
      role="row"
      data-line="add"
      data-section={line.section}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || event.key !== 'Enter') return;
        event.preventDefault();
        open();
      }}
      className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
    >
      <div role="gridcell" className="h-full border-b-hairline border-table-divider">
        {adding.section === line.section ? (
          <AddItem
            target={made}
            depth={1}
            insetStart="var(--space-10)"
            placeholder={words}
            onSaid={adding.setSaid}
            onClose={(how) => {
              adding.setSection(null);
              if (how === 'cancel') handle.current?.focusRow(at());
            }}
            extra={
              <ProjectChip
                value={adding.project}
                onChange={adding.setProject}
                projects={projects}
              />
            }
          />
        ) : (
          <button
            type="button"
            tabIndex={-1}
            onClick={open}
            className="flex h-full w-full items-center gap-2 pl-11 text-left max-phone:min-h-touch text-control font-normal text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-accent-text max-phone:pl-4"
          >
            <WorkGlyph name="plus" />
            {words}
          </button>
        )}
      </div>
    </div>
  );
};
