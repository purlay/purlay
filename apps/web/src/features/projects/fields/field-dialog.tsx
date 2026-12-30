/**
 * Making a field, and changing one (D-457): the Projects dialog with the kind it is (fixed once made), its name, and what its
 * kind carries: a number's look (plain, currency, percent; its decimals, with a sample) or a choice's options (name, tone,
 * order). A name the project already holds by the one folding of names (İ, I and ı are one letter), an option emptied or named
 * twice, are said where they are and stop the save; a new option never named is dropped. Closed any way but by Cancel or a save,
 * it opens again as it was left (`field-form.ts`). A lazy chunk of its own (`field-chunks`).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  FIELD_NAME_MAX,
  FIELD_NUMBER_DECIMALS_MAX,
  isOptionFieldKind,
  type FieldKind,
  type FieldNumberFormat,
  type NumberStyle,
  type ProjectField,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { BegunNotice } from '../../../ui/begun-notice';
import { cn } from '../../../ui/cn';
import { useStillHere } from '../../../ui/still-here';
import { segmentLook } from '../parts/density-switch';
import { keepCaret } from '../parts/keep-caret';
import { SegmentTrack } from '../parts/segment-track';
import { WorkButton } from '../parts/work-button';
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
import { useEditedField, useNewField, type FieldForm, type FieldSaving } from './field-form';
import { KIND, glyphOfNumber } from './field-kinds';
import { FieldOptions, fieldOptionWords } from './field-options';
import { nameProblemOf, optionProblemsOf, type NameProblem } from './field-rules';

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
  /** Whose words are kept, and the project a new field is for. */
  readonly keptFor: { readonly userId: string; readonly projectId: string };
  /**
   * The project's fields as it holds them. A name among the others' by the one folding is refused; the dialog's own field is
   * left out, which after a make whose answer was lost is already there under the id the retry sends.
   */
  readonly fields: readonly ProjectField[];
  /** How many items tick each option of the field, by its id: a removal asks first where any does. */
  readonly usage: Readonly<Record<string, number>>;
  /** Makes the field, or saves its edit; the refusal the server gave, or `null` once it is saved. */
  readonly onSave: (saving: FieldSaving) => Promise<SaveRefusal | null>;
  readonly onDelete?: () => void;
  readonly onClose: () => void;
  readonly returnFocus: () => void;
}

/** The look buttons as the approved screen orders them: the plain number, then money, then percent. */
const STYLE_ORDER = ['plain', 'currency', 'percent'] as const satisfies readonly NumberStyle[];
const SAMPLE = { plain: 412_500.5, currency: 412_500.5, percent: 45 } as const;
const DECIMAL_CHOICES = Array.from({ length: FIELD_NUMBER_DECIMALS_MAX + 1 }, (_, at) => at);

const nameWords = (t: Translate, problem: NameProblem): string =>
  problem.kind === 'empty'
    ? t('projects.fields.problem.empty')
    : problem.kind === 'taken'
      ? t('projects.fields.problem.taken', { name: problem.by })
      : t('projects.fields.problem.unfit');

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

/** The dialog over what `form` holds, whether the field is new or there already. */
const FieldFormDialog = ({
  form,
  editing,
  fields,
  usage,
  onDelete,
  onClose,
  returnFocus,
}: Omit<FieldDialogProps, 'target' | 'keptFor' | 'onSave'> & {
  readonly form: FieldForm;
  readonly editing: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const nameId = useId();
  const nameErrorId = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const stillHere = useStillHere();
  const { draft, original } = form;
  const otherNames = fields.filter((field) => field.id !== form.id).map((field) => field.name);
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<SaveRefusal | null>(null);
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

  const save = async (): Promise<void> => {
    if (saving) return;
    if (nameProblem !== null || optionsWrong) {
      setTried(true);
      return;
    }
    setRefusal(null);
    setSaving(true);
    const refused = await form.save();
    // Closed while it ran, another dialog may be open by now: that one is not this save's to close.
    if (!stillHere()) return;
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
          <WorkButton
            height="primary"
            onClick={() => {
              form.done();
              onClose();
            }}
          >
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
          ref={nameField}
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
            if (form.back) keepCaret(event);
          }}
          onChange={(event) => {
            form.change({ name: event.target.value });
            setRefusal(null);
          }}
        />
        {nameSaid === null ? null : <FieldError id={nameErrorId}>{nameSaid}</FieldError>}
        <BegunNotice
          back={form.back}
          meanwhile={form.meanwhile.fields}
          joined={form.meanwhile.lists}
          className="mt-3"
          onClear={() => {
            form.clear();
            setRefusal(null);
            nameField.current?.focus();
          }}
        />

        {draft.kind === 'number' ? (
          <NumberLook
            number={draft.number}
            onChange={(number) => {
              form.change({ number });
            }}
          />
        ) : null}

        {hasOptions ? (
          <FieldOptions
            options={draft.options}
            problems={optionProblems}
            tried={tried}
            usage={usage}
            words={fieldOptionWords(t)}
            onChange={(options) => {
              form.change({ options });
            }}
            onEdited={() => {
              setRefusal(null);
            }}
          />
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

const NewFieldDialog = ({
  kind,
  keptFor,
  onSave,
  ...dialog
}: Omit<FieldDialogProps, 'target'> & { readonly kind: FieldKind }): React.JSX.Element => (
  <FieldFormDialog {...dialog} editing={false} form={useNewField(kind, keptFor, onSave)} />
);

const EditedFieldDialog = ({
  field,
  keptFor,
  onSave,
  ...dialog
}: Omit<FieldDialogProps, 'target'> & { readonly field: ProjectField }): React.JSX.Element => {
  const saved = dialog.fields.find((each) => each.id === field.id) ?? field;
  return (
    <FieldFormDialog {...dialog} editing form={useEditedField(saved, keptFor.userId, onSave)} />
  );
};

const FieldDialog = ({ target, ...dialog }: FieldDialogProps): React.JSX.Element =>
  target.mode === 'edit' ? (
    <EditedFieldDialog {...dialog} field={target.field} />
  ) : (
    <NewFieldDialog {...dialog} kind={target.kind} />
  );

export default FieldDialog;
