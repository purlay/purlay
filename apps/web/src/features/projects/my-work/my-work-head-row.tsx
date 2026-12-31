/** A section's heading row: its mark, name and count, the chevron that folds it and, for who may add, the plus. */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { PRESS_AREA_IN_HEAD_SQUARE } from '../../../ui/press-area';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import type { RowAttributes } from '../../../ui/windowed-rows';
import { pillLook } from '../parts/pill';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import type { Line } from './my-work-lines';
import { SectionMark } from './move-menu';
import type { SectionKey } from './model';

type HeadLine = Extract<Line, { kind: 'head' }>;

/** Ctrl or ⌘ A, and nothing else held: every row of the focused section chosen. */
export const isChooseAll = (event: React.KeyboardEvent): boolean =>
  (event.key === 'a' || event.key === 'A') &&
  (event.metaKey || event.ctrlKey) &&
  !event.altKey &&
  !event.shiftKey;

export interface HeadRuns {
  readonly toggle: (section: SectionKey) => void;
  readonly chooseSection: (section: SectionKey) => void;
  /** Lets the chosen rows go; false where none was. */
  readonly letAllGo: () => boolean;
  readonly add: (section: SectionKey) => void;
}

const headKey = (event: React.KeyboardEvent, section: SectionKey, runs: HeadRuns): void => {
  if (event.target !== event.currentTarget) return;
  if (isChooseAll(event)) {
    event.preventDefault();
    runs.chooseSection(section);
    return;
  }
  if (event.key === 'Escape' && runs.letAllGo()) {
    event.preventDefault();
    return;
  }
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  runs.toggle(section);
};

const SectionPill = ({
  line,
  dropping,
}: {
  readonly line: HeadLine;
  /** A carried row would be dropped into this section. */
  readonly dropping: boolean;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const reduced = useReducedMotion();
  return (
    <span
      data-group-pill=""
      {...(dropping ? { 'data-drop-target': '' } : {})}
      className={cn(
        pillLook('neutral', 'group'),
        'gap-1-75',
        dropping && 'outline-focus outline-focus-ring',
      )}
    >
      <SectionMark
        section={line.section}
        className={cn(
          'transition-transform duration-step ease-standard',
          dropping && !reduced && '-translate-y-0-5',
        )}
      />
      <span className="truncate">{t(`projects.mine.section.${line.section}`)}</span>
      <span className="tabular-nums">{format.number(line.count)}</span>
      <VisuallyHidden>{`, ${t('projects.mine.sectionCount', { count: line.count })}`}</VisuallyHidden>
    </span>
  );
};

export const SectionHeadRow = ({
  line,
  attributes,
  canEdit,
  dropping,
  whole,
  runs,
}: {
  readonly line: HeadLine;
  readonly attributes: RowAttributes;
  readonly canEdit: boolean;
  readonly dropping: boolean;
  /** The heading takes the drop whole. */
  readonly whole: boolean;
  readonly runs: HeadRuns;
}): React.JSX.Element => {
  const { t } = useI18n();
  const section = t(`projects.mine.section.${line.section}`);
  const toggle = (): void => {
    runs.toggle(line.section);
  };
  return (
    <div
      {...attributes}
      role="row"
      data-line="head"
      data-section={line.section}
      data-collapsed={String(line.collapsed)}
      onKeyDown={(event) => {
        headKey(event, line.section, runs);
      }}
      className={cn(attributes.className, 'group focus-visible:-outline-offset-focus')}
    >
      <div
        role="gridcell"
        className={cn(
          'flex h-full items-end gap-3 border-b-hairline border-table-divider pr-3 pb-2 pl-3 transition-colors duration-hover ease-standard max-phone:min-h-touch max-phone:items-center max-phone:pb-0 max-phone:pl-1',
          !line.first && 'max-phone:pt-8',
          whole && 'bg-table-selected',
        )}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-expanded={!line.collapsed}
          aria-label={t(line.collapsed ? 'projects.mine.expand' : 'projects.mine.collapse', {
            section,
          })}
          onClick={toggle}
          className="relative inline-grid size-control shrink-0 place-items-center rounded-md text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-tint-hover hover:text-ink max-phone:size-touch"
        >
          <WorkGlyph
            name="chevron"
            size="sm"
            turned={line.collapsed}
            className="transition-transform duration-step ease-standard"
          />
        </button>
        <SectionPill line={line} dropping={dropping} />
        {line.section === 'plan' ? (
          <span className="mb-1 min-w-0 truncate text-control font-normal text-ink-tertiary max-phone:hidden">
            {t('projects.mine.planNote')}
          </span>
        ) : null}
        {canEdit ? (
          <WorkIconButton
            glyph="plus"
            tabIndex={-1}
            label={t('projects.mine.addTo', { section })}
            onClick={() => {
              if (line.collapsed) toggle();
              runs.add(line.section);
            }}
            // With nothing but touch no pointer comes to show it (#2663).
            className={cn(
              'ml-auto self-center opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-within:opacity-100 max-phone:opacity-100 touch-only:opacity-100',
              // Its 44 from just over it, as the head's line clips what reaches higher; a phone's button is 44 as it is.
              PRESS_AREA_IN_HEAD_SQUARE,
              'max-phone:after:hidden',
            )}
          />
        ) : null}
      </div>
    </div>
  );
};
