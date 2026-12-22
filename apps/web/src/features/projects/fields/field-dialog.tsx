/**
 * Making a field, and changing one (D-457): the Projects dialog with the kind it is (fixed once made), its name, and what its
 * kind carries: a number's look (plain, currency, percent; its decimals, with a sample) or a choice's options (name, tone,
 * order). A name the project already holds by the one folding of names (İ, I and ı are one letter), an option emptied or named
 * twice, are said where they are and stop the save; a new option never named is dropped. A lazy chunk of its own (`field-chunks`).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  FIELD_NAME_MAX,
  FIELD_NUMBER_DECIMALS_MAX,
  FIELD_OPTIONS_MAX,
  STATUS_TONES,
  isOptionFieldKind,
  messageId,
  type FieldKind,
  type FieldNumberFormat,
  type NumberStyle,
  type ProjectField,
  type StatusTone,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { systemClock } from '../../../system-clock';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { segmentLook } from '../parts/density-switch';
import { LabelDot } from '../parts/label-chip';
import { hueOfTone } from '../parts/pill';
import { SegmentTrack } from '../parts/segment-track';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError, WorkInput, compactFieldClasses, fieldLabelClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu, WorkMenuChoice, WorkMenuSeparator } from '../parts/work-menu';
import {
  SHORT_CURRENCIES,
  allCurrencies,
  currenciesFound,
  currencyName,
  numberAsShown,
} from './field-currency';
import { KIND, glyphOfNumber } from './field-kinds';
import {
  draftOf,
  emptyDraft,
  movedOption,
  nameProblemOf,
  optionProblemsOf,
  placedOption,
  type DraftOption,
  type FieldDraft,
  type NameProblem,
  type OptionProblem,
} from './field-rules';

/** What the dialog is opened for: a new field of a kind, or one that is there. */
export type FieldDialogTarget =
  | { readonly mode: 'create'; readonly kind: FieldKind }
  | { readonly mode: 'edit'; readonly field: ProjectField };

/** Why a save was refused, as the dialog says it: under the name, or as a line above the buttons. */
export interface SaveRefusal {
  readonly onName: boolean;
  readonly message: string;
}

export interface FieldDialogProps {
  readonly target: FieldDialogTarget;
  /**
   * The project's fields as it holds them. A name among the others' by the one folding is refused; the dialog's own field is
   * left out, which after a make whose answer was lost is already there under the id the retry sends.
   */
  readonly fields: readonly ProjectField[];
  /** How many items tick each option of the field, by its id: a removal asks first where any does. */
  readonly usage: Readonly<Record<string, number>>;
  /**
   * Saves the draft; the refusal the server gave, or `null` once it is saved. The field's id is the same for a repeated save.
   * `made` are the options this dialog added (kept even once taken out again, for a save that went half way may have made them).
   */
  readonly onSave: (
    draft: FieldDraft,
    fieldId: string,
    original: ReadonlySet<string>,
    made: ReadonlySet<string>,
  ) => Promise<SaveRefusal | null>;
  readonly onDelete?: () => void;
  readonly onClose: () => void;
  readonly returnFocus: () => void;
}

const TONE_WORD = {
  neutral: 'projects.board.tone.neutral',
  blue: 'projects.board.tone.blue',
  violet: 'projects.board.tone.violet',
  green: 'projects.board.tone.green',
  amber: 'projects.board.tone.amber',
  red: 'projects.board.tone.red',
  teal: 'projects.board.tone.teal',
  pink: 'projects.board.tone.pink',
} as const satisfies Record<StatusTone, string>;

/** The look buttons as the approved screen orders them: the plain number, then money, then percent. */
const STYLE_ORDER = ['plain', 'currency', 'percent'] as const satisfies readonly NumberStyle[];
const SAMPLE = { plain: 412_500.5, currency: 412_500.5, percent: 45 } as const;
const DECIMAL_CHOICES = Array.from({ length: FIELD_NUMBER_DECIMALS_MAX + 1 }, (_, at) => at);
const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown']);

const nameWords = (t: Translate, problem: NameProblem): string =>
  problem.kind === 'empty'
    ? t('projects.fields.problem.empty')
    : problem.kind === 'taken'
      ? t('projects.fields.problem.taken', { name: problem.by })
      : t('projects.fields.problem.unfit');

const optionWords = (t: Translate, problem: OptionProblem): string =>
  problem === 'empty'
    ? t('projects.fields.option.problem.empty')
    : problem === 'repeated'
      ? t('projects.fields.option.problem.repeated')
      : t('projects.fields.option.problem.unfit');

/** One option's line: its grip, its tone (a menu of the eight), its name, and its removal. */
const OptionLine = ({
  option,
  at,
  count,
  problem,
  usedBy,
  asking,
  dropOn,
  onChange,
  onRemove,
  onAsk,
  onCancelAsk,
  onMove,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  readonly option: DraftOption;
  readonly at: number;
  readonly count: number;
  /** What is wrong with its name, said under it; `null` when it is fine (or not yet shown). */
  readonly problem: string | null;
  /** How many items tick it: a removal asks first where any does (its values go with it). */
  readonly usedBy: number;
  readonly asking: boolean;
  readonly dropOn: boolean;
  readonly onChange: (next: DraftOption) => void;
  readonly onRemove: () => void;
  readonly onAsk: () => void;
  readonly onCancelAsk: () => void;
  readonly onMove: (by: -1 | 1) => void;
  readonly onDragStart: () => void;
  readonly onDragEnd: () => void;
  readonly onDragOver: () => void;
  readonly onDrop: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const errorId = useId();
  const shown =
    option.name.trim() === ''
      ? t('projects.fields.option.nameless', { at: at + 1 })
      : `“${option.name}”`;
  if (asking)
    return (
      <li className="flex items-center gap-2 rounded-md border-hairline border-table-divider bg-table-head py-1-5 pr-1-5 pl-3">
        <WorkGlyph name="alert" size="sm" className="shrink-0 text-pill-amber-ink" />
        <p role="alert" className="m-0 min-w-0 flex-1 text-control text-ink-secondary text-pretty">
          {t('projects.fields.option.used', { name: option.name, count: usedBy })}
        </p>
        <WorkButton tier="ghost" height="small" press="grown" onClick={onCancelAsk}>
          {t('projects.fields.option.keep')}
        </WorkButton>
        <WorkButton tier="quiet" height="small" press="grown" glyph="trash" onClick={onRemove}>
          {t('projects.fields.option.confirmRemove')}
        </WorkButton>
      </li>
    );
  return (
    <li
      onDragOver={(event) => {
        event.preventDefault();
        onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className="group/option relative flex flex-col"
    >
      {dropOn ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-0-5 -translate-y-1/2 rounded-pill bg-focus-ring drop-line-forced"
        />
      ) : null}
      <span className="flex items-center gap-1">
        <span
          aria-hidden="true"
          // Only the grip drags, so the name beside it can be selected with the mouse; the row is the picture of what is carried.
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', option.id);
            const row = event.currentTarget.closest('li');
            if (row !== null) event.dataTransfer.setDragImage(row, 0, 0);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          className="grid w-4 shrink-0 cursor-grab place-items-center text-ink-tertiary transition-colors duration-hover ease-standard group-hover/option:text-ink-secondary"
        >
          <WorkGlyph name="grip" size="sm" />
        </span>
        <WorkMenu
          label={t('projects.fields.option.colourMenu', { name: shown })}
          trigger={
            <button
              type="button"
              aria-label={t('projects.fields.option.colour', { tone: t(TONE_WORD[option.tone]) })}
              className="press-icon inline-grid size-control shrink-0 place-items-center rounded-md transition-colors duration-hover ease-standard hover:bg-button-hover aria-expanded:bg-button-press max-phone:size-touch"
            >
              <LabelDot hue={hueOfTone(option.tone)} className="size-2-5" />
            </button>
          }
        >
          {STATUS_TONES.map((tone) => (
            <WorkMenuChoice
              key={tone}
              checked={tone === option.tone}
              mark={<LabelDot hue={hueOfTone(tone)} className="size-2-5" />}
              onSelect={() => {
                onChange({ ...option, tone });
              }}
            >
              {t(TONE_WORD[tone])}
            </WorkMenuChoice>
          ))}
        </WorkMenu>
        <input
          value={option.name}
          maxLength={FIELD_NAME_MAX}
          data-option-input={option.id}
          placeholder={t('projects.fields.option.placeholder', { at: at + 1 })}
          aria-label={t('projects.fields.option.label', { at: at + 1, count })}
          aria-invalid={problem === null ? undefined : true}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          {...(problem === null ? {} : { 'aria-describedby': errorId })}
          onChange={(event) => {
            onChange({ ...option, name: event.target.value });
          }}
          onKeyDown={(event) => {
            if (!event.altKey || !MOVE_KEYS.has(event.key)) return;
            event.preventDefault();
            onMove(event.key === 'ArrowUp' ? -1 : 1);
          }}
          className={cn(
            compactFieldClasses,
            'h-control min-w-0 flex-1 px-2 text-control max-phone:h-touch',
          )}
        />
        <WorkIconButton
          glyph="close"
          label={t('projects.fields.option.remove', { name: shown })}
          onClick={usedBy > 0 ? onAsk : onRemove}
          className="text-ink-tertiary hover:text-ink max-phone:size-touch"
        />
      </span>
      {problem === null ? null : (
        <span
          id={errorId}
          role="alert"
          className="mt-1 ml-14 flex items-center gap-1 text-meta text-pill-red-ink"
        >
          <WorkGlyph name="alert" size="sm" />
          {problem}
        </span>
      )}
    </li>
  );
};

/** A currency: the four a team most often counts in, then a search over every code the browser names. */
const CurrencyChoice = ({
  code,
  onChoose,
}: {
  readonly code: string;
  readonly onChoose: (code: string) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const searchBox = useRef<HTMLInputElement>(null);
  // "Other…" was chosen: the focus goes to the search it opens, as to a dialog's first field, not back to the menu's button.
  const toSearch = useRef(false);
  useEffect(() => {
    if (searching) searchBox.current?.focus();
  }, [searching]);
  const codes = useMemo(allCurrencies, []);
  const found = useMemo(() => currenciesFound(query, codes, locale), [query, codes, locale]);
  // A currency the shortlist does not hold, chosen before, is listed too: the one the field has stays in sight and chosen.
  const listed = SHORT_CURRENCIES.includes(code) ? SHORT_CURRENCIES : [code, ...SHORT_CURRENCIES];
  const words = (each: string): string => `${each} · ${currencyName(each, locale)}`;
  return (
    <span className="flex flex-col gap-2">
      <span className="text-control font-medium text-ink">{t('projects.fields.number.unit')}</span>
      <WorkMenu
        label={t('projects.fields.number.unit')}
        onCloseAutoFocus={(event) => {
          if (!toSearch.current) return;
          toSearch.current = false;
          event.preventDefault();
          searchBox.current?.focus();
        }}
        trigger={
          <WorkButton glyph="field-currency" className="justify-start">
            {words(code)}
            <WorkGlyph name="chevron" size="sm" className="text-ink-tertiary" />
          </WorkButton>
        }
      >
        {listed.map((each) => (
          <WorkMenuChoice
            key={each}
            checked={each === code}
            onSelect={() => {
              setSearching(false);
              onChoose(each);
            }}
          >
            {words(each)}
          </WorkMenuChoice>
        ))}
        <WorkMenuSeparator />
        <WorkMenuChoice
          checked={false}
          onSelect={() => {
            toSearch.current = true;
            setSearching(true);
          }}
        >
          {t('projects.fields.number.other')}
        </WorkMenuChoice>
      </WorkMenu>
      {searching ? (
        <span className="flex w-filter-panel max-w-full flex-col gap-1">
          <input
            type="search"
            value={query}
            ref={searchBox}
            aria-label={t('projects.fields.number.search')}
            placeholder={t('projects.fields.number.search')}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            className={cn(
              compactFieldClasses,
              'h-control w-full px-2 text-control max-phone:h-touch',
            )}
          />
          {found.length === 0 ? (
            <p role="status" className="m-0 px-1 text-meta text-ink-tertiary">
              {t('projects.fields.number.noCurrency')}
            </p>
          ) : (
            <ul
              className="m-0 flex list-none flex-col p-0"
              aria-label={t('projects.fields.number.unit')}
            >
              {found.map((each) => (
                <li key={each}>
                  <button
                    type="button"
                    onClick={() => {
                      setSearching(false);
                      setQuery('');
                      onChoose(each);
                    }}
                    className="press-icon flex h-control w-full items-center rounded-md px-2 text-left max-phone:h-touch text-control text-ink transition-colors duration-hover ease-standard hover:bg-table-hover"
                  >
                    {words(each)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </span>
      ) : null}
    </span>
  );
};

/** A number field's look: its style, its currency, its decimals, and a sample of how a value reads. */
const NumberLook = ({
  number,
  onChange,
}: {
  readonly number: FieldNumberFormat;
  readonly onChange: (next: FieldNumberFormat) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  // The currency the field had, kept while another style is looked at, so a way back does not reset it to the lira.
  const [lastCurrency, setLastCurrency] = useState(
    number.style === 'currency' ? number.currency : 'TRY',
  );
  const styleWords = {
    plain: t('projects.fields.number.plain'),
    currency: t('projects.fields.number.currency'),
    percent: t('projects.fields.number.percent'),
  } as const;
  return (
    <>
      <span className={fieldLabelClasses}>{t('projects.fields.number.format')}</span>
      <SegmentTrack
        chosen={number.style}
        role="group"
        aria-label={t('projects.fields.number.format')}
        className="self-start"
      >
        {STYLE_ORDER.map((style) => (
          <button
            key={style}
            type="button"
            aria-pressed={number.style === style}
            onClick={() => {
              onChange(
                style === 'currency'
                  ? { style, currency: lastCurrency, decimals: number.decimals }
                  : { style, decimals: number.decimals },
              );
            }}
            className={segmentLook(number.style === style, 'control')}
          >
            {styleWords[style]}
          </button>
        ))}
      </SegmentTrack>
      <div className="mt-4 flex flex-wrap items-start gap-4">
        {number.style === 'currency' ? (
          <CurrencyChoice
            code={number.currency}
            onChoose={(code) => {
              setLastCurrency(code);
              onChange({ style: 'currency', currency: code, decimals: number.decimals });
            }}
          />
        ) : null}
        <span className="flex flex-col gap-2">
          <span className="text-control font-medium text-ink">
            {t('projects.fields.number.decimals')}
          </span>
          <SegmentTrack
            chosen={String(number.decimals)}
            role="group"
            aria-label={t('projects.fields.number.decimalsLabel')}
          >
            {DECIMAL_CHOICES.map((decimals) => (
              <button
                key={decimals}
                type="button"
                aria-pressed={number.decimals === decimals}
                onClick={() => {
                  onChange({ ...number, decimals });
                }}
                className={cn(segmentLook(number.decimals === decimals, 'control'), 'tabular-nums')}
              >
                {decimals}
              </button>
            ))}
          </SegmentTrack>
        </span>
        <span className="ml-auto flex flex-col items-end gap-2">
          <span className="text-control font-medium text-ink">
            {t('projects.fields.number.preview')}
          </span>
          <span
            aria-live="polite"
            className="flex h-control items-center rounded-md bg-surface-well px-3 text-row text-ink tabular-nums"
          >
            {numberAsShown(SAMPLE[number.style], number, locale)}
          </span>
        </span>
      </div>
      <p className="mt-3 mb-0 text-meta text-ink-tertiary">{t('projects.fields.number.note')}</p>
    </>
  );
};

const FieldDialog = ({
  target,
  fields,
  usage,
  onSave,
  onDelete,
  onClose,
  returnFocus,
}: FieldDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const nameId = useId();
  const nameErrorId = useId();
  const optionsRef = useRef<HTMLUListElement>(null);
  const makeId = (): string => messageId(systemClock.now());
  const editing = target.mode === 'edit';
  // The field's id is made once: a save sent again after a lost answer is the same make, which the server answers once.
  const [fieldId] = useState(() => (target.mode === 'edit' ? target.field.id : makeId()));
  const [initial] = useState(() =>
    target.mode === 'edit' ? draftOf(target.field) : emptyDraft(target.kind, makeId),
  );
  // The options that were there when it opened: one not among them is new, and is dropped if it is never named.
  const [original] = useState<ReadonlySet<string>>(
    () => new Set(target.mode === 'edit' ? initial.options.map((option) => option.id) : []),
  );
  const made = useRef(new Set<string>());
  const otherNames = fields.filter((field) => field.id !== fieldId).map((field) => field.name);
  const [draft, setDraft] = useState<FieldDraft>(initial);
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<SaveRefusal | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  // The option input to give the focus to once a move or a removal is drawn: a moved row loses it in the page.
  const [focusAfter, setFocusAfter] = useState<string | null>(null);
  useEffect(() => {
    if (focusAfter === null) return;
    setFocusAfter(null);
    optionsRef.current?.querySelector<HTMLElement>(`[data-option-input="${focusAfter}"]`)?.focus();
  }, [focusAfter, draft.options]);

  const look = KIND[draft.kind];
  const hasOptions = isOptionFieldKind(draft.kind);
  const nameProblem = nameProblemOf(draft.name, otherNames);
  const optionProblems = optionProblemsOf(draft.options, original);
  const optionsWrong = hasOptions && optionProblems.some((problem) => problem !== null);
  // An empty name is said once the name was left or a save was tried; a taken one as it is typed.
  const nameShown =
    nameProblem !== null && (nameProblem.kind !== 'empty' || tried || touched) ? nameProblem : null;
  const nameSaid =
    refusal?.onName === true
      ? refusal.message
      : nameShown === null
        ? null
        : nameWords(t, nameShown);
  const glyph = draft.kind === 'number' ? glyphOfNumber(draft.number.style) : look.glyph;

  const moveOption = (at: number, by: -1 | 1): void => {
    const option = draft.options[at];
    const options = movedOption(draft.options, at, by);
    if (option === undefined || options === draft.options) return;
    setDraft({ ...draft, options });
    setFocusAfter(option.id);
    setSaid(
      t('projects.fields.option.moved', {
        name:
          option.name.trim() === ''
            ? t('projects.fields.option.nameless', { at: at + 1 })
            : `“${option.name}”`,
        place: at + by + 1,
      }),
    );
  };
  const removeOption = (at: number): void => {
    const neighbour = draft.options[at + 1] ?? draft.options[at - 1];
    setAsking(null);
    setDraft({ ...draft, options: draft.options.filter((_, place) => place !== at) });
    if (neighbour !== undefined) setFocusAfter(neighbour.id);
  };
  const save = async (): Promise<void> => {
    if (saving) return;
    if (nameProblem !== null || optionsWrong) {
      setTried(true);
      return;
    }
    setRefusal(null);
    setSaving(true);
    const refused = await onSave(draft, fieldId, original, made.current);
    setSaving(false);
    if (refused === null) {
      onClose();
      return;
    }
    setRefusal(refused);
  };

  return (
    <WorkDialog
      title={t(editing ? 'projects.fields.dialog.titleEdit' : 'projects.fields.dialog.titleCreate')}
      description={t(
        editing ? 'projects.fields.dialog.aboutEdit' : 'projects.fields.dialog.aboutCreate',
      )}
      closeLabel={t('common.close')}
      onClose={onClose}
      returnFocus={returnFocus}
      note={
        editing && onDelete !== undefined ? (
          <WorkButton tier="quiet" height="primary" glyph="trash" onClick={onDelete}>
            {t('projects.fields.delete')}
          </WorkButton>
        ) : null
      }
      footer={
        <>
          <WorkButton height="primary" onClick={onClose}>
            {t('common.cancel')}
          </WorkButton>
          <WorkButton
            tier="primary"
            height="primary"
            aria-disabled={saving || undefined}
            onClick={() => {
              void save();
            }}
          >
            {saving
              ? t('projects.fields.dialog.saving')
              : t(editing ? 'projects.fields.dialog.save' : 'projects.fields.dialog.add')}
          </WorkButton>
        </>
      }
    >
      <form
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <span className={fieldLabelClasses}>{t('projects.fields.dialog.kind')}</span>
        <span className="flex items-center gap-2 text-control text-ink">
          <span className="inline-grid size-control place-items-center rounded-md bg-surface-well text-ink-secondary">
            <WorkGlyph name={glyph} />
          </span>
          <span className="font-medium">{t(look.name)}</span>
          <span className="text-ink-tertiary">{t(look.about)}</span>
          {editing ? (
            <span className="ml-auto inline-flex items-center gap-1 text-meta text-ink-tertiary">
              <WorkGlyph name="lock" size="sm" />
              {t('projects.fields.dialog.kindLocked')}
            </span>
          ) : null}
        </span>

        <label htmlFor={nameId} className={fieldLabelClasses}>
          {t('projects.fields.dialog.name')}
        </label>
        <WorkInput
          id={nameId}
          value={draft.name}
          maxLength={FIELD_NAME_MAX}
          placeholder={
            draft.kind === 'number'
              ? t('projects.fields.dialog.namePlaceholderNumber')
              : t(look.name)
          }
          invalid={nameSaid !== null}
          {...(nameSaid === null ? {} : { 'aria-describedby': nameErrorId })}
          onBlur={(event) => {
            // Left only for somewhere inside the dialog: the kind menu that opened it hands the focus to its button for
            // a moment as it closes, and the dialog takes it back; that blur is not the person's (#2196).
            const dialog = event.currentTarget.closest('[role="dialog"]');
            if (event.relatedTarget instanceof Node && dialog?.contains(event.relatedTarget))
              setTouched(true);
          }}
          onChange={(event) => {
            setDraft({ ...draft, name: event.target.value });
            setRefusal(null);
          }}
        />
        {nameSaid === null ? null : <FieldError id={nameErrorId}>{nameSaid}</FieldError>}

        {draft.kind === 'number' ? (
          <NumberLook
            number={draft.number}
            onChange={(number) => {
              setDraft({ ...draft, number });
            }}
          />
        ) : null}

        {hasOptions ? (
          <>
            <span className={cn(fieldLabelClasses, 'flex items-center justify-between')}>
              {t('projects.fields.options.title')}
              <span className="text-meta font-normal text-ink-tertiary tabular-nums">
                {t('projects.fields.options.count', {
                  used: draft.options.length,
                  max: FIELD_OPTIONS_MAX,
                })}
              </span>
            </span>
            <ul
              ref={optionsRef}
              className="m-0 flex list-none flex-col gap-1-5 p-0"
              aria-label={t('projects.fields.options.title')}
            >
              {draft.options.map((option, at) => {
                const problem = optionProblems[at] ?? null;
                return (
                  <OptionLine
                    key={option.id}
                    option={option}
                    at={at}
                    count={draft.options.length}
                    // A repeated name is said as it is typed; an emptied one once a save is tried.
                    problem={
                      problem !== null && (tried || problem !== 'empty')
                        ? optionWords(t, problem)
                        : null
                    }
                    usedBy={usage[option.id] ?? 0}
                    asking={asking === option.id}
                    dropOn={dropOn === option.id}
                    onMove={(by) => {
                      moveOption(at, by);
                    }}
                    onAsk={() => {
                      setAsking(option.id);
                    }}
                    onCancelAsk={() => {
                      setAsking(null);
                    }}
                    onChange={(next) => {
                      setDraft({
                        ...draft,
                        options: draft.options.map((each) => (each.id === next.id ? next : each)),
                      });
                      setRefusal(null);
                    }}
                    onRemove={() => {
                      removeOption(at);
                    }}
                    onDragStart={() => {
                      setDragging(option.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setDropOn(null);
                    }}
                    onDragOver={() => {
                      if (dragging !== null && dragging !== option.id) setDropOn(option.id);
                    }}
                    onDrop={() => {
                      if (dragging !== null)
                        setDraft({
                          ...draft,
                          options: placedOption(draft.options, dragging, option.id),
                        });
                      setDragging(null);
                      setDropOn(null);
                    }}
                  />
                );
              })}
            </ul>
            <WorkButton
              tier="ghost"
              glyph="plus"
              className="mt-2 self-start"
              disabled={draft.options.length >= FIELD_OPTIONS_MAX}
              onClick={() => {
                const tone =
                  STATUS_TONES[(draft.options.length + 1) % STATUS_TONES.length] ?? 'neutral';
                const added = { id: makeId(), name: '', tone };
                made.current.add(added.id);
                setDraft({ ...draft, options: [...draft.options, added] });
                setFocusAfter(added.id);
              }}
            >
              {t('projects.fields.options.add')}
            </WorkButton>
            <p className="mt-2 mb-0 text-meta text-ink-tertiary">
              {t('projects.fields.options.hint')}
            </p>
            <VisuallyHidden role="status">{said}</VisuallyHidden>
          </>
        ) : null}

        {!editing && draft.kind === 'person' ? (
          <p className="mt-3 mb-0 text-meta text-ink-tertiary">
            {t('projects.fields.dialog.personNote')}
          </p>
        ) : null}

        {refusal !== null && !refusal.onName ? <FieldError>{refusal.message}</FieldError> : null}
        {/* A form with one text field would send on Enter; two or more do not, so the key is wired here. */}
        <button type="submit" hidden />
      </form>
    </WorkDialog>
  );
};

export default FieldDialog;
