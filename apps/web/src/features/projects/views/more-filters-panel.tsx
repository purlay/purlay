/**
 * More filters… (addendum A2): a popover anchored on Filter, in the menu's look — Status, Assignee (Nobody first, four people then
 * "N more"), Priority, Type, Labels (six then "N more", D-439) and Due — each choice applied at once and kept in the address
 * (`more-filters.ts`); its footer clears the choices and says how many items are shown. A section with one choice or none is left
 * out. Not a side sheet: the right side is the item panel's.
 */
import * as Popover from '@radix-ui/react-popover';
import { useState } from 'react';
import type {
  DueClause,
  ItemFilter,
  ProjectDetail,
  ProjectLabel,
  User,
  WorkItemPriority,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { shortDay } from '../health-words';
import { DayField } from '../parts/day-field';
import { Face } from '../parts/face';
import { LabelDot } from '../parts/label-chip';
import { PRIORITIES_MOST_FIRST, PriorityWord, hueOfTone, pillLook } from '../parts/pill';
import { StatusGlyph } from '../../../ui/status-glyph';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  CheckMark,
  workMenuContentClasses,
  workMenuLabelClasses,
  workMenuSeparatorClasses,
} from '../parts/work-menu';

/** What the choices are made of: the project's statuses and work types, and the people an item can be given to. */
export interface FilterChoices {
  readonly statuses: ProjectDetail['statuses'];
  /** The types of work, not the containers: a stage is only ever kept above what a filter finds. */
  readonly types: ProjectDetail['types'];
  readonly people: readonly User[];
  /** The project's labels, in its order (D-439). */
  readonly labels: readonly ProjectLabel[];
}

/** People shown before "N more" (addendum A2). */
const PEOPLE_AT_FIRST = 4;
/** Labels shown before "N more": a project holds up to a hundred. */
const LABELS_AT_FIRST = 6;
/** An item with no priority is found by not filtering on priority: the four the design draws. */
const PRIORITIES: readonly Exclude<WorkItemPriority, 'none'>[] = PRIORITIES_MOST_FIRST.filter(
  (priority): priority is Exclude<WorkItemPriority, 'none'> => priority !== 'none',
);

/** A row of the popover: the menu's 32px item, its focus drawn inside it. */
const rowClasses =
  'flex h-control w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus max-narrow:h-touch';

const toggled = <Value,>(values: readonly Value[] | undefined, value: Value): Value[] => {
  const was = values ?? [];
  return was.includes(value) ? was.filter((each) => each !== value) : [...was, value];
};

/** The filter with one clause set anew; an emptied list is left out, as the address leaves it. */
const withClause = <Key extends keyof ItemFilter>(
  filter: ItemFilter,
  key: Key,
  value: ItemFilter[Key] | undefined,
): ItemFilter => {
  const rest = Object.fromEntries(Object.entries(filter).filter(([name]) => name !== key));
  const empty = value === undefined || (Array.isArray(value) && value.length === 0);
  return empty ? rest : { ...rest, [key]: value };
};

const Check = ({
  checked,
  onToggle,
  children,
}: {
  readonly checked: boolean;
  readonly onToggle: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    data-filter-choice=""
    onClick={onToggle}
    className={rowClasses}
  >
    <CheckMark checked={checked} />
    {children}
  </button>
);

const Section = ({
  label,
  first,
  children,
}: {
  readonly label: string;
  readonly first: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div role="group" aria-label={label} data-filter-section="">
    {first ? null : <div aria-hidden="true" className={workMenuSeparatorClasses} />}
    <div aria-hidden="true" className={workMenuLabelClasses}>
      {label}
    </div>
    {children}
  </div>
);

export const MoreFiltersPanel = ({
  choices,
  filter,
  onFilter,
  shown,
  total,
  onCloseAutoFocus,
}: {
  readonly choices: FilterChoices;
  readonly filter: ItemFilter;
  readonly onFilter: (filter: ItemFilter) => void;
  readonly shown: number;
  readonly total: number;
  readonly onCloseAutoFocus: (event: Event) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const [allPeople, setAllPeople] = useState(false);
  const [allLabels, setAllLabels] = useState(false);
  // Which day field is open: the one asked for, or the clause the address holds.
  const [asking, setAsking] = useState<'before' | 'between' | null>(null);
  const due = filter.due;
  const dayOpen = asking ?? (due === undefined || due.kind === 'none' ? null : due.kind);
  const [from, setFrom] = useState(due?.kind === 'between' ? due.from : null);
  const [to, setTo] = useState(due?.kind === 'between' ? due.to : null);
  const setDue = (next: DueClause | undefined): void => {
    onFilter(withClause(filter, 'due', next));
  };
  /** Between… narrows once it has both days; a day of it taken off lets the range go, and no other clause. */
  const setBetween = (first: string | null, last: string | null): void => {
    // Kept open as asked for: a day cleared leaves both fields, and the focus on one, where they were.
    setAsking('between');
    if (first !== null && last !== null) setDue({ kind: 'between', from: first, to: last });
    else if (due?.kind === 'between') setDue(undefined);
  };
  const chosenPeople = new Set(filter.assignees ?? []);
  const people = allPeople
    ? choices.people
    : choices.people.filter((person, at) => at < PEOPLE_AT_FIRST || chosenPeople.has(person.id));
  const morePeople = choices.people.length - people.length;
  // Nobody and the people: a section of one choice or none is left out.
  const showPeople = choices.people.length > 0;
  const showTypes = choices.types.length > 1;
  const chosenLabels = new Set(filter.labels ?? []);
  const labels = allLabels
    ? choices.labels
    : choices.labels.filter((label, at) => at < LABELS_AT_FIRST || chosenLabels.has(label.id));
  const moreLabels = choices.labels.length - labels.length;
  const filtering = shown !== total;
  const dayWords = (kind: 'before' | 'between'): string => {
    if (due?.kind === 'before' && kind === 'before')
      return t('projects.filter.beforeDay', { date: shortDay(locale, due.day) });
    if (due?.kind === 'between' && kind === 'between')
      return t('projects.filter.betweenDays', {
        from: shortDay(locale, due.from),
        to: shortDay(locale, due.to),
      });
    return t(kind === 'before' ? 'projects.filter.before' : 'projects.filter.between');
  };
  const dayRow = (kind: 'before' | 'between'): React.JSX.Element => (
    <button
      type="button"
      data-filter-choice=""
      aria-expanded={dayOpen === kind}
      onClick={() => {
        setAsking(kind);
      }}
      className={rowClasses}
    >
      <WorkGlyph name="calendar" size="sm" className="text-ink-tertiary" />
      <span className="min-w-0 flex-1 truncate">{dayWords(kind)}</span>
      {due?.kind === kind ? <WorkGlyph name="check" className="ml-auto text-accent-text" /> : null}
    </button>
  );
  return (
    <Popover.Portal>
      <Popover.Content
        align="end"
        sideOffset={4}
        collisionPadding={8}
        aria-label={t('projects.filter.more')}
        onCloseAutoFocus={onCloseAutoFocus}
        onKeyDown={(event) => {
          // ↑ and ↓ walk the choices, as a menu's do; Tab goes on to the footer.
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          const rows = [
            ...event.currentTarget.querySelectorAll<HTMLElement>('[data-filter-choice]'),
          ];
          const at = rows.indexOf(document.activeElement as HTMLElement);
          if (at === -1) return;
          event.preventDefault();
          rows[(at + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus();
        }}
        className={cn(
          workMenuContentClasses,
          'flex max-h-popover-room w-filter-panel flex-col overflow-y-auto',
        )}
      >
        <Section label={t('projects.list.column.status')} first>
          {choices.statuses.map((status) => (
            <Check
              key={status.id}
              checked={filter.statuses?.includes(status.id) === true}
              onToggle={() => {
                onFilter(withClause(filter, 'statuses', toggled(filter.statuses, status.id)));
              }}
            >
              <span className={pillLook(hueOfTone(status.tone), 'sm')}>
                <StatusGlyph shape={status.glyph} size="sm" />
                {status.name}
              </span>
            </Check>
          ))}
        </Section>
        {showPeople ? (
          <Section label={t('projects.list.column.assignee')} first={false}>
            <Check
              checked={chosenPeople.has(null)}
              onToggle={() => {
                onFilter(withClause(filter, 'assignees', toggled(filter.assignees, null)));
              }}
            >
              <span
                aria-hidden="true"
                className="inline-grid size-face-xs shrink-0 place-items-center rounded-pill bg-surface-well text-initials-xs text-ink-tertiary"
              >
                —
              </span>
              <span className="min-w-0 flex-1 truncate">{t('projects.filter.nobody')}</span>
            </Check>
            {people.map((person) => (
              <Check
                key={person.id}
                checked={chosenPeople.has(person.id)}
                onToggle={() => {
                  onFilter(withClause(filter, 'assignees', toggled(filter.assignees, person.id)));
                }}
              >
                <Face name={person.displayName} username={person.username} size="xs" />
                <span className="min-w-0 flex-1 truncate">{person.displayName}</span>
              </Check>
            ))}
            {morePeople > 0 ? (
              <button
                type="button"
                data-filter-choice=""
                onClick={() => {
                  setAllPeople(true);
                }}
                className={cn(rowClasses, 'text-ink-tertiary')}
              >
                <WorkGlyph name="plus" size="sm" />
                {t('projects.filter.morePeople', { count: morePeople })}
              </button>
            ) : null}
          </Section>
        ) : null}
        <Section label={t('projects.list.column.priority')} first={false}>
          {PRIORITIES.map((priority) => (
            <Check
              key={priority}
              checked={filter.priorities?.includes(priority) === true}
              onToggle={() => {
                onFilter(withClause(filter, 'priorities', toggled(filter.priorities, priority)));
              }}
            >
              <PriorityWord priority={priority} label={t(`projects.priority.${priority}`)} />
            </Check>
          ))}
        </Section>
        {showTypes ? (
          <Section label={t('projects.filter.type')} first={false}>
            {choices.types.map((type) => (
              <Check
                key={type.id}
                checked={filter.types?.includes(type.id) === true}
                onToggle={() => {
                  onFilter(withClause(filter, 'types', toggled(filter.types, type.id)));
                }}
              >
                <WorkGlyph name="task" size="sm" className="text-ink-tertiary" />
                <span className="min-w-0 flex-1 truncate">{type.name}</span>
              </Check>
            ))}
          </Section>
        ) : null}
        {/* An item wearing any label ticked (D-439); a project with none has no section. */}
        {choices.labels.length > 0 ? (
          <Section label={t('projects.list.column.labels')} first={false}>
            {labels.map((label) => (
              <Check
                key={label.id}
                checked={chosenLabels.has(label.id)}
                onToggle={() => {
                  onFilter(withClause(filter, 'labels', toggled(filter.labels, label.id)));
                }}
              >
                <LabelDot hue={hueOfTone(label.tone)} />
                <span className="min-w-0 flex-1 truncate">{label.name}</span>
              </Check>
            ))}
            {moreLabels > 0 ? (
              <button
                type="button"
                data-filter-choice=""
                onClick={() => {
                  setAllLabels(true);
                }}
                className={cn(rowClasses, 'text-ink-tertiary')}
              >
                <WorkGlyph name="plus" size="sm" />
                {t('projects.filter.moreLabels', { count: moreLabels })}
              </button>
            ) : null}
          </Section>
        ) : null}
        <Section label={t('projects.list.column.due')} first={false}>
          {dayRow('before')}
          {dayOpen === 'before' ? (
            <div className="flex px-3 pt-0-5 pb-2">
              <DayField
                size="small"
                label={t('projects.filter.dueBefore')}
                empty={t('projects.filter.pickDay')}
                none={t('projects.filter.clearDay')}
                value={due?.kind === 'before' ? due.day : null}
                onChange={(day) => {
                  // Kept open as asked for: a day cleared leaves the field, and the focus on it, where they were.
                  setAsking('before');
                  setDue(day === null ? undefined : { kind: 'before', day });
                }}
              />
            </div>
          ) : null}
          {dayRow('between')}
          {dayOpen === 'between' ? (
            // Each day bounds the other, a first day after the last refused in the picker with the reason.
            <div className="flex gap-2 px-3 pt-0-5 pb-2">
              <div className="flex min-w-0 flex-1">
                <DayField
                  size="small"
                  label={t('projects.filter.dueFrom')}
                  empty={t('projects.filter.firstDay')}
                  none={t('projects.filter.clearDay')}
                  value={from}
                  max={to ?? undefined}
                  range={{ from, to }}
                  refusal={t('projects.filter.firstAfterLast')}
                  onChange={(day) => {
                    setFrom(day);
                    setBetween(day, to);
                  }}
                />
              </div>
              <div className="flex min-w-0 flex-1">
                <DayField
                  size="small"
                  label={t('projects.filter.dueTo')}
                  empty={t('projects.filter.lastDay')}
                  none={t('projects.filter.clearDay')}
                  value={to}
                  min={from ?? undefined}
                  range={{ from, to }}
                  refusal={t('projects.filter.firstAfterLast')}
                  onChange={(day) => {
                    setTo(day);
                    setBetween(from, day);
                  }}
                />
              </div>
            </div>
          ) : null}
          {/* One day of the two filters nothing: said where the days are, so a field showing a day is not read as in use. */}
          <p role="status" className="px-3 pb-2 text-fine-loose text-ink-tertiary empty:hidden">
            {dayOpen === 'between' && (from === null) !== (to === null)
              ? t('projects.filter.pickBoth')
              : ''}
          </p>
          <Check
            checked={due?.kind === 'none'}
            onToggle={() => {
              setAsking(null);
              setDue(due?.kind === 'none' ? undefined : { kind: 'none' });
            }}
          >
            <span className="min-w-0 flex-1 truncate">{t('projects.filter.noDue')}</span>
          </Check>
        </Section>
        {/* On the panel's bottom edge, over its padding (`-bottom-1 -mb-1`, the padding moved inside): a sticky box stops at the
            scroller's padding, and a choice scrolled under it showed half cut in that strip (r5 M2). */}
        <div className="sticky -bottom-1 -mb-1 mt-1 flex items-center justify-between border-t-hairline border-table-divider bg-table-surface pt-2 pr-2 pb-2 pl-0-5 text-fine-loose text-ink-tertiary tabular-nums">
          <WorkButton
            tier="ghost"
            height="small"
            press="grown"
            onClick={() => {
              setAsking(null);
              setFrom(null);
              setTo(null);
              onFilter(filter.hideFinished === true ? { hideFinished: true } : {});
            }}
          >
            {t('projects.filter.clear')}
          </WorkButton>
          <span role="status">
            {filtering
              ? t('projects.filter.shown', { shown, count: total })
              : t('projects.filter.allShown', { count: total })}
          </span>
        </div>
      </Popover.Content>
    </Popover.Portal>
  );
};
