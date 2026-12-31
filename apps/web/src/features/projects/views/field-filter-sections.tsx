/**
 * More filters' sections on the project's own fields (D-457, F6, the approved filter): one a field, after the List's own facts.
 * Inside a section the values are OR'ed, the sections AND'ed, as the List's own are:
 *
 * - a select or multi-select: its options in their order, each a dot in its tone, then Empty;
 * - a checkbox: Yes or No, one at a time;
 * - a number: at least and at most, typed as the person's language writes a number; a least above the most is refused with why,
 *   and filters nothing until it is put right;
 * - a date: the past, this week, this month, Empty;
 * - a person: Nobody first, then the people (four, then "N more");
 * - a text, a link or an e-mail: Filled or Empty, one at a time.
 *
 * Every choice applies at once; the clauses are the address's (`field-filters.ts`) and a saved view's.
 */
import { useId, useState } from 'react';
import type { DateRange, FieldClause, ProjectField, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { glyphOf } from '../fields/field-kinds';
import { problemWords, readTyped, typedNumber, type TypedProblem } from '../fields/field-text';
import { Face } from '../parts/face';
import { LabelDot } from '../parts/label-chip';
import { hueOfTone } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import { popoverFieldClasses } from '../parts/work-field';
import { Check, Section, rowClasses, toggled } from './filter-rows';

/** People shown before "N more", as the Assignee section (addendum A2). */
const PEOPLE_AT_FIRST = 4;

/** A day's quick ranges, then no day. Today and next week are kept and applied (D-542), and offered by the filter card to come. */
const DATE_CHOICES = [
  'past',
  'this_week',
  'this_month',
  null,
] as const satisfies readonly (DateRange | null)[];

/** The clauses with the field's set anew in its place, or put after the others; `null` takes it away. */
const withFieldClause = (
  clauses: readonly FieldClause[],
  field: string,
  next: FieldClause | null,
): FieldClause[] => {
  const kept = clauses.filter((clause) => clause.field !== field);
  if (next === null) return kept;
  const at = clauses.findIndex((clause) => clause.field === field);
  return at === -1 ? [...kept, next] : [...kept.slice(0, at), next, ...kept.slice(at)];
};

/** A list clause: the values given, or none at all once the last is taken off. */
const listed = <Value,>(
  values: readonly Value[],
  make: (values: Value[]) => FieldClause,
): FieldClause | null => (values.length === 0 ? null : make([...values]));

/** A number's two bounds as typed. */
interface Bounds {
  readonly least: string;
  readonly most: string;
}

/** What two typed bounds say: a clause (or none, both empty), or why they filter nothing. */
type BoundsRead =
  | { readonly kind: 'clause'; readonly clause: FieldClause | null }
  | { readonly kind: 'problem'; readonly why: TypedProblem | 'reversed' };

const boundsRead = (field: ProjectField, bounds: Bounds, locale: Locale): BoundsRead => {
  const least = readTyped(field, bounds.least, locale);
  const most = readTyped(field, bounds.most, locale);
  if (least.kind === 'invalid') return { kind: 'problem', why: least.why };
  if (most.kind === 'invalid') return { kind: 'problem', why: most.why };
  const atLeast = typeof least.value === 'number' ? least.value : undefined;
  const atMost = typeof most.value === 'number' ? most.value : undefined;
  if (atLeast !== undefined && atMost !== undefined && atLeast > atMost)
    return { kind: 'problem', why: 'reversed' };
  if (atLeast === undefined && atMost === undefined) return { kind: 'clause', clause: null };
  return {
    kind: 'clause',
    clause: {
      field: field.id,
      ...(atLeast === undefined ? {} : { atLeast }),
      ...(atMost === undefined ? {} : { atMost }),
    },
  };
};

const NumberBounds = ({
  field,
  clause,
  onClause,
}: {
  readonly field: ProjectField;
  readonly clause: FieldClause | undefined;
  readonly onClause: (clause: FieldClause | null) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const problemId = useId();
  const typed = (value: number | undefined): string =>
    value === undefined ? '' : typedNumber(value, locale);
  // What is typed stays as typed, a refused range too, so the person puts it right where it is.
  const [bounds, setBounds] = useState<Bounds>(() => ({
    least: typed(clause !== undefined && 'atLeast' in clause ? clause.atLeast : undefined),
    most: typed(clause !== undefined && 'atMost' in clause ? clause.atMost : undefined),
  }));
  const read = boundsRead(field, bounds, locale);
  const type = (next: Bounds): void => {
    setBounds(next);
    const now = boundsRead(field, next, locale);
    // A range that cannot hold filters nothing: the field's clause goes until the bounds are put right.
    onClause(now.kind === 'clause' ? now.clause : null);
  };
  const problem =
    read.kind === 'problem'
      ? read.why === 'reversed'
        ? t('projects.fieldViews.reversed')
        : problemWords(t, read.why)
      : null;
  const input = (key: keyof Bounds): React.JSX.Element => (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={t(
        key === 'least' ? 'projects.fieldViews.atLeastOf' : 'projects.fieldViews.atMostOf',
        {
          field: field.name,
        },
      )}
      placeholder={t(
        key === 'least' ? 'projects.fieldViews.atLeast' : 'projects.fieldViews.atMost',
      )}
      aria-invalid={problem === null ? undefined : true}
      {...(problem === null ? {} : { 'aria-describedby': problemId })}
      value={bounds[key]}
      onChange={(event) => {
        type({ ...bounds, [key]: event.target.value });
      }}
      className={cn(popoverFieldClasses, 'min-w-0 flex-1 text-right tabular-nums')}
    />
  );
  return (
    <>
      <div className="flex items-center gap-2 px-3 pt-0-5 pb-2">
        {input('least')}
        <span aria-hidden="true" className="text-ink-tertiary">
          –
        </span>
        {input('most')}
      </div>
      {problem === null ? null : (
        <p
          id={problemId}
          role="alert"
          className="m-0 flex items-center gap-1 px-3 pb-2 text-fine-loose text-pill-red-ink"
        >
          <WorkGlyph name="alert" size="sm" />
          {problem}
        </p>
      )}
    </>
  );
};

export const FieldFilterSections = ({
  fields,
  people,
  clauses,
  onClauses,
}: {
  readonly fields: readonly ProjectField[];
  /** The people an item can be given to: a person field's choices. */
  readonly people: readonly User[];
  readonly clauses: readonly FieldClause[];
  readonly onClauses: (clauses: FieldClause[]) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [allPeople, setAllPeople] = useState<ReadonlySet<string>>(new Set());
  const set = (field: string, next: FieldClause | null): void => {
    onClauses(withFieldClause(clauses, field, next));
  };
  const section = (field: ProjectField): React.ReactNode => {
    const clause = clauses.find((each) => each.field === field.id);
    switch (field.kind) {
      case 'select':
      case 'multi_select': {
        const chosen = clause !== undefined && 'options' in clause ? clause.options : [];
        const toggle = (option: string | null): void => {
          set(
            field.id,
            listed(toggled(chosen, option), (options) => ({ field: field.id, options })),
          );
        };
        return (
          <>
            {field.options.map((option) => (
              <Check
                key={option.id}
                checked={chosen.includes(option.id)}
                onToggle={() => {
                  toggle(option.id);
                }}
                mark={<LabelDot hue={hueOfTone(option.tone)} />}
              >
                <span className="min-w-0 flex-1 truncate">{option.name}</span>
              </Check>
            ))}
            <Check
              checked={chosen.includes(null)}
              onToggle={() => {
                toggle(null);
              }}
              mark={null}
            >
              <span className="min-w-0 flex-1 truncate text-ink-secondary">
                {t('projects.fields.value.none')}
              </span>
            </Check>
          </>
        );
      }
      case 'checkbox': {
        const ticked = clause !== undefined && 'ticked' in clause ? clause.ticked : null;
        return ([true, false] as const).map((tick) => (
          <Check
            key={String(tick)}
            checked={ticked === tick}
            onToggle={() => {
              set(field.id, ticked === tick ? null : { field: field.id, ticked: tick });
            }}
            mark={null}
          >
            <span className="min-w-0 flex-1 truncate">
              {t(tick ? 'projects.fields.value.yes' : 'projects.fields.value.no')}
            </span>
          </Check>
        ));
      }
      case 'number':
        return (
          <NumberBounds
            field={field}
            clause={clause}
            onClause={(next) => {
              set(field.id, next);
            }}
          />
        );
      case 'date': {
        const chosen = clause !== undefined && 'dates' in clause ? clause.dates : [];
        return DATE_CHOICES.map((range) => (
          <Check
            key={range ?? 'none'}
            checked={chosen.includes(range)}
            onToggle={() => {
              set(
                field.id,
                listed(toggled(chosen, range), (dates) => ({ field: field.id, dates })),
              );
            }}
            mark={null}
          >
            <span className={cn('min-w-0 flex-1 truncate', range === null && 'text-ink-secondary')}>
              {range === null
                ? t('projects.fields.value.none')
                : t(`projects.fieldViews.date.${range}`)}
            </span>
          </Check>
        ));
      }
      case 'person': {
        const chosen = clause !== undefined && 'people' in clause ? clause.people : [];
        const toggle = (person: string | null): void => {
          set(
            field.id,
            listed(toggled(chosen, person), (ids) => ({ field: field.id, people: ids })),
          );
        };
        const shown = allPeople.has(field.id)
          ? people
          : people.filter((person, at) => at < PEOPLE_AT_FIRST || chosen.includes(person.id));
        const more = people.length - shown.length;
        return (
          <>
            <Check
              checked={chosen.includes(null)}
              onToggle={() => {
                toggle(null);
              }}
              mark={
                <span className="inline-grid size-face-xs place-items-center rounded-pill bg-surface-well text-initials-xs text-ink-tertiary">
                  —
                </span>
              }
            >
              <span className="min-w-0 flex-1 truncate text-ink-secondary">
                {t('projects.fields.value.nobody')}
              </span>
            </Check>
            {shown.map((person) => (
              <Check
                key={person.id}
                checked={chosen.includes(person.id)}
                onToggle={() => {
                  toggle(person.id);
                }}
                mark={<Face name={person.displayName} username={person.username} size="xs" />}
              >
                <span className="min-w-0 flex-1 truncate">{person.displayName}</span>
              </Check>
            ))}
            {more > 0 ? (
              <button
                type="button"
                data-filter-choice=""
                onClick={() => {
                  setAllPeople((was) => new Set([...was, field.id]));
                }}
                className={cn(rowClasses, 'text-ink-tertiary')}
              >
                <WorkGlyph name="plus" size="sm" />
                {t('projects.filter.morePeople', { count: more })}
              </button>
            ) : null}
          </>
        );
      }
      case 'text':
      case 'url':
      case 'email': {
        const empty = clause !== undefined && 'empty' in clause ? clause.empty : null;
        return ([false, true] as const).map((asked) => (
          <Check
            key={String(asked)}
            checked={empty === asked}
            onToggle={() => {
              set(field.id, empty === asked ? null : { field: field.id, empty: asked });
            }}
            mark={null}
          >
            <span className={cn('min-w-0 flex-1 truncate', asked && 'text-ink-secondary')}>
              {asked ? t('projects.fields.value.none') : t('projects.fieldViews.filled')}
            </span>
          </Check>
        ));
      }
    }
  };
  return (
    <>
      {fields.map((field) => (
        <Section key={field.id} label={field.name} glyph={glyphOf(field)} first={false}>
          {section(field)}
        </Section>
      ))}
    </>
  );
};
