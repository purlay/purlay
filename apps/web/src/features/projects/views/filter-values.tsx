/**
 * What a condition of the filter card is chosen in (D-542), opened under its value: a list of values, several or one, with a field
 * to find one by name where there are many; the days a range means today, or days of one's own; an estimate's or a number
 * field's bounds, typed as the person's language writes them. Every choice applies at once. One value of a kind that takes one
 * closes the list; the others leave it open for the next.
 */
import { useId, useState } from 'react';
import { searchFold, type DayClause, type ItemClauses, type ProjectField } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { StatusGlyph } from '../../../ui/status-glyph';
import { readEstimate, timeWords } from '../estimate';
import { problemWords, readTyped, typedNumber } from '../fields/field-text';
import { DayField } from '../parts/day-field';
import { Face } from '../parts/face';
import { LabelDot } from '../parts/label-chip';
import { DOT_TEXT, PriorityGlyph, hueOfTone } from '../parts/pill';
import { popoverFieldClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { workMenuSearchClasses, workMenuSeparatorClasses } from '../parts/work-menu';
import { useToday } from '../today';
import { rangeChoices, type ListQuestion, type Question, type ValueMark } from './filter-choices';
import { Check, Choice, toggled } from './filter-rows';

/** A list this long or shorter is read at a glance; a longer one gets a field to find a value by its name. */
const READ_AT_A_GLANCE = 8;

const Mark = ({ mark }: { readonly mark: ValueMark }): React.JSX.Element | null => {
  switch (mark.kind) {
    case 'status':
      return (
        <StatusGlyph
          shape={mark.status.glyph}
          size="sm"
          className={DOT_TEXT[hueOfTone(mark.status.tone)]}
        />
      );
    case 'person':
      return <Face name={mark.person.displayName} username={mark.person.username} size="xs" />;
    case 'tone':
      return <LabelDot hue={hueOfTone(mark.tone)} />;
    case 'priority':
      return <PriorityGlyph priority={mark.priority} />;
    case 'none':
      return null;
  }
};

const Words = ({ children }: { readonly children: string }): React.JSX.Element => (
  <span className="min-w-0 flex-1 truncate">{children}</span>
);

const ValueList = ({
  question: { many, choices, held, asking },
  onAsk,
  onDone,
}: {
  readonly question: ListQuestion;
  readonly onAsk: (asks: ItemClauses) => void;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const sought = searchFold(typed.trim());
  const found = choices.filter(({ name }) => searchFold(name).includes(sought));
  // A list with no mark at all keeps no column for one (Yes and No).
  const marked = choices.some(({ mark }) => mark.kind !== 'none');
  const row = (choice: (typeof choices)[number]): React.JSX.Element => {
    const { value, name, mark, hint } = choice;
    const checked = held.includes(value);
    const shared = {
      checked,
      ...(marked ? { mark: <Mark mark={mark} /> } : {}),
      hint,
    };
    return many ? (
      <Check
        key={value}
        {...shared}
        onToggle={() => {
          onAsk(asking(toggled(held, value)));
        }}
      >
        <Words>{name}</Words>
      </Check>
    ) : (
      <Choice
        key={value}
        {...shared}
        onChoose={() => {
          onAsk(asking([value]));
          onDone();
        }}
      >
        <Words>{name}</Words>
      </Choice>
    );
  };
  return (
    <>
      {choices.length > READ_AT_A_GLANCE ? (
        <input
          type="text"
          autoComplete="off"
          data-filter-find=""
          aria-label={t('projects.filter.find')}
          placeholder={t('projects.filter.find')}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          className={cn(workMenuSearchClasses, 'shrink-0')}
        />
      ) : null}
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <div role={many ? 'group' : 'radiogroup'} aria-label={t('projects.filter.values')}>
          {found.map(row)}
        </div>
        {found.length === 0 ? (
          <p role="status" className="m-0 px-3 py-2 text-control text-ink-tertiary">
            {t('projects.filter.noMatch')}
          </p>
        ) : null}
      </div>
    </>
  );
};

/** Days of one's own: before a day, or from one to another. */
type OwnDays = 'before' | 'between';

const DayValues = ({
  on,
  held,
  onAsk,
  onDone,
}: {
  readonly on: 'due' | 'start';
  readonly held: DayClause | undefined;
  readonly onAsk: (asks: ItemClauses) => void;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const today = useToday();
  const field = t(`projects.list.column.${on}`);
  const [own, setOwn] = useState<OwnDays | null>(
    held?.kind === 'before' || held?.kind === 'between' ? held.kind : null,
  );
  const [from, setFrom] = useState(held?.kind === 'between' ? held.from : null);
  const [to, setTo] = useState(held?.kind === 'between' ? held.to : null);
  const ask = (day: DayClause | null): void => {
    onAsk(day === null ? {} : { [on]: day });
  };
  /** A range narrows once it has both its days; one taken off lets it go. */
  const askBetween = (first: string | null, last: string | null): void => {
    ask(first === null || last === null ? null : { kind: 'between', from: first, to: last });
  };
  const choose = (day: DayClause): void => {
    ask(day);
    onDone();
  };
  const ownRow = (kind: OwnDays): React.JSX.Element => (
    <Choice
      checked={own === kind}
      onChoose={() => {
        if (own === kind) return;
        setOwn(kind);
        setFrom(null);
        setTo(null);
        ask(null);
      }}
    >
      <Words>{t(kind === 'before' ? 'projects.filter.before' : 'projects.filter.dateRange')}</Words>
    </Choice>
  );
  return (
    <div className="min-h-0 overflow-y-auto overscroll-contain">
      <div role="radiogroup" aria-label={t('projects.filter.values')}>
        {rangeChoices({ t, locale, today }).map(({ value: range, name, hint }) => (
          <Choice
            key={range}
            checked={own === null && held?.kind === 'range' && held.range === range}
            hint={hint}
            onChoose={() => {
              choose({ kind: 'range', range });
            }}
          >
            <Words>{name}</Words>
          </Choice>
        ))}
        <div aria-hidden="true" className={workMenuSeparatorClasses} />
        {ownRow('before')}
        {own === 'before' ? (
          <div className="flex px-3 pt-0-5 pb-2">
            <DayField
              size="small"
              label={t('projects.filter.dayBefore', { field })}
              empty={t('projects.filter.pickDay')}
              none={t('projects.filter.clearDay')}
              value={held?.kind === 'before' ? held.day : null}
              onChange={(day) => {
                ask(day === null ? null : { kind: 'before', day });
              }}
            />
          </div>
        ) : null}
        {ownRow('between')}
        {own === 'between' ? (
          // Each day bounds the other, a first day after the last refused in the picker with the reason.
          <div className="flex gap-2 px-3 pt-0-5 pb-2">
            <div className="flex min-w-0 flex-1">
              <DayField
                size="small"
                label={t('projects.filter.dayFrom', { field })}
                empty={t('projects.filter.firstDay')}
                none={t('projects.filter.clearDay')}
                value={from}
                max={to ?? undefined}
                range={{ from, to }}
                refusal={t('projects.filter.firstAfterLast')}
                onChange={(day) => {
                  setFrom(day);
                  askBetween(day, to);
                }}
              />
            </div>
            <div className="flex min-w-0 flex-1">
              <DayField
                size="small"
                label={t('projects.filter.dayTo', { field })}
                empty={t('projects.filter.lastDay')}
                none={t('projects.filter.clearDay')}
                value={to}
                min={from ?? undefined}
                range={{ from, to }}
                refusal={t('projects.filter.firstAfterLast')}
                onChange={(day) => {
                  setTo(day);
                  askBetween(from, day);
                }}
              />
            </div>
          </div>
        ) : null}
        {/* One day of the two filters nothing: said where the days are, so a field showing a day is not read as in use. */}
        <p role="status" className="m-0 px-3 pb-2 text-fine-loose text-ink-tertiary empty:hidden">
          {own === 'between' && (from === null) !== (to === null)
            ? t('projects.filter.pickBoth')
            : ''}
        </p>
        <Choice
          checked={held?.kind === 'none'}
          onChoose={() => {
            choose({ kind: 'none' });
          }}
        >
          <Words>{t('projects.filter.noDate')}</Words>
        </Choice>
      </div>
    </div>
  );
};

/** A typed bound: a value, none for nothing typed, or why it is not one. */
type Bound = { readonly value: number | undefined } | { readonly problem: string };

interface Bounds {
  readonly atLeast?: number;
  readonly atMost?: number;
}

const BoundsFields = ({
  field,
  held,
  typed,
  placeholder,
  read,
  onBounds,
  onDone,
}: {
  readonly field: string;
  readonly held: Bounds;
  /** A bound as it is typed back. */
  readonly typed: (value: number) => string;
  readonly placeholder?: string;
  readonly read: (text: string) => Bound;
  readonly onBounds: (bounds: Bounds) => void;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const problemId = useId();
  // What is typed stays as typed, a refused range too, so the person puts it right where it is.
  const [texts, setTexts] = useState(() => ({
    least: held.atLeast === undefined ? '' : typed(held.atLeast),
    most: held.atMost === undefined ? '' : typed(held.atMost),
  }));
  const readBounds = ({ least, most }: typeof texts): Bounds | string => {
    const first = read(least);
    const last = read(most);
    if ('problem' in first) return first.problem;
    if ('problem' in last) return last.problem;
    if (first.value !== undefined && last.value !== undefined && first.value > last.value)
      return t('projects.fieldViews.reversed');
    return {
      ...(first.value === undefined ? {} : { atLeast: first.value }),
      ...(last.value === undefined ? {} : { atMost: last.value }),
    };
  };
  const now = readBounds(texts);
  const problem = typeof now === 'string' ? now : null;
  const input = (key: 'least' | 'most'): React.JSX.Element => (
    <input
      type="text"
      autoComplete="off"
      aria-label={t(
        key === 'least' ? 'projects.fieldViews.atLeastOf' : 'projects.fieldViews.atMostOf',
        { field },
      )}
      placeholder={
        placeholder ??
        t(key === 'least' ? 'projects.fieldViews.atLeast' : 'projects.fieldViews.atMost')
      }
      aria-invalid={problem === null ? undefined : true}
      {...(problem === null ? {} : { 'aria-describedby': problemId })}
      value={texts[key]}
      onChange={(event) => {
        const next = { ...texts, [key]: event.target.value };
        setTexts(next);
        const bounds = readBounds(next);
        // Bounds that cannot hold filter nothing until they are put right.
        onBounds(typeof bounds === 'string' ? {} : bounds);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && problem === null) onDone();
      }}
      className={cn(popoverFieldClasses, 'min-w-0 text-right tabular-nums max-phone:h-touch')}
    />
  );
  return (
    <div className="px-3 py-2">
      <div className="flex items-end gap-2">
        {(['least', 'most'] as const).map((key) => (
          <div key={key} className="flex min-w-0 flex-1 flex-col gap-1">
            <span aria-hidden="true" className="text-pill-small text-ink-tertiary">
              {t(key === 'least' ? 'projects.fieldViews.atLeast' : 'projects.fieldViews.atMost')}
            </span>
            {input(key)}
          </div>
        ))}
      </div>
      {problem === null ? null : (
        <p
          id={problemId}
          role="alert"
          className="m-0 flex items-center gap-1 pt-2 text-fine-loose text-pill-red-ink"
        >
          <WorkGlyph name="alert" size="sm" />
          {problem}
        </p>
      )}
    </div>
  );
};

const EstimateValues = ({
  held,
  onAsk,
  onDone,
}: {
  readonly held: ItemClauses['estimate'];
  readonly onAsk: (asks: ItemClauses) => void;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const none = held !== undefined && 'none' in held;
  return (
    <>
      <BoundsFields
        field={t('projects.list.column.estimate')}
        held={held === undefined || none ? {} : held}
        typed={(minutes) => timeWords(t, minutes)}
        placeholder={t('projects.panel.estimate.placeholder')}
        read={(text) => {
          const minutes = readEstimate(text);
          if (typeof minutes === 'string')
            return { problem: t(`projects.panel.estimate.${minutes}`) };
          return { value: minutes ?? undefined };
        }}
        onBounds={({ atLeast, atMost }) => {
          if (atLeast !== undefined)
            onAsk({ estimate: { atLeast, ...(atMost === undefined ? {} : { atMost }) } });
          else onAsk(atMost === undefined ? {} : { estimate: { atMost } });
        }}
        onDone={onDone}
      />
      <div aria-hidden="true" className={workMenuSeparatorClasses} />
      <Check
        checked={none}
        onToggle={() => {
          onAsk(none ? {} : { estimate: { none: true } });
          if (!none) onDone();
        }}
      >
        <Words>{t('projects.filter.noEstimate')}</Words>
      </Check>
    </>
  );
};

const NumberValues = ({
  field,
  held,
  onAsk,
  onDone,
}: {
  readonly field: ProjectField;
  readonly held: Bounds;
  readonly onAsk: (asks: ItemClauses) => void;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  return (
    <BoundsFields
      field={field.name}
      held={held}
      typed={(value) => typedNumber(value, locale)}
      read={(text) => {
        const read = readTyped(field, text, locale);
        if (read.kind === 'invalid') return { problem: problemWords(t, read.why) };
        return { value: typeof read.value === 'number' ? read.value : undefined };
      }}
      onBounds={(bounds) => {
        onAsk(
          bounds.atLeast === undefined && bounds.atMost === undefined
            ? {}
            : { fields: [{ field: field.id, ...bounds }] },
        );
      }}
      onDone={onDone}
    />
  );
};

/** The editor of what a condition asks. */
export const FilterValues = ({
  question,
  onAsk,
  onDone,
}: {
  readonly question: Question;
  readonly onAsk: (asks: ItemClauses) => void;
  /** The one value was chosen, or Enter pressed on a bound: the editor closes. */
  readonly onDone: () => void;
}): React.JSX.Element => {
  switch (question.kind) {
    case 'list':
      return <ValueList question={question} onAsk={onAsk} onDone={onDone} />;
    case 'day':
      return <DayValues on={question.on} held={question.held} onAsk={onAsk} onDone={onDone} />;
    case 'estimate':
      return <EstimateValues held={question.held} onAsk={onAsk} onDone={onDone} />;
    case 'number': {
      const { held } = question;
      const bounds = held !== undefined && ('atLeast' in held || 'atMost' in held) ? held : {};
      return <NumberValues field={question.field} held={bounds} onAsk={onAsk} onDone={onDone} />;
    }
  }
};
